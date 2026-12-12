import { bindKv, type Kv, type KvBinding } from "./kv.js";

const ISSUER = "https://google.maru.chaeyn.com";
export const ACCESS_TTL_SECONDS = 3600;
export const REFRESH_TTL_SECONDS = 30 * 24 * 3600;
export const CODE_TTL_SECONDS = 60;
export const TXN_TTL_SECONDS = 600;
export const REGISTER_LIMIT = 10;
export const AUTHORIZE_LIMIT = 30;
export const GOOGLE_SKEW_MS = 60_000;
export const GOOGLE_RETIRED_AT_MS = Date.UTC(2027, 1, 1);

export type GatewayEnv = {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly cookieKey: string;
  readonly apiBase: string;
  readonly tokenUrl: string;
  readonly authorizeUrl: string;
  readonly userInfoUrl: string;
  readonly fetch: typeof fetch;
  readonly now: () => number;
  readonly retiredAt: number;
  readonly kv: Kv;
};

export type Bindings = {
  readonly OAUTH_KV: KvBinding;
  readonly GOOGLE_CLIENT_ID?: string;
  readonly GOOGLE_CLIENT_SECRET?: string;
  readonly COOKIE_KEY?: string;
  readonly ISSUER?: string;
};

export function configured(env: GatewayEnv): boolean {
  return env.clientId.length >= 8 && env.clientSecret.length >= 8 && env.cookieKey.length >= 32;
}

export function gatewayEnv(bindings: Bindings, fetchImpl: typeof fetch): GatewayEnv {
  const issuer = (bindings.ISSUER ?? ISSUER).replace(/\/+$/, "");
  return {
    issuer,
    clientId: bindings.GOOGLE_CLIENT_ID ?? "",
    clientSecret: bindings.GOOGLE_CLIENT_SECRET ?? "",
    cookieKey: bindings.COOKIE_KEY ?? "",
    apiBase: "https://www.googleapis.com",
    tokenUrl: "https://oauth2.googleapis.com/token",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    userInfoUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
    fetch: fetchImpl,
    now: () => Date.now(),
    retiredAt: GOOGLE_RETIRED_AT_MS,
    kv: bindKv(bindings.OAUTH_KV),
  };
}
