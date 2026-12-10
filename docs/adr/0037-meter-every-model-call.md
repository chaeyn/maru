# 0037. Meter every model call in one table

- Status: accepted
- Date: 2026-12-11
- Issue: #1658
- Related: spec [0075](../specs/0075-model-call-usage.md), spec [0064](../specs/0064-prompt-cache-hit.md), [ADR 0030](0030-claude-agent-sdk-for-api-key-accounts.md)

## Context

Spec 0064 added `turn_usage`: one row per usage report of a turn's own model requests, keyed by the turn and removed with it. The background calls (compaction, routing, permission review, SOUL proposals, catch-up, the skill loop) dropped their usage events. The cost that the Claude Agent SDK reports lived in a map in memory, so a restart lost it. No total could match a provider's bill.

## Decision

1. **One table, `model_usage`, holds every report.** A row has a kind from a closed list, the bot and conversation as plain text, an optional turn, the four token counts, and an optional cost. `turn_usage` is copied into it and dropped (migration 69).
2. **A turn's deletion keeps the counts.** `turn_id` is `ON DELETE SET NULL`, and the bot and conversation have no foreign key, so deleting a bot or a conversation does not change last month's totals. Rows hold counts, ids, and model names, and no message text.
3. **Every model call outside a turn goes through `meteredStream`.** A test fails when another server file calls `provider.stream`, so a new background call cannot skip the count.
4. **Cost is a column, not a second store.** The SDK provider puts its cost on the `usage` event, a Worker on the SDK writes its own `worker` rows, and `readSpend` sums the rows that carry a cost.

## Consequences

- The table grows by one row per model request, about 100 bytes each. A busy primary with 1,000 requests a day adds about 36 MB a year. No retention limit is set yet.
- A new kind needs a migration that widens the `CHECK` list of `model_usage.kind`. A test keeps the list of the table and the protocol's `USAGE_KINDS` the same.
- The per-turn sum in `conversation.read` reads only rows with the turn's id, so background calls do not change it.
