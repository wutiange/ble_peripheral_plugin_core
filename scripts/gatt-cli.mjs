import { generateGattApi } from "./gatt-generator.mjs";

export function runGenerateGattCommand(args, commandLabel = "plugin-core generate-gatt") {
  if (args.length !== 2) {
    console.error(`Usage: ${commandLabel} <profile.json> <output.ts>`);
    return 2;
  }
  try {
    generateGattApi(args[0], args[1]);
    return 0;
  } catch (error) {
    console.error(`${commandLabel}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
