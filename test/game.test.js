import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DICE, areAdjacent, canShowMore, checkWord, describeHint, findPath, findTyped, fitsHint, parseWordList, pickHint, reviewGroups, rollBoard, scoreWord, solve, stepTo, totalScore, wordFamily, wordFromPath,
} from '../src/game.js';
import { currentVersion, expectedVersion } from '../scripts/stamp.js';

const load = (name) => parseWordList(readFileSync(new URL(`../words/${name}.txt`, import.meta.url), 'utf8'));
const dictionary = load('enable1');

const board = [
  'c', 'a', 't', 's',
  'r', 'e', 'i', 'n',
  'o', 'qu', 'l', 'd',
  'b', 'z', 'k', 'p',
];

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

test('tiles touch sideways, up, down and diagonally, without wrapping round', () => {
  assert.ok(areAdjacent(0, 1));
  assert.ok(areAdjacent(0, 4));
  assert.ok(areAdjacent(0, 5));
  assert.ok(!areAdjacent(0, 0));
  assert.ok(!areAdjacent(0, 2));
  assert.ok(!areAdjacent(3, 4)); // end of one row, start of the next
});

test('findPath traces words, including diagonals', () => {
  assert.deepEqual(findPath(board, 'cat'), [0, 1, 2]);
  assert.deepEqual(findPath(board, 'cel'), [0, 5, 10]);
});

test('findPath rejects gaps, reused tiles and missing letters', () => {
  assert.equal(findPath(board, 'cab'), null); // b does not touch a
  assert.equal(findPath(board, 'tat'), null); // only one t
  assert.equal(findPath(board, 'cam'), null);
  assert.equal(findPath(board, ''), null);
});

test('findPath backtracks when the first matching tile is a dead end', () => {
  const b = ['a', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'a', 'b', 'x', 'x', 'x', 'c'];
  assert.deepEqual(findPath(b, 'abc'), [10, 11, 15]);
});

test('the Qu tile counts as two letters and never as a lone q', () => {
  assert.deepEqual(findPath(board, 'quid'), [9, 6, 11]);
  const b = ['qu', 'i', 't', 'x', ...Array(12).fill('x')];
  assert.deepEqual(findPath(b, 'quit'), [0, 1, 2]);
  assert.equal(findPath(b, 'q'), null);
  assert.equal(findPath(b, 'qit'), null);
  assert.equal(wordFromPath(b, [0, 1, 2]), 'quit');
  assert.equal(scoreWord('quit'), 1);
});

test('a typed q lights the Qu tile before its u is typed', () => {
  assert.deepEqual(findTyped(board, 'q'), [9]);
  assert.deepEqual(findTyped(board, 'qu'), [9]);
  assert.deepEqual(findTyped(board, 'eq'), [5, 9]);
  assert.deepEqual(findTyped(board, 'cat'), [0, 1, 2]);
  assert.equal(findTyped(board, 'qi'), null);
  assert.equal(findTyped(board, 'cq'), null);
  assert.equal(findTyped(board, ''), null);
});

test('standard scoring', () => {
  const byLength = [3, 4, 5, 6, 7, 8, 9, 12].map((n) => scoreWord('a'.repeat(n)));
  assert.deepEqual(byLength, [1, 1, 2, 3, 5, 11, 11, 11]);
  assert.equal(scoreWord('at'), 0);
  assert.equal(totalScore(['cat', 'cater']), 3);
});

test('checkWord gives the reason for each answer', () => {
  const state = { board, dictionary, found: ['cat'] };
  assert.equal(checkWord('ca', state), 'short');
  assert.equal(checkWord('cat', state), 'repeat');
  assert.equal(checkWord('dog', state), 'not-on-board');
  assert.equal(checkWord('tac', state), 'not-a-word');
  assert.equal(checkWord('care', state), 'ok');
});

test('rollBoard uses each die once', () => {
  const fits = (tiles, dice) => {
    if (!tiles.length) return true;
    const [tile, ...rest] = tiles;
    return dice.some((die, i) => die.includes(tile[0]) && fits(rest, dice.filter((_, j) => j !== i)));
  };
  for (let seed = 1; seed <= 50; seed++) {
    const rolled = rollBoard(seeded(seed));
    assert.equal(rolled.length, 16);
    assert.ok(rolled.every((t) => t === 'qu' || /^[a-pr-z]$/.test(t)));
    assert.ok(fits(rolled, DICE));
  }
});

