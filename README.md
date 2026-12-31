# Krillion Companion

A userscript for Krillion. It puts answer suggestions beside the game, keeps a local answer library, and checks older sources when the current puzzle has missing answers.

The code in this repository is an independent implementation. It does not include code from another Krillion userscript. Krillion, its services, and the external datasets remain the property of their respective owners.

## What it does

- Supports Daily Dive, Unlimited, Words & Language, Movies, Sports, Geography, and Puffer Party.
- Shows the best available answer first and keeps other answers underneath it.
- Sorts suggestions by rarity, commonality, name, length, or shuffle.
- Copies an answer or fills the game's answer field. It does not submit the answer for you.
- Matches questions by both their identifier and normalized text. If one question does not match, the rest of the puzzle still loads.
- Checks the local answer library, the Daily Dive dataset, and the public answer archive when a question has no current answer.
- Shows archive-index samples immediately while attempting to retrieve the full answer sheet.
- Restores Words & Language chapter lookups and reuses answer sheets from packs visited in the current browser.
- Labels live results, saved answers, dataset entries, archive entries, and AI suggestions separately.
- Tracks accepted answers and used answers in Puffer Party when the room updates are available.
- Reuses answers accepted under other supported Party restrictions when they also satisfy the current restriction.
- Checks for a new Daily Dive after its scheduled reset.
- Includes a detachable panel, diagnostics, and a button to clear the local answer cache.
- Lets you drag the panel or its minimized launcher to another position. Its position is saved in this browser.
- Keeps the saved answer cache compact while retaining larger answer sheets in a bounded in-memory cache.
- Offers optional Groq-generated candidates when the available answer sources have nothing useful. AI is off by default and its suggestions are clearly marked.

Historical suggestions are not guarantees. An answer accepted in an earlier puzzle may not be accepted in the current one. AI suggestions are not verified by Krillion and should be checked before submitting.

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

Open a supported Krillion game page. The Companion panel appears in the top-right corner.

- **Copy** puts an answer on the clipboard.
- **Fill answer** puts it in the current answer field. Submit it in Krillion yourself.
- **Rarest first** sorts scored answers from the highest score down.
- **Common first** reverses that order.
- The search field filters questions and suggestions.
- **Refresh** reloads the current puzzle data.
- **Detach** moves the panel into its own window. Use **Attach** to bring it back.
- Drag the panel's top bar to move it. When minimized, drag the small Companion launcher instead.
- Open **Diagnostics and source activity** to see cache information and recent lookup errors.
- Use **Clear local answer cache** to remove saved answers and the downloaded archive index from this browser. This also removes imported data from the previous helper.
- Open **AI suggestions (optional)** only if you want to configure your own Groq API key. You can request suggestions manually or enable automatic generation after other sources fail. Automatic generation is off by default.

## How answer recovery works

For each question, Companion tries the current game's published answers first. If those are missing, it checks the local browser cache, the historical Daily Dive dataset, and the public answer archive. Archive-index samples can be shown while a larger answer sheet is still loading. The lookup is done per question, so one missing or changed prompt does not cancel the rest of the puzzle.

For Puffer Party, Companion combines answers previously accepted in the room, saved answers, supported related-category answers, Daily Dive popularity data, Words & Language chapter sheets, public pack reveal sheets, answer sheets from packs visited in this browser, and archive samples or full sheets. Answers already used in the current round are filtered out when the room feed provides enough information to identify them.

Questions are matched using their identifier and normalized wording. Normalization handles case, spacing, Unicode forms, quotes, and common punctuation differences. It does not use loose fuzzy matching, because a similar-looking question can have a different answer set.

If all available data sources fail to find an answer, the optional Groq fallback can generate candidate answers when the user has configured it. These are marked as AI suggestions, kept below published and historical results, and are never presented as verified answers. Groq can still make mistakes, and it cannot guarantee an answer for every category.

## Data and privacy

Companion has no server of its own and does not ask for a Krillion password. Requests go directly from your browser to the services below:

- Krillion's own game endpoints for current puzzle information and public reveal sheets.
- [Krillion Daily Dive Dataset](https://github.com/StruggleYang/krillion-dataset), attributed to KrillionHQ, for historical answer samples. That dataset is published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [Krillion answer archive](https://krilliongame.com/krillion-answers/) for older answer sheets, archive indexes, and submission counts.
- [Groq API](https://console.groq.com/docs) only when the optional AI feature is configured and used.

The answer cache, archive index, and preferences are stored in your browser's local storage on `krillion.io`. The optional Groq API key is stored separately in the userscript manager's storage. This is still browser-side storage, not a secure vault. Do not share the key, put it in the source code, or commit it to GitHub. Groq requests are sent directly from your browser when the feature is used, and may use your account quota or incur charges depending on your plan. Set account limits before enabling automatic generation. There is no analytics, telemetry, or Companion-operated account system. Puffer Party tracking reads category and accepted-answer events from the active room connection. It does not save player names or chat messages.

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
