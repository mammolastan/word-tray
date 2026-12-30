import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findPath, parseWordList, rollBoard, solve } from '../src/game.js';
import { LIMITS, findNudges, pickNudge, pickWrittenHint, watchPlayer } from '../src/nudges.js';

const list = (name) => parseWordList(readFileSync(new URL(`../words/${name}.txt`, import.meta.url), 'utf8'));
const dictionary = list('enable1');
const common = list('common');

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// t e n d
// a s r e
// l i o p
// c u m b
const board = [...'tendasreliopcumb'];
const words = solve(board, dictionary);
const everyday = words.filter((w) => common.has(w));
/** A round in which these words were entered, traced on their first path. */
const round = (found) => ({ board, words, common, dictionary, found, used: new Set(found.flatMap((w) => findPath(board, w))) });
const texts = (nudges, kind) => nudges.filter((n) => n.kind === kind).map((n) => n.text);

// ---- When ----

const SECOND = 1000;
const step = 500;
/** The seconds at which nudges come. `during` gives the state at a time, and `events` happen at theirs. */
function run(seconds, { during = () => ({}), events = {}, limits = LIMITS, touch = true } = {}) {
  const watch = watchPlayer(0, limits);
  const times = [];
  for (let now = 0; now <= seconds * SECOND; now += step) {
    events[now / SECOND]?.(watch, now);
    if (touch) watch.acted(now);
    if (!watch.isStuck(now, during(now / SECOND))) continue;
    times.push(now / SECOND);
    watch.nudged(now);
  }
  return times;
}
const found = (watch, now) => { watch.said(now); watch.restart(now); };
const missed = (watch, now) => { watch.said(now); watch.missed(); };

test('a nudge comes after 20 seconds without a word, then every 20 seconds', () => {
  assert.deepEqual(run(65), [20, 40, 60]);
});

test('finding a word starts the 20 seconds again', () => {
  assert.deepEqual(run(45, { events: { 15: found } }), [35]);
  assert.deepEqual(run(60, { events: { 25: found } }), [20, 45]);
});

test('three misses in a row bring a nudge once their message has been read', () => {
  assert.deepEqual(run(15, { events: { 4: missed, 6: missed, 8: missed } }), [11]);
  assert.deepEqual(run(15, { events: { 4: missed, 6: missed } }), []);
  assert.deepEqual(run(15, { events: { 4: missed, 6: missed, 7: found, 8: missed } }), []);
});

test('misses never bring nudges closer together than 20 seconds', () => {
  const events = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [2 * i + 1, missed]));
  const times = run(60, { events, limits: { ...LIMITS, reading: 500 } });
  assert.ok(times.length > 1);
  times.slice(1).forEach((t, i) => assert.ok(t - times[i] >= 20));
});

test('a paused timer, a hint and the like restart the 20 seconds', () => {
  assert.deepEqual(run(60, { during: (t) => ({ resting: t >= 10 && t < 30 }) }), [49.5]);
  assert.deepEqual(run(20, { events: { 1: missed, 2: missed, 3: missed }, during: (t) => ({ resting: t >= 4 && t < 6 }) }), []);
});

test('a word being entered holds a nudge back until just after it', () => {
  assert.deepEqual(run(35, { during: (t) => ({ entering: t >= 18 && t < 25 }) }), [27.5]);
});

test('a message is left alone for a moment', () => {
  assert.deepEqual(run(30, { events: { 19: (w, now) => w.said(now) } }), [22]);
});

test('there are none in the last seconds, and no such limit in extra time', () => {
  assert.deepEqual(run(30, { during: (t) => ({ left: (30 - t) * SECOND }) }), []);
  assert.deepEqual(run(30, { during: (t) => ({ left: (31 - t) * SECOND }) }), [20]);
  assert.deepEqual(run(30), [20]);
});

test('nudges stop when nobody touches the phone, and start again 20 seconds after a touch', () => {
  assert.deepEqual(run(200, { touch: false }), [20, 40, 60]);
  assert.deepEqual(run(140, { touch: false, events: { 100: (w, now) => w.acted(now) } }), [20, 40, 60, 120, 140]);
});

// ---- What ----

test('a longer form is of an everyday word that was found', () => {
  assert.deepEqual(texts(findNudges(round(['tend'])), 'longer'), ['TEND has a longer form on this board.']);
  assert.deepEqual(texts(findNudges(round([])), 'longer'), []);
  const all = everyday.filter((w) => w.startsWith('tend'));
  assert.deepEqual(texts(findNudges(round(all)), 'longer'), []);
});

test('words that only look like a longer form are left out', () => {
  const pairs = [['let', 'letter'], ['bras', 'brass'], ['her', 'herring'], ['cop', 'copper']];
  for (const [base, word] of pairs) {
    const nudges = findNudges({ board, words: [word, base], common, dictionary, found: [base], used: new Set() });
    assert.deepEqual(texts(nudges, 'longer'), [], word);
  }
  const real = findNudges({ board, words: ['bake', 'baking'], common, dictionary, found: ['bake'], used: new Set() });
  assert.deepEqual(texts(real, 'longer'), ['BAKE has a longer form on this board.']);
});

