# 0044. Knip in `npm run check`

- Status: accepted
- Date: 2026-12-12
- Issue: #1648
- Related: [plan](../plans/2026-12-code-size.md), [ADR 0012](0012-faster-ci-tooling.md)

## Context

Issue #1648 asks to cut the code size. The plan found unused files and exports nobody reads, and nothing stops new ones from landing.

## Decision

Add `knip` as a root dev dependency and run it as `npm run knip` in the `static` group of `npm run check`. `knip.jsonc` sets the entry points of the Electron main process, preload, renderer, the server CLI, the voice worker threads, and the scripts. It reports only unused files and exports (`include`), not dependencies, so workspace linking does not fail the step.

A new unused file or export fails CI. An export that only a test reads counts as used, because tests are entry points. Code reached only by a string at run time needs an entry in `knip.jsonc`, not an `ignore`.

## Consequences

- The step adds a few seconds to `static`.
- The dev dependency is not shipped, so `notices` do not change.
