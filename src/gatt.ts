import { PluginCoreError } from "./errors.js";

/** Android BluetoothGattCharacteristic property bits used by the generated API. */
export const GATT_PROPERTY = {
  READ: 0x02,
  WRITE_NO_RESPONSE: 0x04,
  WRITE: 0x08,
  NOTIFY: 0x10,
  INDICATE: 0x20,
} as const;

const GATT_CAPABILITY_KEYS = [
  "read",
  "write",
  "writeWithoutResponse",
  "notify",
  "indicate",
] as const satisfies readonly (keyof GattCapabilities)[];

export interface GattCapabilities {
  readonly read: boolean;
  readonly write: boolean;
  readonly writeWithoutResponse: boolean;
  readonly notify: boolean;
  readonly indicate: boolean;
}

export interface GattCharacteristicDefinition {
  readonly key: string;
  readonly uuid: string;
  readonly serviceUuid: string;
  readonly properties: number;
  readonly permissions: number;
  readonly capabilities: GattCapabilities;
  readonly initialValueHex?: string;
}

export type GattApiDefinition = Readonly<Record<string, GattCharacteristicDefinition>>;

export interface GattWriteEvent {
  readonly value: Uint8Array;
  readonly device?: string;
  readonly offset?: number;
}

export interface GattSubscriptionEvent {
  readonly enabled: boolean;
  readonly device?: string;
}

export interface GattNotificationEvent {
  readonly status: number;
  readonly completedFrame?: number;
  readonly discardedPackets?: number;
}

