# Changelog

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
