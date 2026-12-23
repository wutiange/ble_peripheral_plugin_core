import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";

import { packagePlugin } from "../scripts/package-plugin.mjs";

const CORE_VERSION = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
const CLI_PATH = new URL("../scripts/plugin-core.mjs", import.meta.url).pathname;

test("packages deterministic plugin ZIPs with checksums and repository version", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-package-"));
  try {
    const directory = createPlugin(root);
    writeFileSync(
      join(root, "version.json"),
      JSON.stringify({ version: "0.9.0", pluginCoreVersion: CORE_VERSION }),
    );

    const first = packagePlugin(directory, {
      output: "example_plugin.zip",
      useRepositoryVersion: true,
    });
    const firstBytes = readFileSync(first.destination);
    packagePlugin(directory, {
      output: "example_plugin.zip",
      useRepositoryVersion: true,
    });
    assert.deepEqual(readFileSync(first.destination), firstBytes);

    const entries = unzipSync(firstBytes);
    assert.deepEqual(Object.keys(entries).sort(), [
      "README.md",
      "SHA256SUMS",
      "plugin.json",
      "profile.json",
      "web/plugin.css",
      "web/plugin.js",
    ]);

    const manifest = JSON.parse(strFromU8(entries["plugin.json"]));
    assert.equal(manifest.version, "0.9.0");
    assert.equal(manifest.runtime.pluginCoreVersion, CORE_VERSION);

    const checksumLines = strFromU8(entries["SHA256SUMS"]).trim().split("\n");
    for (const line of checksumLines) {
      const [expected, name] = line.split(/\s+/);
      assert.equal(sha256(entries[name]), expected);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects plugin and package version mismatches", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-package-"));
  try {
    const directory = createPlugin(root, { pluginVersion: "0.1.0", packageVersion: "0.2.0" });
    assert.throws(
      () => packagePlugin(directory),
      /plugin version mismatch: plugin\.json=0\.1\.0 package\.json=0\.2\.0/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("packages optional English README and includes it in checksums", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-package-"));
  try {
    const directory = createPlugin(root, { englishReadme: "# Example (English)\n" });
    const result = packagePlugin(directory);
    const entries = unzipSync(readFileSync(result.destination));

    assert.deepEqual(Object.keys(entries).sort(), [
      "README.en.md",
      "README.md",
      "SHA256SUMS",
      "plugin.json",
      "profile.json",
      "web/plugin.css",
      "web/plugin.js",
    ]);
    assert.equal(strFromU8(entries["README.en.md"]), "# Example (English)\n");
    assert.match(strFromU8(entries["SHA256SUMS"]), /  README\.en\.md\n/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects malformed metadata and missing required package files", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-package-validation-"));
  try {
    const malformedManifest = createPlugin(join(root, "malformed-manifest"));
    writeFileSync(join(malformedManifest, "plugin.json"), "{");
    assert.throws(() => packagePlugin(malformedManifest), /Unable to read plugin\.json/);

    const nonObjectManifest = createPlugin(join(root, "non-object-manifest"));
    writeFileSync(join(nonObjectManifest, "plugin.json"), "null\n");
    assert.throws(
      () => packagePlugin(nonObjectManifest),
      /plugin\.json must contain a JSON object/,
    );

    const malformedProfile = createPlugin(join(root, "malformed-profile"));
    writeFileSync(join(malformedProfile, "profile.json"), "[]\n");
    assert.throws(
      () => packagePlugin(malformedProfile),
      /profile\.json must contain a JSON object/,
    );

    const missingReadme = createPlugin(join(root, "missing-readme"));
    unlinkSync(join(missingReadme, "README.md"));
    assert.throws(() => packagePlugin(missingReadme), /Missing README\.md/);

    const missingEntry = createPlugin(join(root, "missing-entry"));
    const manifestPath = join(missingEntry, "plugin.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.runtime.entry = "missing.js";
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(() => packagePlugin(missingEntry), /Missing dist\/missing\.js/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("plugin-core package CLI builds from the current directory", () => {
  const root = mkdtempSync(join(tmpdir(), "plugin-core-package-cli-"));
  try {
    const directory = createPlugin(root);
    const output = execFileSync(process.execPath, [CLI_PATH, "package", "--output", "cli.zip"], {
      cwd: directory,
      encoding: "utf8",
    });
    assert.match(output, /Built /);
    assert.equal(existsSync(join(directory, "cli.zip")), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function createPlugin(root, options = {}) {
  const pluginVersion = options.pluginVersion ?? "0.2.0";
  const packageVersion = options.packageVersion ?? pluginVersion;
  const directory = join(root, "example_plugin");
  mkdirSync(join(directory, "dist"), { recursive: true });
  writeFileSync(join(directory, "package.json"), JSON.stringify({ version: packageVersion }));
  writeFileSync(
    join(directory, "plugin.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "com.example.plugin",
      name: "Example",
      version: pluginVersion,
      runtime: {
        format: "web",
        apiVersion: 1,
        pluginCoreVersion: "0.0.0",
        entry: "plugin.js",
      },
    }),
  );
  writeFileSync(join(directory, "profile.json"), "{}\n");
  writeFileSync(join(directory, "README.md"), "# Example\n");
  if (options.englishReadme !== undefined) {
    writeFileSync(join(directory, "README.en.md"), options.englishReadme);
  }
  writeFileSync(join(directory, "dist", "plugin.js"), "console.log('example');\n");
  writeFileSync(join(directory, "dist", "plugin.css"), "body {}\n");
  return directory;
}

function sha256(contents) {
  return createHash("sha256").update(contents).digest("hex");
}
