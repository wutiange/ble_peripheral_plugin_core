import { PluginCoreError } from "./errors.js";
import { getPluginConnection } from "./plugin-context.js";

export type AdvertisingPreset = "idle" | "none";

export interface AdvertisingPolicy {
  readonly preset: AdvertisingPreset;
  readonly restartDelayMs?: number;
}

/** Default behavior: advertise while activated, stop during a connection, resume after disconnect. */
export const IDLE_ADVERTISING_POLICY: AdvertisingPolicy = Object.freeze({
  preset: "idle",
  restartDelayMs: 500,
});

const ADVERTISING_POLICY_FIELDS = new Set(["preset", "restartDelayMs"]);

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

  /** Apply a supported advertising preset at runtime. */
  async apply(policy: AdvertisingPolicy): Promise<void> {
    const normalizedPolicy = normalizePolicy(policy);
    const connection = getPluginConnection();
    await connection.request("apply_advertising_policy", { policy: normalizedPolicy });
  },
};

function normalizePolicy(policy: unknown): AdvertisingPolicy {
  if (policy === null || typeof policy !== "object" || Array.isArray(policy)) {
    throw new PluginCoreError("INVALID_ARGUMENT", "Advertising policy must be an object");
  }
  const record = policy as Record<string, unknown>;
  const unknownFields = Object.keys(record).filter(
    (field) => !ADVERTISING_POLICY_FIELDS.has(field),
  );
  if (unknownFields.length > 0) {
    throw new PluginCoreError(
      "INVALID_ARGUMENT",
      `Unsupported advertising policy field(s): ${unknownFields.join(", ")}`,
    );
  }
  if (record.preset !== "idle" && record.preset !== "none") {
    throw new PluginCoreError(
      "INVALID_ARGUMENT",
      `Unsupported advertising preset: ${String(record.preset)}`,
    );
  }
  if (
    record.restartDelayMs !== undefined &&
    (typeof record.restartDelayMs !== "number" ||
      !Number.isInteger(record.restartDelayMs) ||
      record.restartDelayMs < 0)
  ) {
    throw new PluginCoreError(
      "INVALID_ARGUMENT",
      "restartDelayMs must be a non-negative integer",
    );
  }
  return record.restartDelayMs === undefined
    ? { preset: record.preset }
    : { preset: record.preset, restartDelayMs: record.restartDelayMs };
}
