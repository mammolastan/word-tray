# Word Tray

A single-player word game for practicing Boggle-style boards.

Play it at https://mammolastan.github.io/word-tray/. On a phone, use "Add to Home Screen"
to install it. After the first visit it also works offline.

- Type a word and press Enter, drag across tiles, or tap tiles and tap the last one again.
- Hint highlights the tiles of a word you haven't found, everyday words first. Working out
  the word is up to you. Press it again for a different one.
- Tap the timer to pause the countdown. You can keep finding words while it's paused.
- After 3 minutes, or when you end the round, every word on the board is listed.
  Select one to see its path.

The Progress page shows the share of everyday words found, averaged over 10 rounds, along
with results by word length and the words you keep missing. Only full rounds on a new board,
without hints or pausing, count. Each player's history stays in their own browser; there are
no accounts, and nothing is sent anywhere. Backups can be saved and restored as a file.

## Working on it

    npm start        # then open http://localhost:4173
    npm test
    npm run stamp    # after changing anything the page loads, before publishing

Needs Node 20 or later. There is nothing to install.

GitHub Pages publishes the `main` branch, so pushing to it updates the game. Phones keep an
offline copy and only fetch a new one when `sw.js` changes, which is what `stamp` does.
A test fails if it was forgotten. An update shows the second time the game is opened.

- `src/game.js`: rules, scoring, word checking, hints and the solver
- `src/app.js`: the game page
- `src/progress.js`: what counts as progress, and the backup format
- `src/progress-view.js`: the Progress page and saving in the browser
- `sw.js`: the offline copy
- `server.js`: serves the files on this computer only

## Word lists

- `words/enable1.txt` decides which words count. It is ENABLE, a public-domain list, from
  https://github.com/dolph/dictionary.
- `words/common.txt` marks the everyday words. It is made from SCOWL (sizes 10 to 35, English
  and American), limited to words in ENABLE. See `words/common-LICENSE.txt`.
