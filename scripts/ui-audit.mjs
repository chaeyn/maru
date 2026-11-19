#!/usr/bin/env node
/**
 * Broken-UI sweep: `npm run ui:audit`.
 *
 * Launches the built Electron app in fake mode (synthetic data, no Gateway, a
 * throwaway HOME, same launcher as bench-desktop), walks every screen state x
 * window size x theme, and for each one:
 *
 *   - takes a PNG screenshot,
 *   - runs DOM checks that a machine can judge (content past the window edge,
 *     page-level horizontal scroll, clipped text without an ellipsis,
 *     overlapping controls, broken images, tiny click targets),
 *   - collects uncaught errors and console.error calls.
 *
 * Output (gitignored): .ui-audit/latest/
 *   shots/<scenario>__<state>__<size>__<theme>.png
 *   report.json   every shot with its machine findings
 *   report.md     the same, for a human or an AI reviewer
 *
 * The machine checks only catch what a rule can describe. An AI reviewer (see
 * .claude/skills/ui-audit/SKILL.md) then looks at the screenshots for the
 * rest: wrong contrast, awkward alignment, empty states without a message.
 *
 * Options:
 *   --skip-build           use the existing apps/desktop/out as is
 *   --only <a,b>           states to run (default: all)
 *   --sizes <a,b>          window sizes to run (default: all)
 *   --themes <a,b>         light, dark (default: both)
 *   --out <dir>            output folder (default .ui-audit/latest)
 *   --baseline <dir>       an earlier output folder; shots whose pixels did not
 *                          change are marked "unchanged" so a reviewer can skip them
 *   --list                 print the states and sizes, run nothing
 *
 * Linux without a display re-runs itself under xvfb-run.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launch, pageReady } from "./bench-desktop.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const SIZES = [
  { id: "min", width: 640, height: 400 },
  { id: "laptop", width: 1280, height: 800 },
  { id: "wide", width: 1920, height: 1080 },
];

export const THEMES = ["light", "dark"];

const SETTINGS_TABS = [
  "General",
  "Notifications",
  "Connection",
  "Account",
  "Memory",
  "Briefings",
  "Workspaces",
  "Setup check",
  "Cleanup",
  "Usage",
];

/**
 * A state is reached from a freshly loaded chat. `enter` runs in the page and
 * resolves once the state is on screen. Every state ends by reloading, so
 * states never leak into each other.
 */
export const STATES = [
  { id: "chat", scenario: "default", enter: null, composerStability: "one-to-one" },
  { id: "chat-bot2", scenario: "default", enter: ["bot", 2] },
  { id: "chat-bot3", scenario: "default", enter: ["bot", 3] },
  { id: "palette", scenario: "default", enter: ["palette"] },
  {
    id: "new-bot",
    scenario: "default",
    enter: ["click", ".titlebar button[aria-label='New bot']"],
  },
  ...SETTINGS_TABS.map((tab) => ({
    id: `settings-${tab.toLowerCase().replace(/\s+/g, "-")}`,
    scenario: "default",
    enter: ["settings", tab],
  })),
  { id: "chat-long", scenario: "long", enter: null },
  {
    id: "group-thread",
    scenario: "group",
    enter: ["group", "button[aria-label='Design review, 3 bots']"],
  },
  // Scrolled away from the latest message so the scroll-to-bottom button is on screen.
  { id: "chat-scrolled", scenario: "long", enter: ["scroll-up"] },
  { id: "sidebar-pins", scenario: "default", enter: ["roster"] },
  { id: "group-live-reply", scenario: "group", enter: ["group-live"] },
  { id: "group-mention", scenario: "default", enter: ["group-mention"] },
  {
    id: "group-mention-composer",
    scenario: "default",
    enter: ["group-mention-composer"],
    composerStability: "group",
  },
  {
    id: "chat-image-single",
    scenario: "default",
    enter: ["bot-image", 4],
    hover: ".message[data-role='assistant'] .message-images .attachment-thumb-button",
  },
  {
    id: "chat-image-grid",
    scenario: "default",
    enter: ["bot-image", 5],
    hover: ".message[data-role='assistant'] .message-images .attachment-thumb-button",
  },
];

const SCENARIOS = {
  default: { messages: 0 },
  long: { messages: 300 },
  group: { messages: 0, query: { fakeGroup: "1" } },
};

/** @param {string[]} argv */
export function parseArgs(argv) {
  const options = {
    skipBuild: false,
    only: null,
    sizes: null,
    themes: null,
    out: path.join(root, ".ui-audit", "latest"),
    baseline: null,
    list: false,
  };
  const csv = (value, name) => {
    if (!value) throw new Error(`${name} needs a value`);
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  };
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at];
    if (arg === "--skip-build") options.skipBuild = true;
    else if (arg === "--list") options.list = true;
    else if (arg === "--only") options.only = csv(argv[++at], arg);
    else if (arg === "--sizes") options.sizes = csv(argv[++at], arg);
    else if (arg === "--themes") options.themes = csv(argv[++at], arg);
    else if (arg === "--out") options.out = path.resolve(argv[++at] ?? "");
    else if (arg === "--baseline")
      options.baseline = path.resolve(argv[++at] ?? "");
    else throw new Error(`unknown option ${arg}`);
  }
  return options;
}

