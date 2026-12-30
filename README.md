# Word Tray

A single-player word game for practicing Boggle-style boards.

Play it at https://mammolastan.github.io/word-tray/. On a phone, use "Add to Home Screen"
to install it. After the first visit it also works offline.

- Drag across tiles, or tap tiles and tap the last one again.
- With a physical keyboard, just type: the tiles light up as you go. Enter enters the word,
  Backspace removes a letter and Escape clears it.
- Hint highlights the tiles of a word you haven't found: words you keep missing in earlier
  rounds come first, then other everyday words. Working out
  the word is up to you. Press it again for a different one. Words made from the
  same base with a common ending, such as bake, bakes, baked, baker and baking, are hinted one
  after another, the base first.
- First letter is a smaller hint: it marks a word's starting tile and shows how many letters
  the word has. The button then turns into +1, which reveals the word's next tile, one per tap,
  and stops before the last one. It turns back into First letter when you find the word or use
  Hint. Until +1 stops, Hint shows all of the same word's tiles, without their order. After
  that, it moves on to a new word.
- Tap the timer to pause the countdown. You can keep finding words while it's paused.
- A small tally shows how many everyday words, and words in all, you have found.
- When the 3 minutes are up, choose Keep playing to go on with the same board and no time limit,
  or See words to finish.
- When you finish or end the round, every word on the board is listed, shortest first and then
  by starting tile. Words you found with a hint, in the 3 minutes or after, have their own group.
  They still count in your score. Select a word to see its path, or use Previous and Next to go
  through the words you missed or found with a hint.

The Progress page shows the share of everyday words found, averaged over 10 rounds, along
with results by word length and the words you keep missing. Only full rounds on a new board,
without hints or pausing, count, and only what you did in the 3 minutes: a round is saved the
moment time runs out, so words and hints after that don't change it. It also shows pace: words
of any kind found per minute, and in each minute of the round. Each player's history stays in
their own browser; there are no accounts, and nothing is sent anywhere. Backups can be saved
and restored as a file.

What to work on, on the same page, names one kind of word you miss more than your other words of
the same length on the same boards, with recent examples, a habit to try and whether it is
improving. It looks for longer forms of words you found (tend, tender), rearrangements of them
(eat, tea), endings, letter groups such as sh and ea, and starting letters. It needs 10 counted
rounds, uses the last 60, and says so when nothing stands out. Any other clear patterns are under
Show other patterns. Each round's board is saved too, for looking at path shapes later.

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
- `src/patterns.js`: finds what to work on, and words it
- `src/progress.js`: what counts as progress, and the backup format
- `src/progress-view.js`: the Progress page and saving in the browser
- `sw.js`: the offline copy
- `server.js`: serves the files on this computer only

## How a focus is chosen

The limits are at the top of `src/patterns.js`. A pattern needs 25 chances, 8 different missed words,
a share missed at least 10 points above usual, and a gap of 3.5 standard deviations (3 for longer forms,
rearrangements and longer endings together). The gap must still be there in the last 20 rounds.
The pattern that costs the most words is the focus. It stays until its gap falls below 70% of
those limits, or until another costs 1.3 times as many words.

These were tried on simulated players finding about 40% of the everyday words on rolled boards.
Of 600 with no weakness, about 4% had a focus at any one time after 30 rounds, and 16% had one at some
point in 100. The others found one kind of word 0.4 times as often as they otherwise would.
This is how many of 60 had the right focus:

| Weakness | 20 rounds | 40 rounds | 60 rounds |
| --- | --- | --- | --- |
| Longer forms of found words | 53% | 88% | 92% |
| Rearrangements | 62% | 97% | 97% |
| Ending in -s | 80% | 98% | 100% |
| Starting with a vowel | 98% | 100% | 100% |
| Starting with t | 92% | 98% | 98% |
| Starting with b | 22% | 72% | 83% |
| With ea | 38% | 70% | 90% |
| With st | 3% | 28% | 47% |
| With sh | 0% | 23% | 47% |
| Endings -ed, -er, -ing and similar | 2% | 5% | 22% |
| Only -ed, or only -er | 0% | 0% | 0% |

Words with the longer endings are rare on a board, and hard for everyone, so a weakness there is
slow to show unless it also shows as longer forms of found words.

## Letter patterns

`src/letters.js` was drawn from Montserrat SemiBold, copyright the Montserrat Project Authors
(https://github.com/JulietaUla/Montserrat), under the SIL Open Font License 1.1.

## Word lists

- `words/enable1.txt` decides which words count. It is ENABLE, a public-domain list, from
  https://github.com/dolph/dictionary.
- `words/common.txt` marks the everyday words. It is made from SCOWL (sizes 10 to 35, English
  and American), limited to words in ENABLE. See `words/common-LICENSE.txt`.