test('a rearrangement uses exactly the letters of a found word', () => {
  const nudges = findNudges({ board, words: ['eat', 'tea', 'ten'], common, dictionary, found: ['eat'], used: new Set() });
  assert.deepEqual(texts(nudges, 'rearranged'), ['The letters in EAT make another word.']);
  assert.deepEqual(texts(findNudges({ board, words: ['eat', 'ten'], common, dictionary, found: ['eat'], used: new Set() }), 'rearranged'), []);
});

test('a starting letter says whether one word or more are left, and Qu stays together', () => {
  const start = (left) => texts(findNudges({ board, words: left, common, dictionary, found: [], used: new Set() }), 'start');
  assert.deepEqual(start(['sir', 'sort']), ['There are still words that start with S.']);
  assert.deepEqual(start(['sir']), ["There's still a word that starts with S."]);
  assert.deepEqual(start(['quit', 'quiet']), ['There are still words that start with QU.']);
});

test('an area is only named when nothing was entered there and an everyday word goes there', () => {
  const base = { board, words: everyday, common, dictionary, found: [] };
  const areas = (used, left = everyday) => findNudges({ ...base, words: left, used: new Set(used) }).filter((n) => n.kind === 'area').map((n) => n.key);
  assert.deepEqual(areas([]), []);
  assert.ok(!areas([12]).includes('area:bottom left corner'));
  assert.ok(!areas([9]).includes('area:bottom left corner'));
  const left = everyday.filter((w) => findPath(board, w).includes(12));
  assert.ok(left.length > 0);
  assert.ok(areas([0], left).includes('area:bottom left corner'));
  assert.ok(!areas([0], everyday.filter((w) => !findPath(board, w).includes(12))).includes('area:bottom left corner'));
});

test('only everyday words are hinted at, and with none left it stays quiet', () => {
  assert.ok(everyday.length < words.length);
  for (const n of findNudges(round(['tend']))) assert.ok(n.words.every((w) => common.has(w) && w !== 'tend'));
  assert.equal(pickNudge(round(everyday), { given: [] }), null);
});

test('nothing is repeated, and it stays quiet when everything has been said', () => {
  const given = [];
  const random = seeded(3);
  for (let next; (next = pickNudge(round(['tend', 'end']), { given }, random));) given.push(next);
  assert.ok(given.length > 4);
  assert.equal(new Set(given.map((n) => n.key)).size, given.length);
  assert.equal(new Set(given.map((n) => n.text)).size, given.length);
});

test('without a focus the kinds take turns', () => {
  const state = { board, words: ['eat', 'tea', 'eats', 'sir'], common, dictionary, found: ['eat'], used: new Set([0]) };
  const given = [];
  for (let i = 0; i < 3; i++) given.push(pickNudge(state, { given }, seeded(i + 1)));
  assert.equal(new Set(given.map((n) => n.kind)).size, 3);
});

test('a nudge that fits the focus comes first', () => {
  const state = { board, words: ['eat', 'tea', 'eats', 'sir', 'sat', 'ate'], common, dictionary, found: ['eat'], used: new Set([0]) };
  const first = (focus, change = {}) => new Set(Array.from({ length: 20 }, (_, i) => pickNudge({ ...state, ...change }, { given: [], focus }, seeded(i * 2e8)).key));
  assert.deepEqual([...first('longer')], ['longer:eat']);
  assert.deepEqual([...first('rearranged')], ['rearranged:aet']);
  assert.deepEqual([...first('ending:s')], ['longer:eat']);
  assert.deepEqual([...first('start:a')], ['start:a']);
  assert.deepEqual([...first('start:vowel')].map((k) => k.slice(-1)).every((l) => 'aeiou'.includes(l)), true);
  assert.ok(first('group:sh').size > 1); // no kind fits, so they vary
  assert.ok(first('longer', { found: [] }).size >= 1); // none available, so another kind steps in
});

