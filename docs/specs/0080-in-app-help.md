# 0080 — In-app help and What's new

Status: accepted.

## Goal

A person can find help without leaving the app, and sees what changed once
after an update, without a forced update (issue #1669). The user guides from
PR #1703 (`docs/guide`, `docs/ko/guide`) stay the single source for how-to
text; this adds the doors to them.

## Help menu

In order, on every platform, in English and Korean:

1. **Getting Started** reopens the Get started checklist in the main window.
2. **Maru Guides** opens `docs/guide/README.md` in the browser.
3. **Keyboard Shortcuts** opens a dialog listing the app and tab chords for
   the platform. It reuses the label helpers the command palette uses, so a
   changed chord changes in both places.
4. **What's New** opens the release notes of the running version.
5. a separator, then **Send Feedback…** (spec 0072).

Items 1, 3 and 4 are menu actions (`get-started`, `shortcuts`, `whats-new`)
that always go to the main window, even from a pop-out window. **Keyboard
shortcuts** and **What's new** are also in the command palette (Open group).

## Release notes

`support.json` already carries `notes` for the latest release. The main
process keeps them as `releaseNotes` in the updater snapshot when the running
version equals `latest`, and empty otherwise. No new feed, network call, or
protocol method.

## After an update

The main window remembers the last version it showed in `localStorage`
(`maru.whatsNew.seenVersion`).

- No remembered version (first run): remember the current one, show nothing.
- Remembered version differs and notes exist: show the What's new dialog once
  and remember the current version.
- Remembered version differs and notes are not available (offline, no notes):
  show nothing and keep the old value, so the next launch can still show it.
- Same version: nothing.

The dialog is dismissable and never blocks work or forces a restart.

## Non-goals

- No in-app rendering of the guides; they open in the browser.
- No per-feature tours.

## Test plan

- `app-menu.test.ts`: Help items, order, and the action each sends.
- `feed.test.ts`, `gate.test.ts`: notes only for the running latest version.
- `whatsNew.test.ts`: first run, update, no notes, same version, storage.
- `HelpDialogs.test.tsx`: shortcuts per platform, notes, empty notes, dismiss.
- `scripts/ui-audit.mjs` states `help-shortcuts` and `help-whats-new`.