/** Picks the matrix entries the options ask for; unknown names are an error. */
export function selectMatrix(options) {
  const pick = (all, wanted, key, name) => {
    if (!wanted) return all;
    const known = new Set(all.map((item) => (key ? item[key] : item)));
    const unknown = wanted.filter((item) => !known.has(item));
    if (unknown.length)
      throw new Error(`unknown ${name}: ${unknown.join(", ")}`);
    return all.filter((item) => wanted.includes(key ? item[key] : item));
  };
  return {
    states: pick(STATES, options.only, "id", "state"),
    sizes: pick(SIZES, options.sizes, "id", "size"),
    themes: pick(THEMES, options.themes, null, "theme"),
  };
}

export function shotName(scenario, state, size, theme) {
  return `${scenario}__${state}__${size}__${theme}.png`;
}

/* ------------------------------------------------------------------------ */
/* In-page code. Everything below up to the next banner is serialized into   */
/* the renderer, so it must not use anything from module scope.              */
/* ------------------------------------------------------------------------ */

/** Installed before the app loads: records errors and freezes motion. */
const PAGE_INIT = `
  window.__uiAudit = { errors: [] };
  addEventListener("error", (event) => {
    window.__uiAudit.errors.push("uncaught: " + (event.message || event.error));
  });
  addEventListener("unhandledrejection", (event) => {
    window.__uiAudit.errors.push("unhandled rejection: " + String(event.reason));
  });
  const original = console.error.bind(console);
  console.error = (...args) => {
    window.__uiAudit.errors.push("console.error: " + args.map(String).join(" ").slice(0, 300));
    original(...args);
  };
  addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}";
    document.head.appendChild(style);
  });
`;

