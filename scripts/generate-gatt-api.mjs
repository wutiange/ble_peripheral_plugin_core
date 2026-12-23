#!/usr/bin/env node
import { runGenerateGattCommand } from "./gatt-cli.mjs";

process.exitCode = runGenerateGattCommand(process.argv.slice(2), "generate-ble-gatt");
