#!/usr/bin/env node
import { packagePlugin } from "./package-plugin.mjs";

const HELP = `Usage: plugin-core package [directory] [options]

Build a distributable web-plugin ZIP from a plugin directory. The directory
defaults to the current working directory.

Options:
  --use-repository-version  Use the nearest version.json plugin version
  --output <file>           Output ZIP path, relative to the plugin directory
  -h, --help                Show this help
`;

const [command, ...args] = process.argv.slice(2);
if (command === undefined || command === "-h" || command === "--help") {
  process.stdout.write(HELP);
  process.exit(0);
}
if (command !== "package") {
  fail(`Unsupported command: ${command}\n\n${HELP}`);
}

let pluginDirectory;
let useRepositoryVersion = false;
let output;
for (let index = 0; index < args.length; index += 1) {
  const argument = args[index];
  if (argument === "-h" || argument === "--help") {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (argument === "--use-repository-version") {
    useRepositoryVersion = true;
    continue;
  }
  if (argument === "--output") {
    output = args[index + 1];
    if (output === undefined) fail("--output requires a file path");
    index += 1;
    continue;
  }
  if (argument.startsWith("--output=")) {
    output = argument.slice("--output=".length);
    if (output.length === 0) fail("--output requires a file path");
    continue;
  }
  if (argument.startsWith("-")) fail(`Unknown option: ${argument}`);
  if (pluginDirectory !== undefined) fail(`Unexpected argument: ${argument}`);
  pluginDirectory = argument;
}

try {
  const result = packagePlugin(pluginDirectory ?? process.cwd(), {
    output,
    useRepositoryVersion,
  });
  console.log(`Built ${result.destination}`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

function fail(message) {
  console.error(`plugin-core: ${message}`);
  process.exit(1);
}