// A second solver that works the other way round: walk every path on the board
// and stop when no word starts with those letters.
function solveByWalking(words) {
  const prefixes = new Set();
  for (const w of words) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
  return (b) => {
    const out = new Set();
    const walk = (path, text) => {
      if (!prefixes.has(text)) return;
      if (text.length >= 3 && words.has(text)) out.add(text);
      for (let n = 0; n < 16; n++) {
        if (!path.includes(n) && areAdjacent(path.at(-1), n)) walk([...path, n], text + b[n]);
      }
    };
    b.forEach((t, i) => walk([i], t));
    return [...out].sort();
  };
}

test('the solver finds exactly the words an independent solver finds', () => {
  const walk = solveByWalking(dictionary);
  const boards = [board, ...Array.from({ length: 25 }, (_, i) => rollBoard(seeded(i + 1)))];
  let total = 0;
  for (const b of boards) {
    const words = solve(b, dictionary);
    total += words.length;
    assert.deepEqual([...words].sort(), walk(b));
  }
  assert.ok(total > 500);
});

test('boards of other shapes are solved, and gaps are never used', () => {
  // 2 rows of 5, with a gap in the middle of the top row
  const wide = ['c', 'a', '', 't', 's', 'o', 'r', 'e', 'n', 'd'];
  assert.deepEqual(findPath(wide, 'care', 5), [0, 1, 6, 7]);
  assert.equal(findPath(wide, 'cat', 5), null); // the gap keeps a and t apart
  assert.equal(findPath(wide, 'so', 5), null); // end of one row, start of the next
  assert.ok(solve(wide, dictionary, 5).includes('trend') === (findPath(wide, 'trend', 5) !== null));
  assert.ok(solve(wide, dictionary, 5).includes('care'));
});

test('words of the same length are in order of their starting tile, then alphabetical', () => {
  const words = solve(board, dictionary);
  const key = (w) => [findPath(board, w)[0], w];
  for (let i = 1; i < words.length; i++) {
    if (words[i].length !== words[i - 1].length) continue;
    const [[startA, a], [startB, b]] = [key(words[i - 1]), key(words[i])];
    assert.ok(startA < startB || (startA === startB && a < b), `${a} before ${b}`);
  }
});

test('the solver lists shortest words first', () => {
  const lengths = solve(board, dictionary).map((w) => w.length);
  assert.deepEqual(lengths, [...lengths].sort((a, b) => a - b));
});

test('hints prefer everyday words, skip found ones and repeat only when nothing is new', () => {
  const words = ['trace', 'cate', 'cat', 'eat'];
  const common = new Set(['cat', 'eat']);
  const pick = (found, hinted, current) => {
    const picks = [0, 0.3, 0.6, 0.99].map((r) => pickHint(words, { common, found, hinted: new Set(hinted), current }, () => r));
    return [...new Set(picks)].sort();
  };
  assert.deepEqual(pick([], []), ['cat', 'eat']);
  assert.deepEqual(pick(['cat'], []), ['eat']);
  assert.deepEqual(pick(['cat'], ['eat'], 'eat'), ['cate', 'trace']);
  assert.deepEqual(pick(['cat', 'eat'], ['cate', 'trace'], 'cate'), ['trace']);
  assert.deepEqual(pick(['cat', 'eat', 'trace'], ['cate'], 'cate'), ['cate']);
  assert.deepEqual(pick(words, []), [null]);
});

test('hints start with the words missed most, until they are found or used', () => {
  const words = ['cater', 'cate', 'cat', 'eat'];
  const common = new Set(['cat', 'eat', 'cate']);
  const weak = new Map([['eat', 2], ['cate', 5], ['zebra', 9]]); // zebra isn't on this board
  const pick = (found, hinted) => pickHint(words, { common, found, hinted: new Set(hinted), weak }, () => 0);
  assert.equal(pick([], []), 'cate');
  assert.equal(pick(['cate'], []), 'eat');
  assert.equal(pick([], ['cate']), 'eat');
  assert.equal(pick(['cate', 'eat'], []), 'cat');
  assert.equal(pick(words, []), null);
});

// Hints until `count` are given. Words in `finds` are found as soon as they are hinted.
function hintRun(words, count, { common = [], found = [], finds = [], weak, dictionary, random = () => 0 } = {}) {
  const state = { dictionary, common: new Set(common), found: [...found], hinted: new Set(), weak, current: null };
  return Array.from({ length: count }, () => {
    const word = pickHint(words, state, random);
    state.hinted.add(word);
    state.current = word;
    if (finds.includes(word)) state.found.push(word);
    return word;
  });
}

