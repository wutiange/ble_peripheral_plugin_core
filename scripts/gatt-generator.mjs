import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function generateGattApi(profileArgument, outputArgument) {
  const profilePath = resolve(profileArgument);
  const outputPath = resolve(outputArgument);
  const profile = JSON.parse(readFileSync(profilePath, "utf8"));
  const services = profile.services;
  if (!Array.isArray(services) || services.length === 0) {
    fail("profile.services must be a non-empty array");
  }

  const characteristics = [];
  const keys = new Set();
  const uuids = new Set();
  for (const [serviceIndex, service] of services.entries()) {
    const serviceUuid = requireUuid(service?.uuid, `services[${serviceIndex}].uuid`);
    const entries = service.characteristics;
    if (!Array.isArray(entries) || entries.length === 0) {
      fail(`services[${serviceIndex}].characteristics must be a non-empty array`);
    }
    for (const [characteristicIndex, characteristic] of entries.entries()) {
      const path = `services[${serviceIndex}].characteristics[${characteristicIndex}]`;
      const key = requireKey(characteristic?.key, `${path}.key`);
      const uuid = requireUuid(characteristic?.uuid, `${path}.uuid`);
      const properties = requirePositiveInteger(
        characteristic?.properties,
        `${path}.properties`,
      );
      const permissions = requirePositiveInteger(
        characteristic?.permissions,
        `${path}.permissions`,
      );
      if (key === "close") fail(`${path}.key "close" is reserved`);
      if (keys.has(key)) fail(`duplicate characteristic key "${key}"`);
      if (uuids.has(uuid.toLowerCase())) fail(`duplicate characteristic UUID "${uuid}"`);
      keys.add(key);
      uuids.add(uuid.toLowerCase());
      const initialValueHex = typeof characteristic.valueHex === "string"
        ? characteristic.valueHex
        : "";
      if (initialValueHex !== "" && !/^(?:[0-9a-f]{2})*$/i.test(initialValueHex)) {
        fail(`${path}.valueHex must contain an even number of hex digits`);
      }
      characteristics.push({
        key,
        uuid,
        serviceUuid,
        properties,
        permissions,
        capabilities: {
          read: (properties & 0x02) !== 0,
          write: (properties & 0x08) !== 0,
          writeWithoutResponse: (properties & 0x04) !== 0,
          notify: (properties & 0x10) !== 0,
          indicate: (properties & 0x20) !== 0,
        },
        ...(initialValueHex.length > 0 ? { initialValueHex } : {}),
      });
    }
  }

  const entries = characteristics
    .map((characteristic) => {
      const body = Object.entries(characteristic)
        .map(([key, value]) => {
          if (key === "capabilities") {
            const capabilities = Object.entries(value)
              .map(([name, enabled]) => `      ${name}: ${enabled},`)
              .join("\n");
            return `    capabilities: {\n${capabilities}\n    },`;
          }
          return `    ${key}: ${JSON.stringify(value)},`;
        })
        .join("\n");
      return `  ${characteristic.key}: {\n${body}\n  },`;
    })
    .join("\n");

  const needsWriteEvent = characteristics.some(
    (characteristic) => characteristic.capabilities.write ||
      characteristic.capabilities.writeWithoutResponse,
  );
  const needsSubscriptionEvents = characteristics.some(
    (characteristic) => characteristic.capabilities.notify ||
      characteristic.capabilities.indicate,
  );
  const methodEntries = characteristics
    .map((characteristic) => {
      const key = characteristic.key;
      const client = `this.#getClient().${key}`;
      const methods = [
        `    uuid: ${JSON.stringify(characteristic.uuid)},`,
        `    properties: ${characteristic.properties},`,
        `    permissions: ${characteristic.permissions},`,
      ];
      if (characteristic.capabilities.read) {
        methods.push(
          `    getValue: (): Uint8Array | undefined => ${client}.getValue(),`,
          `    setValue: (value: Uint8Array): Promise<void> => ${client}.setValue(value),`,
        );
      }
      if (
        characteristic.capabilities.write ||
        characteristic.capabilities.writeWithoutResponse
      ) {
        methods.push(
          `    onWrite: (listener: (event: GattWriteEvent) => void): (() => void) => ${client}.onWrite(listener),`,
        );
      }
      if (characteristic.capabilities.notify) {
        methods.push(
          `    notify: (value: Uint8Array): Promise<void> => ${client}.notify(value),`,
          `    notifyPackets: (packets: readonly Uint8Array[]): Promise<void> => ${client}.notifyPackets(packets),`,
        );
      }
      if (characteristic.capabilities.indicate) {
        methods.push(
          `    indicate: (value: Uint8Array): Promise<void> => ${client}.indicate(value),`,
          `    indicatePackets: (packets: readonly Uint8Array[]): Promise<void> => ${client}.indicatePackets(packets),`,
        );
      }
      if (characteristic.capabilities.notify || characteristic.capabilities.indicate) {
        methods.push(
          `    onSubscriptionChanged: (listener: (event: GattSubscriptionEvent) => void): (() => void) => ${client}.onSubscriptionChanged(listener),`,
          `    onNotificationSent: (listener: (event: GattNotificationEvent) => void): (() => void) => ${client}.onNotificationSent(listener),`,
        );
      }
      return `  readonly ${key} = {\n${methods.join("\n")}\n  };`;
    })
    .join("\n\n");

  const eventImports = [
    "createGattClient",
    "getPluginConnection",
    "type GattApiDefinition",
    "type GattClient",
    ...(needsWriteEvent ? ["type GattWriteEvent"] : []),
    ...(needsSubscriptionEvents
      ? ["type GattSubscriptionEvent", "type GattNotificationEvent"]
      : []),
  ];
  const generated = `/* eslint-disable */
  // Generated from ${profilePath.split(/[\\/]/).pop()}. Run plugin-core generate-gatt after editing the profile.
  import {
    ${eventImports.join(",\n  ")},
  } from "@ble-peripheral/plugin-core";

  const profile = {
  ${entries}
  } as const satisfies GattApiDefinition;

  class GeneratedGatt {
    #client: GattClient<typeof profile> | undefined;

    #getClient(): GattClient<typeof profile> {
      this.#client ??= createGattClient(profile, getPluginConnection());
      return this.#client;
    }

  ${methodEntries}

    close(): void {
      this.#client?.close();
      this.#client = undefined;
    }
  }

  /** Singleton used directly by the plugin page. */
  export const gatt = new GeneratedGatt();

  export function disposeGatt(): void {
    gatt.close();
  }
  `;

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, generated, "utf8");
  console.log(`Generated ${outputPath}`);
  return outputPath;
}

function requireKey(value, path) {
  if (typeof value !== "string" || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value)) {
    fail(`${path} must be a safe JavaScript identifier`);
  }
  return value;
}

function requireUuid(value, path) {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    fail(`${path} must be a UUID`);
  }
  return value;
}

function requirePositiveInteger(value, path) {
  if (!Number.isInteger(value) || value <= 0) {
    fail(`${path} must be a positive integer`);
  }
  return value;
}

function fail(message) {
  throw new Error(message);
}
