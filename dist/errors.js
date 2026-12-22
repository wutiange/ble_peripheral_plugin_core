/** A structured error safe to cross the plugin/host boundary. */
export class PluginCoreError extends Error {
    code;
    details;
    constructor(code, message, options = {}) {
        super(message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = "PluginCoreError";
        this.code = code;
        this.details = options.details;
    }
}
//# sourceMappingURL=errors.js.map