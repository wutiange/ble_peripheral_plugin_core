/** Android BluetoothGattCharacteristic property bits used by the generated API. */
export declare const GATT_PROPERTY: {
    readonly READ: 2;
    readonly WRITE_NO_RESPONSE: 4;
    readonly WRITE: 8;
    readonly NOTIFY: 16;
    readonly INDICATE: 32;
};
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
    request(type: string, fields?: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown>>;
    subscribeEvents(listener: (event: Record<string, unknown>) => void): () => void;
}
type ReadApi<D extends GattCharacteristicDefinition> = D["capabilities"]["read"] extends true ? {
    getValue(): Uint8Array | undefined;
    setValue(value: Uint8Array): Promise<void>;
} : {};
type WriteApi<D extends GattCharacteristicDefinition> = D["capabilities"]["write"] extends true ? {
    onWrite(listener: (event: GattWriteEvent) => void): () => void;
} : D["capabilities"]["writeWithoutResponse"] extends true ? {
    onWrite(listener: (event: GattWriteEvent) => void): () => void;
} : {};
type NotifyApi<D extends GattCharacteristicDefinition> = D["capabilities"]["notify"] extends true ? {
    notify(value: Uint8Array): Promise<void>;
    notifyPackets(packets: readonly Uint8Array[]): Promise<void>;
} : {};
type IndicateApi<D extends GattCharacteristicDefinition> = D["capabilities"]["indicate"] extends true ? {
    indicate(value: Uint8Array): Promise<void>;
    indicatePackets(packets: readonly Uint8Array[]): Promise<void>;
} : {};
type SubscriptionApi<D extends GattCharacteristicDefinition> = D["capabilities"]["notify"] extends true ? {
    onSubscriptionChanged(listener: (event: GattSubscriptionEvent) => void): () => void;
    onNotificationSent(listener: (event: GattNotificationEvent) => void): () => void;
} : D["capabilities"]["indicate"] extends true ? {
    onSubscriptionChanged(listener: (event: GattSubscriptionEvent) => void): () => void;
    onNotificationSent(listener: (event: GattNotificationEvent) => void): () => void;
} : {};
export type GattCharacteristicClient<D extends GattCharacteristicDefinition> = {
    readonly key: D["key"];
    readonly uuid: D["uuid"];
    readonly serviceUuid: D["serviceUuid"];
    readonly properties: D["properties"];
    readonly permissions: D["permissions"];
} & ReadApi<D> & WriteApi<D> & NotifyApi<D> & IndicateApi<D> & SubscriptionApi<D>;
export type GattClient<T extends GattApiDefinition = GattApiDefinition> = {
    readonly [K in keyof T]: GattCharacteristicClient<T[K]>;
} & {
    close(): void;
};
/**
 * Creates a capability-scoped view of the active profile. The WebUI owns the
 * transport; this client only validates and translates characteristic calls.
 */
export declare function createGattClient<T extends GattApiDefinition>(profile: T, transport: GattClientTransport): GattClient<T>;
export {};
//# sourceMappingURL=gatt.d.ts.map