# Changelog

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