/** Puts the app into one state. Resolves when it is on screen. */
export async function enterState(action, arg, mac) {
  const wait = (test, label, ms = 5000) =>
    new Promise((resolve, reject) => {
      const deadline = performance.now() + ms;
      const tick = () => {
        const found = test();
        if (found) return resolve(found);
        if (performance.now() > deadline)
          return reject(new Error(`timed out waiting for ${label}`));
        setTimeout(tick, 20);
      };
      tick();
    });
  const chord = (key, code) =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        code,
        bubbles: true,
        metaKey: mac,
        ctrlKey: !mac,
      }),
    );
  const settleDialog = () =>
    wait(() => document.querySelector("[role='dialog']"), "a dialog").then(
      () => true,
    );
  if (action === "bot") {
    chord(String(arg), `Digit${arg}`);
    return wait(() => document.querySelector(".composer-input"), "composer");
  }
  if (action === "bot-image") {
    chord(String(arg), `Digit${arg}`);
    await wait(
      () => {
        const imgs = [
          ...document.querySelectorAll(
            ".message[data-role='assistant'] .message-images img",
          ),
        ];
        return imgs.length > 0 &&
          imgs.every((img) => img.complete && img.naturalWidth > 0)
          ? true
          : null;
      },
      `bot ${arg} message images`,
    );
    return true;
  }
  if (action === "click") {
    return wait(() => document.querySelector(arg), arg).then((button) => {
      button.click();
      return settleDialog();
    });
  }
  if (action === "group") {
    return wait(() => document.querySelector(arg), arg).then((button) => {
      button.click();
      return wait(() => {
        const text = document.querySelector(".thread-scroll")?.textContent || "";
        return text.includes("Please review the layout.") &&
          text.includes("Both themes clear 4.5:1") &&
          !text.includes("[Maru group:")
          ? true
          : null;
      }, "group transcript");
    });
  }
  if (action === "palette") {
    const search = document.querySelector(
      ".titlebar button[aria-label^='Search']",
    );
    if (search) search.click();
    else chord("k", "KeyK");
    return wait(() => document.querySelector(".palette"), "palette").then(
      () => true,
    );
  }
  if (action === "group-live") {
    return wait(
      () =>
        [...document.querySelectorAll("button")].find(
          (button) => button.getAttribute("aria-label") === "Desk, 2 bots",
        ),
      "Desk group",
    ).then((button) => {
      button.click();
      return wait(() => {
        const thread = document.querySelector(".thread-scroll");
        if (!thread) return null;
        const text = thread.textContent || "";
        const typing = [
          ...thread.querySelectorAll(".typing-row[role='status']"),
        ].find(
          (row) =>
            row.getAttribute("aria-label") === "Chief of Staff is typing" &&
            (row.textContent || "").includes("Chief of Staff is typing"),
        );
        return typing &&
          text.includes("What did we decide about the shared notes?")
          ? true
          : null;
      }, "live group typing row").then(() => true);
    });
  }
  if (action === "scroll-up") {
    return wait(() => document.querySelector(".thread-scroll"), "thread").then(
      (box) => {
        box.scrollTop = 0;
        // Pausing follow shows the button. A scroll event while still near the
        // bottom would hide it again, so only settle the position when the
        // thread is actually taller than the view.
        box.dispatchEvent(
          new WheelEvent("wheel", { deltaY: -120, bubbles: true }),
        );
        const away =
          box.scrollHeight - box.scrollTop - box.clientHeight > 96;
        if (away) box.dispatchEvent(new Event("scroll", { bubbles: true }));
        return wait(
          () => document.querySelector("button.scroll-to-bottom"),
          "scroll to bottom button",
        ).then(() => true);
      },
    );
  }
  if (action === "roster") {
    const bot = (needle) =>
      [...document.querySelectorAll(".sidebar button")].find((button) =>
        (button.getAttribute("aria-label") || "").includes(needle),
      );
    const item = (name) =>
      [...document.querySelectorAll("[role='menuitem']")].find(
        (el) => el.textContent.trim() === name,
      );
    const openMenu = (needle) => {
      const button = bot(needle);
      if (!button) throw new Error(`no sidebar button matching ${needle}`);
      button.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 24,
          clientY: 24,
        }),
      );
      return wait(() => item("Open"), `menu for ${needle}`);
    };
    const choose = async (name) => {
      const el = item(name);
      if (!el) throw new Error(`missing menu item ${name}`);
      el.click();
      await wait(
        () => document.querySelector("[role='menuitem']") == null,
        `menu closed after ${name}`,
      );
    };
    const pinnedAlready = (needle) =>
      [...document.querySelectorAll("[aria-label='Pinned bots'] button")].some(
        (button) => (button.getAttribute("aria-label") || "").includes(needle),
      );
    const dismiss = async () => {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          clientX: 8,
          clientY: 8,
        }),
      );
      await wait(
        () => document.querySelector("[role='menuitem']") == null,
        "menu dismissed",
      );
    };
    const pin = async (needle) => {
      if (pinnedAlready(needle)) return;
      await openMenu(needle);
      if (item("Unpin")) {
        await dismiss();
        return;
      }
      await choose("Pin");
      await wait(() => pinnedAlready(needle), `${needle} pinned`);
    };
    const mute = async (needle) => {
      await openMenu(needle);
      if (item("Unmute notifications")) {
        await dismiss();
        return;
      }
      await choose("Mute notifications");
    };
    await pin("Literature review");
    await pin("Chief of Staff");
    await pin("Writing");
    await mute("Writing");
    await mute("Study");
    return wait(() => {
      const pinned = [
        ...document.querySelectorAll("[aria-label='Pinned bots'] button"),
      ];
      const labeled = (needle) =>
        pinned.find((button) =>
          (button.getAttribute("aria-label") || "").includes(needle),
        );
      const study = bot("Study");
      const writing = labeled("Writing");
      return (
        labeled("Literature review") &&
        labeled("Chief of Staff") &&
        writing &&
        !writing.querySelector(".count-badge") &&
        study &&
        !study.querySelector(".count-badge")
      );
    }, "pinned roster with muted badges hidden").then(() => true);
  }
  if (action === "group-mention" || action === "group-mention-composer") {
    const setReactValue = (el, value) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const existingGroup = () =>
      [...document.querySelectorAll(".sidebar button")].find((button) =>
        (button.getAttribute("aria-label") || "").startsWith("Launch,"),
      );
    let groupButton = existingGroup();
    if (groupButton) {
      groupButton.click();
    } else {
      const newGroup = await wait(
        () => document.querySelector("button[aria-label='New group']"),
        "New group button",
      );
      newGroup.click();
      const dialog = await wait(
        () => document.querySelector("[role='dialog']"),
        "New group dialog",
      );
      const nameInput = await wait(
        () => dialog.querySelector("input[type='text'], input:not([type])"),
        "group name input",
      );
      setReactValue(nameInput, "Launch");
      for (const label of ["Research", "Writing", "Study"]) {
        const checkbox = [
          ...dialog.querySelectorAll("input[type='checkbox']"),
        ].find((input) =>
          (input.closest("label")?.textContent || "").includes(label),
        );
        if (checkbox && !checkbox.checked) checkbox.click();
      }
      const submit = [...dialog.querySelectorAll("button")].find(
        (button) => button.textContent.trim() === "Create group",
      );
      if (!submit) throw new Error("missing Create group button");
      submit.click();
      await wait(
        () => document.querySelector("[role='dialog']") == null,
        "New group dialog closed",
      );
    }
    await wait(
      () => (document.querySelector(".titlebar")?.textContent || "").includes("Launch"),
      "Launch group open",
    );
    const frame = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    await frame();
    const composer = await wait(
      () => document.querySelector("textarea.composer-input"),
      "group composer",
    );
    if (!document.querySelector(".mention-chip")) {
      composer.focus();
      setReactValue(
        composer,
        "@Research and @Writing can you review @nobody's draft?",
      );
      await frame();
      const sendButton = await wait(
        () =>
          document.querySelector("button.send-button[type='submit']:not(:disabled)"),
        "enabled send button",
      );
      sendButton.click();
      await wait(() => document.querySelector(".mention-chip"), "mention chip");
    }
    if (action === "group-mention-composer") {
      const draft = "@Research 안녕하세요 draft";
      composer.focus();
      setReactValue(composer, draft);
      await frame();
      composer.setSelectionRange(draft.length, draft.length);
      composer.dispatchEvent(new Event("select", { bubbles: true }));
      return wait(() => {
        const mark = document.querySelector(".composer-highlight .mention-ink");
        return mark && mark.textContent === "@Research" ? true : null;
      }, "composer mention mirror").then(() => true);
    }
    composer.focus();
    setReactValue(composer, "Hey @");
    await frame();
    composer.setSelectionRange(5, 5);
    composer.dispatchEvent(new Event("select", { bubbles: true }));
    return wait(
      () => document.querySelector(".mention-picker[role='listbox']"),
      "mention picker",
    ).then(() => true);
  }
  if (action === "settings") {
    chord(",", "Comma");
    return wait(
      () =>
        [...document.querySelectorAll(".modal [role='tab']")].find(
          (tab) => tab.textContent.trim() === arg,
        ),
      `settings tab ${arg}`,
    ).then((tab) => {
      tab.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, button: 0 }),
      );
      tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      tab.click();
      return wait(
        () => tab.getAttribute("aria-selected") === "true",
        `tab ${arg} selected`,
      ).then(() => {
        // A focus ring on the tab would show in every settings shot.
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
        return true;
      });
    });
  }
  throw new Error(`unknown state action ${action}`);
}

