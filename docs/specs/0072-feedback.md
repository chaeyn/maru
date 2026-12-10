# 0072 — Feedback button

Status: accepted.

## Goal

A person who hits a problem in the desktop app can report it in one step,
with the logs and a picture of the window that a maintainer needs, and can
see everything that leaves the machine before it does (issue #1645).

## Entry points

- **Help → Send Feedback…** in the app menu, on every platform.
- **Send feedback** in the command palette (Open group).
- A **Send feedback** button in its own Feedback group in Settings → Updates,
  under the installed version. It shows even when updates are unavailable.

All three open the same dialog in the main window.

## The dialog

- **What happened**, a text field. Send stays off until it has text.
- **Attach recent logs**, a checkbox, on by default.
- **Attach a screenshot of this window**, a checkbox, on by default.
  Turning it off removes the screenshot from what is sent.
- **What will be sent**, a collapsed section. Opened, it shows the app and
  server versions, each log exactly as it will be saved (already redacted),
  and the screenshot. Turning a checkbox off removes that part from the
  preview too.
- **Send** and **Cancel**.

The screenshot is taken before the dialog opens, so it shows the window the
person was looking at, not the dialog.

## What is collected

`FeedbackDraft` is built in the main process when the dialog opens.

| Part | Source |
| --- | --- |
| Versions | App version and build, platform and arch, and the paired server's version when known. |
| `main.log` | Lines of the app's `main.log` (and `main.1.log` after a rotation) from the last 30 minutes, at most 400 lines. Renderer `console` warnings and errors are written to `main.log` under the `renderer` scope, so this covers both processes. |
| `daemon.log` | The last 200 lines of `$MARU_HOME/logs/daemon.log` (default `~/.maru/logs`) when that file exists on this machine, which is the case when the paired server or a joined device daemon runs here. A server on another machine is not reached. That would need a new protocol method, added as a feature under [spec 0048](0048-joint-update.md#feature-lists). |
| Screenshot | `webContents.capturePage()` of the main window, as PNG. Never the whole screen. |

Every log line is redacted before it reaches the preview:

- the secrets already masked in `main.log` (Cloudflare Access keys,
  credential headers, `token=`/`secret=`/`password=` pairs, private keys);
- well-known token shapes (`ghp_…`, `github_pat_…`, `sk-…`, `AKIA…`,
  `xox?-…`, JWTs), the same set the server masks in stored device text;
- email addresses become `<email>`;
- this machine's host name, the paired server's host, private-network host
  names (`*.local`, `*.lan`, `*.internal`, `*.ts.net`) and non-loopback IPv4
  addresses become `<host>`;
- the home folder becomes `~`.

The preview shows the redacted text, so the person sees exactly what is
saved.

## Destination

Sending goes through one interface:

```ts
interface FeedbackDestination {
  deliver(bundle: FeedbackBundle): Promise<FeedbackResult>
}
```

The first destination, `githubIssueDestination`, does two things:

1. Saves the chosen parts to a new folder `Maru feedback <timestamp>` in the
   person's Downloads folder and shows it in the file manager.
2. Opens `https://github.com/chaeyn/maru/issues/new` in the default browser,
   prefilled with a title from the first line of the text, the text, the app
   and server versions, and a line that names the saved files and asks the
   person to drag them into the issue.

GitHub has no anonymous upload, so the files cannot travel in the URL. The
person reviews and submits the issue themselves in the browser, so the app
publishes nothing on its own and the approval path in PRODUCT.md §4 does not
apply. A server-side endpoint can later replace this destination without
changing the dialog.

The dialog closes on success and a toast names the saved folder. A failure
keeps the dialog open and shows a toast.

## Non-goals

- Uploading files anywhere.
- Logs of a server on another machine (see above).
- Feedback from pop-out pane windows. The menu item targets the main window.

## Test plan

- Unit tests for redaction, the time-window log cut, the bundle, the issue
  URL, and the folder written by the GitHub destination.
- Renderer tests for the dialog: defaults, the preview, removing the
  screenshot and logs, sending what is chosen, and the error toast.
- `npm run ui:audit` states `feedback` and `feedback-preview`.