test('a word is hinted before its -s form, which comes right after it', () => {
  const words = ['ferns', 'cat', 'fern', 'eat'];
  // The -s form would be the usual choice, as an everyday word or one often missed.
  assert.deepEqual(hintRun(words, 3, { common: ['ferns'] }), ['fern', 'ferns', 'cat']);
  assert.deepEqual(hintRun(words, 3, { weak: new Map([['ferns', 3], ['cat', 1]]) }), ['fern', 'ferns', 'cat']);
  // The -s form comes next even when other words would usually come first.
  const common = ['fern', 'eat'];
  const weak = new Map([['fern', 3], ['cat', 2]]);
  assert.deepEqual(hintRun(words, 4, { common, weak }), ['fern', 'ferns', 'cat', 'eat']);
  assert.deepEqual(hintRun(words, 4, { common, weak, finds: ['fern'] }), ['fern', 'ferns', 'cat', 'eat']);
});

test('an -s form is skipped once found, and has no priority if its base was found without a hint', () => {
  const words = ['ferns', 'fern', 'cat', 'eat'];
  const common = ['fern', 'cat', 'eat'];
  assert.deepEqual(hintRun(words, 3, { common, found: ['ferns'] }), ['fern', 'cat', 'eat']);
  assert.deepEqual(hintRun(words, 3, { common, found: ['fern'] }), ['cat', 'eat', 'ferns']);
});

test('chains of -s forms are hinted in order, from the earliest one left', () => {
  assert.deepEqual(hintRun(['cat', 'nulls', 'null'], 3), ['cat', 'null', 'nulls']); // no last hint isn't "null"
  const words = ['princess', 'princes', 'prince', 'cat'];
  assert.deepEqual(hintRun(words, 4), ['prince', 'princes', 'princess', 'cat']);
  assert.deepEqual(hintRun(words, 3, { found: ['prince'] }), ['princes', 'princess', 'cat']);
});

test('pairs stay in order when hints come round again, without repeating a word', () => {
  assert.deepEqual(hintRun(['ferns', 'fern'], 6), ['fern', 'ferns', 'fern', 'ferns', 'fern', 'ferns']);
  const words = ['ferns', 'cat', 'fern', 'eat', 'princess', 'prince', 'princes'];
  for (const finds of [[], ['fern', 'princes']]) {
    let n = 0;
    const run = hintRun(words, 200, { finds, random: () => (n = (n + 0.37) % 1) });
    assert.deepEqual([...run.slice(0, words.length)].sort(), [...words].sort());
    run.forEach((word, i) => {
      assert.notEqual(word, run[i - 1]);
      const base = word.slice(0, -1);
      if (words.includes(base) && !(finds.includes(base) && i >= words.length)) assert.equal(run[i - 1], base);
    });
  }
});

test('a word family allows for the usual spelling changes', () => {
  const inFamily = (base, others) => {
    const family = wordFamily(base, [base, ...others], dictionary);
    assert.deepEqual([...family].sort(), [base, ...others].sort(), base);
  };
  inFamily('bake', ['bakes', 'baked', 'baker', 'bakers', 'baking']);
  inFamily('run', ['runs', 'runner', 'runners', 'running']);
  inFamily('try', ['tries', 'tried', 'trier', 'triers', 'trying']);
  inFamily('dish', ['dishes', 'dished', 'dishing']);
  inFamily('fast', ['fasts', 'faster', 'fastest', 'fasting', 'fastings']);
  inFamily('happy', ['happier', 'happiest', 'happily']);
  inFamily('quiz', ['quizzes', 'quizzed']);
});

test('a word that could have two bases always goes with one of them', () => {
  const family = (word, words) => wordFamily(word, [...words, word], dictionary);
  assert.deepEqual(family('hater', ['hat', 'hate']), ['hate', 'hater']);
  assert.deepEqual(family('singer', ['singe', 'sing']), ['sing', 'singer']);
  assert.deepEqual(family('teaser', ['teas', 'tease']), ['tease', 'teaser']);
  assert.deepEqual(family('passes', ['passe', 'pass']), ['pass', 'passes']);
  assert.deepEqual(family('hating', ['hat']), ['hating']); // even when "hate" isn't on the board
  for (const [word, base] of [['feed', 'fee'], ['thing', 'the'], ['sheer', 'she'], ['red', 'are']]) {
    assert.deepEqual(family(word, [base]), [word]);
  }
});

