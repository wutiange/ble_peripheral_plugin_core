import { PluginCoreError } from "./errors.js";
/** Android BluetoothGattCharacteristic property bits used by the generated API. */
export const GATT_PROPERTY = {
    READ: 0x02,
    WRITE_NO_RESPONSE: 0x04,
    WRITE: 0x08,
    NOTIFY: 0x10,
    INDICATE: 0x20,
};
/**
 * Creates a capability-scoped view of the active profile. The WebUI owns the
 * transport; this client only validates and translates characteristic calls.
 */
export function createGattClient(profile, transport) {
    const characteristics = new Map();
    const byUuid = new Map();
    for (const definition of Object.values(profile)) {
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
    const hasRead = hasAnyBit(definition.properties, GATT_PROPERTY.READ);
    const hasWrite = hasAnyBit(definition.properties, GATT_PROPERTY.WRITE | GATT_PROPERTY.WRITE_NO_RESPONSE);
    const hasNotify = hasAnyBit(definition.properties, GATT_PROPERTY.NOTIFY);
    const hasIndicate = hasAnyBit(definition.properties, GATT_PROPERTY.INDICATE);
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