/** Two frames and a short pause, so layout and lazy images settle. */
function settle() {
  return new Promise((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setTimeout(resolve, 120)),
    ),
  );
}

/** Machine-checkable layout problems in the current state. */
function inspect() {
  const findings = [];
  const add = (kind, element, detail) => {
    const describe = (node) => {
      if (!node || node === document.body) return "body";
      const label =
        node.getAttribute("aria-label") ||
        node.getAttribute("title") ||
        (node.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
      const cls =
        typeof node.className === "string" && node.className
          ? "." + node.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "";
      return `${node.tagName.toLowerCase()}${cls}${label ? ` "${label}"` : ""}`;
    };
    if (findings.length < 60)
      findings.push({ kind, element: describe(element), detail });
  };
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  /** Hidden by itself or by any ancestor (hover-only toolbars sit at opacity 0). */
  const shown = (el) => {
    for (
      let node = el;
      node && node !== document.documentElement;
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0
      )
        return false;
    }
    return true;
  };
  const visible = (el) => {
    if (!shown(el)) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  };
  /** The part of an element that is really on screen after every clipping ancestor. */
  const onScreen = (el) => {
    const rect = visible(el);
    if (!rect) return null;
    let box = {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    };
    const cut = (other) => {
      box = {
        left: Math.max(box.left, other.left),
        top: Math.max(box.top, other.top),
        right: Math.min(box.right, other.right),
        bottom: Math.min(box.bottom, other.bottom),
      };
    };
    for (
      let node = el.parentElement;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      if (/(hidden|clip|auto|scroll)/.test(style.overflowX + style.overflowY))
        cut(node.getBoundingClientRect());
    }
    cut({ left: 0, top: 0, right: vw, bottom: vh });
    if (box.right - box.left < 1 || box.bottom - box.top < 1) return null;
    return {
      ...box,
      width: box.right - box.left,
      height: box.bottom - box.top,
    };
  };
  /** True when an ancestor clips this element (so it cannot spill on screen). */
  const clippedByAncestor = (el, rect) => {
    for (
      let node = el.parentElement;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      if (/(hidden|clip|auto|scroll)/.test(style.overflowX + style.overflowY)) {
        const box = node.getBoundingClientRect();
        if (rect.right > box.right + 1 || rect.left < box.left - 1) return true;
      }
    }
    return false;
  };

  if (document.documentElement.scrollWidth > vw + 1)
    add(
      "page-horizontal-scroll",
      document.body,
      `document is ${document.documentElement.scrollWidth}px wide in a ${vw}px window`,
    );

  const all = [...document.body.querySelectorAll("*")];
  for (const el of all) {
    if (
      el.closest(
        "[aria-hidden='true'], svg, canvas, .xterm, .sr-only, [data-ui-audit-ignore]",
      )
    )
      continue;
    const rect = visible(el);
    // Visually hidden helpers (1px boxes) are for screen readers, not layout.
    if (!rect || rect.width <= 1 || rect.height <= 1) continue;
    const style = getComputedStyle(el);

    if (
      (rect.right > vw + 1 || rect.left < -1) &&
      style.position !== "fixed" &&
      !clippedByAncestor(el, rect)
    )
      add(
        "past-window-edge",
        el,
        `spans x ${Math.round(rect.left)}..${Math.round(rect.right)} in a ${vw}px window`,
      );

    const ownText = [...el.childNodes].some(
      (node) => node.nodeType === 3 && node.textContent.trim(),
    );
    if (
      ownText &&
      /(hidden|clip)/.test(style.overflowX) &&
      style.textOverflow !== "ellipsis" &&
      el.scrollWidth > el.clientWidth + 2
    )
      add(
        "clipped-text",
        el,
        `text needs ${el.scrollWidth}px, box is ${el.clientWidth}px, no ellipsis`,
      );
  }

  const controls = [
    ...document.querySelectorAll(
      "button, a[href], input, select, textarea, [role='button'], [role='tab'], [role='menuitem']",
    ),
  ]
    .map((el) => ({ el, rect: onScreen(el), full: visible(el) }))
    .filter(
      (item) =>
        item.rect &&
        getComputedStyle(item.el).pointerEvents !== "none" &&
        !item.el.closest("[aria-hidden='true'], [data-ui-audit-ignore]"),
    );
  for (const { el, rect, full } of controls) {
    // A control half scrolled out of its list is not small, just clipped.
    const whole =
      Math.abs(rect.width - full.width) < 1 &&
      Math.abs(rect.height - full.height) < 1;
    if (whole && (full.width < 16 || full.height < 16))
      add(
        "tiny-target",
        el,
        `${Math.round(full.width)}x${Math.round(full.height)}px click target`,
      );
  }
  for (let a = 0; a < controls.length; a += 1) {
    for (let b = a + 1; b < controls.length; b += 1) {
      const one = controls[a];
      const two = controls[b];
      if (one.el.contains(two.el) || two.el.contains(one.el)) continue;
      const thumbOne = one.el.closest(".attachment-thumb");
      if (
        thumbOne &&
        thumbOne === two.el.closest(".attachment-thumb") &&
        ((one.el.classList.contains("attachment-thumb-button") &&
          two.el.closest(".attachment-thumb-actions")) ||
          (two.el.classList.contains("attachment-thumb-button") &&
            one.el.closest(".attachment-thumb-actions")))
      )
        continue;
      const w =
        Math.min(one.rect.right, two.rect.right) -
        Math.max(one.rect.left, two.rect.left);
      const h =
        Math.min(one.rect.bottom, two.rect.bottom) -
        Math.max(one.rect.top, two.rect.top);
      if (w <= 2 || h <= 2) continue;
      const smaller = Math.min(
        one.rect.width * one.rect.height,
        two.rect.width * two.rect.height,
      );
      // Only real collisions: the overlap covers a quarter of the smaller control.
      if ((w * h) / smaller < 0.25) continue;
      // Stacked layers (a dialog over the page) are fine; same-layer overlap is not.
      const top = document.elementFromPoint(
        Math.max(one.rect.left, two.rect.left) + w / 2,
        Math.max(one.rect.top, two.rect.top) + h / 2,
      );
      if (top && !one.el.contains(top) && !two.el.contains(top)) continue;
      add(
        "overlapping-controls",
        one.el,
        `overlaps ${two.el.tagName.toLowerCase()} "${(two.el.getAttribute("aria-label") || two.el.textContent || "").trim().slice(0, 30)}" by ${Math.round(w)}x${Math.round(h)}px`,
      );
    }
  }

  for (const actions of document.querySelectorAll(".attachment-thumb-actions")) {
    const actionsRect = visible(actions);
    if (!actionsRect) continue;
    const button = actions
      .closest(".attachment-thumb")
      ?.querySelector(".attachment-thumb-button");
    const buttonRect = button ? visible(button) : null;
    if (!buttonRect) continue;
    const coverage =
      (actionsRect.width * actionsRect.height) /
      (buttonRect.width * buttonRect.height);
    if (coverage >= 0.25)
      add(
        "image-actions-oversized",
        actions,
        `covers ${Math.round(coverage * 100)}% of image (${Math.round(actionsRect.width)}x${Math.round(actionsRect.height)} over ${Math.round(buttonRect.width)}x${Math.round(buttonRect.height)})`,
      );
  }

  for (const img of document.querySelectorAll("img")) {
    if (img.complete && img.naturalWidth === 0 && visible(img))
      add("broken-image", img, img.currentSrc.slice(0, 80) || "no src");
  }

  const errors = window.__uiAudit ? window.__uiAudit.errors.splice(0) : [];
  for (const message of errors)
    findings.push({ kind: "js-error", element: "window", detail: message });
  return findings;
}