test('a family is hinted base first, in a row, with each -s form after its word', () => {
  const family = ['bake', 'bakes', 'baked', 'baker', 'bakers', 'baking'];
  const words = ['bakers', 'cat', 'baking', 'baked', 'eat', 'baker', 'bakes', 'bake'];
  const common = ['bakers', 'cat', 'eat'];
  assert.deepEqual(hintRun(words, 8, { common }), [...family, 'cat', 'eat']);
  assert.deepEqual(hintRun(words, 8, { common, finds: ['bake', 'baker', 'baking'] }), [...family, 'cat', 'eat']);
  assert.deepEqual(hintRun(words, 6, { common, found: ['bakes', 'baker'] }), ['bake', 'baked', 'bakers', 'baking', 'cat', 'eat']);
  // Found without a hint, the base doesn't bring the others forward.
  assert.deepEqual(hintRun(words, 3, { common: ['cat', 'eat'], found: ['bake'] }), ['cat', 'eat', 'bakes']);
  assert.deepEqual(wordFamily('dish', ['dished', 'dishes', 'dish']), ['dish', 'dishes', 'dished']);
});

test('a family stays together when its base is not on the board', () => {
  const words = ['bakers', 'baking', 'cat', 'baker'];
  assert.deepEqual(hintRun(words, 4, { dictionary }), ['baker', 'bakers', 'baking', 'cat']);
  assert.deepEqual(wordFamily('tried', ['tried', 'cat', 'tries'], dictionary), ['tried', 'tries']);
});

test('a hint never shows the last tile of a word', () => {
  const most = (word) => [1, 2, 3, 4, 5].find((shown) => !canShowMore(board, word, shown));
  assert.equal(most('cat'), 2);
  assert.equal(most('cater'), 4);
  assert.equal(most('quei'), 2); // the Qu tile is one tile
});

test('a hint says how long the word is, and only the start that is shown', () => {
  assert.equal(describeHint(board, 'cater'), 'Hint: these tiles make a word of 5 letters.');
  assert.equal(describeHint(board, 'cater', 1), 'Hint: 5 letters, starting with C.');
  assert.equal(describeHint(board, 'cater', 3), 'Hint: 5 letters, starting with CAT.');
  assert.equal(describeHint(board, 'quei', 1), 'Hint: 4 letters, starting with QU.');
});

test('a found word fits a hint when it matches all that is shown', () => {
  const fits = (word, shown) => fitsHint(board, 'cater', findPath(board, word), shown);
  assert.ok(fits('crein', 1)); // same length and first tile
  assert.ok(!fits('crein', 2)); // the second tile differs
  assert.ok(!fits('cat', 1)); // another length
  assert.ok(fits('catei', 4));
  assert.ok(!fits('catei', 5));
  assert.ok(fits('crate', null)); // the same tiles in another order
  assert.ok(!fits('catei', null));
  // Length counts letters, so the Qu tile is two.
  assert.ok(fitsHint(board, 'quel', findPath(board, 'quei'), 2));
  assert.ok(!fitsHint(board, 'quel', findPath(board, 'quein'), 2));
});

test('every common word is also in the dictionary', () => {
  assert.deepEqual([...load('common')].filter((w) => !dictionary.has(w)), []);
});

test('the offline copy is stamped with the current files', () => {
  assert.equal(currentVersion(), expectedVersion(), 'Run `npm run stamp` so phones pick up this change.');
});

test('after a round, words found with a hint are apart from words found alone and words missed', () => {
  const words = ['cat', 'tie', 'tae', 'rate', 'line', 'nide'];
  const sort = (found, hinted) => reviewGroups(words, { found, hinted: new Set(hinted), common: new Set(['cat', 'tie', 'rate', 'line']) });
  // "rate" was hinted but never found, so it is still missed.
  assert.deepEqual(sort(['line', 'tae', 'cat'], ['rate', 'tae', 'line']), {
    missedCommon: ['tie', 'rate'], helped: ['tae', 'line'], alone: ['cat'], missedRare: ['nide'],
  });
  assert.deepEqual(sort(words, []), { missedCommon: [], helped: [], alone: words, missedRare: [] });
  assert.deepEqual(sort(words, words), { missedCommon: [], helped: words, alone: [], missedRare: [] });
});

test('stepping through missed words skips the others and goes round at both ends', () => {
  const missed = [false, true, false, true, true, false];
  assert.deepEqual([-1, 1, 2, 4, 5].map((i) => stepTo(missed, i, 1)), [1, 3, 3, 1, 1]);
  assert.deepEqual([-1, 1, 2, 4, 0].map((i) => stepTo(missed, i, -1)), [4, 4, 1, 3, 4]);
  assert.equal(stepTo([true], 0, -1), 0); // the only one stays selected
  assert.equal(stepTo([true], 0, 1), 0);
  assert.equal(stepTo([false, false], -1, -1), -1);
  assert.equal(stepTo([], -1, 1), -1);
});
