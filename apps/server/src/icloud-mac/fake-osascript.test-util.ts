import { createContext, Script } from "node:vm";
import type { CommandRunner } from "../desktop/runner.js";

export interface Ran {
  readonly command: string;
  readonly args: readonly string[];
  readonly request: Record<string, unknown>;
}

function requestOf(stdin: string | undefined): Record<string, unknown> {
  const match = /^var REQUEST = (.*);\n/.exec(stdin ?? "");
  return JSON.parse(match?.[1] ?? "null") as Record<string, unknown>;
}

export function fakeOsascript(ran: Ran[], answers: Record<string, unknown> = {}): CommandRunner {
  return (command, args, stdin) => {
    const request = requestOf(stdin);
    ran.push({ command, args, request });
    const op = String(request.op);
    const answer = answers[op] ?? defaultAnswer(op, request, answers);
    return Promise.resolve({ code: 0, stdout: `${JSON.stringify(answer)}\n`, stderr: "" });
  };
}

function defaultAnswer(op: string, request: Record<string, unknown>, answers: Record<string, unknown>): unknown {
  if (op === "access") return { ok: true, result: { calendar: "granted", reminders: "granted", contacts: "granted", mail: "unknown" } };
  if (op === "ask") {
    const access = answers.access as { result?: Record<string, unknown> } | undefined;
    const known = access?.result?.[String(request.service)];
    return { ok: true, result: { state: typeof known === "string" && known !== "not_determined" && known !== "unknown" ? known : "granted" } };
  }
  return { ok: true, result: { op } };
}

type MacPrompt = "calendar" | "reminders" | "contacts";

interface FakeMac {
  readonly asked: MacPrompt[];
  readonly completions: MacPrompt[];
  status(prompt: MacPrompt): number;
  ask(prompt: MacPrompt, done: () => void): void;
}

interface FakeMacOptions {
  readonly answerAfterMs: number;
  readonly answer: number;
  readonly completes?: boolean;
}

export function fakeMac(options: FakeMacOptions): FakeMac {
  const askedAt = new Map<MacPrompt, number>();
  const asked: MacPrompt[] = [];
  const completions: MacPrompt[] = [];
  return {
    asked,
    completions,
    status(prompt) {
      const at = askedAt.get(prompt);
      return at !== undefined && Date.now() - at >= options.answerAfterMs ? options.answer : 0;
    },
    ask(prompt, done) {
      askedAt.set(prompt, Date.now());
      asked.push(prompt);
      if (options.completes === true) {
        completions.push(prompt);
        done();
      }
    },
  };
}

export function jxaOsascript(ran: Ran[], mac: FakeMac): CommandRunner {
  const ask = (prompt: MacPrompt, done: () => void): void => {
    mac.ask(prompt, done);
  };
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  const eventStore = {
    respondsToSelector: () => true,
    requestFullAccessToEventsWithCompletion: (done: () => void) => {
      ask("calendar", done);
    },
    requestFullAccessToRemindersWithCompletion: (done: () => void) => {
      ask("reminders", done);
    },
  };
  const contactStore = {
    requestAccessForEntityTypeCompletionHandler: (_type: number, done: () => void) => {
      ask("contacts", done);
    },
  };
  const bridge = {
    EKEventStore: {
      authorizationStatusForEntityType: (type: number) => mac.status(type === 0 ? "calendar" : "reminders"),
      alloc: { init: eventStore },
    },
    CNContactStore: {
      authorizationStatusForEntityType: () => mac.status("contacts"),
      alloc: { init: contactStore },
    },
    NSDate: { dateWithTimeIntervalSinceNow: (seconds: number) => ({ seconds }) },
    NSRunLoop: {
      currentRunLoop: {
        runUntilDate: (date: { seconds: number }) => {
          Atomics.wait(sleeper, 0, 0, date.seconds * 1000);
        },
      },
    },
  };
  return (command, args, stdin) => {
    const request = requestOf(stdin);
    ran.push({ command, args, request });
    const context = createContext({
      $: bridge,
      ObjC: { import: () => undefined, unwrap: (value: unknown) => value },
      Application: () => ({ accounts: () => [{ accountType: () => "iCloud" }] }),
    });
    const output = new Script(stdin ?? "").runInContext(context) as string;
    return Promise.resolve({ code: 0, stdout: `${output}\n`, stderr: "" });
  };
}
