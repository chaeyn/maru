# 0081. Answering approvals away from the Mac

- Status: accepted (with first implementation)
- Issue: #1670

## Goal

A person who is away from the Mac can still answer a bot's approval in time, and an approval nobody answered leaves a clear note and a way to try again. Approvals stay exactly as strict as on the Mac: the same binding, a server-side expiry, and only the person may answer.

## User stories

- A person sets how long one bot's approvals wait: `maru bot set scout --approval-minutes 45`. The bot's next approval expires 45 minutes after it was raised instead of 10. `--approval-minutes default` goes back to 10.
- The person answers from the phone. The phone is a paired `client` device (spec 0027 pairing, the mobile client of #1639), and the answer goes through the same `approval.resolve` as the Mac. The audit row names the phone.
- Nobody answers in time. The conversation gets one line: "Approval expired after 45 min with no answer: Send the weekly report. Nothing ran. Reply to Scout to try again." The bot's waiting tool call returns a result that says nothing ran and tells it to ask again once the person replies.

## Who may answer

`approval.resolve` answers only for the person: the local CLI on the server's own machine, or a paired `client` device (the desktop app or the phone). A bot turn and a joined computer are refused with `forbidden`, the same rule as `server.update`. Before this change a joined computer could answer, which a phone does not need and a Worker machine should not have.

There is no other way to answer. In particular, the server does not send an approve link or button through a messaging connector (Slack, mail): a link answers for whoever holds it, so it would be weaker than a paired device's key. A connector may later carry a reminder that an approval waits, with no way to answer from it.

## Design

### Approval window

- `bots.approval_minutes` (migration 71) holds the window, 1 to 60 minutes, or NULL for the default of 10.
- `Bot.approvalMinutes` is present only when it is not the default. `bot.update { approvalMinutes }` takes 1 to 60, or null to reset. Setting 10 is stored as NULL.
- Every approval a bot raises takes its `expiresAt` from the bot's window when it is raised: tool calls, settings calls, device commands, run cards, and drafts. An approval already waiting keeps its expiry when the window changes.
- 60 minutes is the cap because a tool approval holds the bot's turn open while it waits. The `maru` CLI inside a turn waits 60 minutes and 15 seconds, so the server's expiry always answers first.
- Secret cards (spec 0053) keep their own 10 minutes.

### On expiry

The server's expiry timer, or the next `approval.list`, denies the request as `expired`, as before. In the same transaction it now also writes:

- an `event` message (`type: "approval-expired"`, unread) in the approval's conversation, with the window in minutes, the summary, and "Nothing ran. Reply to <bot> to try again.", and a `notice` event so the person sees it when they come back;
- for a waiting tool call, the result `APPROVAL_EXPIRED`: "The approval expired before the person answered, so nothing ran. Tell them what was waiting, and ask again once they reply." Settings calls and device commands return the same sentence in their `forbidden` error.

A deny by the person and a cancelled turn write no note.

## Not in this change

- The app does not show the window yet; the CLI and the Maru bot set it. A row in Bot info follows with the mobile client.
- Push notifications to the phone. The mobile client shows waiting approvals when it is open.

## Test plan

- A bot with a 30-minute window raises a tool approval whose `expiresAt` is 30 minutes after `createdAt`; it is still pending one millisecond before and expires at that time. The tool does not run, the bot's tool result is `APPROVAL_EXPIRED`, the conversation has one `approval-expired` line naming 30 minutes and the bot, and the audit has `tool.expire`. Resetting to null drops `approvalMinutes` from the bot.
- `bot.update` with 45 is stored and a run card then expires 45 minutes after it was raised; 61 is `invalid_params`.
- `approval.resolve` from the bot's own turn token and from a joined computer is `forbidden` and the approval stays pending; a paired phone allows it, `decidedBy` is the phone, and the command runs once; the local CLI denies one.
- `maru bot set --approval-minutes` takes 1 to 60 and `default`, refuses 0 and 61, and is refused on `bot add`.
- Migration 71 is listed and the schema version is 71.