/**
 * Verifies composer text width and caret x stay within 0.5px between mirror
 * shown and mirror hidden (composition), across Korean and English+@mention
 * drafts under both en and ko locales.
 */
async function inspectComposerStability(expectMirror) {
  const findings = [];
  const textarea = document.querySelector("textarea.composer-input");
  if (!textarea) {
    findings.push({
      kind: "composer-text-shift",
      element: "textarea.composer-input",
      detail: "composer textarea missing",
    });
    return findings;
  }
  const frame = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  const setReactValue = (el, value) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const TEXT_PROPS = [
    "boxSizing",
    "width",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "fontStretch",
    "fontVariant",
    "fontVariantLigatures",
    "fontKerning",
    "fontFeatureSettings",
    "lineHeight",
    "letterSpacing",
    "wordSpacing",
    "textRendering",
    "textTransform",
    "textIndent",
    "tabSize",
    "whiteSpace",
    "overflowWrap",
    "wordBreak",
    "direction",
    "textAlign",
  ];
  const measureTextarea = (el, value) => {
    const style = getComputedStyle(el);
    const taRect = el.getBoundingClientRect();
    const probe = document.createElement("div");
    probe.style.position = "fixed";
    probe.style.top = "0";
    probe.style.left = "0";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.overflow = "hidden";
    for (const prop of TEXT_PROPS) probe.style[prop] = style[prop];
    const textNode = document.createTextNode(value);
    const caret = document.createElement("span");
    caret.textContent = "\u200b";
    probe.append(textNode, caret);
    document.body.appendChild(probe);
    const probeRect = probe.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const width = [...range.getClientRects()].reduce(
      (sum, rect) => sum + rect.width,
      0,
    );
    const lastRange = document.createRange();
    lastRange.setStart(textNode, Math.max(0, value.length - 1));
    lastRange.setEnd(textNode, value.length);
    const endX =
      taRect.left + (lastRange.getBoundingClientRect().right - probeRect.left);
    const caretX =
      taRect.left + (caret.getBoundingClientRect().left - probeRect.left);
    probe.remove();
    return { width, endX, caretX };
  };
  const measureHighlight = (el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let width = 0;
    let lastNode = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent || node.textContent.length === 0) continue;
      lastNode = node;
      const nodeRange = document.createRange();
      nodeRange.selectNodeContents(node);
      for (const rect of nodeRange.getClientRects()) width += rect.width;
    }
    if (!lastNode) return { width, endX: el.getBoundingClientRect().left };
    const lastRange = document.createRange();
    lastRange.setStart(lastNode, Math.max(0, lastNode.textContent.length - 1));
    lastRange.setEnd(lastNode, lastNode.textContent.length);
    const endX = lastRange.getBoundingClientRect().right;
    return { width, endX };
  };

  const originalLang = document.documentElement.lang;
  const originalValue = textarea.value;
  const THRESHOLD = 0.5;
  const cases = [
    { label: "korean", text: "안녕하세요 한글 입력 테스트" },
    { label: "english-mention", text: "@Research please check draft" },
    { label: "mixed-mention", text: "@Research 안녕하세요 draft" },
  ];

  try {
    for (const lang of ["en", "ko"]) {
      document.documentElement.lang = lang;
      for (const sample of cases) {
        textarea.focus();
        setReactValue(textarea, sample.text);
        textarea.setSelectionRange(sample.text.length, sample.text.length);
        await frame();

        const mirror = document.querySelector(".composer-highlight");
        if (expectMirror && !mirror) {
          findings.push({
            kind: "composer-text-shift",
            element: "textarea.composer-input",
            detail: `${lang}/${sample.label}: expected .composer-highlight mirror while not composing`,
          });
          continue;
        }
        if (!expectMirror && mirror) {
          findings.push({
            kind: "composer-text-shift",
            element: "div.composer-highlight",
            detail: `${lang}/${sample.label}: unexpected .composer-highlight mirror in 1:1 chat`,
          });
          continue;
        }

        const taShown = measureTextarea(textarea, sample.text);
        const hlShown = mirror ? measureHighlight(mirror) : null;
        const visibleWidthShown = hlShown ? hlShown.width : taShown.width;
        const visibleEndXShown = hlShown ? hlShown.endX : taShown.endX;
        const caretXShown = taShown.caretX;

        textarea.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true, data: "" }),
        );
        await frame();

        const mirrorDuring = document.querySelector(".composer-highlight");
        if (mirrorDuring) {
          findings.push({
            kind: "composer-text-shift",
            element: "div.composer-highlight",
            detail: `${lang}/${sample.label}: mirror remained mounted during composition`,
          });
        }

        const taHidden = measureTextarea(textarea, sample.text);
        const visibleWidthHidden = taHidden.width;
        const visibleEndXHidden = taHidden.endX;
        const caretXHidden = taHidden.caretX;

        textarea.dispatchEvent(
          new CompositionEvent("compositionend", { bubbles: true, data: "" }),
        );
        await frame();

        const widthDelta = Math.abs(visibleWidthShown - visibleWidthHidden);
        const endXDelta = Math.abs(visibleEndXShown - visibleEndXHidden);
        const caretDelta = Math.abs(caretXShown - caretXHidden);
        const caretDrift = hlShown
          ? Math.abs(hlShown.endX - taShown.caretX)
          : 0;

        if (
          widthDelta > THRESHOLD ||
          endXDelta > THRESHOLD ||
          caretDelta > THRESHOLD ||
          caretDrift > THRESHOLD
        ) {
          findings.push({
            kind: "composer-text-shift",
            element: "textarea.composer-input",
            detail: `${lang}/${sample.label}: widthΔ=${widthDelta.toFixed(2)}px, endXΔ=${endXDelta.toFixed(2)}px, caretXΔ=${caretDelta.toFixed(2)}px, caretDrift=${caretDrift.toFixed(2)}px (limit ${THRESHOLD}px)`,
          });
        }
      }
    }
  } finally {
    document.documentElement.lang = originalLang;
    setReactValue(textarea, originalValue);
    textarea.setSelectionRange(originalValue.length, originalValue.length);
    await frame();
  }
  return findings;
}

