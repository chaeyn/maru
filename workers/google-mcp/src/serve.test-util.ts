import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { addEntry } from "./allow.js";
import type { GatewayEnv } from "./env.js";
import { handle } from "./handler.js";
import { MemoryKv } from "./kv.js";

export const TEST_GOOGLE = {
  clientId: "test-client.example",
  clientSecret: "test-secret/value!",
  cookieKey: "cookie-key-0123456789-0123456789",
  email: "ada@example.com",
  access: "ya29.access/token!",
  refresh: "1//refresh!token",
  nextAccess: "ya29.next/token!",
  code: "google-code/one!",
} as const;

type EnvOverrides = {
  readonly fetchImpl?: typeof fetch;
  readonly issuer?: string;
  readonly now?: () => number;
  readonly retiredAt?: number;
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly cookieKey?: string;
  readonly apiBase?: string;
  readonly tokenUrl?: string;
  readonly authorizeUrl?: string;
  readonly userInfoUrl?: string;
  readonly allow?: readonly string[];
};

export function testEnv(overrides: EnvOverrides = {}): { readonly env: GatewayEnv; readonly kv: MemoryKv } {
  const now = overrides.now ?? (() => Date.now());
  const kv = new MemoryKv(now);
  const env: GatewayEnv = {
    issuer: overrides.issuer ?? "https://google.maru.chaeyn.com",
    clientId: overrides.clientId ?? TEST_GOOGLE.clientId,
    clientSecret: overrides.clientSecret ?? TEST_GOOGLE.clientSecret,
    cookieKey: overrides.cookieKey ?? TEST_GOOGLE.cookieKey,
    apiBase: overrides.apiBase ?? "https://www.example",
    tokenUrl: overrides.tokenUrl ?? "https://oauth2.example/token",
    authorizeUrl: overrides.authorizeUrl ?? "https://accounts.example/o/oauth2/v2/auth",
    userInfoUrl: overrides.userInfoUrl ?? "https://oauth2.example/userinfo",
    fetch: overrides.fetchImpl ?? refuseNetwork,
    now,
    retiredAt: overrides.retiredAt ?? Number.POSITIVE_INFINITY,
    kv,
  };
  return { env, kv };
}

export type GatewayHarness = {
  readonly issuer: string;
  readonly env: GatewayEnv;
  readonly kv: MemoryKv;
  readonly clock: { ms: number };
  close(): Promise<void>;
};

export async function startGateway(overrides: EnvOverrides = {}): Promise<GatewayHarness> {
  const clock = { ms: 1_700_000_000_000 };
  let env: GatewayEnv | undefined;
  let kv: MemoryKv | undefined;
  const server = createServer((req, res) => {
    void readBody(req)
      .then(async (body) => {
        if (env === undefined) throw new Error("the gateway is not ready");
        const response = await handle(incomingRequest(req, body), env);
        await writeResponse(res, response);
      })
      .catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end("error");
      });
  });
  const issuer = await new Promise<string>((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("the gateway did not bind"));
        return;
      }
      const bound = `http://127.0.0.1:${String(address.port)}`;
      const built = testEnv({ ...overrides, issuer: bound, now: () => clock.ms });
      env = built.env;
      kv = built.kv;
      resolve(bound);
    });
  });
  if (env === undefined || kv === undefined) throw new Error("the gateway did not bind");
  const readyEnv = env;
  const readyKv = kv;
  for (const entry of overrides.allow ?? ["@example.com"]) await addEntry(readyKv, entry, "", "2026-01-01T00:00:00.000Z");
  return {
    issuer,
    env: readyEnv,
    kv: readyKv,
    clock,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => {
          if (error !== undefined) reject(error);
          else resolve();
        });
      }),
  };
}

function refuseNetwork(): Promise<Response> {
  return Promise.reject(new Error("refusing network"));
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => {
      resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
}

function incomingRequest(req: IncomingMessage, body: Buffer): Request {
  const host = req.headers.host ?? "127.0.0.1";
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  const method = req.method ?? "GET";
  if (method === "GET" || method === "HEAD") return new Request(`http://${host}${req.url ?? "/"}`, { method, headers });
  return new Request(`http://${host}${req.url ?? "/"}`, { method, headers, body: new Uint8Array(body) });
}

async function writeResponse(res: ServerResponse, response: Response): Promise<void> {
  const headers = new Headers(response.headers);
  const cookies = headers.getSetCookie();
  headers.delete("set-cookie");
  const out: Record<string, string | string[]> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  if (cookies.length > 0) out["set-cookie"] = cookies;
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
}
