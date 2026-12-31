# Word Tray

A single-player word game for practicing Boggle-style boards.

Play it at https://mammolastan.github.io/word-tray/. On a phone, use "Add to Home Screen"
to install it. After the first visit it also works offline.

- Drag across tiles, or tap tiles and tap the last one again.
- With a physical keyboard, just type: the tiles light up as you go. Enter enters the word,
  Backspace removes a letter and Escape clears it.
- Hint writes a short hint under the buttons, such as "There are still words that start with L."
  It never names a word or marks a tile, so the round still counts. Press it again for a different
  one. Once all have been shown, they come round again, oldest first.
- First letter says more: it marks a word's starting tile and shows how many letters the word has.
  The button then turns into +1, which reveals the word's next tile, one per tap, and stops before
  the last one. It turns back into First letter when you find the word. Words you keep missing in
  earlier rounds come first, then other everyday words. Words made from the same base with a common
  ending, such as bake, bakes, baked, baker and baking, come one after another, the base first.
  Using it makes the round practice.
- What First letter shows is written in the same place as other hints. If Hint replaces that line, it
  comes back when you press +1 or find another word. Messages about the words you enter have their
  own line, under the board.
- When you seem stuck, a short nudge of the same kind appears by itself. Hints and nudges stay until
  you find a new word or another replaces them. Turn nudges off or on under Nudges on the Progress
  page. Hint works either way.
- Tap the timer to pause the countdown. You can keep finding words while it's paused.
- A small tally shows how many everyday words, and words in all, you have found.
- When the 3 minutes are up, choose Keep playing to go on with the same board and no time limit,
  or View summary to finish.
- When you finish or end the round, every word on the board is listed, shortest first and then
  by starting tile. Words you found with First letter, in the 3 minutes or after, have their own group.
  They still count in your score. Select a word to see its path, or use Previous and Next to go
  through the words you missed or found with First letter.

Train helps you find words you've missed. It gives you one word at a time, on a board that has it:

- It tells you how many letters the word has, and usually its first letter. Any other word you find is
  fine, but doesn't end the search.
- Clue shows one more thing: the first tile, then the next ones, and lastly the whole word, which you
  trace to go on. When you are stuck, clues also come by themselves, but never the whole word.
- A word starts on the board where you missed it, if that was saved. Later it also comes on new boards.
- A word you find quickly without a clue comes back after 3 days, then 7, 16 and 35, and then it is
  learned. If you needed a clue or skipped it, it comes back the next day.
- There are up to 12 words at a time, and up to 8 new ones a day. Stop whenever you like. Each word is
  saved as you go.

Training never changes your rounds or your progress.

The Progress page shows the share of everyday words found, averaged over 10 rounds, along
with results by word length and the words you keep missing. Only full rounds on a new board,
without First letter or pausing, count, and only what you did in the 3 minutes: a round is saved the
moment time runs out, so words and First letter after that don't change it. It also shows pace: words
of any kind found per minute, and in each minute of the round. Each player's history stays in
their own browser; there are no accounts, and nothing is sent anywhere. Backups can be saved
and restored as a file.

What to work on, on the same page, names one kind of word you miss more than your other words of
the same length on the same boards, with recent examples, a habit to try and whether it is
improving. It looks for longer forms of words you found (tend, tender), rearrangements of them
(eat, tea), endings, letter groups such as sh and ea, and starting letters. It needs 10 counted
rounds, uses the last 60, and says so when nothing stands out. Any other clear patterns are under
Show other patterns.

More is saved about the 3 minutes of each round, for looking at patterns in how you play later:

- the board
- each word you entered or gave up on: its tiles in order, when you began and ended it, whether you
  dragged, tapped or typed it, and how it ended
- the hints and nudges you saw, and when
- when you paused, and for how long

None of it is shown yet. Like the rest, it stays in your browser and is part of a backup.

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
- `src/nudges.js`: notices when the player is stuck, and words the nudges
- `src/training.js`: which missed words come back, when, on what board, and the clues
- `src/training-view.js`: the training page
- `src/progress.js`: what counts as progress, and the backup format
- `src/detail.js`: records each word tried, hint and pause, and the format they are saved in
- `src/progress-view.js`: the Progress page and saving in the browser
- `sw.js`: the offline copy
- `server.js`: serves the files on this computer only