/* ------------------------------------------------------------------------ */
/* Node side.                                                                */
/* ------------------------------------------------------------------------ */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function setSize(cdp, size) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: size.width,
    height: size.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.evaluate(() => window.dispatchEvent(new Event("resize")));
}

async function resetRosterAuditState() {
  localStorage.setItem("maru.pinned-agents", "[]");
  const api = window.maru && window.maru.notifications;
  if (!api) return;
  const current = await api.get();
  if (!current.mutedAgents || current.mutedAgents.length === 0) return;
  await api.save({ ...current, mutedAgents: [] });
}

async function reload(cdp) {
  await cdp.send("Page.reload", { ignoreCache: false });
  // The old document can answer pageReady before the reload replaces it.
  await sleep(150);
  await cdp.evaluate(pageReady);
}

async function runScenario(name, states, sizes, themes, options, mac) {
  const results = [];
  const scenario = SCENARIOS[name];
  const app = await launch({
    messages: scenario.messages,
    query: scenario.query ?? {},
  });
  try {
    const { cdp } = app;
    await cdp.send("Page.enable");
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: PAGE_INIT,
    });
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    for (const theme of themes) {
      await cdp.evaluate((value) => {
        const saved = JSON.parse(
          localStorage.getItem("maru.appearance") || "{}",
        );
        localStorage.setItem(
          "maru.appearance",
          JSON.stringify({ ...saved, theme: value }),
        );
      }, theme);
      for (const state of states) {
        await setSize(cdp, sizes[sizes.length - 1]);
        await reload(cdp);
        await cdp.evaluate(inspect); // drop load-time noise into the void
        let enterError = null;
        if (state.enter) {
          try {
            await cdp.evaluate(enterState, ...state.enter, mac);
          } catch (error) {
            enterError = String(error.message || error);
          }
        }
        for (const size of sizes) {
          await setSize(cdp, size);
          await cdp.evaluate(settle);
          if (state.hover) {
            const point = await cdp.evaluate((selector) => {
              const el = document.querySelector(selector);
              if (!el) return null;
              const scroller = el.closest(".thread-scroll");
              let rect = el.getBoundingClientRect();
              const bounds = scroller
                ? scroller.getBoundingClientRect()
                : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
              const visibleTop = Math.max(rect.top, bounds.top);
              const visibleBottom = Math.min(rect.bottom, bounds.bottom);
              if (visibleBottom - visibleTop < 12) {
                el.scrollIntoView({ block: "nearest" });
                rect = el.getBoundingClientRect();
              }
              const top = Math.max(rect.top, bounds.top);
              const bottom = Math.min(rect.bottom, bounds.bottom);
              const left = Math.max(rect.left, bounds.left);
              const right = Math.min(rect.right, bounds.right);
              return {
                x: left + (right - left) / 2,
                y: top + (bottom - top) / 2,
              };
            }, state.hover);
            if (point) {
              await cdp.send("Input.dispatchMouseEvent", {
                type: "mouseMoved",
                x: point.x,
                y: point.y,
              });
              await cdp.evaluate(settle);
            }
          }
          const findings = await cdp.evaluate(inspect);
          if (enterError)
            findings.unshift({
              kind: "state-not-reached",
              element: "window",
              detail: enterError,
            });
          const { data } = await cdp.send("Page.captureScreenshot", {
            format: "png",
          });
          if (state.composerStability && !enterError) {
            const stabilityFindings = await cdp.evaluate(
              inspectComposerStability,
              state.composerStability === "group",
            );
            findings.push(...stabilityFindings);
          }
          const file = shotName(name, state.id, size.id, theme);
          const png = Buffer.from(data, "base64");
          writeFileSync(path.join(options.out, "shots", file), png);
          const hash = createHash("sha256").update(png).digest("hex");
          let change = "new";
          if (options.baseline) {
            const old = path.join(options.baseline, "shots", file);
            if (existsSync(old))
              change =
                createHash("sha256").update(readFileSync(old)).digest("hex") ===
                hash
                  ? "unchanged"
                  : "changed";
          }
          results.push({
            shot: `shots/${file}`,
            scenario: name,
            state: state.id,
            size: size.id,
            viewport: `${size.width}x${size.height}`,
            theme,
            change,
            findings,
          });
          process.stdout.write(
            `${findings.length ? "!" : "."} ${file}${findings.length ? `  (${findings.length})` : ""}\n`,
          );
        }
        if (state.hover)
          await cdp.send("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: 0,
            y: 0,
          });
        if (state.id === "sidebar-pins")
          await cdp.evaluate(resetRosterAuditState);
      }
    }
  } finally {
    await app.close();
  }
  return results;
}

