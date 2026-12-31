# Changelog

## 3.0.0

- Fixed Puffer Party showing no answers. The userscript sandbox hid the game's connection from the script, so the hooks now run inside the page.
- Fixed answers from the dataset and public sheets being lost after a page reload.
- Fixed Alt+Enter on the number pad submitting the answer instead of filling it.
- New window design with a top pick card, rarity tier filters, compact answer rows and a settings view.
- Added Alt+Enter to fill and cycle picks, Alt+K to hide, and a flashing border on your turn.
- Answers refused by a room are hidden for that category.
- Top picks no longer come from answers only a few players typed when better ones exist.
- Raised the Groq response limit so GPT-OSS models return complete answers.

## 2.2.0

- Fixed Lexicon chapter registration so the userscript initializes without a missing-function error.
- Fixed scored archive parsing to recognize the archive's rarity IDs.
- Restored immediate archive-sample suggestions when full archive downloads fail or time out.
- Restored Puffer Party lookups from Words & Language chapters, Daily submission counts, public pack reveal sheets, and previously visited pack sheets.
- Restored migration of answer history, Party answers, and archive indexes from the previous helper.
- Kept full answer sheets in a bounded in-memory cache while keeping the saved browser database compact.
- Improved source ordering so AI candidates stay below published and historical answers when scores do not decide the order.
- Added optional Groq answer generation with strict JSON output on supported models, manual generation, and opt-in automatic fallback.
- Kept Groq disabled by default and labelled generated candidates as unverified AI suggestions.
- Added draggable positioning for both the open panel and minimized launcher.
- Improved archive download limits, diagnostics, and cache clearing for migrated data.

## 2.1.0

- Restored starter reveal lookups for all supported public packs.
- Reused Party answers learned under other recognized restrictions when they still satisfy the current rule.
- Updated Party suggestions in place when accepted answers change, without restarting archive lookups.
- Added an optional Groq fallback with manager-stored API keys, manual generation, and opt-in automatic generation.
- Clearly labels AI-generated candidates and keeps them below verified and historical sources.
- Refined the panel styling and kept the AI settings collapsed by default.

## 2.0.3

- Party suggestions now use indexed archive samples immediately, even if full archive downloads fail.
- Restored Words & Language chapter lookups for matching Puffer Party categories.
- Added migration from the previous helper's answer cache, Party answers and archive index.
- Party lookups now update progressively as each source finishes.
- Historical samples remain available when archive expansion times out or is blocked.
- Added per-source diagnostics for Party recovery.

## 2.0.2

- Avoid restarting Puffer Party lookups when only the used-answer list changes.
- Update the visible suggestions in place as answers are accepted.
- Save the answer database only when a new Party answer is learned.
- Replace repeated full-database serialization during cache trimming with a single-pass size-bounded save.
- Yield between historical dataset batches so the game can keep responding.
- Add retry cooldowns after dataset and archive failures.
- Increase the archive-index request timeout and report timeout errors clearly.
- Remove the duplicate Party polling timer.
- Preserve the existing local answer database during the update.

## 2.0.1

- Show the active Puffer Party category immediately while lookups run.
- Keep the Party status message visible while the Daily Dive dataset downloads.
- Refresh the visible suggestion card after each lookup source finishes.
- Explain when no saved or historical examples exist for a Party category.

## 2.0.0

- Rebuilt the userscript with a new implementation and project identity.
- Added per-question recovery so one unmatched prompt does not stop a puzzle.
- Added a persistent local answer library.
- Added Daily Dive dataset and archive lookups for missing answers.
- Added source labels and lookup diagnostics.
- Added answer filtering and sorting.
- Added automatic Daily Dive refresh after the scheduled reset.
- Kept a balanced sample from each rarity tier in the local cache.
- Added Puffer Party category rules, used-answer filtering, and locally learned accepted answers.
- Added cache statistics and a cache-clearing control.
- Kept answer filling manual. The script never submits an answer automatically.
