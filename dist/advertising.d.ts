export type AdvertisingPreset = "idle" | "none";
export interface AdvertisingPolicy {
    readonly preset: AdvertisingPreset;
    readonly restartDelayMs?: number;
}
/** Default behavior: advertise while activated, stop during a connection, resume after disconnect. */
export declare const IDLE_ADVERTISING_POLICY: AdvertisingPolicy;
export declare const advertising: {
    /** Start advertising using the active plugin/profile policy. */
    start(): Promise<void>;
    /** Stop advertising without deactivating the plugin. */
    stop(): Promise<void>;
    /** Apply a supported advertising preset at runtime. */
    apply(policy: AdvertisingPolicy): Promise<void>;
};
//# sourceMappingURL=advertising.d.ts.map