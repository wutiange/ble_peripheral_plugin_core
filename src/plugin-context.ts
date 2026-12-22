import { PluginCoreError } from "./errors.js";

export type PluginControlState = "connecting" | "connected" | "disconnected";
export type PluginTheme = "light" | "dark";

/** Narrow bridge supplied by the Web UI to the plugin runtime. */
export interface PluginClientConnection {
  request(
    type: string,
    fields?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<Record<string, unknown>>;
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
export class PluginContext {
  readonly connection: PluginClientConnection;
  readonly #listeners = new Set<() => void>();
  readonly #unsubscribeEvents: () => void;
  readonly #unsubscribeControlState: () => void;
  readonly #unsubscribeTheme: () => void;
  #snapshot: PluginRuntimeSnapshot;
  #closed = false;

  constructor(connection: PluginClientConnection) {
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
      if (event.type !== "event") return;
      if (event.event === "connected") this.#update({ bleConnected: true });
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
      if (state === "connected") void this.refreshBleState();
    });
    this.#unsubscribeTheme = connection.subscribeTheme((theme) => {
      this.#update({ theme });
    });
    if (this.#snapshot.controlState === "connected") void this.refreshBleState();
  }

  getSnapshot = (): PluginRuntimeSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  async refreshBleState(): Promise<void> {
    if (this.connection.getControlState() !== "connected") return;
    try {
      const response = await this.connection.request("get_state");
      const state = response.state;
      if (state === null || typeof state !== "object") {
        throw new PluginCoreError("RUNTIME_ERROR", "Invalid peripheral state response");
      }
      const stateRecord = state as Record<string, unknown>;
      this.#update({
        bleConnected:
          stateRecord.connectedAddress !== null &&
          stateRecord.connectedAddress !== undefined,
        advertising: typeof stateRecord.advertising === "boolean" ? stateRecord.advertising : null,
        mtu: connectedMtu(stateRecord),
      });
    } catch (error) {
      this.#reportError(error);
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#unsubscribeEvents();
    this.#unsubscribeControlState();
    this.#unsubscribeTheme();
    this.#listeners.clear();
  }

  #reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.#update({ errors: Object.freeze([message, ...this.#snapshot.errors].slice(0, 20)) });
  }

  #update(patch: Partial<PluginRuntimeSnapshot>): void {
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch });
    this.#listeners.forEach((listener) => listener());
  }
}

function connectedMtu(state: Record<string, unknown>): number | null {
  if (state.connectedAddress === null || state.connectedAddress === undefined) return null;
  return typeof state.mtu === "number" && Number.isFinite(state.mtu)
    ? state.mtu
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createPluginContext(connection: PluginClientConnection): PluginContext {
  return new PluginContext(connection);
}

let installedContext: PluginContext | null = null;

export function installPluginContext(context: PluginContext): () => void {
  installedContext = context;
  return () => {
    if (installedContext === context) installedContext = null;
  };
}

export function getPluginContext(): PluginContext {
  if (installedContext === null) {
    throw new PluginCoreError("NOT_READY", "Plugin context is not installed");
  }
  return installedContext;
}

export function getPluginConnection(): PluginClientConnection {
  return getPluginContext().connection;
}
