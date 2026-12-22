import { getPluginConnection } from "./plugin-context.js";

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
export const IDLE_ADVERTISING_POLICY: AdvertisingPolicy = Object.freeze({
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

async function requestAdvertising(type: "start_advertising" | "stop_advertising"): Promise<void> {
  const connection = getPluginConnection();
  await connection.request(type);
}

export const advertising = {
  /** Start advertising using the active plugin/profile policy. */
  start(): Promise<void> {
    return requestAdvertising("start_advertising");
  },

  /** Stop advertising without deactivating the plugin. */
  stop(): Promise<void> {
    return requestAdvertising("stop_advertising");
  },

  /** Apply a policy at runtime. Custom policies can be added later. */
  async apply(policy: AdvertisingPolicy): Promise<void> {
    const connection = getPluginConnection();
    await connection.request("apply_advertising_policy", { policy });
  },
};
