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
import { strToU8, zipSync } from "fflate";

const CORE_PACKAGE_FILE = fileURLToPath(new URL("../package.json", import.meta.url));
const ZIP_EPOCH = new Date(1980, 0, 1, 0, 0, 0);

export function packagePlugin(pluginDirectory, options = {}) {
  const directory = resolve(pluginDirectory);
  const coreVersion = options.coreVersion ?? readJson(CORE_PACKAGE_FILE).version;
  const dist = join(directory, "dist");
  if (!existsSync(join(dist, "plugin.js"))) {
    throw new Error("Missing dist/plugin.js. Run npm run build first.");
  }

  const versions = options.useRepositoryVersion ? findRepositoryVersions(directory) : null;
  if (versions && versions.pluginCoreVersion !== coreVersion) {
    throw new Error(
      `plugin-core version mismatch: version.json=${versions.pluginCoreVersion} package.json=${coreVersion}`,
    );
  }

  const packageJson = readJson(join(directory, "package.json"));
  const manifest = readJson(join(directory, "plugin.json"));
  if (!manifest.runtime || typeof manifest.runtime !== "object") {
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

  const files = {
    "plugin.json": strToU8(`${JSON.stringify(manifest, null, 2)}\n`),
    "profile.json": readFileSync(join(directory, "profile.json")),
    "README.md": readFileSync(join(directory, "README.md")),
  };
  for (const file of collectFiles(dist)) {
    const name = relative(dist, file).split(sep).join("/");
    files[`web/${name}`] = readFileSync(file);
  }

  const checksumLines = Object.keys(files)
    .sort()
    .map((name) => `${sha256(files[name])}  ${name}`);
  files["SHA256SUMS"] = strToU8(`${checksumLines.join("\n")}\n`);

  const output = options.output ?? `${basename(directory)}.zip`;
  const destination = resolve(directory, output);
  const archiveEntries = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((name) => [name, [files[name], { level: 9, mtime: ZIP_EPOCH }]]),
  );
  const archive = zipSync(archiveEntries, { level: 9, mtime: ZIP_EPOCH });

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

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function findRepositoryVersions(startDirectory) {
  let current = resolve(startDirectory);
  while (true) {
    const candidate = join(current, "version.json");
    if (existsSync(candidate)) return readJson(candidate);
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Missing version.json above ${startDirectory}`);
    }
    current = parent;
  }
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
