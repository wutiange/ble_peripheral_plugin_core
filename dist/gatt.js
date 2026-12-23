import { PluginCoreError } from "./errors.js";
/** Android BluetoothGattCharacteristic property bits used by the generated API. */
export const GATT_PROPERTY = {
    READ: 0x02,
    WRITE_NO_RESPONSE: 0x04,
    WRITE: 0x08,
    NOTIFY: 0x10,
    INDICATE: 0x20,
};
const GATT_CAPABILITY_KEYS = [
    "read",
    "write",
    "writeWithoutResponse",
    "notify",
    "indicate",
];
/**
 * Creates a capability-scoped view of the active profile. The WebUI owns the
 * transport; this client only validates and translates characteristic calls.
 */
export function createGattClient(profile, transport) {
    if (!isRecord(profile)) {
        throw new PluginCoreError("INVALID_CONTRACT", "GATT profile must be an object");
    }
    const characteristics = new Map();
    const byUuid = new Map();
    const knownKeys = new Set();
    const knownUuids = new Set();
    for (const [profileKey, definition] of Object.entries(profile)) {
        validateCharacteristicDefinition(profileKey, definition, knownKeys, knownUuids);
        const characteristic = {
            definition,
            value: definition.initialValueHex === undefined
                ? undefined
                : hexToBytes(definition.initialValueHex),
            writeListeners: new Set(),
            subscriptionListeners: new Set(),
            notificationListeners: new Set(),
        };
        characteristics.set(definition.key, characteristic);
        byUuid.set(definition.uuid.toLowerCase(), characteristic);
    }
    const handles = Object.fromEntries([...characteristics.entries()].map(([key, characteristic]) => [
        key,
        createCharacteristicHandle(characteristic, transport),
    ]));
    const unsubscribe = transport.subscribeEvents((event) => {
        if (event.type !== "event")
            return;
        const characteristicUuid = typeof event.characteristicUuid === "string"
            ? event.characteristicUuid.toLowerCase()
            : "";
        const characteristic = byUuid.get(characteristicUuid);
        if (characteristic === undefined)
            return;
        switch (event.event) {
            case "write": {
                const value = readValueHex(event.valueHex);
                if (value === undefined)
                    return;
                characteristic.value = value;
                const writeEvent = {
                    value,
                    device: typeof event.device === "string" ? event.device : undefined,
                    offset: typeof event.offset === "number" ? event.offset : undefined,
                };
                characteristic.writeListeners.forEach((listener) => listener(writeEvent));
                return;
            }
            case "subscription_changed": {
                if (typeof event.enabled !== "boolean")
                    return;
                const subscriptionEvent = {
                    enabled: event.enabled,
                    device: typeof event.device === "string" ? event.device : undefined,
                };
                characteristic.subscriptionListeners.forEach((listener) => listener(subscriptionEvent));
                return;
            }
            case "notification_sent": {
                if (typeof event.status !== "number")
                    return;
                const notificationEvent = {
                    status: event.status,
                    completedFrame: typeof event.completedFrame === "number" ? event.completedFrame : undefined,
                    discardedPackets: typeof event.discardedPackets === "number" ? event.discardedPackets : undefined,
                };
                characteristic.notificationListeners.forEach((listener) => listener(notificationEvent));
                return;
            }
            default:
                return;
        }
    });
    return {
        ...handles,
        close: () => unsubscribe(),
    };
}
function createCharacteristicHandle(characteristic, transport) {
    const definition = characteristic.definition;
    const hasRead = definition.capabilities.read;
    const hasWrite = definition.capabilities.write || definition.capabilities.writeWithoutResponse;
    const hasNotify = definition.capabilities.notify;
    const hasIndicate = definition.capabilities.indicate;
    const hasSubscription = hasNotify || hasIndicate;
    return {
        key: definition.key,
        uuid: definition.uuid,
        serviceUuid: definition.serviceUuid,
        properties: definition.properties,
        permissions: definition.permissions,
        getValue() {
            assertOperation(definition, hasRead, "read");
            return characteristic.value?.slice();
        },
        async setValue(value) {
            assertOperation(definition, hasRead, "read");
            const bytes = requireBytes(value);
            await transport.request("set_characteristic_value", {
                characteristicUuid: definition.uuid,
                valueHex: bytesToHex(bytes),
            });
            characteristic.value = bytes.slice();
        },
        async notify(value) {
            assertOperation(definition, hasNotify, "notify");
            const bytes = requireBytes(value);
            if (hasRead) {
                await transport.request("set_characteristic_value", {
                    characteristicUuid: definition.uuid,
                    valueHex: bytesToHex(bytes),
                });
            }
            await sendPackets(definition, [bytes], false, transport);
            characteristic.value = bytes.slice();
        },
        async notifyPackets(packets) {
            assertOperation(definition, hasNotify, "notify");
            await sendPackets(definition, packets, false, transport);
        },
        async indicate(value) {
            assertOperation(definition, hasIndicate, "indicate");
            const bytes = requireBytes(value);
            if (hasRead) {
                await transport.request("set_characteristic_value", {
                    characteristicUuid: definition.uuid,
                    valueHex: bytesToHex(bytes),
                });
            }
            await sendPackets(definition, [bytes], true, transport);
            characteristic.value = bytes.slice();
        },
        async indicatePackets(packets) {
            assertOperation(definition, hasIndicate, "indicate");
            await sendPackets(definition, packets, true, transport);
        },
        onWrite(listener) {
            assertOperation(definition, hasWrite, "write events");
            characteristic.writeListeners.add(listener);
            return () => characteristic.writeListeners.delete(listener);
        },
        onSubscriptionChanged(listener) {
            assertOperation(definition, hasSubscription, "subscription events");
            characteristic.subscriptionListeners.add(listener);
            return () => characteristic.subscriptionListeners.delete(listener);
        },
        onNotificationSent(listener) {
            assertOperation(definition, hasSubscription, "notification events");
            characteristic.notificationListeners.add(listener);
            return () => characteristic.notificationListeners.delete(listener);
        },
    };
}
async function sendPackets(definition, packets, confirm, transport) {
    if (!Array.isArray(packets) || packets.length === 0) {
        throw new PluginCoreError("INVALID_ARGUMENT", "Characteristic packet list must not be empty");
    }
    const packetsHex = packets.map((packet) => {
        const bytes = requireBytes(packet);
        if (bytes.length === 0) {
            throw new PluginCoreError("INVALID_ARGUMENT", "Characteristic packets must not be empty");
        }
        return bytesToHex(bytes);
    });
    await transport.request("notify", {
        characteristicUuid: definition.uuid,
        packetsHex,
        confirm,
    });
}
function assertOperation(definition, supported, operation) {
    if (!supported) {
        throw new PluginCoreError("UNSUPPORTED_OPERATION", `Characteristic "${definition.key}" does not support ${operation}`);
    }
}
function requireBytes(value) {
    if (!(value instanceof Uint8Array)) {
        throw new PluginCoreError("INVALID_ARGUMENT", "Characteristic value must be a Uint8Array");
    }
    return value;
}
function readValueHex(value) {
    return typeof value === "string" ? runCatching(() => hexToBytes(value)) : undefined;
}
function runCatching(operation) {
    try {
        return operation();
    }
    catch {
        return undefined;
    }
}
function hasAnyBit(value, bits) {
    return (value & bits) !== 0;
}
function validateCharacteristicDefinition(profileKey, definition, knownKeys, knownUuids) {
    if (!isRecord(definition)) {
        throw new PluginCoreError("INVALID_CONTRACT", `GATT characteristic "${profileKey}" must be an object`);
    }
    const key = requireContractString(definition.key, `${profileKey}.key`);
    if (key === "close") {
        throw new PluginCoreError("INVALID_CONTRACT", 'GATT characteristic key "close" is reserved');
    }
    if (knownKeys.has(key)) {
        throw new PluginCoreError("INVALID_CONTRACT", `Duplicate GATT characteristic key: ${key}`);
    }
    knownKeys.add(key);
    const uuid = requireContractString(definition.uuid, `${key}.uuid`);
    requireContractString(definition.serviceUuid, `${key}.serviceUuid`);
    const properties = requirePositiveInteger(definition.properties, `${key}.properties`);
    requirePositiveInteger(definition.permissions, `${key}.permissions`);
    if (definition.initialValueHex !== undefined &&
        (typeof definition.initialValueHex !== "string" ||
            !/^(?:[0-9a-f]{2})*$/i.test(definition.initialValueHex))) {
        throw new PluginCoreError("INVALID_CONTRACT", `GATT characteristic "${key}" has invalid initialValueHex`);
    }
    if (!isRecord(definition.capabilities)) {
        throw new PluginCoreError("INVALID_CONTRACT", `Characteristic "${key}" is missing capabilities`);
    }
    const expected = capabilitiesFromProperties(properties);
    const capabilities = definition.capabilities;
    if (GATT_CAPABILITY_KEYS.some((capability) => typeof capabilities[capability] !== "boolean" ||
        capabilities[capability] !== expected[capability])) {
        throw new PluginCoreError("INVALID_CONTRACT", `Characteristic "${key}" capabilities do not match its properties`);
    }
    const unknownCapabilities = Object.keys(capabilities).filter((capability) => !GATT_CAPABILITY_KEYS.includes(capability));
    if (unknownCapabilities.length > 0) {
        throw new PluginCoreError("INVALID_CONTRACT", `Characteristic "${key}" has unknown capabilities: ${unknownCapabilities.join(", ")}`);
    }
    const normalizedUuid = uuid.toLowerCase();
    if (knownUuids.has(normalizedUuid)) {
        throw new PluginCoreError("INVALID_CONTRACT", `Duplicate characteristic UUID in profile: ${uuid}`);
    }
    knownUuids.add(normalizedUuid);
}
function capabilitiesFromProperties(properties) {
    return {
        read: hasAnyBit(properties, GATT_PROPERTY.READ),
        write: hasAnyBit(properties, GATT_PROPERTY.WRITE),
        writeWithoutResponse: hasAnyBit(properties, GATT_PROPERTY.WRITE_NO_RESPONSE),
        notify: hasAnyBit(properties, GATT_PROPERTY.NOTIFY),
        indicate: hasAnyBit(properties, GATT_PROPERTY.INDICATE),
    };
}
function requireContractString(value, label) {
    if (typeof value !== "string" || value.length === 0) {
        throw new PluginCoreError("INVALID_CONTRACT", `${label} must be a non-empty string`);
    }
    return value;
}
function requirePositiveInteger(value, label) {
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
        throw new PluginCoreError("INVALID_CONTRACT", `${label} must be a positive integer`);
    }
    return value;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function hexToBytes(value) {
    if (value.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(value)) {
        throw new PluginCoreError("INVALID_ARGUMENT", "Invalid characteristic value hex");
    }
    return Uint8Array.from({ length: value.length / 2 }, (_, index) => Number.parseInt(value.slice(index * 2, index * 2 + 2), 16));
}
function bytesToHex(value) {
    return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
//# sourceMappingURL=gatt.js.map