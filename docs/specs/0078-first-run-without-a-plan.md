# 0078. First run without a paid plan, and import during setup

- Status: accepted
- Date: 2026-12-11
- Issue: [#1673](https://github.com/chaeyn/maru/issues/1673)
- Related: spec [0019](0019-model-accounts.md) (model accounts), spec [0032](0032-get-started-and-bot-templates.md) (Get started), spec [0041](0041-agent-history-import.md) (import), spec [0077](0077-person-name.md) (the name field in Get started)

## Goal

A person with no paid plan gets a first answer during setup, and a person who already used Claude Code, Codex, or Grok Bot is offered their history in the same place.

## Design

### Where it shows

Get started has two optional offers under the step list and above the name field. Each shows only when it has something to offer. Neither blocks a step, and neither changes when the steps count as done.

### A model on this computer

The app probes two OpenAI-compatible endpoints on the loopback address, with a 1.5 second limit each: Ollama at `127.0.0.1:11434` and LM Studio at `127.0.0.1:1234`, both through `GET /v1/models`. A host that answers with at least one model is a local model host.

The offer shows only while no model account is ready and only when Maru Server runs on this computer (its address is a loopback address), because the server is the one that calls the endpoint. It reads "Use a model on this computer", names the host and its first model, and has one button, **Use Ollama** or **Use LM Studio**.

The button adds an account through the existing `account.add { kind: "api-key", provider: "openai-compatible", baseUrl }` with the id `local-ollama` or `local-lm-studio`, then runs `account.test`. These servers take no key, so the app sends the placeholder `local`; it is not a secret. No new method is added and the server is unchanged. The account then counts as the connected model account, and the first bot answers on it.

### Import

The app checks for the default Claude Code and Codex folders (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, or `~/.claude`, `~/.codex`) and for a single Grok Bot data folder, using the same lookup as Settings → Import. A folder counts only when it is a real directory. Nothing is read from inside it.

The offer reads "Bring your history from Claude Code and Codex" (the detected names) with the buttons **Choose what to import**, which opens Settings → Import, and **Not now**. Not now hides it for this run of Get started only. The import itself is unchanged (spec 0041): read-only on the source, repeatable, no secrets.

### Not in this change

A hosted free tier. Pointing the app at a model server on another computer. Installing Ollama or LM Studio. Detecting other agents' folders.

## Test plan

- Detection: the model list parses; a host that is down, slow, or answers with no models is left out; a folder that is missing, a file, or a symlink is not detected.
- Get started: the local model offer shows only with a loopback server and no ready account, adds the account with the right base URL, and tests it; the import offer opens Settings → Import and hides on Not now; neither shows with nothing detected.
- `npm run ui:audit` state `get-started-offers`, in en and ko.
