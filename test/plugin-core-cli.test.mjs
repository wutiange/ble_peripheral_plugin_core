import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const CLI_PATH = new URL("../scripts/plugin-core.mjs", import.meta.url).pathname;
const LEGACY_PATH = new URL("../scripts/generate-gatt-api.mjs", import.meta.url).pathname;
const PROFILE = {
  services: [
    {
      uuid: "0000ffe0-0000-1000-8000-00805f9b34fb",
      characteristics: [
        {
          key: "state",
          uuid: "0000ffe2-0000-1000-8000-00805f9b34fb",
          properties: 0x30,
          permissions: 0x01,
        },
      ],
    },
  ],
};

test("plugin-core generate-gatt writes the typed GATT API", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-gatt-"));
  try {
    writeFileSync(join(root, "profile.json"), JSON.stringify(PROFILE));
    execFileSync(
      process.execPath,
      [CLI_PATH, "generate-gatt", "profile.json", "src/generated/gatt.ts"],
      { cwd: root, encoding: "utf8" },
    );
    const generated = readFileSync(join(root, "src/generated/gatt.ts"), "utf8");
    assert.match(generated, /^\/\* eslint-disable \*\/\n\/\/ Generated from profile\.json\./);
    assert.match(generated, /export const gatt = new GeneratedGatt\(\);/);
    assert.match(generated, /readonly state = /);
    assert.match(generated, /Run plugin-core generate-gatt/);
    assert.doesNotMatch(generated, /[ \t]+$/m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("legacy generate-ble-gatt bin remains compatible", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-legacy-gatt-"));
  try {
    writeFileSync(join(root, "profile.json"), JSON.stringify(PROFILE));
    execFileSync(
      process.execPath,
      [LEGACY_PATH, "profile.json", "gatt.ts"],
      { cwd: root, encoding: "utf8" },
    );
    assert.match(readFileSync(join(root, "gatt.ts"), "utf8"), /export const gatt/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("unified CLI help documents all commands and the compatibility alias", () => {
  const help = execFileSync(process.execPath, [CLI_PATH, "--help"], { encoding: "utf8" });
  assert.match(help, /plugin-core generate-gatt <profile\.json> <output\.ts>/);
  assert.match(help, /plugin-core generate-ble-gatt <profile\.json> <output\.ts>/);
  assert.match(help, /Compatibility alias for generate-gatt/);
  assert.match(help, /plugin-core package \[directory\] \[options\]/);
});
