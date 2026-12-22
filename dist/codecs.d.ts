export type CharacteristicCodecName = "bytes" | "bool" | "utf8" | "json" | "uint8" | "int8" | "uint16le" | "uint16be" | "int16le" | "int16be" | "uint32le" | "uint32be" | "int32le" | "int32be" | "float32le" | "float32be" | "float64le" | "float64be";
export declare const CHARACTERISTIC_CODEC_NAMES: readonly ["bytes", "bool", "utf8", "json", "uint8", "int8", "uint16le", "uint16be", "int16le", "int16be", "uint32le", "uint32be", "int32le", "int32be", "float32le", "float32be", "float64le", "float64be"];
/** Encodes a plugin value into the byte representation of a GATT characteristic. */
export declare function encodeCharacteristicValue(codec: CharacteristicCodecName, value: unknown): Uint8Array;
/** Decodes characteristic bytes into a JavaScript value for plugin handlers. */
export declare function decodeCharacteristicValue(codec: CharacteristicCodecName, bytes: Uint8Array): unknown;
//# sourceMappingURL=codecs.d.ts.map