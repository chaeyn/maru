# Prompt cache lifetime, December 2026

Issue #1663, spec [0064](../specs/0064-prompt-cache-hit.md#cache-lifetime-1663). The question: how long does a conversation's prompt cache stay useful, and which lifetime should Maru ask for? Before this work the lifetime was assumed. The bench sends its requests seconds apart and its fake cache never expires an entry.

## Method

Source is the `turn_usage` table of one real install, 2026-12-06 to 2026-12-10. The table is the one that spec 0076 replaced with `model_usage`, and this install had not yet taken that migration. It has one row per turn. Each row sums the provider's report of every request of the turn.

`apps/server/bench/cache-gaps.mjs` reads a `maru.db` read-only and sorts the rows of each conversation by time. For each row it takes the gap to the previous row of the same conversation and puts the row in a bucket (under 1, 1 to 5, 5 to 15, 15 to 60, and 60 minutes or more). It prints cache read and cache write as a share of input. It reads `model_usage` when the table exists and `turn_usage` otherwise, so the same command measures the per-request rows once the install has them.

```sh
node apps/server/bench/cache-gaps.mjs ~/.maru/maru.db agent opus,claude-opus-5-5
```

Only the `agent` wire and the two Claude model names are counted: 297 rows. The 43 Gemini rows on the same wire report no cache write and are left out. The 111 chat-completions rows report no cache counts and are left out. Cells are sums over rows, not means of ratios. A gap is the time between the two rows' stored times, so it is the real idle time plus the run time of the earlier turn.

## Measured

Kind `chat` (a person's turn, a retry, a bot-to-bot turn, a Worker's report), 274 rows.

| Gap since the previous turn | Turns | Share of later turns | Cache read / input | Cache write / input | Turns that read under half |
| --- | ---: | ---: | ---: | ---: | ---: |
| under 1 min | 22 | 8.4% | 77.0% | 23.0% | 8 |
| 1 to 5 min | 104 | 39.5% | 90.6% | 9.4% | 4 |
| 5 to 15 min | 67 | 25.5% | 91.9% | 8.1% | 2 |
| 15 to 60 min | 39 | 14.8% | 87.6% | 12.4% | 1 |
| 60 min or more | 31 | 11.8% | 81.3% | 18.7% | 5 |
| First turn of a conversation | 11 | | 80.8% | 19.2% | 2 |

Kinds that the bot or a schedule starts, 23 rows, 19 of them with a previous turn: all 19 came 15 minutes or more after the turn before, and 13 came after 60 minutes or more.

| Kind and gap | Turns | Cache read / input |
| --- | ---: | ---: |
| `routine`, 15 to 60 min | 3 | 86.5% |
| `routine`, 60 min or more | 6 | 88.1% |
| `check-in`, 15 to 60 min | 3 | 43.2% |
| `check-in`, 60 min or more | 7 | 73.8% |

What the numbers say:

- **40.3% of a person's returns (106 of 263) came 5 to 60 minutes after the last turn.** A 5-minute cache has expired for all of them. This is the group a 1-hour cache can keep warm. 11.8% came after more than an hour, and no cache of these lifetimes holds that.
- **There is no cliff at 5 minutes on this install.** The turns that came 5 to 15 minutes later read 91.9% of their input from the cache, as many as the turns that came 1 to 5 minutes later (90.6%). The read falls slowly: 87.6% at 15 to 60 minutes, 81.3% after an hour. This is what a 1-hour cache looks like. It is inferred, not proved, because the table does not say which lifetime the engine asked for. The Claude Agent SDK documents a 1-hour default for a Claude subscription and 5 minutes for an API key (setting `CLAUDE_CODE_PROMPT_CACHE_TTL`, in the SDK's settings schema), and the table does not say which kind of account made each row.
- **The write share is lowest at 5 to 15 minutes (8.1%) and highest after an hour (18.7%).** A turn after a long gap writes more because the cache was gone and the prefix was written again.
- Routines and check-ins have 19 turns, too few to read a rate from. All of them came 15 minutes or more after the turn before, so a 5-minute cache never helped them. A 1-hour cache would have helped the 6 of them that came within the hour.

## Not measured

- **The idle-gap bench (1, 5, 15, 60 minutes) against a real provider.** This machine has no API key for the Claude API in its environment, a run costs money, and nobody authorized spending. A fake model with an expiry would only measure the expiry that this repo wrote into it, so the bench is unchanged. The script above is the replacement: it measures real gaps of real use.
- **Per-request cold starts.** `turn_usage` has one row per turn, so a turn's first request, the one that meets the gap, cannot be separated from the warm requests that follow it in the same turn. The read shares above are therefore higher than the share of the first request, and the table cannot show the cost of one expired cache. The per-request rows of `model_usage` can. The same script reads them.
- **The cost side.** At Anthropic's published prices (write 1.25 times and read 0.1 times the input price for a 5-minute cache, write 2 times for a 1-hour cache), a 1-hour write costs 0.75 of an input token more per written token, and a read after a 5 to 60 minute gap saves 1.15 of an input token per prefix token. Whether the saving is larger depends on the written tokens of a turn against the prefix of its first request, and `turn_usage` cannot give that. The prices are from the provider's documentation, not measured here.
- **An API-key account.** Which accounts made the rows was not checked. Whether an API key's 5-minute cache cost the person on this install is not known.
- **The less-than-1-minute row.** Its read of 77.0% is lower than the rows after longer gaps. The data does not explain it. A guess is that quick follow-ups after a restart or a changed prompt start a new session.
- **Memory of a 1-hour live process.** A live Claude session now stays up for an hour in a conversation. The number of live sessions is capped at 6 and the least recently used one is closed when the cap is reached. Its memory use was not measured.
- Other providers: the chat completions wire reports no cache counts, the responses wire reports a read and no write, and OpenAI's retention was not tried.
- One install and one person over 5 days. Hermes measured 63% of interactive cache writes as rewrites after a 5 to 60 minute return on its own install. That number is not this install's.

## Decision

| Turn | Cache lifetime | Why |
| --- | --- | --- |
| A person's turn, a retry, a bot-to-bot turn, a Worker's report, a connect or resume | 1 hour | Measured: 40.3% of returns come 5 to 60 minutes later, and the read has no drop at 5 minutes. |
| A routine, a check-in, any other background call | 5 minutes | Nobody waits for it, and its gap is mostly over an hour (13 of 19), which no cache of these lifetimes holds. Weak evidence: 19 turns. |

The session keep-alive follows the same table: an SDK session is resumed within the lifetime that its last turn wrote with, and a live Claude process stays up for the lifetime of the turn that last used it. The lifetime is also set in the engine's environment (`CLAUDE_CODE_PROMPT_CACHE_TTL`), so an API-key account asks for a 1-hour cache on a person's turn and a subscription account asks for a 5-minute cache on a routine. The HTTP `messages` wire sends no `cache_control` at all, so it has no lifetime to set.

Run the script again when `model_usage` holds a week of per-request rows. If the first request after a 5 to 60 minute gap does not read from the cache, or the 1-hour writes cost more than the rewrites they save, change the one table (`turnCacheTtl` in `usage/model-usage.ts`).
