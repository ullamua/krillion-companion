# Krillion Companion

A userscript for [Krillion](https://krillion.io/). It puts answer suggestions beside the game, sorted by rarity, with one key to fill in the best one.

![Krillion Companion in a Puffer Party room](docs/screenshot.jpg)

The code in this repository is an independent implementation. It does not include code from another Krillion userscript. Krillion, its services, and the external datasets remain the property of their respective owners.

## What it does

- Works in Daily Dive, Unlimited, Words & Language, Movies, Sports, Geography and Puffer Party.
- Puts a top pick first, with its score, rarity tier and where the answer came from.
- Fills the answer field with **Alt+Enter**. Press it again for the next pick. You always press send yourself.
- In Puffer Party it follows the room live: answers that were already used or refused disappear, and the panel flashes on your turn.
- Filters by rarity tier or text, and sorts by rarity, popularity, name, length or shuffle.
- Remembers accepted Party answers and reuses them when a later rule allows it.
- Draggable, minimizes with **Alt+K**, and can move into its own window.
- Optional Groq guesses when no source has an answer. Off by default and labelled as guesses.

Historical suggestions are not guarantees. An answer accepted in an earlier puzzle may be refused today, and AI guesses are not checked by Krillion.

## Install

You need a userscript manager in your browser. Tampermonkey is the recommended option. Violentmonkey is also supported.

### Tampermonkey

1. Install [Tampermonkey](https://www.tampermonkey.net/).
2. Open the [Krillion Companion install file](https://raw.githubusercontent.com/ullamua/krillion-companion/main/krillion-companion.user.js).
3. Tampermonkey will show the script. Choose **Install**.
4. Open or refresh [Krillion](https://krillion.io/).

If you already have an older Companion version installed, edit that existing script and replace its contents with the new file. Do not install a second copy. After saving, reload Krillion and check the version shown in the panel.

### Violentmonkey

1. Install [Violentmonkey](https://violentmonkey.github.io/get-it/).
2. Open the [Krillion Companion install file](https://raw.githubusercontent.com/ullamua/krillion-companion/main/krillion-companion.user.js).
3. Review the script and confirm the installation.
4. Open or refresh [Krillion](https://krillion.io/).

### Install from a local file

You can install it before the GitHub repository is public:

1. Download `krillion-companion.user.js` from this repository.
2. Open your userscript manager's dashboard.
3. Choose **Create a new script**.
4. Replace the editor contents with the contents of the downloaded file.
5. Save, then refresh Krillion.

The script uses page-context hooks to observe the game's puzzle and Party updates. Tampermonkey and Violentmonkey are the preferred managers for this. Other managers may not expose the page context in the same way.

## Use it

Open a Krillion game page. The panel appears in the top right corner.

| Action | How |
| --- | --- |
| Fill the top pick, then the next one | **Alt+Enter** |
| Hide or show the panel | **Alt+K** |
| Fill a specific answer | Click it, or **Fill** on the top pick |
| Copy an answer | The copy button beside it |
| Move the panel | Drag its top bar, or the small launcher when minimized |
| Separate window | The arrow button in the top bar |
| Settings, Groq key, activity log | The sliders button |

### Nothing shows up?

1. Reload the page. The script has to start before the game connects to a room.
2. Make sure only one copy of Companion is enabled in your userscript manager.
3. Open settings and read **Activity** for the source that failed.

## How answer recovery works

For each question, Companion tries the current game's published answers first. If those are missing, it checks the local browser cache, the historical Daily Dive dataset, and the public answer archive. Archive-index samples can be shown while a larger answer sheet is still loading. The lookup is done per question, so one missing or changed prompt does not cancel the rest of the puzzle.

For Puffer Party, Companion combines answers previously accepted in the room, saved answers, supported related-category answers, Daily Dive popularity data, Words & Language chapter sheets, public pack reveal sheets, answer sheets from packs visited in this browser, and archive samples or full sheets. Answers already used in the current round are filtered out when the room feed provides enough information to identify them.

Questions are matched using their identifier and normalized wording. Normalization handles case, spacing, Unicode forms, quotes, and common punctuation differences. It does not use loose fuzzy matching, because a similar-looking question can have a different answer set.

If all available data sources fail to find an answer, the optional Groq fallback can generate candidate answers when the user has configured it. These are marked as AI guesses and are never presented as verified answers. Groq can still make mistakes, and it cannot guarantee an answer for every category.

## Data and privacy

Companion has no server of its own and does not ask for a Krillion password. Requests go directly from your browser to the services below:

- Krillion's own game endpoints for current puzzle information and public reveal sheets.
- [Krillion Daily Dive Dataset](https://github.com/StruggleYang/krillion-dataset), attributed to KrillionHQ, for historical answer samples. That dataset is published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [Krillion answer archive](https://krilliongame.com/krillion-answers/) for older answer sheets, archive indexes, and submission counts.
- [Groq API](https://console.groq.com/docs) only when the optional AI feature is configured and used.

The answer cache, archive index, and preferences are stored in your browser's local storage on `krillion.io`. The optional Groq API key is stored separately in the userscript manager's storage. This is still browser-side storage, not a secure vault. Do not share the key, put it in the source code, or commit it to GitHub. Groq requests are sent directly from your browser when the feature is used, and may use your account quota or incur charges depending on your plan. Set account limits before enabling automatic generation. There is no analytics, telemetry, or Companion-operated account system. A small script placed in the page reads category and answer events from the active room connection, because a sandboxed userscript cannot see it. It does not save player names or chat messages.

The script does not unlock paid or locked puzzles. Open a puzzle normally in Krillion first. It also does not automate answer submission.

## Updates

The userscript checks the GitHub raw file listed in its metadata. To publish an update:

1. Change the `@version` value near the top of `krillion-companion.user.js`.
2. Update `CHANGELOG.md`.
3. Commit and push the changes to the `main` branch.

Userscript managers use the version metadata to decide whether an update is available. The update and download URLs must point to the public raw file for automatic updates to work.

## Development

The project is a single-file browser userscript with no build step or external JavaScript dependencies.

Check its syntax with:

```bash
node --check krillion-companion.user.js
```

## License

The original code in this repository is released under the [MIT License](LICENSE). The MIT License does not apply to Krillion, its APIs, or third-party datasets. The historical dataset has its own CC BY 4.0 terms and attribution requirements.

This project is not affiliated with or endorsed by Krillion.
