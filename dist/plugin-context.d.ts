export type PluginControlState = "connecting" | "connected" | "disconnected";
export type PluginTheme = "light" | "dark";
/** Narrow bridge supplied by the Web UI to the plugin runtime. */
export interface PluginClientConnection {
    request(type: string, fields?: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown>>;
    subscribeEvents(listener: (event: Record<string, unknown>) => void): () => void;
    getControlState(): PluginControlState;
    subscribeControlState(listener: (state: PluginControlState) => void): () => void;
    getTheme(): PluginTheme;
    subscribeTheme(listener: (theme: PluginTheme) => void): () => void;
}
export interface PluginRuntimeSnapshot {
    readonly controlState: PluginControlState;
    readonly bleConnected: boolean | null;
    readonly advertising: boolean | null;
    /** Negotiated ATT MTU, or null before a central is connected. */
    readonly mtu: number | null;
    /** Active WebUI color theme. */
    readonly theme: PluginTheme;
    readonly errors: readonly string[];
}
/**
 * Lightweight connection/status context installed by the WebUI for one active
 * plugin. Generated GATT singletons obtain the shared connection from here.
 */
export declare class PluginContext {
    #private;
    readonly connection: PluginClientConnection;
    constructor(connection: PluginClientConnection);
    getSnapshot: () => PluginRuntimeSnapshot;
    subscribe: (listener: () => void) => (() => void);
    refreshBleState(): Promise<void>;
    close(): void;
}
export declare function createPluginContext(connection: PluginClientConnection): PluginContext;
export declare function installPluginContext(context: PluginContext): () => void;
export declare function getPluginContext(): PluginContext;
export declare function getPluginConnection(): PluginClientConnection;
//# sourceMappingURL=plugin-context.d.ts.map