import assert from "node:assert/strict";
import test from "node:test";

import {
  PluginCoreError,
  createGattClient,
  createPluginContext,
  IDLE_ADVERTISING_POLICY,
  getPluginConnection,
  installPluginContext,
  advertising,
  peripheral,
  decodeCharacteristicValue,
  encodeCharacteristicValue,
} from "../dist/index.js";

test("codecs encode and decode characteristic values", () => {
  assert.deepEqual([...encodeCharacteristicValue("uint16le", 0x1234)], [0x34, 0x12]);
  assert.equal(decodeCharacteristicValue("uint16le", Uint8Array.of(0x34, 0x12)), 0x1234);
  assert.equal(decodeCharacteristicValue("utf8", encodeCharacteristicValue("utf8", "hello")), "hello");
  assert.deepEqual(
    decodeCharacteristicValue(
      "json",
      encodeCharacteristicValue("json", { mode: "work", level: 2 }),
    ),
    { mode: "work", level: 2 },
  );
});

test("fixed-size codecs require exact byte lengths", () => {
  const samples = {
    bool: true,
    uint8: 1,
    int8: -1,
    uint16le: 1,
    uint16be: 1,
    int16le: -1,
    int16be: -1,
    uint32le: 1,
    uint32be: 1,
    int32le: -1,
    int32be: -1,
    float32le: 1.5,
    float32be: 1.5,
    float64le: 1.5,
    float64be: 1.5,
  };

  for (const [codec, sample] of Object.entries(samples)) {
    const bytes = encodeCharacteristicValue(codec, sample);
    decodeCharacteristicValue(codec, bytes);
    assert.throws(
      () => decodeCharacteristicValue(codec, Uint8Array.of(...bytes, 0)),
      (error) => error instanceof PluginCoreError && error.code === "INVALID_CODEC",
      `${codec} should reject trailing bytes`,
    );
    assert.throws(
      () => decodeCharacteristicValue(codec, bytes.subarray(1)),
      (error) => error instanceof PluginCoreError && error.code === "INVALID_CODEC",
      `${codec} should reject short input`,
    );
  }
});

test("text codecs reject invalid UTF-8 and JSON encoding failures", () => {
  const invalidUtf8 = Uint8Array.of(0xc3, 0x28);
  for (const codec of ["utf8", "json"]) {
    assert.throws(
      () => decodeCharacteristicValue(codec, invalidUtf8),
      (error) => error instanceof PluginCoreError && error.code === "INVALID_CODEC",
    );
  }

  const circular = {};
  circular.self = circular;
  assert.throws(
    () => encodeCharacteristicValue("json", circular),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_CODEC",
  );
});

