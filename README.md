# Word Tray

A single-player word game for practicing Boggle-style boards.

Play it at https://mammolastan.github.io/word-tray/. On a phone, use "Add to Home Screen"
to install it. After the first visit it also works offline.

- Type a word and press Enter, drag across tiles, or tap tiles and tap the last one again.
- Hint highlights the tiles of a word you haven't found: words you keep missing in earlier
  rounds come first, then other everyday words. Working out
  the word is up to you. Press it again for a different one. Words made from the
  same base with a common ending, such as bake, bakes, baked, baker and baking, are hinted one
  after another, the base first.
- First letter is a smaller hint: it marks a word's starting tile and shows how many letters
  the word has. It stays until you find the word. +1 reveals the word's next tile, one per
  tap, and stops before the last one. Until then, Hint shows the rest of its tiles at once,
  without their order.
- Tap the timer to pause the countdown. You can keep finding words while it's paused.
- A small tally shows how many everyday words, and words in all, you have found.
- When the 3 minutes are up, choose Keep playing to go on with the same board and no time limit,
  or See words to finish.
- When you finish or end the round, every word on the board is listed, shortest first and then
  by starting tile. Select one to see its path, or use Previous and Next to go through the
  words you missed.

The Progress page shows the share of everyday words found, averaged over 10 rounds, along
with results by word length and the words you keep missing. Only full rounds on a new board,
without hints or pausing, count, and only what you did in the 3 minutes: a round is saved the
moment time runs out, so words and hints after that don't change it. It also shows pace: words
of any kind found per minute, and in each minute of the round. Each player's history stays in
their own browser; there are no accounts, and nothing is sent anywhere. Backups can be saved
and restored as a file.

Solve a screenshot reads the board from a picture of a word game and lists its words. The
picture is read on the device and never uploaded. It handles grids of 2 to 10 rows and columns
of equal square tiles, and works best with letters similar to Montserrat. Letters can be
corrected by tapping them.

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
- `src/scan.js`: finds the board in a picture and reads its letters
- `src/letters.js`: the letter patterns it compares with
- `src/progress.js`: what counts as progress, and the backup format
- `src/progress-view.js`: the Progress page and saving in the browser
- `sw.js`: the offline copy
- `server.js`: serves the files on this computer only

## Letter patterns

`src/letters.js` was drawn from Montserrat SemiBold, copyright the Montserrat Project Authors
(https://github.com/JulietaUla/Montserrat), under the SIL Open Font License 1.1.

## Word lists

- `words/enable1.txt` decides which words count. It is ENABLE, a public-domain list, from
  https://github.com/dolph/dictionary.
- `words/common.txt` marks the everyday words. It is made from SCOWL (sizes 10 to 35, English
  and American), limited to words in ENABLE. See `words/common-LICENSE.txt`.