export interface GattClientTransport {
  request(
    type: string,
    fields?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<Record<string, unknown>>;
  subscribeEvents(listener: (event: Record<string, unknown>) => void): () => void;
}

type ReadApi<D extends GattCharacteristicDefinition> =
  D["capabilities"]["read"] extends true
    ? {
        getValue(): Uint8Array | undefined;
        setValue(value: Uint8Array): Promise<void>;
      }
    : {};

type WriteApi<D extends GattCharacteristicDefinition> =
  D["capabilities"]["write"] extends true
    ? {
        onWrite(listener: (event: GattWriteEvent) => void): () => void;
      }
    : D["capabilities"]["writeWithoutResponse"] extends true
      ? {
          onWrite(listener: (event: GattWriteEvent) => void): () => void;
        }
      : {};

type NotifyApi<D extends GattCharacteristicDefinition> =
  D["capabilities"]["notify"] extends true
    ? {
        notify(value: Uint8Array): Promise<void>;
        notifyPackets(packets: readonly Uint8Array[]): Promise<void>;
      }
    : {};

type IndicateApi<D extends GattCharacteristicDefinition> =
  D["capabilities"]["indicate"] extends true
    ? {
        indicate(value: Uint8Array): Promise<void>;
        indicatePackets(packets: readonly Uint8Array[]): Promise<void>;
      }
    : {};

type SubscriptionApi<D extends GattCharacteristicDefinition> =
  D["capabilities"]["notify"] extends true
    ? {
        onSubscriptionChanged(listener: (event: GattSubscriptionEvent) => void): () => void;
        onNotificationSent(listener: (event: GattNotificationEvent) => void): () => void;
      }
    : D["capabilities"]["indicate"] extends true
      ? {
          onSubscriptionChanged(listener: (event: GattSubscriptionEvent) => void): () => void;
          onNotificationSent(listener: (event: GattNotificationEvent) => void): () => void;
        }
      : {};

export type GattCharacteristicClient<D extends GattCharacteristicDefinition> = {
  readonly key: D["key"];
  readonly uuid: D["uuid"];
  readonly serviceUuid: D["serviceUuid"];
  readonly properties: D["properties"];
  readonly permissions: D["permissions"];
} & ReadApi<D> &
  WriteApi<D> &
  NotifyApi<D> &
  IndicateApi<D> &
  SubscriptionApi<D>;

export type GattClient<T extends GattApiDefinition = GattApiDefinition> = {
  readonly [K in keyof T]: GattCharacteristicClient<T[K]>;
} & {
  close(): void;
};

interface MutableCharacteristic {
  readonly definition: GattCharacteristicDefinition;
  value?: Uint8Array;
  readonly writeListeners: Set<(event: GattWriteEvent) => void>;
  readonly subscriptionListeners: Set<(event: GattSubscriptionEvent) => void>;
  readonly notificationListeners: Set<(event: GattNotificationEvent) => void>;
}

/**
 * Creates a capability-scoped view of the active profile. The WebUI owns the
 * transport; this client only validates and translates characteristic calls.
 */
export function createGattClient<T extends GattApiDefinition>(
  profile: T,
  transport: GattClientTransport,
): GattClient<T> {
  if (!isRecord(profile)) {
    throw new PluginCoreError("INVALID_CONTRACT", "GATT profile must be an object");
  }
  const characteristics = new Map<string, MutableCharacteristic>();
  const byUuid = new Map<string, MutableCharacteristic>();
  const knownKeys = new Set<string>();
  const knownUuids = new Set<string>();

  for (const [profileKey, definition] of Object.entries(profile)) {
    validateCharacteristicDefinition(profileKey, definition, knownKeys, knownUuids);
    const characteristic: MutableCharacteristic = {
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

  const handles = Object.fromEntries(
    [...characteristics.entries()].map(([key, characteristic]) => [
      key,
      createCharacteristicHandle(characteristic, transport),
    ]),
  ) as GattClient<T>;

  const unsubscribe = transport.subscribeEvents((event) => {
    if (event.type !== "event") return;
    const characteristicUuid = typeof event.characteristicUuid === "string"
      ? event.characteristicUuid.toLowerCase()
      : "";
    const characteristic = byUuid.get(characteristicUuid);
    if (characteristic === undefined) return;

    switch (event.event) {
      case "write": {
        const value = readValueHex(event.valueHex);
        if (value === undefined) return;
        characteristic.value = value;
        const writeEvent: GattWriteEvent = {
          value,
          device: typeof event.device === "string" ? event.device : undefined,
          offset: typeof event.offset === "number" ? event.offset : undefined,
        };
        characteristic.writeListeners.forEach((listener) => listener(writeEvent));
        return;
      }
      case "subscription_changed": {
        if (typeof event.enabled !== "boolean") return;
        const subscriptionEvent: GattSubscriptionEvent = {
          enabled: event.enabled,
          device: typeof event.device === "string" ? event.device : undefined,
        };
        characteristic.subscriptionListeners.forEach((listener) =>
          listener(subscriptionEvent),
        );
        return;
      }
      case "notification_sent": {
        if (typeof event.status !== "number") return;
        const notificationEvent: GattNotificationEvent = {
          status: event.status,
          completedFrame:
            typeof event.completedFrame === "number" ? event.completedFrame : undefined,
          discardedPackets:
            typeof event.discardedPackets === "number" ? event.discardedPackets : undefined,
        };
        characteristic.notificationListeners.forEach((listener) =>
          listener(notificationEvent),
        );
        return;
      }
      default:
        return;
    }
  });

  return {
    ...handles,
    close: () => unsubscribe(),
  } as GattClient<T>;
}

function createCharacteristicHandle(
  characteristic: MutableCharacteristic,
  transport: GattClientTransport,
): Record<string, unknown> {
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
    async setValue(value: Uint8Array) {
      assertOperation(definition, hasRead, "read");
      const bytes = requireBytes(value);
      await transport.request("set_characteristic_value", {
        characteristicUuid: definition.uuid,
        valueHex: bytesToHex(bytes),
      });
      characteristic.value = bytes.slice();
    },
    async notify(value: Uint8Array) {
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
    async notifyPackets(packets: readonly Uint8Array[]) {
      assertOperation(definition, hasNotify, "notify");
      await sendPackets(definition, packets, false, transport);
    },
    async indicate(value: Uint8Array) {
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
    async indicatePackets(packets: readonly Uint8Array[]) {
      assertOperation(definition, hasIndicate, "indicate");
      await sendPackets(definition, packets, true, transport);
    },
    onWrite(listener: (event: GattWriteEvent) => void) {
      assertOperation(definition, hasWrite, "write events");
      characteristic.writeListeners.add(listener);
      return () => characteristic.writeListeners.delete(listener);
    },
    onSubscriptionChanged(listener: (event: GattSubscriptionEvent) => void) {
      assertOperation(definition, hasSubscription, "subscription events");
      characteristic.subscriptionListeners.add(listener);
      return () => characteristic.subscriptionListeners.delete(listener);
    },
    onNotificationSent(listener: (event: GattNotificationEvent) => void) {
      assertOperation(definition, hasSubscription, "notification events");
      characteristic.notificationListeners.add(listener);
      return () => characteristic.notificationListeners.delete(listener);
    },
  };
}

async function sendPackets(
  definition: GattCharacteristicDefinition,
  packets: readonly Uint8Array[],
  confirm: boolean,
  transport: GattClientTransport,
): Promise<void> {
  if (!Array.isArray(packets) || packets.length === 0) {
    throw new PluginCoreError(
      "INVALID_ARGUMENT",
      "Characteristic packet list must not be empty",
    );
  }
  const packetsHex = packets.map((packet) => {
    const bytes = requireBytes(packet);
    if (bytes.length === 0) {
      throw new PluginCoreError(
        "INVALID_ARGUMENT",
        "Characteristic packets must not be empty",
      );
    }
    return bytesToHex(bytes);
  });
  await transport.request("notify", {
    characteristicUuid: definition.uuid,
    packetsHex,
    confirm,
  });
}

function assertOperation(
  definition: GattCharacteristicDefinition,
  supported: boolean,
  operation: string,
): void {
  if (!supported) {
    throw new PluginCoreError(
      "UNSUPPORTED_OPERATION",
      `Characteristic "${definition.key}" does not support ${operation}`,
    );
  }
}

function requireBytes(value: unknown): Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new PluginCoreError("INVALID_ARGUMENT", "Characteristic value must be a Uint8Array");
  }
  return value;
}

function readValueHex(value: unknown): Uint8Array | undefined {
  return typeof value === "string" ? runCatching(() => hexToBytes(value)) : undefined;
}

function runCatching<T>(operation: () => T): T | undefined {
  try {
    return operation();
  } catch {
    return undefined;
  }
}

function hasAnyBit(value: number, bits: number): boolean {
  return (value & bits) !== 0;
}

function validateCharacteristicDefinition(
  profileKey: string,
  definition: unknown,
  knownKeys: Set<string>,
  knownUuids: Set<string>,
): asserts definition is GattCharacteristicDefinition {
  if (!isRecord(definition)) {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      `GATT characteristic "${profileKey}" must be an object`,
    );
  }
  const key = requireContractString(definition.key, `${profileKey}.key`);
  if (key === "close") {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      'GATT characteristic key "close" is reserved',
    );
  }
  if (knownKeys.has(key)) {
    throw new PluginCoreError("INVALID_CONTRACT", `Duplicate GATT characteristic key: ${key}`);
  }
  knownKeys.add(key);

