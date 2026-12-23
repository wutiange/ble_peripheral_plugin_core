[简体中文](README.md) | English

# @ble-peripheral/plugin-core

Shared runtime support for BLE peripheral web plugins. The WebUI owns the WebSocket and
installs a `PluginContext`; generated GATT singletons use that context. Plugin
pages call characteristic methods directly.

Plugins record the version they were built with in
`plugin.json.runtime.pluginCoreVersion`.

## Install

```bash
npm install "git+https://github.com/wutiange/ble_peripheral_plugin_core.git#v0.5.1"
```

## Generated GATT API

`profile.json` is the source of truth. Generate the characteristic singleton:

```bash
npx @ble-peripheral/plugin-core generate-gatt profile.json src/generated/gatt.ts
```

The legacy `npx generate-ble-gatt ...` bin remains available for existing
scripts, but new projects should use the package-qualified command.

The generated file contains a class and a singleton:

```ts
// generated/gatt.ts
export const gatt = new GeneratedGatt();
```

Use it directly from the React page:

```tsx
import { gatt } from "./generated/gatt";

await gatt.state.notify(new TextEncoder().encode(JSON.stringify(state)));
await gatt.state.notifyPackets([packet1, packet2]);

const unsubscribe = gatt.command.onWrite((event) => {
  const command = JSON.parse(new TextDecoder().decode(event.value));
});
```

Method availability is generated from the profile's `properties` bits:

- `READ`: `getValue()` and `setValue()`
- `WRITE` / `WRITE_NO_RESPONSE`: `onWrite()`
- `NOTIFY`: `notify()`, `notifyPackets()`, `onSubscriptionChanged()`,
  `onNotificationSent()`
- `INDICATE`: `indicate()`, `indicatePackets()`, `onSubscriptionChanged()`,
  `onNotificationSent()`

Generated `capabilities` must match the `properties` bits exactly.
`createGattClient` validates this while creating the client; mismatched
capabilities, duplicate keys or UUIDs, and malformed definitions throw
`INVALID_CONTRACT` instead of being ignored.

Packet methods submit one ordered frame to the Android notification queue.
Plugins remain responsible for adding any application-specific framing headers;
`plugin-core` does not split arbitrary payloads blindly.

The runtime also validates every operation against the active profile and
rejects unsupported operations with `UNSUPPORTED_OPERATION`.

## Characteristic codecs

`encodeCharacteristicValue` and `decodeCharacteristicValue` support `bytes`,
`bool`, `utf8`, `json`, and fixed-width integer and floating-point codecs.

- `bool` encodes to 0 or 1 and decodes only 0 or 1. `bool` and fixed-width
  numeric codecs require the exact byte length; extra or missing bytes throw
  `INVALID_CODEC`.
- `utf8` and `json` use strict UTF-8 decoding; invalid UTF-8 or invalid JSON
  throws `INVALID_CODEC`.
- `bytes` copies arbitrary-length data unchanged.

## Advertising policy

`profile.json` can opt into automatic idle advertising:

```json
"advertisingPolicy": { "preset": "idle" }
```

`plugin-core` exports the matching preset:

```ts
import { IDLE_ADVERTISING_POLICY, advertising } from "@ble-peripheral/plugin-core";

await advertising.start();
await advertising.stop();
await advertising.apply(IDLE_ADVERTISING_POLICY);
```

`AdvertisingPolicy` contains only `preset` (`"idle"` or `"none"`) and an optional
`restartDelayMs` non-negative integer. Unknown fields, unsupported presets, or a
negative delay throw `INVALID_ARGUMENT` before reaching the host. When
`restartDelayMs` is omitted, the host uses 500 ms.

`preset: "idle"` means: start after activation, stop while a central is
connected, and restart after disconnect. If no policy is configured, activation
does not automatically advertise; the plugin must call `advertising.start()`.

The PluginContext snapshot exposes the native advertising state:

```ts
const advertising = getPluginContext().getSnapshot().advertising; // boolean | null
```

## Dynamic peripheral profile

Plugins can read the Profile currently applied by the native host, modify it,
and atomically request a restart with rollback:

```ts
import { peripheral } from "@ble-peripheral/plugin-core";

const profile = await peripheral.getProfile();
const nextProfile = { ...profile, deviceName: "Example_9999" };
const appliedProfile = await peripheral.reconfigure(nextProfile);
```

The native host always uses the active plugin's identity and manifest version;
plugins cannot replace `id`, `name`, or `version` through this API. Dynamic
overrides last for the current activation. A failed restart restores the
previous Profile when possible.

## Plugin lifecycle

The example plugin exports only the page plus optional `initialize` and `dispose`
hooks:

```ts
export { default } from "./App";
export function initialize() {
  // subscribe to generated GATT events
}
export function dispose() {
  // close generated GATT client
}
```

The WebUI creates a `PluginContext`, installs it before importing the plugin, and
keeps it alive while the plugin is active. Closing the plugin page does not stop
the plugin runtime.

## Package a plugin

Build the plugin first, then run the CLI from its directory:

```bash
npm run build
npx @ble-peripheral/plugin-core package
```

The command creates `<plugin-directory-name>.zip` containing only `plugin.json`,
`profile.json`, the built `web/` assets, and `SHA256SUMS`. README documentation
is never packaged. Optional arguments:

```bash
npx @ble-peripheral/plugin-core package --output custom-name.zip
npx @ble-peripheral/plugin-core package --use-repository-version
```

`--use-repository-version` reads the nearest ancestor `version.json`, sets the
ZIP manifest version to its `version`, and verifies its `pluginCoreVersion`
matches the installed `plugin-core` package. Without it, `plugin.json.version`
must match `package.json.version`.

Before packaging, the CLI validates package versions, manifest identity and
runtime metadata, a non-empty build file at `runtime.entry`, an object-valued
`profile.json`, and `dist/plugin.js`. Source-tree `README.md` and
`README.en.md` are repository documentation only and are excluded from the
archive and `SHA256SUMS`.

## Connection context

The generated singleton gets the WebUI-owned connection from:

```ts
import { getPluginConnection } from "@ble-peripheral/plugin-core";
```

`PluginClientConnection` provides requests, event subscription, control-state
subscription, and the active WebUI theme. It is not a WebSocket and plugins must
not create their own socket.

The runtime snapshot also exposes the negotiated MTU:

```ts
const mtu = getPluginContext().getSnapshot().mtu ?? 23;
const maxPayload = mtu - 3 - 5; // ATT payload - protocol frame header
```

`mtu` is `null` while no central is connected and updates on `mtu_changed`.

The runtime snapshot also exposes the active WebUI theme:

```tsx
const theme = getPluginContext().getSnapshot().theme; // "light" | "dark"
```

`theme` updates through the same external-store subscription used for connection
state, so plugins can apply it to their own `data-theme` attribute or CSS
variables without creating another communication channel.

## Development

```bash
npm install
npm run check
npm test
```

`dist/` is checked in so GitHub dependencies can load the compiled runtime and
type declarations directly. Run `npm test` after changing `src/`.
See the [example web plugin](https://github.com/wutiange/ble_peripheral_sim/tree/main/plugins/example_web_plugin)
for a complete consumer.
