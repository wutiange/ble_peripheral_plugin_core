[简体中文](README.md) | [English](README.en.md)

# @ble-peripheral/plugin-core

用于 BLE 外设 Web 插件的共享运行时支持。WebUI 持有 WebSocket 并安装
`PluginContext`；生成的 GATT 单例通过该上下文复用连接。插件页面直接调用特征方法。

插件在 `plugin.json.runtime.pluginCoreVersion` 中记录构建时使用的版本。

## 安装

```bash
npm install "git+https://github.com/wutiange/ble_peripheral_plugin_core.git#v0.5.0"
```

## 生成 GATT API

`profile.json` 是唯一数据源。生成特征单例：

```bash
npx @ble-peripheral/plugin-core generate-gatt profile.json src/generated/gatt.ts
```

旧命令 `npx generate-ble-gatt ...` 仍然可用，但新项目应使用包名限定的命令。

生成文件包含一个类和一个单例：

```ts
// generated/gatt.ts
export const gatt = new GeneratedGatt();
```

在 React 页面中直接使用：

```tsx
import { gatt } from "./generated/gatt";

await gatt.state.notify(new TextEncoder().encode(JSON.stringify(state)));
await gatt.state.notifyPackets([packet1, packet2]);

const unsubscribe = gatt.command.onWrite((event) => {
  const command = JSON.parse(new TextDecoder().decode(event.value));
});
```

根据 Profile 的 `properties` 位生成可用方法：

- `READ`：`getValue()` 和 `setValue()`
- `WRITE` / `WRITE_NO_RESPONSE`：`onWrite()`
- `NOTIFY`：`notify()`、`notifyPackets()`、`onSubscriptionChanged()`、
  `onNotificationSent()`
- `INDICATE`：`indicate()`、`indicatePackets()`、`onSubscriptionChanged()`、
  `onNotificationSent()`

生成声明中的 `capabilities` 必须与 `properties` 位完全一致。`createGattClient`
会在创建时校验；能力不一致、重复的 `key` 或 UUID、非法定义都会抛出
`INVALID_CONTRACT`，不会静默忽略。

包方法会将一个有序帧提交到 Android 通知队列。应用特定的分帧头仍由插件负责；
`plugin-core` 不会盲目拆分任意负载。

运行时还会根据当前 Profile 校验每次操作，并对不支持的操作返回
`UNSUPPORTED_OPERATION`。

## 特征值编解码

`encodeCharacteristicValue` 和 `decodeCharacteristicValue` 支持 `bytes`、`bool`、
`utf8`、`json` 以及固定宽度的整数和浮点 codec。

- `bool` 编码为 0 或 1，解码只接受 0 或 1；`bool` 及固定宽度数字 codec 只接受
  精确字节数，多一个或少一个字节都会抛出 `INVALID_CODEC`。
- `utf8` 和 `json` 使用严格 UTF-8 解码；非法 UTF-8 或非法 JSON 会抛出
  `INVALID_CODEC`。
- `bytes` 按原样复制任意长度的数据。

## 广播策略

`profile.json` 可以启用自动空闲广播：

```json
"advertisingPolicy": { "preset": "idle" }
```

`plugin-core` 导出对应预设：

```ts
import { IDLE_ADVERTISING_POLICY, advertising } from "@ble-peripheral/plugin-core";

await advertising.start();
await advertising.stop();
await advertising.apply(IDLE_ADVERTISING_POLICY);
```

`AdvertisingPolicy` 只包含 `preset`（`"idle"` 或 `"none"`）和可选的
`restartDelayMs`（非负整数）。传入未知字段、非法 preset 或负数延迟会在发送给宿主前
抛出 `INVALID_ARGUMENT`。`restartDelayMs` 未指定时，宿主使用 500 ms。

`preset: "idle"` 表示：激活后开始广播、Central 连接期间停止、断开后重新开始。
未配置策略时，激活不会自动广播；插件必须调用 `advertising.start()`。

`PluginContext` 快照暴露原生广播状态：

```ts
const advertising = getPluginContext().getSnapshot().advertising; // boolean | null
```

## 动态外设 Profile

插件可以读取原生宿主当前应用的 Profile，修改后请求原子重启并支持回滚：

```ts
import { peripheral } from "@ble-peripheral/plugin-core";

const profile = await peripheral.getProfile();
const nextProfile = { ...profile, deviceName: "Example_9999" };
const appliedProfile = await peripheral.reconfigure(nextProfile);
```

原生宿主始终使用当前激活插件的 `id`、`name` 和 manifest 版本；插件不能通过该 API
替换它们。动态覆盖仅在当前激活周期内生效；重启失败时会在可能的情况下恢复旧 Profile。

## 插件生命周期

插件入口导出页面组件以及可选的 `initialize` 和 `dispose`：

```ts
export { default } from "./App";
export function initialize() {
  // subscribe to generated GATT events
}
export function dispose() {
  // close generated GATT client
}
```

WebUI 在导入插件前创建并安装 `PluginContext`，并在插件激活期间保持其存活。
关闭插件页面不会停止插件运行时。

## 打包插件

先构建插件，然后在插件目录执行：

```bash
npm run build
npx @ble-peripheral/plugin-core package
```

该命令生成 `<插件目录名>.zip`，其中包含 `plugin.json`、`profile.json`、
`README.md`、可选的 `README.en.md`、构建后的 `web/` 资源和 `SHA256SUMS`。可选参数：

```bash
npx @ble-peripheral/plugin-core package --output custom-name.zip
npx @ble-peripheral/plugin-core package --use-repository-version
```

`--use-repository-version` 读取最近祖先目录的 `version.json`，将 ZIP 中的 manifest
版本设为其中的 `version`，并检查 `pluginCoreVersion` 是否与已安装的 `plugin-core`
包版本一致。不使用时，`plugin.json.version` 必须与 `package.json.version` 一致。

打包前会校验包版本、manifest 的 id 与 runtime 元数据、`runtime.entry` 对应的
非空构建文件、JSON 对象形式的 `profile.json`，以及必需的 `README.md` 和
`dist/plugin.js`。可选 `README.en.md` 存在时也会进入压缩包并写入 `SHA256SUMS`。

## 连接上下文

生成的单例通过以下 API 获取 WebUI 持有的连接：

```ts
import { getPluginConnection } from "@ble-peripheral/plugin-core";
```

`PluginClientConnection` 提供请求、事件订阅、控制状态订阅和当前 WebUI 主题。
它不是 WebSocket，插件不得自行创建连接。

运行时快照还暴露协商后的 MTU：

```ts
const mtu = getPluginContext().getSnapshot().mtu ?? 23;
const maxPayload = mtu - 3 - 5; // ATT payload - protocol frame header
```

Central 未连接时 `mtu` 为 `null`，并在 `mtu_changed` 时更新。

运行时快照还暴露当前 WebUI 主题：

```tsx
const theme = getPluginContext().getSnapshot().theme; // "light" | "dark"
```

`theme` 通过同一个外部存储订阅机制更新，因此插件可以将其应用到自己的
`data-theme` 属性或 CSS 变量，而无需创建新的通信通道。

## 开发

```bash
npm install
npm run check
npm test
```

`dist/` 已提交，以便 GitHub 依赖可以直接加载编译后的运行时和类型声明。修改
`src/` 后请运行 `npm test`。完整使用示例参见
[示例 Web 插件](https://github.com/wutiange/ble_peripheral_sim/tree/main/plugins/example_web_plugin)。