export function renderMarkdown(results, options) {
  const withFindings = results.filter((result) => result.findings.length);
  const lines = [
    "# UI audit",
    "",
    `${results.length} screenshots, ${withFindings.length} with machine findings.`,
    options.baseline
      ? `Baseline: ${path.relative(root, options.baseline)}. Changed: ${results.filter((r) => r.change === "changed").length}, new: ${results.filter((r) => r.change === "new").length}.`
      : "No baseline: every shot is new.",
    "",
    "Machine findings are hints, not verdicts. Look at the screenshot before",
    "calling something broken, and look at every changed shot even when it has",
    "no findings.",
    "",
  ];
  const byKind = {};
  for (const result of results)
    for (const finding of result.findings)
      byKind[finding.kind] = (byKind[finding.kind] ?? 0) + 1;
  if (Object.keys(byKind).length) {
    lines.push("## Findings by kind", "", "| kind | count |", "| --- | --- |");
    for (const [kind, count] of Object.entries(byKind).sort(
      (a, b) => b[1] - a[1],
    ))
      lines.push(`| ${kind} | ${count} |`);
    lines.push("");
  }
  lines.push("## Shots", "");
  for (const result of results) {
    lines.push(
      `### ${result.scenario} / ${result.state} / ${result.viewport} / ${result.theme} (${result.change})`,
      "",
      `![${result.state} ${result.viewport} ${result.theme}](${result.shot})`,
      "",
    );
    if (!result.findings.length) lines.push("No machine findings.", "");
    for (const finding of result.findings)
      lines.push(
        `- **${finding.kind}** ${finding.element.replace(/\|/g, "/")}: ${finding.detail}`,
      );
    if (result.findings.length) lines.push("");
  }
  return lines.join("\n");
}

