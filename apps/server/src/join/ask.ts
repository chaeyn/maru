import type { DatabaseSync } from "node:sqlite";
import {
  featureMissingText,
  parseDeviceFrame,
  type DeviceParams,
  type DevicePart,
  type DeviceRequestName,
  type DeviceResult,
} from "@chaeyn/maru-protocol";
import { readDevice } from "../devices/devices.js";
import { MethodError } from "../protocol/errors.js";

export const ASK_TIMEOUT_MS = 30_000;

export interface DeviceConnection {
  readonly device: string;
  send(text: string): void;
}

export interface AskOptions<N extends DeviceRequestName> {
  readonly timeoutMs?: number | null;
  readonly signal?: AbortSignal;
  readonly onPart?: (part: DevicePart<N>) => void;
}

export interface DeviceAsks {
  ask<N extends DeviceRequestName>(
    device: string,
    name: N,
    params: DeviceParams<N>,
    options?: AskOptions<N>,
  ): Promise<DeviceResult<N>>;
  online(device: string): boolean;
  advertise(device: string, deviceRequests: readonly string[]): void;
  onConnect(listener: (device: string) => void): () => void;
  attach(connection: DeviceConnection): void;
  detach(connection: DeviceConnection): void;
  receive(connection: DeviceConnection, value: unknown): void;
}

interface OpenAsk {
  readonly connection: DeviceConnection;
  readonly name: DeviceRequestName;
  readonly part: (data: unknown) => void;
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly touch: () => void;
  readonly release: () => void;
}

const registries = new WeakMap<DatabaseSync, DeviceAsks>();

export function deviceAsks(db: DatabaseSync): DeviceAsks {
  const known = registries.get(db);
  if (known !== undefined) return known;
  const created = createDeviceAsks(db);
  registries.set(db, created);
  return created;
}

function createDeviceAsks(db: DatabaseSync): DeviceAsks {
  const live = new Map<string, DeviceConnection>();
  const open = new Map<number, OpenAsk>();
  const listeners = new Set<(device: string) => void>();
  const advertised = new Map<string, ReadonlySet<string>>();
  let nextId = 1;

  const take = (id: number): OpenAsk | undefined => {
    const ask = open.get(id);
    if (ask === undefined) return undefined;
    open.delete(id);
    ask.release();
    return ask;
  };
  const fail = (id: number, error: Error): void => {
    take(id)?.reject(error);
  };
  const abandon = (id: number, error: Error): void => {
    const ask = take(id);
    if (ask === undefined) return;
    trySend(ask.connection, { cancel: id });
    ask.reject(error);
  };

  return {
    ask: (device, name, params, options = {}) => {
      const refusal = refusalOf(db, device);
      if (refusal !== null) return Promise.reject(refusal);
      const connection = live.get(device);
      if (connection === undefined) return Promise.reject(unavailable(`device ${device} is offline`));
      if (advertised.get(device)?.has(name) === false) return Promise.reject(missingOn(db, device, name));
      const signal = options.signal;
      if (signal?.aborted === true) return Promise.reject(unavailable("the ask was cancelled"));
      const id = nextId;
      nextId += 1;
      const timeoutMs = options.timeoutMs === undefined ? ASK_TIMEOUT_MS : options.timeoutMs;
      return new Promise((resolve, reject) => {
        let timer: NodeJS.Timeout | null = null;
        const onAbort = (): void => {
          abandon(id, unavailable("the ask was cancelled"));
        };
        const touch = (): void => {
          if (timeoutMs === null) return;
          if (timer !== null) clearTimeout(timer);
          timer = setTimeout(() => {
            abandon(id, unavailable(`device ${device} did not answer in time`));
          }, timeoutMs);
          timer.unref();
        };
        open.set(id, {
          connection,
          name,
          part: (data) => options.onPart?.(data as DevicePart<typeof name>),
          resolve: (result) => {
            resolve(result as DeviceResult<typeof name>);
          },
          reject,
          touch,
          release: () => {
            if (timer !== null) clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
          },
        });
        signal?.addEventListener("abort", onAbort, { once: true });
        touch();
        if (!trySend(connection, { ask: id, name, params })) fail(id, unavailable(`device ${device} is offline`));
      });
    },
    online: (device) => live.has(device),
    advertise: (device, deviceRequests) => {
      if (live.has(device)) advertised.set(device, new Set(deviceRequests));
    },
    onConnect: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attach: (connection) => {
      if (refusalOf(db, connection.device) !== null) return;
      live.set(connection.device, connection);
      advertised.delete(connection.device);
      for (const listener of listeners) {
        try {
          listener(connection.device);
        } catch {
          continue;
        }
      }
    },
    detach: (connection) => {
      if (live.get(connection.device) === connection) {
        live.delete(connection.device);
        advertised.delete(connection.device);
      }
      for (const [id, ask] of open) {
        if (ask.connection === connection) fail(id, unavailable(`device ${connection.device} disconnected`));
      }
    },
    receive: (connection, value) => {
      const parsed = parseDeviceFrame(value, (id) => {
        const ask = open.get(id);
        return ask?.connection === connection ? ask.name : undefined;
      }, "open");
      if (!parsed.ok) {
        if (parsed.id === null || open.get(parsed.id)?.connection !== connection) return;
        abandon(parsed.id, new MethodError("internal", `device ${connection.device} sent an answer this build cannot read`));
        return;
      }
      if (parsed.value.kind === "part") {
        const { part, data } = parsed.value.frame;
        const ask = open.get(part);
        if (ask === undefined) return;
        ask.touch();
        try {
          ask.part(data);
        } catch (error) {
          abandon(part, error instanceof Error ? error : new MethodError("internal", "the part could not be used"));
        }
        return;
      }
      const frame = parsed.value.frame;
      const ask = take(frame.answer);
      if (ask === undefined) return;
      if (frame.ok) ask.resolve(frame.result);
      else if (frame.error.code === "unknown_method") ask.reject(missingOn(db, connection.device, ask.name));
      else ask.reject(new MethodError(frame.error.code, frame.error.message));
    },
  };
}

function refusalOf(db: DatabaseSync, id: string): MethodError | null {
  const device = readDevice(db, id);
  if (device === null) return new MethodError("not_found", `no device ${id}`);
  if (device.revoked) return new MethodError("conflict", `device ${id} is revoked`);
  if (device.kind !== "joined") return new MethodError("forbidden", `device ${id} is not a joined device`);
  return null;
}

function missingOn(db: DatabaseSync, device: string, feature: string): MethodError {
  const deviceName = readDevice(db, device)?.name ?? device;
  return unavailable(featureMissingText({ side: "device", feature, deviceName }));
}

function unavailable(message: string): MethodError {
  return new MethodError("unavailable", message);
}

function trySend(connection: DeviceConnection, frame: object): boolean {
  try {
    connection.send(JSON.stringify(frame));
    return true;
  } catch {
    return false;
  }
}
