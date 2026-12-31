import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findPath, parseWordList, rollBoard } from '../src/game.js';
import { mergeHistory, parseHistory, serialize } from '../src/progress.js';
import {
  LIMITS, applyRounds, dayOf, describeState, finishWord, fitsClue, freeClue, judge, lastClue, makeBoard, mergeTraining, packTraining, pickWords, planSession, readClue, readTraining,
} from '../src/training.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 10, 12).getTime();
const common = parseWordList(readFileSync(new URL('../words/common.txt', import.meta.url), 'utf8'));
const round = (at, missed, got = [], board) => ({ at, practice: [], got, missed, ...(board ? { board } : {}) });
const turn = (state, word, result, now) => finishWord(state, { word, result, seconds: 9, clues: 0, tries: 1, made: false }, now);
const options = { dictionary: common };
const dueIn = (state, word, now) => state.get(word).due - dayOf(now);
const seeded = (seed) => () => { // a small repeatable generator
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

test('quick finds stretch the gaps until the word is learned', () => {
  let state = new Map();
  let now = NOW;
  for (const gap of [3, 7, 16, 35]) {
    state = turn(state, 'crate', 'quick', now);
    assert.equal(dueIn(state, 'crate', now), gap);
    now += gap * DAY;
  }
  state = turn(state, 'crate', 'quick', now);
  assert.equal(state.get('crate').due, null);
  assert.deepEqual(describeState(state, now), { active: 0, learned: 1, nextIn: null, nextCount: 0 });
});

test('a slow find repeats its gap, and anything else comes back tomorrow, two places down', () => {
  let state = turn(turn(new Map(), 'crate', 'quick', NOW), 'crate', 'quick', NOW);
  state = turn(state, 'crate', 'slow', NOW);
  assert.equal(dueIn(state, 'crate', NOW), 7);
  for (const result of ['clue', 'shown', 'skip']) {
    const after = turn(state, 'crate', result, NOW);
    assert.equal(dueIn(after, 'crate', NOW), 1);
    assert.equal(after.get('crate').gap, 0);
  }
  assert.equal(judge(LIMITS.quick, 0), 'quick');
  assert.equal(judge(LIMITS.quick + 1, 0), 'slow');
  assert.equal(judge(2, 1), 'clue');
});

test('days change at local midnight', () => {
  assert.equal(dayOf(new Date(2026, 5, 11, 0, 1).getTime()) - dayOf(new Date(2026, 5, 10, 23, 59).getTime()), 1);
});

test('finding a word in a later round counts once a day', () => {
  const state = turn(new Map(), 'crate', 'clue', NOW);
  assert.equal(applyRounds(state, [round(NOW + 1000, [], ['crate'])]).get('crate').gap, 0);
  const next = applyRounds(state, [round(NOW + DAY, [], ['crate']), round(NOW + DAY + 1000, [], ['crate'])]);
  assert.equal(next.get('crate').gap, 1);
  assert.equal(dueIn(next, 'crate', NOW + DAY), 3);
});

test('new words are the most missed ones that are still being missed', () => {
  const history = [
    round(NOW - 5 * DAY, ['crate', 'lemon', 'stone']),
    round(NOW - 4 * DAY, ['crate', 'house'], ['stone']),
    round(NOW - 3 * DAY, ['mouse'], ['lemon', 'lemon']),
  ];
  assert.deepEqual(pickWords(new Map(), history, NOW, options), ['crate', 'mouse', 'house']);
});

test('due words come first, and new ones only fill the room left', () => {
  const words = [...common].filter((w) => w.length === 5).slice(0, 60);
  const history = [round(NOW - DAY, words)];
  assert.equal(pickWords(new Map(), history, NOW, options).length, LIMITS.newPerDay);
  let state = new Map();
  for (const w of words.slice(0, 10)) state = turn(state, w, 'clue', NOW - 9 * DAY);
  const picked = pickWords(state, history, NOW, options);
  assert.equal(picked.length, LIMITS.session);
  assert.deepEqual(picked.slice(0, 10).sort(), words.slice(0, 10).sort());
  for (const w of words.slice(0, 8)) state = turn(state, w, 'quick', NOW);
  assert.equal(pickWords(new Map([...state].map(([w, e]) => [w, { ...e, began: dayOf(NOW) }])), history, NOW, options).length, 2);
});

test('a learned word starts over only when it is missed twice more', () => {
  const state = new Map([['crate', { gap: 4, due: null, began: 1, at: NOW - 5 * DAY, log: [] }]]);
  const missed = (n) => Array.from({ length: n }, (_, i) => round(NOW - 4 * DAY + i, ['crate']));
  assert.deepEqual(pickWords(state, [round(NOW - 9 * DAY, ['crate']), ...missed(1)], NOW, options), []);
  assert.deepEqual(pickWords(state, missed(2), NOW, options), ['crate']);
  assert.equal(turn(state, 'crate', 'quick', NOW).get('crate').gap, 1);
});

test('a made board always has the word, on 16 real tiles', () => {
  const random = seeded(3);
  for (const word of [...[...common].filter((w) => w.length <= 10 && !/q(?!u)/.test(w)).filter((_, i) => i % 40 === 0), 'quiz', 'kick', 'queue', 'banana']) {
    const board = makeBoard(word, random);
    assert.ok(findPath(board, word), word);
    assert.equal(board.length, 16);
    assert.ok(board.every((tile) => /^([a-pr-z]|qu)$/.test(tile)));
  }
});

test('a session starts on the real board, then takes turns, and never repeats a board in a row', () => {
  const random = seeded(5);
  const board = makeBoard('crate', random);
  const history = [round(NOW - DAY, ['crate'], [], board)];
  const [first] = planSession(new Map(), history, NOW, options, random);
  assert.deepEqual(first, { word: 'crate', board, made: false });
  const [second] = planSession(turn(new Map(), 'crate', 'clue', NOW - DAY), history, NOW, options, random);
  assert.equal(second.made, true);
  assert.ok(findPath(second.board, 'crate'));

  const words = [...common].filter((w) => w.length === 4 && findPath(board, w));
  const plan = planSession(new Map(), [round(NOW - DAY, ['crate', ...words], [], board)], NOW, options, random);
  plan.forEach((item, i) => {
    assert.ok(findPath(item.board, item.word));
    if (i) assert.notDeepEqual(item.board, plan[i - 1].board);
  });
  assert.ok(plan.filter((item) => !item.made).length <= LIMITS.perBoard);
});

test('old rounds without a board can be trained, and no rounds give nothing', () => {
  const [item] = planSession(new Map(), [round(NOW - DAY, ['crate'])], NOW, options);
  assert.equal(item.made, true);
  assert.deepEqual(planSession(new Map(), [], NOW, options), []);
});

test('clues go from the length to the whole word', () => {
  const board = [...'crat', ...'xxxe', ...'xxxx', ...'xxxx'];
  assert.equal(lastClue(board, 'crate'), 6);
  assert.deepEqual(readClue(board, 'crate', 0), { text: 'Find a word with 5 letters.', tiles: [] });
  assert.deepEqual(readClue(board, 'crate', 1), { text: 'Find a word with 5 letters, starting with C.', tiles: [] });
  assert.deepEqual(readClue(board, 'crate', 2), { text: 'Find a word with 5 letters, starting with C.', tiles: [0] });
  assert.deepEqual(readClue(board, 'crate', 5), { text: 'Find a word with 5 letters, starting with CRAT.', tiles: [0, 1, 2, 3] });
  assert.deepEqual(readClue(board, 'crate', 6), { text: 'The word is CRATE. Trace it to go on.', tiles: [0, 1, 2, 3, 7] });
  assert.equal(fitsClue(board, 'crat', 1, 'tarc', [3, 2, 1, 0]), false);
  assert.equal(fitsClue(board, 'crat', 0, 'tarc', [3, 2, 1, 0]), true);
  assert.equal(freeClue('crate', ['aaaaa', 'bbbbb'], new Set(['aaaaa', 'bbbbb'])), 0);
  const five = ['a', 'b', 'c', 'd', 'e'].map((c) => c.repeat(5));
  assert.equal(freeClue('crate', five, new Set(five)), 1);
});

test('training is saved, read back, checked and merged', () => {
  const state = turn(turn(new Map(), 'crate', 'quick', NOW), 'constructor', 'clue', NOW);
  const text = JSON.stringify(packTraining(state));
  assert.deepEqual(readTraining(JSON.parse(text)), state);
  for (const bad of [null, undefined, 5, {}, 'x', [5, null, ['crate'], ['crate', 9, 1, 1, 1, []], ['crate', 0, -1, 1, 1, []], ['crate', 0, 1, 1, 1, [[1]]]]]) {
    assert.equal(readTraining(bad).size, 0);
  }
  const later = turn(state, 'crate', 'clue', NOW + DAY);
  assert.deepEqual(mergeTraining(later, state).get('crate'), later.get('crate'));
  assert.deepEqual(mergeTraining(state, later).get('crate'), later.get('crate'));
});

test('a backup with training still reads as a history', () => {
  const history = [round(NOW, ['crate'], ['lemon'], rollBoard())];
  const text = serialize(history, { training: packTraining(turn(new Map(), 'crate', 'quick', NOW)) });
  assert.deepEqual(parseHistory(text), mergeHistory(history, []));
  assert.equal(readTraining(JSON.parse(text).training).size, 1);
});

test('new words are spread over the boards they were missed on', () => {
  const random = seeded(8);
  const rounds = [1, 2, 3, 4].map((n) => {
    const board = rollBoard(random);
    return round(NOW - n * DAY, [...common].filter((w) => w.length === 4 && findPath(board, w)), [], board);
  });
  const plan = planSession(new Map(), rounds.reverse(), NOW, options, random);
  assert.equal(plan.length, LIMITS.newPerDay);
  assert.ok(plan.filter((item) => !item.made).length >= LIMITS.newPerDay - 1);
});
