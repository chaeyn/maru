import {
  parsePrimaryFrame,
  type AnswerFrame,
  type DeviceParams,
  type DevicePart,
  type DeviceRequestName,
  type DeviceResult,
  type ErrorCode,
  type PartFrame,
} from "@chaeyn/maru-protocol";
import { MethodError } from "../protocol/errors.js";

export interface DeviceRequestContext<N extends DeviceRequestName> {
  readonly signal: AbortSignal;
  readonly part: (data: DevicePart<N>) => void;
}

export type DeviceRequestHandler<N extends DeviceRequestName> = (
  params: DeviceParams<N>,
  context: DeviceRequestContext<N>,
) => DeviceResult<N> | Promise<DeviceResult<N>>;

export type DeviceRequestHandlers = { readonly [N in DeviceRequestName]?: DeviceRequestHandler<N> };

type SendToPrimary = (frame: PartFrame | AnswerFrame) => void;

interface DeviceRequestTable {
  readonly register: <N extends DeviceRequestName>(name: N, handler: DeviceRequestHandler<N>) => void;
  readonly receive: (value: unknown, send: SendToPrimary) => void;
  readonly dropped: () => void;
  readonly names: () => string[];
}

type AnyHandler = (params: unknown, context: DeviceRequestContext<DeviceRequestName>) => unknown;

export function createDeviceRequests(initial: DeviceRequestHandlers = {}): DeviceRequestTable {
  const handlers = new Map<string, AnyHandler>(Object.entries(initial) as [string, AnyHandler][]);
  const running = new Map<number, AbortController>();

  const run = async (id: number, handler: AnyHandler, params: unknown, send: SendToPrimary): Promise<void> => {
    const controller = new AbortController();
    running.set(id, controller);
    const { signal } = controller;
    const part = (data: PartFrame["data"]): void => {
      if (!signal.aborted) send({ part: id, data });
    };
    try {
      const result = await handler(params, { signal, part });
      if (!signal.aborted) send({ answer: id, ok: true, result } as AnswerFrame);
    } catch (error) {
      if (!signal.aborted) send({ answer: id, ok: false, error: errorOf(error) });
    } finally {
      if (running.get(id) === controller) running.delete(id);
    }
  };

  return {
    register: (name, handler) => {
      handlers.set(name, handler as AnyHandler);
    },
    receive: (value, send) => {
      const parsed = parsePrimaryFrame(value);
      if (!parsed.ok) {
        if (parsed.id === null) return;
        const message = parsed.issues.map((issue) => `${issue.path} ${issue.message}`.trim()).join("; ");
        send({ answer: parsed.id, ok: false, error: { code: parsed.code, message: message.slice(0, 2000) } });
        return;
      }
      if (parsed.value.kind === "cancel") {
        running.get(parsed.value.frame.cancel)?.abort();
        running.delete(parsed.value.frame.cancel);
        return;
      }
      const { ask, name, params } = parsed.value.frame;
      if (running.has(ask)) return;
      const handler = handlers.get(name);
      if (handler === undefined) {
        send({ answer: ask, ok: false, error: { code: "unknown_method", message: `this device does not answer ${name}` } });
        return;
      }
      void run(ask, handler, params, send);
    },
    dropped: () => {
      for (const controller of running.values()) controller.abort();
      running.clear();
    },
    names: () => [...handlers.keys()],
  };
}

export function pingHandler(device: string, now: () => Date = () => new Date()): DeviceRequestHandler<"device.ping"> {
  return (params, context) => {
    for (let index = 0; index < (params.count ?? 0); index += 1) context.part({ index });
    return { device, time: now().toISOString() };
  };
}

function errorOf(error: unknown): { readonly code: ErrorCode; readonly message: string } {
  if (error instanceof MethodError) return { code: error.code, message: error.message.slice(0, 2000) };
  return { code: "internal", message: "internal error" };
}
