import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseOf, parseWordList, rollBoard, solve } from '../src/game.js';
import { LIMITS, describePattern, findPatterns } from '../src/patterns.js';

const common = parseWordList(readFileSync(new URL('../words/common.txt', import.meta.url), 'utf8'));

// The same "random" numbers on every run.
function numbers(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const roll = numbers(1);
const boards = Array.from({ length: 80 }, () => rollBoard(roll));
const wordLists = boards.map((board) => solve(board, common));

/** Rounds by a player who finds half of all words, except those `weakness` picks, found at the rate it gives. */
function play(rounds, weakness = () => 1, seed = 2) {
  const random = numbers(seed);
  return wordLists.slice(0, rounds).map((words, i) => {
    const got = new Set();
    for (const word of words) if (random() < 0.5 * weakness(word, got, words, i)) got.add(word);
    return { at: i + 1, practice: [], got: [...got], missed: words.filter((w) => !got.has(w)) };
  });
}

const sorted = (word) => [...word].sort().join('');
const isLonger = (word, got, words) => got.has(baseOf(word, new Set(words)));
const isRearranged = (word, got) => [...got].some((g) => g.length === word.length && sorted(g) === sorted(word));

const weaknesses = {
  longer: isLonger,
  rearranged: isRearranged,
  'ending:s': (w) => /[^s]s$/.test(w) && w.length > 3,
  'ending:long': (w) => /...(ed|er|ers|est|ing|ings|ly)$/.test(w),
  'group:ea': (w) => w.includes('ea'),
  'group:st': (w) => w.includes('st'),
  'start:t': (w) => w.startsWith('t'),
  'start:vowel': (w) => /^[aeiou]/.test(w),
};
for (const [id, has] of Object.entries(weaknesses)) {
  test(`a player who misses ${id} words gets that focus`, () => {
    const { focus } = findPatterns(play(60, (...args) => (has(...args) ? 0.1 : 1)));
    assert.equal(focus?.id, id);
    assert.ok(focus.missed - focus.usual >= LIMITS.minGap);
    assert.equal(focus.examples.length, 3);
  });
}

test('a player with no weakness gets no focus', () => {
  const seeds = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const wrong = seeds.filter((seed) => findPatterns(play(60, undefined, seed)).focus);
  assert.ok(wrong.length <= 1, `${wrong.length} of ${seeds.length} got one`);
});

test('missing long words is not a pattern, even though endings make words long', () => {
  assert.equal(findPatterns(play(60, (w) => (w.length >= 5 ? 0.2 : 1))).focus, null);
});

const vowels = (w) => (weaknesses['start:vowel'](w) ? 0.1 : 1);

test('nothing is said until there are enough counted rounds', () => {
  const history = play(LIMITS.minRounds, vowels);
  const practice = play(30, vowels).map((r) => ({ ...r, at: r.at + 100, practice: ['hint'] }));
  assert.deepEqual(findPatterns([]), { rounds: 0, needed: LIMITS.minRounds, focus: null, others: [] });
  assert.deepEqual(findPatterns([...history.slice(1), ...practice]), { rounds: LIMITS.minRounds - 1, needed: 1, focus: null, others: [] });
  assert.equal(findPatterns(history).focus.id, 'start:vowel');
});

test('each limit can keep a pattern back', () => {
  const history = play(60, vowels);
  for (const change of [{ minChances: 1e4 }, { minWords: 1e4 }, { minGap: 0.9 }, { chance: 100, chanceMain: 100 }]) {
    assert.equal(findPatterns(history, { ...LIMITS, ...change }).focus, null, JSON.stringify(change));
  }
});

test('one word missed over and over is not a pattern', () => {
  const history = Array.from({ length: 40 }, (_, i) => ({ at: i + 1, practice: [], got: ['cat', 'dog', 'pig'], missed: ['she'] }));
  assert.equal(findPatterns(history).focus, null);
});

test('words are compared with others of the same length on the same board', () => {
  // Of the four-letter words without SH, 1 of 2 is missed, so 1 of the 2 with it would be usual.
  const round = (i, sh) => ({ at: i, practice: [], got: ['bird', 'cat'], missed: [...sh, 'tree', 'oak'] });
  const pairs = [['shed', 'wish'], ['shop', 'dish'], ['fish', 'show'], ['shoe', 'rash'], ['shot', 'gush']];
  const { focus } = findPatterns(Array.from({ length: 30 }, (_, i) => round(i + 1, pairs[i % 5])));
  assert.equal(focus.id, 'group:sh');
  assert.equal(focus.missed, 1);
  assert.equal(focus.usual, 0.5);
  assert.deepEqual(focus.examples, [{ word: 'shot' }, { word: 'gush' }, { word: 'shoe' }]);
});

test('examples pair the missed word with the one that was found', () => {
  const longer = findPatterns(play(60, (...args) => (isLonger(...args) ? 0.1 : 1))).focus;
  for (const { word, from } of longer.examples) assert.ok(word.startsWith(from.slice(0, -1)) && word.length > from.length);
  const rearranged = findPatterns(play(60, (...args) => (isRearranged(...args) ? 0.1 : 1))).focus;
  for (const { word, from } of rearranged.examples) assert.ok(word !== from && sorted(word) === sorted(from));
});

test('the focus holds steady from round to round', () => {
  const weak = (w) => (w.includes('ea') ? 0.35 : /^[aeiou]/.test(w) ? 0.6 : 1); // two weaknesses that cost about the same
  const history = play(80, weak);
  const ids = [];
  for (let n = 30; n <= 80; n++) ids.push(findPatterns(history.slice(0, n)).focus?.id);
  const changes = ids.filter((id, i) => i && id !== ids[i - 1]).length;
  assert.ok(changes <= 3, `${changes} changes in 50 rounds`);
});

test('improvement is noticed, and a habit that is fixed goes away', () => {
  const until = (round, after) => (w, got, words, i) => (i < round ? vowels(w) : vowels(w) === 1 ? 1 : after);
  const better = findPatterns(play(40, until(30, 0.5))).focus;
  assert.equal(better.id, 'start:vowel');
  assert.equal(better.change.way, 'better');
  assert.equal(better.change.rounds, 10);
  assert.equal(findPatterns(play(40, vowels)).focus.change.way, 'same');
  assert.equal(findPatterns(play(14, vowels)).focus.change, null); // only 4 rounds to compare with
  assert.notEqual(findPatterns(play(80, until(30, 1))).focus?.id, 'start:vowel');
});

test('other patterns are few and not the same words again', () => {
  const weak = (w, got, words) => (vowels(w) < 1 || w.includes('st') || isLonger(w, got, words) ? 0.1 : 1);
  const { focus, others } = findPatterns(play(80, weak));
  assert.ok(others.length >= 1 && others.length <= 3);
  const ids = [focus.id, ...others.map((o) => o.id)];
  assert.equal(new Set(ids).size, ids.length);
});

test('a board saved with a round makes no difference', () => {
  const history = play(40, vowels);
  assert.deepEqual(findPatterns(history.map((r, i) => ({ ...r, board: boards[i] }))), findPatterns(history));
});

test('the wording is plain and never says that every word was missed', () => {
  const base = { missed: 0.72, usual: 0.5, examples: [{ word: 'tender', from: 'tend' }, { word: 'stoned', from: 'stone' }], change: null };
  assert.deepEqual(describePattern({ ...base, id: 'longer' }), {
    title: 'Try adding endings',
    finding: 'When you found a word, you missed its longer forms 7 times out of 10. For your other words of the same length, it was 5.',
    examples: 'TEND\u00a0→\u00a0TENDER, STONE\u00a0→\u00a0STONED',
    habit: 'After each word you find, try \u2011s, \u2011ed, \u2011er and \u2011ing on the end.',
    change: '',
  });
  const say = (change) => describePattern({ ...base, id: 'group:ee', ...change });
  assert.match(say({ missed: 0.97 }).finding, /97% of the time.* 50%\.$/);
  assert.match(say({ missed: 0.74, usual: 0.66 }).finding, /74% of the time.* 66%\.$/); // both round to 7
  assert.equal(say({}).habit, 'When you see E next to another E, try to build words around the pair.');
  const change = { recent: 0.5, before: 0.8, rounds: 10 };
  assert.equal(say({ change: { ...change, way: 'better' } }).change,
    "You're improving: you missed them 5 times out of 10 in your last 10 rounds, down from 8 in the 10 before.");
  assert.equal(say({ change: { ...change, way: 'same' } }).change, 'No clear change in your last 10 rounds.');
  for (const id of ['rearranged', 'ending:s', 'ending:ed', 'ending:er', 'ending:long', 'start:q', 'start:vowel']) {
    assert.doesNotMatch(Object.values(describePattern({ ...base, id })).join(' '), /undefined|null|NaN/);
  }
  assert.match(describePattern({ ...base, id: 'start:q' }).title, /QU$/);
});