  const uuid = requireContractString(definition.uuid, `${key}.uuid`);
  requireContractString(definition.serviceUuid, `${key}.serviceUuid`);
  const properties = requirePositiveInteger(definition.properties, `${key}.properties`);
  requirePositiveInteger(definition.permissions, `${key}.permissions`);
  if (
    definition.initialValueHex !== undefined &&
    (typeof definition.initialValueHex !== "string" ||
      !/^(?:[0-9a-f]{2})*$/i.test(definition.initialValueHex))
  ) {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      `GATT characteristic "${key}" has invalid initialValueHex`,
    );
  }

  if (!isRecord(definition.capabilities)) {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      `Characteristic "${key}" is missing capabilities`,
    );
  }
  const expected = capabilitiesFromProperties(properties);
  const capabilities = definition.capabilities;
  if (
    GATT_CAPABILITY_KEYS.some(
      (capability) =>
        typeof capabilities[capability] !== "boolean" ||
        capabilities[capability] !== expected[capability],
    )
  ) {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      `Characteristic "${key}" capabilities do not match its properties`,
    );
  }
  const unknownCapabilities = Object.keys(capabilities).filter(
    (capability) => !GATT_CAPABILITY_KEYS.includes(capability as keyof GattCapabilities),
  );
  if (unknownCapabilities.length > 0) {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      `Characteristic "${key}" has unknown capabilities: ${unknownCapabilities.join(", ")}`,
    );
  }

  const normalizedUuid = uuid.toLowerCase();
  if (knownUuids.has(normalizedUuid)) {
    throw new PluginCoreError(
      "INVALID_CONTRACT",
      `Duplicate characteristic UUID in profile: ${uuid}`,
    );
  }
  knownUuids.add(normalizedUuid);
}

function capabilitiesFromProperties(properties: number): GattCapabilities {
  return {
    read: hasAnyBit(properties, GATT_PROPERTY.READ),
    write: hasAnyBit(properties, GATT_PROPERTY.WRITE),
    writeWithoutResponse: hasAnyBit(properties, GATT_PROPERTY.WRITE_NO_RESPONSE),
    notify: hasAnyBit(properties, GATT_PROPERTY.NOTIFY),
    indicate: hasAnyBit(properties, GATT_PROPERTY.INDICATE),
  };
}

function requireContractString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new PluginCoreError("INVALID_CONTRACT", `${label} must be a non-empty string`);
  }
  return value;
}

function requirePositiveInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new PluginCoreError("INVALID_CONTRACT", `${label} must be a positive integer`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hexToBytes(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(value)) {
    throw new PluginCoreError("INVALID_ARGUMENT", "Invalid characteristic value hex");
  }
  return Uint8Array.from({ length: value.length / 2 }, (_, index) =>
    Number.parseInt(value.slice(index * 2, index * 2 + 2), 16),
  );
}

function bytesToHex(value: Uint8Array): string {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