test('on rolled boards every nudge is true, short, and names no word left to find', () => {
  const random = seeded(11);
  const kinds = new Set();
  for (let i = 0; i < 12; i++) {
    const rolled = rollBoard(random);
    const all = solve(rolled, dictionary);
    const got = all.filter(() => random() < 0.25);
    const used = new Set(got.slice(0, 3).flatMap((w) => findPath(rolled, w)));
    const left = all.filter((w) => common.has(w) && !got.includes(w));
    for (const n of findNudges({ board: rolled, words: all, common, dictionary, found: got, used })) {
      kinds.add(n.kind);
      const named = (n.text.match(/\b[A-Z]{3,}\b/g) ?? []).map((w) => w.toLowerCase());
      assert.ok(named.every((w) => got.includes(w)), n.text);
      assert.ok(n.words.length && n.words.every((w) => left.includes(w)), n.text);
      const [word] = n.words;
      if (n.kind === 'longer') assert.ok(word.length > named[0].length && word.startsWith(named[0].slice(0, -1)), `${n.text} ${word}`);
      if (n.kind === 'rearranged') assert.equal([...word].sort().join(), [...named[0]].sort().join());
      if (n.kind === 'start') assert.ok(n.text.endsWith(` ${word[0] === 'q' ? 'QU' : word[0].toUpperCase()}.`));
      assert.ok(n.text.length <= 42 && (named[0]?.length ?? 0) <= 6, n.text);
    }
  }
  assert.deepEqual([...kinds].sort(), ['area', 'longer', 'rearranged', 'start']);
});

// ---- Hint ----

/** What Hint says when pressed `count` times. */
function press(state, count, { given = [], random = seeded(5) } = {}) {
  return Array.from({ length: count }, () => {
    const next = pickWrittenHint(state, { given }, random);
    given.push(next);
    return next;
  });
}

test('Hint says everything once, automatic nudges included, then goes round, oldest first', () => {
  const state = round(['tend', 'end']);
  const all = findNudges(state).map((n) => n.key).sort();
  assert.ok(all.length > 4);
  const nudge = pickNudge(state, { given: [] }, seeded(9));
  const keys = [nudge, ...press(state, all.length * 3 - 1, { given: [nudge] })].map((n) => n.key);
  const first = keys.slice(0, all.length);
  assert.deepEqual([...first].sort(), all);
  assert.deepEqual(keys, [...first, ...first, ...first]);
});

test('Hint goes on to something new when a found word makes it possible', () => {
  const state = { board, words: ['eat', 'tea', 'ten'], common, dictionary, found: [], used: new Set() };
  const given = [];
  press(state, 5, { given });
  assert.deepEqual(new Set(given.map((n) => n.key)), new Set(['start:e', 'start:t']));
  assert.equal(press({ ...state, found: ['eat'] }, 1, { given })[0].key, 'rearranged:aet');
});

test('with one thing to say, Hint says it again', () => {
  const state = { board, words: ['sir'], common, dictionary, found: [], used: new Set() };
  assert.deepEqual(press(state, 3).map((n) => n.key), ['start:s', 'start:s', 'start:s']);
});

test('with only less common words left, Hint says so, with a letter one starts with', () => {
  const rare = words.filter((w) => !common.has(w));
  const say = (left, count) => press({ board, words: [...everyday, ...left], common, dictionary, found: everyday, used: new Set() }, count).map((n) => n.text);
  const [one] = rare;
  const letter = one[0].toUpperCase();
  assert.deepEqual(say([one], 2), Array(2).fill(`Only one less common word is left. It starts with ${letter}.`));
  const other = rare.find((w) => w[0] !== one[0]);
  assert.deepEqual(say([one, other], 2).sort(), [one, other].map((w) => `Only less common words are left. One starts with ${w[0].toUpperCase()}.`).sort());
  const same = rare.find((w) => w !== one && w[0] === one[0]);
  assert.deepEqual(say([one, same], 1), [`Only less common words are left. Some start with ${letter}.`]);
  const letters = new Set(rare.map((w) => w[0])).size;
  assert.equal(new Set(say(rare, letters)).size, letters);
});

test('with no words left, Hint has nothing to say', () => {
  assert.equal(pickWrittenHint(round(words), { given: [] }), null);
});

test('through whole rounds, what Hint says is true of the words left, and never repeats the last one if it can', () => {
  const random = seeded(21);
  for (let i = 0; i < 6; i++) {
    const rolled = rollBoard(random);
    const all = solve(rolled, dictionary);
    const state = { board: rolled, words: all, common, dictionary, found: [], used: new Set() };
    const given = [];
    while (state.found.length < all.length) {
      const [next] = press(state, 1, { given, random });
      const left = all.filter((w) => !state.found.includes(w));
      const everydayLeft = left.some((w) => common.has(w));
      assert.equal(next.kind === 'rare', !everydayLeft);
      assert.ok(next.words.length && next.words.every((w) => left.includes(w) && common.has(w) === everydayLeft), next.text);
      const named = (next.text.match(/\b[A-Z]{3,}\b/g) ?? []).map((w) => w.toLowerCase());
      assert.ok(named.every((w) => state.found.includes(w)), next.text);
      assert.ok(next.text.length <= 56, next.text);
      if (next.key === given.at(-2)?.key && everydayLeft) assert.equal(findNudges(state).length, 1);
      const word = left[Math.floor(random() * left.length)];
      state.found.push(word);
      findPath(rolled, word).forEach((t) => state.used.add(t));
    }
    assert.equal(pickWrittenHint(state, { given }), null);
  }
});