test("generated GATT handles expose only profile capabilities at runtime", async () => {
  const profile = {
    command: {
      key: "command",
      uuid: "0000ffe1-0000-1000-8000-00805f9b34fb",
      serviceUuid: "0000ffe0-0000-1000-8000-00805f9b34fb",
      properties: 12,
      permissions: 16,
      capabilities: {
        read: false,
        write: true,
        writeWithoutResponse: true,
        notify: false,
        indicate: false,
      },
    },
    state: {
      key: "state",
      uuid: "0000ffe2-0000-1000-8000-00805f9b34fb",
      serviceUuid: "0000ffe0-0000-1000-8000-00805f9b34fb",
      properties: 48,
      permissions: 1,
      capabilities: {
        read: false,
        write: false,
        writeWithoutResponse: false,
        notify: true,
        indicate: true,
      },
    },
  };
  const requests = [];
  const listeners = new Set();
  const gatt = createGattClient(profile, {
    async request(type, fields) {
      requests.push({ type, fields });
      return {};
    },
    subscribeEvents(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });

  await gatt.state.notify(Uint8Array.of(1, 2));
  assert.equal(requests[0].type, "notify");
  assert.equal(requests[0].fields.characteristicUuid, profile.state.uuid);
  assert.deepEqual(requests[0].fields.packetsHex, ["0102"]);

  await gatt.state.notifyPackets([Uint8Array.of(3), Uint8Array.of(4, 5)]);
  assert.deepEqual(requests[1].fields.packetsHex, ["03", "0405"]);
  assert.equal(requests[1].fields.confirm, false);

  await gatt.state.indicatePackets([Uint8Array.of(6), Uint8Array.of(7, 8)]);
  assert.deepEqual(requests[2].fields.packetsHex, ["06", "0708"]);
  assert.equal(requests[2].fields.confirm, true);

  await assert.rejects(
    () => gatt.state.notifyPackets([]),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_ARGUMENT",
  );
  await assert.rejects(
    () => gatt.state.indicatePackets([new Uint8Array()]),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_ARGUMENT",
  );

  await assert.rejects(
    () => gatt.state.setValue(Uint8Array.of(1)),
    (error) => error instanceof PluginCoreError && error.code === "UNSUPPORTED_OPERATION",
  );

  const writes = [];
  gatt.command.onWrite((event) => writes.push(event.value));
  listeners.forEach((listener) => listener({
    type: "event",
    event: "write",
    characteristicUuid: profile.command.uuid,
    valueHex: "0a",
  }));
  assert.deepEqual(writes, [Uint8Array.of(10)]);
  gatt.close();
});

test("rejects inconsistent GATT profile contracts", () => {
  const transport = createNoopTransport();

  assert.throws(
    () => createGattClient({
      state: createCharacteristic({
        capabilities: {
          read: true,
          write: false,
          writeWithoutResponse: false,
          notify: true,
          indicate: false,
        },
      }),
    }, transport),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_CONTRACT",
  );

  assert.throws(
    () => createGattClient({
      first: createCharacteristic({ key: "duplicate" }),
      second: createCharacteristic({ key: "duplicate" }),
    }, transport),
    (error) =>
      error instanceof PluginCoreError &&
      error.code === "INVALID_CONTRACT" &&
      /Duplicate GATT characteristic key/.test(error.message),
  );

  assert.throws(
    () => createGattClient({
      first: createCharacteristic({ key: "first" }),
      second: createCharacteristic({ key: "second" }),
    }, transport),
    (error) =>
      error instanceof PluginCoreError &&
      error.code === "INVALID_CONTRACT" &&
      /Duplicate characteristic UUID/.test(error.message),
  );
});

test("plugin context exposes the installed shared connection", () => {
  const controlListeners = new Set();
  const eventListeners = new Set();
  const themeListeners = new Set();
  const connection = {
    async request() {
      return { state: { connectedAddress: null } };
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    getControlState() {
      return "connected";
    },
    subscribeControlState(listener) {
      controlListeners.add(listener);
      return () => controlListeners.delete(listener);
    },
    getTheme() {
      return "dark";
    },
    subscribeTheme(listener) {
      themeListeners.add(listener);
      return () => themeListeners.delete(listener);
    },
  };

  const context = createPluginContext(connection);
  const uninstall = installPluginContext(context);
  assert.equal(getPluginConnection(), connection);
  assert.equal(context.getSnapshot().theme, "dark");
  controlListeners.forEach((listener) => listener("disconnected"));
  assert.equal(context.getSnapshot().controlState, "disconnected");
  themeListeners.forEach((listener) => listener("light"));
  assert.equal(context.getSnapshot().theme, "light");
  uninstall();
  assert.throws(() => getPluginConnection(), (error) =>
    error instanceof PluginCoreError && error.code === "NOT_READY",
  );
  context.close();
});

test("plugin context exposes the negotiated MTU and clears it on disconnect", async () => {
  const eventListeners = new Set();
  const controlListeners = new Set();
  const themeListeners = new Set();
  const connection = {
    async request(type) {
      return type === "get_state"
        ? { state: { connectedAddress: "AA:BB:CC:DD:EE:FF", mtu: 247, advertising: true } }
        : {};
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    getControlState() {
      return "connected";
    },
    subscribeControlState(listener) {
      controlListeners.add(listener);
      return () => controlListeners.delete(listener);
    },
    getTheme() {
      return "dark";
    },
    subscribeTheme(listener) {
      themeListeners.add(listener);
      return () => themeListeners.delete(listener);
    },
  };

  const context = createPluginContext(connection);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(context.getSnapshot().mtu, 247);
  assert.equal(context.getSnapshot().advertising, true);

  eventListeners.forEach((listener) =>
    listener({ type: "event", event: "mtu_changed", mtu: 517 }),
  );
  assert.equal(context.getSnapshot().mtu, 517);

  eventListeners.forEach((listener) =>
    listener({ type: "event", event: "state_changed", state: { advertising: false } }),
  );
  assert.equal(context.getSnapshot().advertising, false);

  eventListeners.forEach((listener) =>
    listener({ type: "event", event: "disconnected" }),
  );
  assert.equal(context.getSnapshot().mtu, null);
  context.close();
});

test("the advertising controller uses the installed shared connection", async () => {
  const requests = [];
  const connection = {
    async request(type, fields) {
      requests.push({ type, fields });
      return {};
    },
    subscribeEvents() {
      return () => {};
    },
    getControlState() {
      return "connected";
    },
    subscribeControlState() {
      return () => {};
    },
    getTheme() {
      return "dark";
    },
    subscribeTheme() {
      return () => {};
    },
  };
  const context = createPluginContext(connection);
  const uninstall = installPluginContext(context);

  await advertising.start();
  await advertising.apply(IDLE_ADVERTISING_POLICY);
  await advertising.stop();

  const advertisingRequests = requests.filter((request) =>
    ["start_advertising", "apply_advertising_policy", "stop_advertising"].includes(request.type),
  );
  assert.deepEqual(advertisingRequests.map((request) => request.type), [
    "start_advertising",
    "apply_advertising_policy",
    "stop_advertising",
  ]);
  assert.deepEqual(advertisingRequests[1].fields.policy, {
    preset: "idle",
    restartDelayMs: 500,
  });

  await assert.rejects(
    () => advertising.apply({ preset: "invalid" }),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_ARGUMENT",
  );
  await assert.rejects(
    () => advertising.apply({ preset: "idle", restartDelayMs: -1 }),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_ARGUMENT",
  );
  await assert.rejects(
    () => advertising.apply({ preset: "idle", mode: "balanced" }),
    (error) => error instanceof PluginCoreError && error.code === "INVALID_ARGUMENT",
  );
  uninstall();
  context.close();
});

test("the peripheral controller reads and reconfigures the active profile", async () => {
  const requests = [];
  const profile = {
    deviceName: "Example_3003",
    advertisement: { manufacturerDataHex: "000035343330303301" },
  };
  const connection = {
    async request(type, fields) {
      requests.push({ type, fields });
      return type === "get_active_profile"
        ? { profile }
        : { profile: fields.profile };
    },
    subscribeEvents() {
      return () => {};
    },
    getControlState() {
      return "connected";
    },
    subscribeControlState() {
      return () => {};
    },
    getTheme() {
      return "dark";
    },
    subscribeTheme() {
      return () => {};
    },
  };
  const context = createPluginContext(connection);
  const uninstall = installPluginContext(context);

  assert.deepEqual(await peripheral.getProfile(), profile);
  const nextProfile = { ...profile, deviceName: "Example_9999" };
  assert.deepEqual(await peripheral.reconfigure(nextProfile), nextProfile);
  assert.deepEqual(requests.filter(({ type }) => type !== "get_state"), [
    { type: "get_active_profile", fields: undefined },
    { type: "reconfigure_peripheral", fields: { profile: nextProfile } },
  ]);

  uninstall();
  context.close();
});

function createNoopTransport() {
  return {
    async request() {
      return {};
    },
    subscribeEvents() {
      return () => {};
    },
  };
}

function createCharacteristic(overrides = {}) {
  return {
    key: "state",
    uuid: "0000ffe2-0000-1000-8000-00805f9b34fb",
    serviceUuid: "0000ffe0-0000-1000-8000-00805f9b34fb",
    properties: 0x10,
    permissions: 0x01,
    capabilities: {
      read: false,
      write: false,
      writeWithoutResponse: false,
      notify: true,
      indicate: false,
    },
    ...overrides,
  };
}
