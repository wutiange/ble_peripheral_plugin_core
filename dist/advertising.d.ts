export type AdvertisingPreset = "idle" | "none";
export type AdvertisingMode = "lowPower" | "balanced" | "lowLatency";
export type AdvertisingTxPower = "ultraLow" | "low" | "medium" | "high";
export type AdvertisingActivationMode = "start" | "none";
export type AdvertisingConnectionMode = "stop" | "keep";
export type AdvertisingDisconnectMode = "restart" | "keep-stopped";
export interface AdvertisingSettings {
    readonly connectable: boolean;
    readonly mode: AdvertisingMode;
    readonly txPower: AdvertisingTxPower;
    readonly timeoutMs: number;
}
export interface AdvertisingPolicy {
    readonly preset: AdvertisingPreset;
    readonly onActivate: AdvertisingActivationMode;
    readonly onCentralConnect: AdvertisingConnectionMode;
    readonly onCentralDisconnect: AdvertisingDisconnectMode;
    readonly restartDelayMs: number;
    readonly settings: AdvertisingSettings;
}
/** Default behavior: advertise while activated, stop during a connection, resume after disconnect. */
export declare const IDLE_ADVERTISING_POLICY: AdvertisingPolicy;
export declare const advertising: {
    /** Start advertising using the active plugin/profile policy. */
    start(): Promise<void>;
    /** Stop advertising without deactivating the plugin. */
    stop(): Promise<void>;
    /** Apply a policy at runtime. Custom policies can be added later. */
    apply(policy: AdvertisingPolicy): Promise<void>;
};
//# sourceMappingURL=advertising.d.ts.map