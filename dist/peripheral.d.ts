export type PeripheralProfile = Record<string, unknown>;
export declare const peripheral: {
    /** Read the complete Profile currently applied by the native peripheral host. */
    getProfile(): Promise<PeripheralProfile>;
    /** Validate and apply a Profile, restarting the active peripheral on success. */
    reconfigure(profile: PeripheralProfile): Promise<PeripheralProfile>;
};
//# sourceMappingURL=peripheral.d.ts.map