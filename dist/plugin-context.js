import { PluginCoreError } from "./errors.js";
/**
 * Lightweight connection/status context installed by the WebUI for one active
 * plugin. Generated GATT singletons obtain the shared connection from here.
 */
export class PluginContext {
    connection;
    #listeners = new Set();
    #unsubscribeEvents;
    #unsubscribeControlState;
    #unsubscribeTheme;
    #snapshot;
    #closed = false;
    constructor(connection) {
        this.connection = connection;
        this.#snapshot = {
            controlState: connection.getControlState(),
            bleConnected: null,
            advertising: null,
            mtu: null,
            theme: connection.getTheme(),
            errors: [],
        };
        this.#unsubscribeEvents = connection.subscribeEvents((event) => {
            if (event.type !== "event")
                return;
            if (event.event === "connected")
                this.#update({ bleConnected: true });
            if (event.event === "disconnected") {
                this.#update({ bleConnected: false, mtu: null });
            }
            if (event.event === "mtu_changed" && typeof event.mtu === "number") {
                this.#update({ mtu: event.mtu });
            }
            if (event.event === "state_changed" && isRecord(event.state)) {
                this.#update({
                    advertising: typeof event.state.advertising === "boolean"
                        ? event.state.advertising
                        : null,
                });
            }
        });
        this.#unsubscribeControlState = connection.subscribeControlState((state) => {
            this.#update({
                controlState: state,
                bleConnected: state === "connected" ? this.#snapshot.bleConnected : null,
                mtu: state === "connected" ? this.#snapshot.mtu : null,
            });
            if (state === "connected")
                void this.refreshBleState();
        });
        this.#unsubscribeTheme = connection.subscribeTheme((theme) => {
            this.#update({ theme });
        });
        if (this.#snapshot.controlState === "connected")
            void this.refreshBleState();
    }
    getSnapshot = () => this.#snapshot;
    subscribe = (listener) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    };
    async refreshBleState() {
        if (this.connection.getControlState() !== "connected")
            return;
        try {
            const response = await this.connection.request("get_state");
            const state = response.state;
            if (state === null || typeof state !== "object") {
                throw new PluginCoreError("RUNTIME_ERROR", "Invalid peripheral state response");
            }
            const stateRecord = state;
            this.#update({
                bleConnected: stateRecord.connectedAddress !== null &&
                    stateRecord.connectedAddress !== undefined,
                advertising: typeof stateRecord.advertising === "boolean" ? stateRecord.advertising : null,
                mtu: connectedMtu(stateRecord),
            });
        }
        catch (error) {
            this.#reportError(error);
        }
    }
    close() {
        if (this.#closed)
            return;
        this.#closed = true;
        this.#unsubscribeEvents();
        this.#unsubscribeControlState();
        this.#unsubscribeTheme();
        this.#listeners.clear();
    }
    #reportError(error) {
        const message = error instanceof Error ? error.message : String(error);
        this.#update({ errors: Object.freeze([message, ...this.#snapshot.errors].slice(0, 20)) });
    }
    #update(patch) {
        this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch });
        this.#listeners.forEach((listener) => listener());
    }
}
function connectedMtu(state) {
    if (state.connectedAddress === null || state.connectedAddress === undefined)
        return null;
    return typeof state.mtu === "number" && Number.isFinite(state.mtu)
        ? state.mtu
        : null;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function createPluginContext(connection) {
    return new PluginContext(connection);
}
let installedContext = null;
export function installPluginContext(context) {
    installedContext = context;
    return () => {
        if (installedContext === context)
            installedContext = null;
    };
}
export function getPluginContext() {
    if (installedContext === null) {
        throw new PluginCoreError("NOT_READY", "Plugin context is not installed");
    }
    return installedContext;
}
export function getPluginConnection() {
    return getPluginContext().connection;
}
//# sourceMappingURL=plugin-context.js.map