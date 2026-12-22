export type PluginCoreErrorCode =
  | "INVALID_CONTRACT"
  | "DUPLICATE_MEMBER"
  | "UNKNOWN_PROPERTY"
  | "UNKNOWN_METHOD"
  | "ACCESS_DENIED"
  | "UNSUPPORTED_OPERATION"
  | "INVALID_ARGUMENT"
  | "INVALID_RESULT"
  | "INVALID_CODEC"
  | "SYNC_FAILED"
  | "RUNTIME_ERROR"
  | "NOT_READY";

export interface PluginCoreErrorOptions {
  cause?: unknown;
  details?: unknown;
}

/** A structured error safe to cross the plugin/host boundary. */
export class PluginCoreError extends Error {
  readonly code: PluginCoreErrorCode;
  readonly details: unknown;

  constructor(
    code: PluginCoreErrorCode,
    message: string,
    options: PluginCoreErrorOptions = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "PluginCoreError";
    this.code = code;
    this.details = options.details;
  }
}
