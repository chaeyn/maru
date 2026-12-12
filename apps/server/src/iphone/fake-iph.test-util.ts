import { writeFileSync } from "node:fs";
import type { CommandRunner } from "../desktop/runner.js";

export interface IphRan {
  readonly command: string;
  readonly args: readonly string[];
  readonly stdin: string;
  readonly tool: string | null;
  readonly arguments: Readonly<Record<string, unknown>> | null;
}

interface FakeIphOptions {
  readonly doctor?: readonly Readonly<Record<string, unknown>>[];
  readonly answers?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly screenshot?: Buffer;
  readonly noDevice?: boolean;
}

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(1_500_000, 7)]);

export function doctorReport(failing: readonly string[], connection: "usb" | "wifi" | null, wifi: "ok" | "warn" = "ok"): Record<string, unknown> {
  const required = ["pairing", "connection", "developer_mode", "developer_disk_image", "screen_unlocked", "settings_in_front", "accessibility_tree"];
  const checks = required.map((check) =>
    failing.includes(check)
      ? { check, status: "fail", required: true, auto_fixed: false, user_action: `Fix ${check} on the phone.`, detail: "raw detail" }
      : { check, status: "ok", required: true, auto_fixed: false },
  );
  checks.push({ check: "touch_input", status: "skipped", required: true, auto_fixed: false, detail: "--no-touch-test" } as (typeof checks)[number]);
  checks.push(
    wifi === "ok"
      ? { check: "wifi", status: "ok", required: false, auto_fixed: false }
      : { check: "wifi", status: "warn", required: false, auto_fixed: false, user_action: "With USB connected, run `iph doctor --fix-wifi`.", detail: "flags off" },
  );
  return { ok: true, outcome: "done", ready: false, udid: "00000000-TEST", connection, failing, checks, elapsed_ms: 12 };
}

export function fakeIph(ran: IphRan[], options: FakeIphOptions = {}): CommandRunner {
  const doctor = [...(options.doctor ?? [doctorReport([], "wifi")])];
  return (command, args, stdin) => {
    const input = stdin ?? "";
    if (args[0] === "devices") {
      ran.push({ command, args, stdin: input, tool: "devices", arguments: null });
      return Promise.resolve({ code: 0, stdout: `${JSON.stringify({ ok: true, outcome: "done", devices: [{ name: "Test iPhone", transport: "wifi" }], elapsed_ms: 3 })}\n`, stderr: "" });
    }
    if (options.noDevice === true) {
      ran.push({ command, args, stdin: input, tool: null, arguments: null });
      const envelope = { ok: false, outcome: "not_sent", error: { code: "no_device", message: "no iPhone is connected", hint: "Plug the phone in." }, elapsed_ms: 1 };
      return Promise.resolve({ code: 1, stdout: JSON.stringify(envelope, null, 2), stderr: "" });
    }
    const lines = input
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as { id?: number; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } });
    const call = lines.find((line) => line.method === "tools/call");
    const name = call?.params?.name ?? "";
    const given = call?.params?.arguments ?? {};
    ran.push({ command, args, stdin: input, tool: name, arguments: given });
    let envelope: Readonly<Record<string, unknown>>;
    if (name === "iph_doctor") envelope = doctor.length > 1 ? (doctor.shift() ?? {}) : (doctor[0] ?? {});
    else if (name === "iph_screenshot") {
      writeFileSync(String(given["path"]), options.screenshot ?? PNG);
      envelope = { ok: true, outcome: "done", path: given["path"], elapsed_ms: 900 };
    } else envelope = options.answers?.[name] ?? { ok: true, outcome: "done", screen_changed: true, elements: [], elapsed_ms: 40 };
    const out = [
      { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "iph", version: "0.1.10" } } },
      { jsonrpc: "2.0", id: call?.id ?? 2, result: { content: [{ type: "text", text: JSON.stringify(envelope) }], isError: envelope["ok"] !== true } },
    ];
    return Promise.resolve({ code: 0, stdout: `${out.map((line) => JSON.stringify(line)).join("\n")}\n`, stderr: "" });
  };
}
