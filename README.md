# Clumsy Spy

**Clumsy Spy** (Persian: **جاسوس دست و پا چلفتی**) is a fast, offline-ready party game that mixes word guessing with spy deduction.

One player secretly becomes the spy while everyone else sees the same secret word. Players take turns viewing their role in private, then discuss the word using three tailored "this or that" questions — the spy has to blend in without knowing the word.

## Screenshots

<p align="center">
  <img src="screenshots/setup.png" width="270" alt="Clumsy Spy round setup screen">
  <img src="screenshots/handoff.png" width="270" alt="Clumsy Spy player handoff screen">
  <img src="screenshots/discussion.png" width="270" alt="Clumsy Spy discussion and question screen">
</p>

## Features

- **1,000 curated words** across three difficulty levels:
  - Beginner: 334 words
  - Intermediate: 333 words
  - Expert: 333 words
- **3 tailored questions per word** — every word has its own "this or that" questions that never mention the secret word.
- **Flexible game setup** — 3 to 20 players, configurable spies, word level, and a 1 to 20 minute round timer.
- **Private role reveal** — each player views their role for 5 seconds, with an optional re-view, so the phone can be passed safely.
- **Word swap option** — the first player can change the word before revealing if they are not the spy.
- **Word memory** — seen words are set aside and will not repeat until all 1,000 words have been used; memory then starts a fresh cycle.
- **Round report** — after everyone has viewed their role, the game shows how many times each card was viewed and whether a word was skipped.
- **42 languages** — Persian (RTL, default) plus 41 complete translations covering the interface, all 1,000 words, and all questions.
- **Dark and light themes**.
- **Installable PWA** with offline support through a service worker.
- **Android APK** available on the [Releases](https://github.com/mmirzaei559/Clumsy-Spy/releases/latest) page.

## How to Play

1. Choose the number of players, spies, word level, and round duration.
2. Press **Start game** and pass the phone to player 1.
3. Each player taps the card to see their secret role, then passes the phone to the next player.
4. Once everyone has seen their role, the discussion phase starts and the timer begins.
5. Ask the three helping questions one by one, discuss, and try to catch the spy before time runs out.

## Run Locally

Requirements: Node.js 18 or newer.

```bash
npm install
npm start
```

Then open `http://127.0.0.1:4173/`.

### Available Scripts

| Command | Description |
| --- | --- |
| `npm start` | Serve the app locally on port 4173 |
| `npm test` | Validate the word bank, questions, translations, and game logic |
| `npm run test:e2e` | Run the end-to-end browser tests |
| `npm run icons` | Regenerate the app icons |

## Tech Stack

- Vanilla JavaScript (ES modules), HTML, and CSS — no runtime framework or build step
- Localized JSON data for 41 translations
- Service worker and web app manifest for PWA/offline support
- Playwright-based end-to-end tests
- Android WebView wrapper and signed APK for Android

## Contributing

Anyone is welcome to fork this project and make changes — just don't forget to give it a star.

## Links

- GitHub: [github.com/mmirzaei559](https://github.com/mmirzaei559)
- Project: [github.com/mmirzaei559/Clumsy-Spy](https://github.com/mmirzaei559/Clumsy-Spy)
- LinkedIn: [linkedin.com/in/mmirzaei559](https://www.linkedin.com/in/mmirzaei559)
