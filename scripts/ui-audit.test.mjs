import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STATES,
  SIZES,
  enterState,
  parseArgs,
  renderMarkdown,
  selectMatrix,
  shotName,
} from "./ui-audit.mjs";

test("parseArgs keeps the defaults and reads lists", () => {
  const defaults = parseArgs([]);
  assert.equal(defaults.skipBuild, false);
  assert.equal(defaults.only, null);
  assert.match(defaults.out, /\.ui-audit[/\\]latest$/);
  const options = parseArgs([
    "--skip-build",
    "--only",
    "chat, palette",
    "--sizes",
    "min",
    "--themes",
    "dark",
  ]);
  assert.equal(options.skipBuild, true);
  assert.deepEqual(options.only, ["chat", "palette"]);
  assert.deepEqual(options.sizes, ["min"]);
  assert.deepEqual(options.themes, ["dark"]);
  assert.throws(() => parseArgs(["--nope"]), /unknown option/);
  assert.throws(() => parseArgs(["--only"]), /needs a value/);
});

test("selectMatrix filters and rejects unknown names", () => {
  const all = selectMatrix(parseArgs([]));
  assert.equal(all.states.length, STATES.length);
  assert.equal(all.sizes.length, SIZES.length);
  const some = selectMatrix(parseArgs(["--only", "chat", "--sizes", "min"]));
  assert.deepEqual(
    some.states.map((state) => state.id),
    ["chat"],
  );
  assert.deepEqual(
    some.sizes.map((size) => size.id),
    ["min"],
  );
  assert.throws(
    () => selectMatrix(parseArgs(["--only", "nope"])),
    /unknown state: nope/,
  );
});

test("every state has a unique id and a known scenario", () => {
  const ids = STATES.map((state) => state.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const state of STATES)
    assert.ok(["default", "long", "group"].includes(state.scenario), state.id);
  const live = STATES.find((state) => state.id === "group-live-reply");
  assert.equal(live?.scenario, "group");
  assert.deepEqual(live?.enter, ["group-live"]);
  const pins = STATES.find((state) => state.id === "sidebar-pins");
  assert.equal(pins?.scenario, "default");
  assert.deepEqual(pins?.enter, ["roster"]);
  const mention = STATES.find((state) => state.id === "group-mention");
  assert.equal(mention?.scenario, "default");
  assert.deepEqual(mention?.enter, ["group-mention"]);
  const mentionComposer = STATES.find(
    (state) => state.id === "group-mention-composer",
  );
  assert.equal(mentionComposer?.scenario, "default");
  assert.deepEqual(mentionComposer?.enter, ["group-mention-composer"]);
  assert.equal(mentionComposer?.composerStability, "group");
  const chat = STATES.find((state) => state.id === "chat");
  assert.equal(chat?.composerStability, "one-to-one");
  const singleImg = STATES.find((state) => state.id === "chat-image-single");
  assert.equal(singleImg?.scenario, "default");
  assert.deepEqual(singleImg?.enter, ["bot-image", 4]);
  const gridImg = STATES.find((state) => state.id === "chat-image-grid");
  assert.equal(gridImg?.scenario, "default");
  assert.deepEqual(gridImg?.enter, ["bot-image", 5]);
});

test("group-live waits for the group typing row instead of data-streaming", async () => {
  assert.doesNotMatch(enterState.toString(), /data-streaming/);
  let clicked = false;
  let typingReady = false;
  const button = {
    getAttribute: (name) => (name === "aria-label" ? "Desk, 2 bots" : null),
    click: () => {
      clicked = true;
      setTimeout(() => {
        typingReady = true;
      }, 25);
    },
  };
  const typingRow = {
    getAttribute: (name) =>
      name === "aria-label" ? "Chief of Staff is typing" : null,
    textContent: "Chief of Staff is typing",
  };
  const thread = {
    get textContent() {
      return typingReady
        ? "What did we decide about the shared notes? Chief of Staff is typing"
        : "What did we decide about the shared notes?";
    },
    querySelectorAll: (selector) =>
      selector === ".typing-row[role='status']" && typingReady
        ? [typingRow]
        : [],
  };
  const previousDocument = globalThis.document;
  globalThis.document = {
    querySelectorAll: (selector) => (selector === "button" ? [button] : []),
    querySelector: (selector) =>
      selector === ".thread-scroll" && clicked ? thread : null,
  };
  try {
    assert.equal(await enterState("group-live"), true);
    assert.equal(clicked, true);
    assert.equal(typingReady, true);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("renderMarkdown lists findings by kind and every shot", () => {
  const results = [
    {
      shot: `shots/${shotName("default", "chat", "min", "dark")}`,
      scenario: "default",
      state: "chat",
      size: "min",
      viewport: "640x400",
      theme: "dark",
      change: "changed",
      findings: [
        { kind: "past-window-edge", element: "div.a|b", detail: "too wide" },
      ],
    },
    {
      shot: "shots/x.png",
      scenario: "default",
      state: "palette",
      size: "min",
      viewport: "640x400",
      theme: "dark",
      change: "unchanged",
      findings: [],
    },
  ];
  const markdown = renderMarkdown(results, { baseline: null });
  assert.match(markdown, /2 screenshots, 1 with machine findings/);
  assert.match(markdown, /\| past-window-edge \| 1 \|/);
  assert.match(markdown, /default__chat__min__dark\.png/);
  assert.match(markdown, /div\.a\/b: too wide/);
  assert.match(markdown, /No machine findings\./);
});
