# 0050 — Korean UI

Status: accepted

## Goal

The desktop app speaks Korean as well as English, chosen in Settings, without a restart.

## User stories

- A person whose Mac is set to Korean opens Maru and sees Korean everywhere the app writes text.
- A person who prefers English on a Korean Mac picks English in Settings → General → Language.
- Bot replies, server error messages, and names stay exactly as sent.

## Scope

- Settings → General → Language: System (default), English, 한국어. System follows the first preferred
  language of the computer (`ko` → Korean, anything else → English).
- The choice is stored locally (`maru.language` in the renderer, `language.json` in the app's user data
  folder for the main process). Every window follows a change at once through the storage event; the main
  process rebuilds the app menu.
- Every user-facing string in the renderer, the app menu, and native dialogs goes through the i18n layer.
- Dates, times, numbers, lists, and relative times use the chosen language. When the system locale has the
  same language (for example `en-GB`), its regional formats are kept.

Non-goals: other languages, translating server-sent text, the `maru` CLI, Maru Server, and the docs.

## Design

`apps/desktop/src/shared/i18n/` holds a small layer with no dependency:

- `core.ts`: languages, preference resolution, `{name}` interpolation, plural messages `{ one, other }`
  chosen with `Intl.PluralRules`, the translator, and the missing-key check.
- `messages/<area>.ts`: one catalog per area, English and Korean side by side, made with
  `defineMessages(en, ko)`. Keys start with the area name. The Korean half is typed against the English
  keys, so a typo is a type error.
- `catalog.ts` merges the areas; `MessageKey` is the union of every English key, so `t('nope')` does not
  type-check.
- `runtime.ts` / `index.ts`: the current language for the process, `t()`, and the `Intl` helpers.

The renderer adds `renderer/i18n/index.ts`: the language store (localStorage, storage events, the
`languagechange` event for System) and `useT()`, which subscribes a component so it re-renders when the
language changes. The preload exposes `maru.language.set()`; the main process stores the preference and
relabels the menu.

A missing Korean message falls back to English at run time. `catalog.test.ts` lists missing keys (must be
none), keys Korean has that English does not, placeholder mismatches, untrimmed text, and Korean sentences
in the formal or plain style.

## Copy

Korean follows DESIGN.md § Language and copy: 해요체 for sentences, nouns for labels, product names as is.

## Glossary

Product terms are proper nouns and stay in English in every language. Ordinary words are translated.

- Keep in English: Maru, Maru Server, Worker, Routine, Connector, Hook, Models, Task models, the task model tiers (Fast, Standard, Deep, Visual, Default), Send now, Bot computer, and approval card names that docs reference as fixed labels.
- Translate: 봇, 팀, 메모리, 노트, 설정, 기기, 대화, 첨부, 사용량, 업데이트.
- The machine that runs Maru Server is the 주 기기 (English: main device), never "메인 서버" or "주 서버" (spec [0038](0038-main-device.md#goal)).
- Korean sentences use the English term as is, followed by a Korean particle chosen by how the term is read ("Worker를 시작했어요", "Routine이 실행됐어요"). Plural "s" follows the English UI in headings and buttons; sentences use the singular term.
- `catalog.test.ts` fails when a Korean message contains a translated form of a term ("워커", "루틴", "커넥터", "후크", "훅").

## Test plan

- Unit: language resolution, interpolation, plurals, fallback, locale tags, catalog completeness.
- Renderer: the store switches rendered text at once, follows another window, and tells the main process;
  the Language picker offers System, English, and 한국어.
- Main: the stored preference survives a restart; the app menu is labelled in Korean.
- `npm run ui:audit` shoots every state in English and Korean (`--langs`), light and dark. Korean shots
  enter each state in English and then switch the language live, which also exercises the live switch. The
  sweep writes `untranslated.md`, a list of English text left in Korean shots, to review.

## Open questions

- Settings → Usage keeps English strings until the per-device usage rows (#1019) land, to avoid a conflict.