function needsXvfb() {
  return (
    process.platform === "linux" &&
    !process.env.DISPLAY &&
    !process.env.WAYLAND_DISPLAY &&
    !process.env.MARU_UI_AUDIT_XVFB
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const { states, sizes, themes } = selectMatrix(options);
  if (options.list) {
    console.log(`states: ${states.map((s) => s.id).join(", ")}`);
    console.log(
      `sizes:  ${sizes.map((s) => `${s.id} (${s.width}x${s.height})`).join(", ")}`,
    );
    console.log(`themes: ${themes.join(", ")}`);
    console.log(`shots:  ${states.length * sizes.length * themes.length}`);
    return;
  }
  if (needsXvfb()) {
    const rerun = spawnSync(
      "xvfb-run",
      ["-a", process.execPath, ...process.argv.slice(1)],
      {
        stdio: "inherit",
        env: { ...process.env, MARU_UI_AUDIT_XVFB: "1" },
      },
    );
    process.exit(rerun.status ?? 1);
  }
  if (!options.skipBuild) {
    const build = spawnSync(
      "npm",
      ["run", "build", "-w", "@chaeyn/maru-desktop"],
      {
        cwd: root,
        stdio: "inherit",
      },
    );
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
  if (options.baseline && path.resolve(options.baseline) === options.out)
    throw new Error("--baseline must differ from --out");
  rmSync(options.out, { recursive: true, force: true });
  mkdirSync(path.join(options.out, "shots"), { recursive: true });

  const mac = process.platform === "darwin";
  const results = [];
  for (const scenario of Object.keys(SCENARIOS)) {
    const mine = states.filter((state) => state.scenario === scenario);
    if (mine.length)
      results.push(
        ...(await runScenario(scenario, mine, sizes, themes, options, mac)),
      );
  }
  writeFileSync(
    path.join(options.out, "report.json"),
    JSON.stringify({ createdAt: new Date().toISOString(), results }, null, 2),
  );
  writeFileSync(
    path.join(options.out, "report.md"),
    renderMarkdown(results, options),
  );
  const flagged = results.filter((result) => result.findings.length).length;
  console.log(
    `\n${results.length} shots, ${flagged} with findings -> ${path.relative(root, path.join(options.out, "report.md"))}`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
