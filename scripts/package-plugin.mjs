import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createZip } from "./zip.mjs";

const CORE_PACKAGE_FILE = fileURLToPath(new URL("../package.json", import.meta.url));
const SAFE_PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function packagePlugin(pluginDirectory, options = {}) {
  const directory = resolve(pluginDirectory);
  const corePackage = readJson(CORE_PACKAGE_FILE, "package.json");
  if (!isRecord(corePackage)) {
    throw new Error("package.json must contain a JSON object.");
  }
  const coreVersion = options.coreVersion ?? corePackage.version;
  requireNonEmptyString(coreVersion, "package.json.version");
  const dist = join(directory, "dist");
  if (requireReadableFile(join(dist, "plugin.js"), "dist/plugin.js").length === 0) {
    throw new Error("Missing dist/plugin.js. Run npm run build first.");
  }

  const versions = options.useRepositoryVersion ? findRepositoryVersions(directory) : null;
  if (versions && versions.pluginCoreVersion !== coreVersion) {
    throw new Error(
      `plugin-core version mismatch: version.json=${versions.pluginCoreVersion} package.json=${coreVersion}`,
    );
  }

  const packageJson = readJson(join(directory, "package.json"), "package.json");
  if (!isRecord(packageJson)) {
    throw new Error("package.json must contain a JSON object.");
  }
  requireNonEmptyString(packageJson.version, "package.json.version");
  const manifest = readJson(join(directory, "plugin.json"), "plugin.json");
  if (!isRecord(manifest)) {
    throw new Error("plugin.json must contain a JSON object.");
  }
  if (!isRecord(manifest.runtime)) {
    throw new Error("plugin.json is missing runtime metadata.");
  }
  if (versions) {
    manifest.version = versions.version;
  } else if (manifest.version !== packageJson.version) {
    throw new Error(
      `plugin version mismatch: plugin.json=${manifest.version} package.json=${packageJson.version}`,
    );
  }
  manifest.runtime = { ...manifest.runtime, pluginCoreVersion: coreVersion };
  validateManifest(manifest);
  if (requireReadableFile(
    join(dist, manifest.runtime.entry),
    `dist/${manifest.runtime.entry}`,
  ).length === 0) {
    throw new Error(`Plugin entry dist/${manifest.runtime.entry} must not be empty.`);
  }

  const profile = readJson(join(directory, "profile.json"), "profile.json");
  if (!isRecord(profile)) {
    throw new Error("profile.json must contain a JSON object.");
  }
  requireReadableFile(join(directory, "README.md"), "README.md");

  const files = {
    "plugin.json": Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8"),
    "profile.json": readFileSync(join(directory, "profile.json")),
    "README.md": readFileSync(join(directory, "README.md")),
  };
  const englishReadme = join(directory, "README.en.md");
  if (existsSync(englishReadme)) {
    files["README.en.md"] = requireReadableFile(englishReadme, "README.en.md");
  }
  for (const file of collectFiles(dist)) {
    const name = relative(dist, file).split(sep).join("/");
    files[`web/${name}`] = readFileSync(file);
  }

  const checksumLines = Object.keys(files)
    .sort()
    .map((name) => `${sha256(files[name])}  ${name}`);
  files["SHA256SUMS"] = Buffer.from(`${checksumLines.join("\n")}\n`, "utf8");

  const output = options.output ?? `${basename(directory)}.zip`;
  requireNonEmptyString(output, "output");
  const destination = resolve(directory, output);
  const archive = createZip(files);

  mkdirSync(dirname(destination), { recursive: true });
  const temporary = join(dirname(destination), `.${basename(destination)}.${process.pid}.tmp`);
  try {
    writeFileSync(temporary, archive);
    renameSync(temporary, destination);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }

  return { destination, files: Object.keys(files).sort() };
}

function readJson(path, label = path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `Unable to read ${label}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function findRepositoryVersions(startDirectory) {
  let current = resolve(startDirectory);
  while (true) {
    const candidate = join(current, "version.json");
    if (existsSync(candidate)) {
      const versions = readJson(candidate, "version.json");
      if (!isRecord(versions)) throw new Error("version.json must contain a JSON object.");
      requireNonEmptyString(versions.version, "version.json.version");
      requireNonEmptyString(versions.pluginCoreVersion, "version.json.pluginCoreVersion");
      return versions;
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Missing version.json above ${startDirectory}`);
    }
    current = parent;
  }
}

function validateManifest(manifest) {
  if (!isRecord(manifest)) throw new Error("plugin.json must contain a JSON object.");
  requireNonEmptyString(manifest.id, "plugin.json.id");
  if (!SAFE_PLUGIN_ID.test(manifest.id)) {
    throw new Error("plugin.json.id contains unsafe characters.");
  }
  requireNonEmptyString(manifest.version, "plugin.json.version");
  if (manifest.schemaVersion !== undefined &&
      (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion <= 0)) {
    throw new Error("plugin.json.schemaVersion must be a positive integer.");
  }
  if (manifest.configFields !== undefined && !Array.isArray(manifest.configFields)) {
    throw new Error("plugin.json.configFields must be an array.");
  }
  if (!isRecord(manifest.runtime)) {
    throw new Error("plugin.json is missing runtime metadata.");
  }
  const format = requireNonEmptyString(manifest.runtime.format, "plugin.json.runtime.format");
  if (format.toLowerCase() !== "web") {
    throw new Error(`plugin.json.runtime.format must be "web", got ${format}.`);
  }
  if (!Number.isInteger(manifest.runtime.apiVersion) || manifest.runtime.apiVersion <= 0) {
    throw new Error("plugin.json.runtime.apiVersion must be a positive integer.");
  }
  const entry = requireNonEmptyString(manifest.runtime.entry, "plugin.json.runtime.entry");
  if (!isSafeRelativePath(entry)) {
    throw new Error("plugin.json.runtime.entry must be a safe relative path.");
  }
  requireNonEmptyString(
    manifest.runtime.pluginCoreVersion,
    "plugin.json.runtime.pluginCoreVersion",
  );
}

function requireNonEmptyString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

function requireReadableFile(path, label) {
  if (!existsSync(path)) throw new Error(`Missing ${label}.`);
  return readFileSync(path);
}

function isSafeRelativePath(value) {
  return !value.includes("\\") &&
    !value.startsWith("/") &&
    value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(path));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }
  return files;
}

function sha256(contents) {
  return createHash("sha256").update(contents).digest("hex");
}