## Nudges

A nudge comes after 20 seconds without a new word, or after three misses in a row: words already
found, or not in the word list. They are at least 20 seconds apart, and none is repeated in a
round. There are four kinds, all about everyday words still on the board:

- TEND has a longer form on this board.
- The letters in EAT make another word.
- There are still words that start with S.
- You haven't used the bottom left corner. (Or another corner, or an outer row or column.)

Hint gives these too, whenever it is pressed. A nudge doesn't repeat what Hint has said, and waits
at least 20 seconds after it. With only less common words left there are no nudges, but Hint
says so, with a letter one starts with.

One that fits the focus under What to work on comes first; otherwise the kinds take turns. There are
none while a word is being entered, a First letter hint is showing, the timer is paused, or the page is hidden,
nor in the last 10 seconds. After three with no touch or key press they stop until the next one.
The limits are at the top of `src/nudges.js`. Further down is a list of words that only look like longer
forms, such as letter and let.

Simulated players on 150 rolled boards got this many in a round:

| Words tried for, a minute | 2 | 3 | 4 | 6 | 8 | 10 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Nudges, on average | 4.9 | 4.0 | 3.1 | 1.8 | 1.1 | 0.7 | 0.5 |

## Training

The rules are in `LIMITS` at the top of `src/training.js`.

- **New words** are everyday words missed more often than found in the last 6 times they came up. The
  most missed come first, then those that fit What to work on, then the latest. At most 3 are taken from
  one board while there are others.
- **Gaps** are 1, 3, 7, 16 and 35 days. Found within 20 seconds without a clue, a word moves to the next
  gap, and after the last it is learned. Found more slowly, it repeats its gap. After a clue, a skip or
  being shown, it comes back the next day and drops two places.
- **Rounds** help too: finding a word by yourself in a later round counts as a quick find. A learned
  word starts over if it is then missed at least twice more than it is found.
- **Clues** come by themselves after 40 seconds, then every 20. The first letter is free when more than 4
  other everyday words on the board have the same length.

Simulated players who trained daily for 120 days had about 10 words due a day, and at most 25.
After two weeks off, about 50 were due, still 12 at a time, and no new ones start until there is room.

Training is saved apart from the rounds, under `word-tray-training`, and is part of a backup.

## What a round saves

`makeRound` in `src/progress.js` describes a saved round. Its `detail`, described at the top of
`src/detail.js`, looks like this:

    {
      "tries": "123+18dn:0459 300+25kx=zebra",
      "clues": [["hint", 200, "start:s"], ["first", 412, "crate", 3], ["nudge", 700, "area:top row"]],
      "pauses": [[600, 85]]
    }

Times are in tenths of a second from the start of the round, paused time included. The first try began
at 12.3 seconds, took 1.8, was dragged (d) and was a new word (n), on tiles 0, 4, 5 and 9, counted row
by row from 0 to f. The second was typed (k) and can't be traced (x), so it has letters and no tiles.
For typed words the game chooses the tiles, so leave them out when looking at directions. `readTries`
turns the string into objects.

| How | | Result | |
| --- | --- | --- | --- |
| d | dragged | n | new word |
| t | tapped | r | already found |
| k | typed, even in part | w | not in the word list |
| | | s | too short |
| | | x | can't be traced |
| | | g | given up |
| | | u | still being entered when the round ended |

A word is given up when it is cleared, taken back to nothing, or dropped for another word or a First
letter hint. It is saved as it was at its longest. Single tiles don't count. A First letter hint has the
number of tiles shown in the end.

A simulated round of 25 tries takes about 950 characters, 470 of them detail, and one of 60 about 1,500.
A year of 5 rounds a day is 1.7 to 2.7 million characters. Browsers allow about 5 million, shared with
other pages on the same address, so past 3.5 million, or whenever a save doesn't fit, the oldest rounds
lose their detail and nothing else. Rounds saved before detail was added don't have it.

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
