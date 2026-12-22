import { getPluginConnection } from "./plugin-context.js";
/** Default behavior: advertise while activated, stop during a connection, resume after disconnect. */
export const IDLE_ADVERTISING_POLICY = Object.freeze({
    preset: "idle",
    onActivate: "start",
    onCentralConnect: "stop",
    onCentralDisconnect: "restart",
    restartDelayMs: 500,
    settings: Object.freeze({
        connectable: true,
        mode: "balanced",
        txPower: "high",
        timeoutMs: 0,
    }),
});
async function requestAdvertising(type) {
    const connection = getPluginConnection();
    await connection.request(type);
}
export const advertising = {
    /** Start advertising using the active plugin/profile policy. */
    start() {
        return requestAdvertising("start_advertising");
    },
    /** Stop advertising without deactivating the plugin. */
    stop() {
        return requestAdvertising("stop_advertising");
    },
    /** Apply a policy at runtime. Custom policies can be added later. */
    async apply(policy) {
        const connection = getPluginConnection();
        await connection.request("apply_advertising_policy", { policy });
    },
};
//# sourceMappingURL=advertising.js.map