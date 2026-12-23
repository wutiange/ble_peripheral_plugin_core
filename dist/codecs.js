import { PluginCoreError } from "./errors.js";
export const CHARACTERISTIC_CODEC_NAMES = [
    "bytes",
    "bool",
    "utf8",
    "json",
    "uint8",
    "int8",
    "uint16le",
    "uint16be",
    "int16le",
    "int16be",
    "uint32le",
    "uint32be",
    "int32le",
    "int32be",
    "float32le",
    "float32be",
    "float64le",
    "float64be",
];
const integerRanges = {
    uint8: [0, 0xFF],
    int8: [-0x80, 0x7F],
    uint16le: [0, 0xFFFF],
    uint16be: [0, 0xFFFF],
    int16le: [-0x8000, 0x7FFF],
    int16be: [-0x8000, 0x7FFF],
    uint32le: [0, 0xFFFF_FFFF],
    uint32be: [0, 0xFFFF_FFFF],
    int32le: [-0x8000_0000, 0x7FFF_FFFF],
    int32be: [-0x8000_0000, 0x7FFF_FFFF],
};
/** Encodes a plugin value into the byte representation of a GATT characteristic. */
export function encodeCharacteristicValue(codec, value) {
    switch (codec) {
        case "bytes":
            return requireBytes(value).slice();
        case "bool": {
            if (typeof value !== "boolean") {
                throw invalidCodecValue(codec, "a boolean");
            }
            return Uint8Array.of(value ? 1 : 0);
        }
        case "utf8": {
            if (typeof value !== "string") {
                throw invalidCodecValue(codec, "a string");
            }
            return new TextEncoder().encode(value);
        }
        case "json": {
            if (value === undefined) {
                throw invalidCodecValue(codec, "a JSON-serializable value");
            }
            let encoded;
            try {
                encoded = JSON.stringify(value);
            }
            catch (error) {
                throw new PluginCoreError("INVALID_CODEC", "Value is not valid JSON", { cause: error });
            }
            if (encoded === undefined) {
                throw invalidCodecValue(codec, "a JSON-serializable value");
            }
            return new TextEncoder().encode(encoded);
        }
        case "uint8":
        case "int8":
        case "uint16le":
        case "uint16be":
        case "int16le":
        case "int16be":
        case "uint32le":
        case "uint32be":
        case "int32le":
        case "int32be":
            return encodeInteger(codec, requireInteger(codec, value));
        case "float32le":
        case "float32be":
        case "float64le":
        case "float64be":
            return encodeFloat(codec, requireNumber(codec, value));
        default:
            throw new PluginCoreError("INVALID_CODEC", `Unsupported codec: ${String(codec)}`);
    }
}
/** Decodes characteristic bytes into a JavaScript value for plugin handlers. */
export function decodeCharacteristicValue(codec, bytes) {
    const source = requireBytes(bytes);
    switch (codec) {
        case "bytes":
            return source.slice();
        case "bool":
            requireExactLength(codec, source, 1);
            if (source[0] !== 0 && source[0] !== 1) {
                throw invalidCodecValue(codec, "0 or 1");
            }
            return source[0] === 1;
        case "utf8":
        case "json": {
            let text;
            try {
                text = new TextDecoder("utf-8", { fatal: true }).decode(source);
            }
            catch (error) {
                throw new PluginCoreError("INVALID_CODEC", "Characteristic value is not valid UTF-8", {
                    cause: error,
                });
            }
            if (codec === "utf8")
                return text;
            try {
                return JSON.parse(text);
            }
            catch (error) {
                throw new PluginCoreError("INVALID_CODEC", "Characteristic value is not valid JSON", {
                    cause: error,
                });
            }
        }
        case "uint8":
            requireExactLength(codec, source, 1);
            return source[0];
        case "int8":
            requireExactLength(codec, source, 1);
            return new DataView(source.buffer, source.byteOffset, source.byteLength).getInt8(0);
        case "uint16le":
            return decodeDataView(source, codec, 2).getUint16(0, true);
        case "uint16be":
            return decodeDataView(source, codec, 2).getUint16(0, false);
        case "int16le":
            return decodeDataView(source, codec, 2).getInt16(0, true);
        case "int16be":
            return decodeDataView(source, codec, 2).getInt16(0, false);
        case "uint32le":
            return decodeDataView(source, codec, 4).getUint32(0, true);
        case "uint32be":
            return decodeDataView(source, codec, 4).getUint32(0, false);
        case "int32le":
            return decodeDataView(source, codec, 4).getInt32(0, true);
        case "int32be":
            return decodeDataView(source, codec, 4).getInt32(0, false);
        case "float32le":
            return decodeDataView(source, codec, 4).getFloat32(0, true);
        case "float32be":
            return decodeDataView(source, codec, 4).getFloat32(0, false);
        case "float64le":
            return decodeDataView(source, codec, 8).getFloat64(0, true);
        case "float64be":
            return decodeDataView(source, codec, 8).getFloat64(0, false);
        default:
            throw new PluginCoreError("INVALID_CODEC", `Unsupported codec: ${String(codec)}`);
    }
}
function encodeInteger(codec, value) {
    const bytes = new Uint8Array(codec === "uint8" || codec === "int8" ? 1 : codec.includes("16") ? 2 : 4);
    const view = new DataView(bytes.buffer);
    switch (codec) {
        case "uint8":
            view.setUint8(0, value);
            break;
        case "int8":
            view.setInt8(0, value);
            break;
        case "uint16le":
            view.setUint16(0, value, true);
            break;
        case "uint16be":
            view.setUint16(0, value, false);
            break;
        case "int16le":
            view.setInt16(0, value, true);
            break;
        case "int16be":
            view.setInt16(0, value, false);
            break;
        case "uint32le":
            view.setUint32(0, value, true);
            break;
        case "uint32be":
            view.setUint32(0, value, false);
            break;
        case "int32le":
            view.setInt32(0, value, true);
            break;
        case "int32be":
            view.setInt32(0, value, false);
            break;
        default:
            throw new PluginCoreError("INVALID_CODEC", `Unsupported integer codec: ${codec}`);
    }
    return bytes;
}
function encodeFloat(codec, value) {
    const isFloat32 = codec.startsWith("float32");
    const littleEndian = codec.endsWith("le");
    const bytes = new Uint8Array(isFloat32 ? 4 : 8);
    const view = new DataView(bytes.buffer);
    if (isFloat32) {
        view.setFloat32(0, value, littleEndian);
    }
    else {
        view.setFloat64(0, value, littleEndian);
    }
    return bytes;
}
function decodeDataView(bytes, codec, length) {
    requireExactLength(codec, bytes, length);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
function requireBytes(value) {
    if (!(value instanceof Uint8Array)) {
        throw new PluginCoreError("INVALID_CODEC", "Characteristic value must be a Uint8Array");
    }
    return value;
}
function requireNumber(codec, value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw invalidCodecValue(codec, "a finite number");
    }
    return value;
}
function requireInteger(codec, value) {
    const number = requireNumber(codec, value);
    if (!Number.isInteger(number)) {
        throw invalidCodecValue(codec, "an integer");
    }
    const range = integerRanges[codec];
    if (range !== undefined && (number < range[0] || number > range[1])) {
        throw invalidCodecValue(codec, `an integer in [${range[0]}, ${range[1]}]`);
    }
    return number;
}
function requireExactLength(codec, bytes, expected) {
    if (bytes.byteLength !== expected) {
        throw new PluginCoreError("INVALID_CODEC", `${codec} requires exactly ${expected} byte(s), got ${bytes.byteLength}`);
    }
}
function invalidCodecValue(codec, expected) {
    return new PluginCoreError("INVALID_CODEC", `${codec} expects ${expected}`);
}
//# sourceMappingURL=codecs.js.map