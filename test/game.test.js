import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DICE, areAdjacent, checkWord, findPath, fitsHint, parseWordList, pickHint, rollBoard, scoreWord, solve, stepTo, totalScore, wordFromPath,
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
  const words = ['cater', 'cate', 'cat', 'eat'];
  const common = new Set(['cat', 'eat']);
  const pick = (found, hinted, current) => {
    const picks = [0, 0.3, 0.6, 0.99].map((r) => pickHint(words, { common, found, hinted: new Set(hinted), current }, () => r));
    return [...new Set(picks)].sort();
  };
  assert.deepEqual(pick([], []), ['cat', 'eat']);
  assert.deepEqual(pick(['cat'], []), ['eat']);
  assert.deepEqual(pick(['cat'], ['eat'], 'eat'), ['cate', 'cater']);
  assert.deepEqual(pick(['cat', 'eat'], ['cate', 'cater'], 'cate'), ['cater']);
  assert.deepEqual(pick(['cat', 'eat', 'cater'], ['cate'], 'cate'), ['cate']);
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

test('stepping through missed words skips the others and goes round at both ends', () => {
  const missed = [false, true, false, true, true, false];
  assert.deepEqual([-1, 1, 2, 4, 5].map((i) => stepTo(missed, i, 1)), [1, 3, 3, 1, 1]);
  assert.deepEqual([-1, 1, 2, 4, 0].map((i) => stepTo(missed, i, -1)), [4, 4, 1, 3, 4]);
  assert.equal(stepTo([true], 0, -1), 0); // the only one stays selected
  assert.equal(stepTo([true], 0, 1), 0);
  assert.equal(stepTo([false, false], -1, -1), -1);
  assert.equal(stepTo([], -1, 1), -1);
});
