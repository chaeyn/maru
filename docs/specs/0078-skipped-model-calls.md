# 0078. Skipped model calls: routine pre-check, connector fingerprint, and the saving

- Status: accepted (with the implementation PR)
- Date: 2026-12-11
- Issue: [#1690](https://github.com/chaeyn/maru/issues/1690)
- Related: spec [0002](0002-routines-and-briefings.md) (routines), spec [0037](0037-bot-speaks-first.md) (check-ins, issue #1659), spec [0076](0076-model-call-usage.md) (model usage), spec [0048](0048-joint-update.md) (feature lists), spec [0003](0003-approvals-and-safety.md) (approvals)

## Goal

A routine or a check-in that has nothing to do makes no model call, and the person can see that it was skipped and how many calls that saved.

## User stories

- My routine "Check the inbox" every 15 minutes carries the pre-check `test -s ~/inbox/new`. When the file is empty the run shows as skipped in Activity and the bot never talks to the model.
- A mail connection of my bot needs sign-in again. The bot's next check-in fires and tells me, even though nothing was said in the chat.
- Settings → Usage says "Skipped with no model call: 15 check-ins, 4 routine runs".

## Scope

| In | Out |
| --- | --- |
| An optional shell pre-check on a routine, set by a person | A pre-check that reads a connector (needs the approval path for a tool call outside a turn) |
| Connector state in the check-in fingerprint | Polling a connector's remote data for new items |
| A `skipped_calls` row for each skipped check-in and each pre-check skip, and a count in `usage.tokens` | A token estimate of the saving, an editor for the pre-check in the app |

## Design

### Routine pre-check

`routines.precheck` is a nullable shell command of 1 to 1,000 characters. `routine.create` and `routine.update` take `precheck` (`null` clears it), and `Routine.precheck` is present only when one is set. `maru routine add|edit` take `--precheck <command>` and `--no-precheck`.

Only a person sets it. A bot caller that sends `precheck` gets `forbidden`, because the command runs on the server without a turn and so without the approval path.

When a due routine has a pre-check, the scheduler claims the run as usual (a `running` row, the next run moved on), then runs `sh -c <command>` with the bot's folder as the working directory, no stdin and output, a minimal environment (`PATH`, `HOME`), and a 30-second limit that kills it.

- Exit code 3 (`PRECHECK_SKIP_EXIT`) means nothing changed. The run ends as `skipped`, with `ended_at` set, a `routine.run` and a `routine` event, and no turn and no model call. `failures` does not change.
- Any other result (exit 0 or another code, a timeout, a command that cannot start) starts the turn. A broken pre-check costs a call, never a missed event.

`routine.run` (Run now) never runs the pre-check. The person asked for the run.

A `skipped` status already means "missed for an hour or more" (the server was off). It now also means "pre-check said nothing changed". The desktop shows `skipped` as the routine's last status either way.

### Connector fingerprint

The check-in fingerprint (spec 0037) gets one more part: a hash over every connector's id and enabled flag and every connection's id, state, and tool list. A connection that moves to `needs_auth` or `error`, a connector that is switched off, or a changed tool list makes the next check-in fire. A refresh that fetches the same tools changes nothing. The server does not read a connector's remote data, so a new mail in an inbox does not fire a check-in by itself; a pre-check can cover that.

### Skipped calls

Migration 70 adds `routines.precheck` and `skipped_calls` (`id`, `kind` `check-in` or `routine`, `bot_id`, `routine_id`, `created_at`). A check-in that skips for an unchanged fingerprint and a routine run that a pre-check skips each write one row. A check-in that skips because a turn is running writes none, because no call was saved by a check. Rows older than 400 days are deleted. Like `model_usage`, the rows keep no foreign key, so a deleted bot keeps its count.

`usage.tokens` gets an optional `skipped` list: per bot and kind, `calls` skipped in the period. A server without it leaves the field out and the app shows no line.

### Desktop

Settings → Usage shows one quiet line under the Tokens header row when `skipped` has calls: "Skipped with no model call: N check-ins, M routine runs". The app does not guess tokens saved.

## Security and approvals

A pre-check is a shell command that Maru Server runs by itself, so only a person can set it, from the CLI or a client. A bot cannot create or change one, and a prompt injection cannot add one. The command runs with the bot's folder as its directory and without the server's environment, but it is not sandboxed: it has the server user's file access. Rows hold counts and ids, no text.

## Test plan

- Server: a pre-check that exits 3 makes no model call, ends the run as `skipped`, writes one `skipped_calls` row, and moves the next run on; any other verdict runs the turn; a routine without a pre-check never runs one. The shell runner maps exit 3 to skip and everything else to run, runs in the bot's folder, and does not pass the server's environment.
- Server: `routine.create` and `routine.update` store, change, and clear `precheck`; a bot caller is refused.
- Server: a skipped check-in writes a row; a connection changing state or tool list fires the next check-in; an unchanged one does not.
- Server: `usage.tokens` counts skipped calls per bot and kind within the period, and the result without `skipped` still parses.
- CLI: `--precheck` and `--no-precheck`.
- Desktop: the skipped line shows the sums and is absent without `skipped`.

## Open questions

1. A pre-check that reads a connector, through the approval path.
2. An editor for the pre-check in the routine dialog.
3. Fire a check-in on new data from a connector (needs polling or a push).
