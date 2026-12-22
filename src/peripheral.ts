import { PluginCoreError } from "./errors.js";
import { getPluginConnection } from "./plugin-context.js";

export type PeripheralProfile = Record<string, unknown>;

export const peripheral = {
  /** Read the complete Profile currently applied by the native peripheral host. */
  async getProfile(): Promise<PeripheralProfile> {
    const response = await getPluginConnection().request("get_active_profile");
    const profile = response.profile;
    if (!isRecord(profile)) {
      throw new PluginCoreError("RUNTIME_ERROR", "Invalid active profile response");
    }
    return profile;
  },

  /** Validate and apply a Profile, restarting the active peripheral on success. */
  async reconfigure(profile: PeripheralProfile): Promise<PeripheralProfile> {
    if (!isRecord(profile)) {
      throw new PluginCoreError("INVALID_ARGUMENT", "Profile must be an object");
    }
    const response = await getPluginConnection().request("reconfigure_peripheral", { profile });
    const appliedProfile = response.profile;
    if (!isRecord(appliedProfile)) {
      throw new PluginCoreError("RUNTIME_ERROR", "Invalid reconfigured profile response");
    }
    return appliedProfile;
  },
};

function isRecord(value: unknown): value is PeripheralProfile {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
