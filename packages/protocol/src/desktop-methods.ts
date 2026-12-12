import {
  array,
  boolean,
  integer,
  jsonValue,
  nullable,
  object,
  oneOf,
  string,
} from "./schema.js";
import { id, idempotencyKey as key, timestamp } from "./model.js";

const empty = object({});

const DESKTOP_STATES = ["running", "stopped"] as const;
const DESKTOP_NETWORKS = ["open", "restricted"] as const;

const desktopSession = object({
  bot: id,
  device: nullable(id),
  state: oneOf(DESKTOP_STATES),
  container: string({ min: 1, max: 128 }),
  takenOver: boolean,
  network: oneOf(DESKTOP_NETWORKS),
  idleMinutes: integer({ min: 1, max: 1440 }),
  startedAt: timestamp,
  lastUsedAt: timestamp,
  viewHost: string({ min: 1, max: 128 }),
  viewPort: integer({ min: 0, max: 65535 }),
});

export const DESKTOP_METHODS = {
  "desktop.list": {
    params: empty,
    result: object({ sessions: array(desktopSession, { max: 100 }) }),
  },
  "desktop.start": {
    params: object(
      { bot: id, key },
      {
        device: nullable(id),
        network: oneOf(DESKTOP_NETWORKS),
        idleMinutes: integer({ min: 1, max: 1440 }),
      },
    ),
    result: desktopSession,
  },
  "desktop.stop": {
    params: object({ bot: id, key }),
    result: desktopSession,
  },
  "desktop.remove": {
    params: object({ bot: id, key }),
    result: empty,
  },
  "desktop.call": {
    params: object(
      { bot: id, name: string({ min: 1, max: 64, pattern: /^[a-z0-9_]+$/ }), key },
      { arguments: jsonValue },
    ),
    result: object({
      ok: boolean,
      text: string({ max: 100_000 }),
      approval: oneOf(["clear", "required"] as const),
      media: nullable(id),
      paused: boolean,
      viewPath: nullable(string({ max: 512 })),
    }),
  },
} as const;
