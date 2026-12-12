import { timingSafeEqual } from "node:crypto";
import type { DesktopRecord } from "./session.js";

export const VIEW_BIND_HOST = "127.0.0.1";

export type DesktopViewTarget = {
  readonly bot: string;
  readonly token: string;
  readonly rest: string;
};

export function viewPathFor(record: Pick<DesktopRecord, "bot" | "viewToken">): string | null {
  const path = `/desktop/${encodeURIComponent(record.bot)}/view/?token=${record.viewToken}`;
  return path.length <= 512 ? path : null;
}

export function parseDesktopView(raw: string | undefined): DesktopViewTarget | null {
  if (raw === undefined || raw.length === 0) return null;
  let url: URL;
  try {
    url = new URL(raw, "http://127.0.0.1");
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter((part) => part.length > 0);
  if (parts.length < 3 || parts[0] !== "desktop" || parts[2] !== "view") return null;
  if (parts.some((part) => part === "." || part === "..")) return null;
  const encoded = parts[1];
  if (encoded === undefined) return null;
  let bot: string;
  try {
    bot = decodeURIComponent(encoded);
  } catch {
    return null;
  }
  if (bot.length === 0 || bot.includes("/") || bot.includes("\\")) return null;
  const token = url.searchParams.get("token") ?? "";
  url.searchParams.delete("token");
  const suffix = parts.slice(3).map((part) => encodeURIComponent(part)).join("/");
  const rest = `/${suffix}${url.search}`;
  return { bot, token, rest };
}

function sameToken(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function viewAuthorized(record: DesktopRecord, token: string): boolean {
  return record.viewPort > 0 && record.viewHost === VIEW_BIND_HOST && sameToken(record.viewToken, token);
}
