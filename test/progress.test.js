import test from 'node:test';
import assert from 'node:assert/strict';
import {
  averagePace, describeRound, isCounted, makeRound, mergeHistory, missedWords, parseHistory, serialize, shareFound, summarize, weakWords,
} from '../src/progress.js';

const common = new Set(['cat', 'rate', 'crate', 'traces']);
const full = {
  at: 1000, elapsed: 180_000, words: ['traces', 'crate', 'rate', 'cat', 'tace'], found: ['cat', 'tace'], foundTimes: [5_000, 70_000],
  hinted: new Set(), common, finished: true, paused: false, replay: false,
};
const round = (at, got, missed, practice = []) => ({ at, practice, got, missed });
const many = (n, got, missed, from = 1) => Array.from({ length: n }, (_, i) => round(from + i, got, missed));

test('a full round counts, and only everyday words are measured', () => {
  const r = makeRound(full);
  assert.deepEqual(r, { at: 1000, practice: [], got: ['cat'], missed: ['traces', 'crate', 'rate'], pace: [1, 1, 0] });
  assert.ok(isCounted(r));
  assert.equal(shareFound([r]), 0.25);
});

test('hints, pausing, ending early and replays make a round practice', () => {
  const reasons = (change) => makeRound({ ...full, ...change }).practice;
  assert.deepEqual(reasons({ hinted: new Set(['rate']) }), ['hint']);
  assert.deepEqual(reasons({ paused: true }), ['paused']);
  assert.deepEqual(reasons({ finished: false }), ['ended']);
  assert.deepEqual(reasons({ replay: true }), ['replay']);
});

test('a word found with a hint is still one to learn', () => {
  const r = makeRound({ ...full, hinted: new Set(['cat']) });
  assert.deepEqual(r.got, []);
  assert.ok(r.missed.includes('cat'));
});

test('replays and rounds given up early do not feed the missed words', () => {
  assert.deepEqual(makeRound({ ...full, replay: true }).missed, []);
  assert.deepEqual(makeRound({ ...full, finished: false, elapsed: 20_000 }).missed, []);
  assert.equal(makeRound({ ...full, finished: false, paused: true, elapsed: 400_000 }).missed.length, 3);
});

test('a round with no words found is not kept', () => {
  assert.equal(makeRound({ ...full, found: [] }), null);
});

test('a board with no everyday words does not count', () => {
  assert.ok(!isCounted(makeRound({ ...full, common: new Set() })));
});

test('the last 10 rounds are compared with the 10 before, ignoring practice', () => {
  const history = [
    ...many(5, ['cat'], [], 1), // too old to matter
    ...many(10, ['cat'], ['rate', 'crate', 'traces'], 100),
    ...many(10, ['cat', 'rate'], ['crate', 'traces'], 200),
    round(300, [], ['cat'], ['hint']),
  ];
  const s = summarize(history);
  assert.equal(s.recent, 0.5);
  assert.equal(s.previous, 0.25);
  assert.equal(s.counted, 25);
  assert.equal(s.practice, 1);
  assert.deepEqual(s.byLength.map((l) => [l.group, l.recent, l.previous]), [['3', 1, 1], ['4', 1, 0], ['5', 0, 0], ['6+', 0, 0]]);
});

test('no comparison until there are 5 earlier rounds', () => {
  assert.equal(summarize(many(14, ['cat'], [])).previous, null);
  assert.equal(summarize(many(14, ['cat'], [])).roundsToCompare, 1);
  assert.equal(summarize(many(15, ['cat'], [])).previous, 1);
  assert.equal(summarize([]).recent, null);
});

test('big boards weigh more than small ones in an average', () => {
  assert.equal(shareFound([round(1, ['cat'], []), round(2, [], ['cat', 'rate', 'crate'])]), 0.25);
});

test('the trend gives each round and its running average', () => {
  const t = summarize([...many(10, ['cat'], []), round(50, [], ['cat'])]).trend;
  assert.equal(t.length, 11);
  assert.equal(t[10].share, 0);
  assert.equal(t[10].average, 0.9);
});

test('missed words need two misses and are sorted by how often', () => {
  const history = [
    round(1, ['cat'], ['rate', 'crate']),
    round(2, [], ['rate', 'crate', 'cat']),
    round(3, ['crate'], ['rate'], ['hint']),
  ];
  assert.deepEqual(missedWords(history), [
    { word: 'rate', got: 0, missed: 3 },
    { word: 'crate', got: 1, missed: 2 },
  ]);
});

test('each word is counted in the minute it was found', () => {
  const pace = (foundTimes) => makeRound({ ...full, foundTimes }).pace;
  assert.deepEqual(pace([0, 59_999, 60_000, 119_999, 120_000, 179_999]), [2, 2, 2]);
  assert.deepEqual(pace([180_000, 180_150]), [0, 0, 2]); // as the timer ran out
});

test('practice rounds have no pace', () => {
  for (const change of [{ paused: true }, { replay: true }, { finished: false }, { hinted: new Set(['rate']) }]) {
    assert.ok(!('pace' in makeRound({ ...full, ...change })));
  }
});

const paced = (n, pace, from) => many(n, ['cat'], ['rate'], from).map((r) => ({ ...r, pace }));

test('pace is averaged over the last 10 rounds that have it', () => {
  const s = summarize([...many(12, ['cat'], []), ...paced(10, [12, 9, 6], 100), ...paced(10, [6, 6, 0], 200), ...many(3, ['cat'], [], 300)]);
  assert.deepEqual(s.pace, { rounds: 10, perMinute: 4, byMinute: [6, 6, 0] });
  assert.deepEqual(s.previousPace, { rounds: 10, perMinute: 9, byMinute: [12, 9, 6] });
  assert.equal(s.trend[0].perMinute, null);
  assert.equal(s.trend[12].perMinute, 9);
});

test('rounds without pace still count, and pace is only compared with 5 or more', () => {
  const old = summarize(many(20, ['cat'], []));
  assert.equal(old.pace, null);
  assert.equal(old.recent, 1);
  assert.equal(summarize(paced(14, [1, 1, 1], 1)).previousPace, null);
  assert.equal(summarize(paced(15, [1, 1, 1], 1)).previousPace.rounds, 5);
  assert.equal(averagePace([]), null);
});

test('weak words are missed more often than found', () => {
  const history = [
    round(1, ['cat', 'eat'], ['rate', 'crate']),
    round(2, ['cat', 'eat'], ['rate', 'crate']),
    round(3, ['crate'], ['rate', 'cat', 'eat']),
    round(4, [], ['rate', 'cat']),
  ];
  assert.deepEqual([...weakWords(history)], [['rate', 4], ['crate', 1]]); // cat is even, eat is mostly found
  assert.equal(weakWords([]).size, 0);
});

test('backups keep pace, and a damaged pace does not lose the round', () => {
  const good = paced(1, [3, 2, 1], 1);
  assert.deepEqual(parseHistory(serialize(good)), good);
  for (const pace of [[1, 2], [1, 2, -1], [1, 2, 'x'], 'fast', null]) {
    assert.deepEqual(parseHistory(serialize([{ ...good[0], pace }])), [round(1, ['cat'], ['rate'])]);
  }
});

test('the board is saved with a round, as a copy', () => {
  const board = ['qu', ...'abcdefghijklmno'];
  const r = makeRound({ ...full, board });
  const practice = makeRound({ ...full, board, paused: true });
  const saved = [...board];
  board[0] = 'x';
  assert.deepEqual(r.board, saved);
  assert.deepEqual(practice.board, saved);
});

test('backups keep the board, and rounds without one or with a damaged one still load', () => {
  const board = ['qu', ...'abcdefghijklmno'];
  const old = round(1, ['cat'], ['rate']);
  const history = [old, { ...round(2, ['cat'], ['rate']), pace: [1, 0, 0], board }];
  assert.deepEqual(parseHistory(serialize(history)), history);
  assert.equal(JSON.parse(serialize(history)).version, 1);
  for (const bad of [board.slice(1), [...board.slice(1), 'q'], [...board.slice(1), 'ab'], [...board.slice(1), ['a']], 'abc', null]) {
    assert.deepEqual(parseHistory(serialize([{ ...old, board: bad }])), [old]);
  }
  assert.deepEqual(mergeHistory([old], history), history);
});

test('backups survive a round trip and merge without duplicates', () => {
  const a = [round(1, ['cat'], ['rate']), round(2, [], ['cat'], ['paused'])];
  const b = [round(2, [], ['cat'], ['paused']), round(3, ['cat'], [])];
  assert.deepEqual(parseHistory(serialize(a)), a);
  assert.deepEqual(mergeHistory(b, a).map((r) => r.at), [1, 2, 3]);
});

test('files that are not backups are refused, and damaged rounds are dropped', () => {
  assert.throws(() => parseHistory('hello'));
  assert.throws(() => parseHistory('{"rounds":[]}'));
  const good = round(1, ['cat'], []);
  const bad = [null, { at: 'x' }, round(2, ['<b>'], []), round(3, ['cat'], 'no'), round(4, [], [], ['other'])];
  assert.deepEqual(parseHistory(JSON.stringify({ app: 'word-tray', version: 1, rounds: [good, ...bad] })), [good]);
});

test('playing on after time ran out does not change the saved round', () => {
  const live = { ...full, found: ['cat', 'tace'], foundTimes: [5_000, 70_000], hinted: new Set() };
  const saved = makeRound(live);
  const before = structuredClone(saved);
  live.found.push('rate');
  live.foundTimes.push(200_000);
  live.hinted.add('crate');
  assert.deepEqual(saved, before);
  assert.ok(saved.missed.includes('rate'));
  assert.equal(makeRound({ ...full, found: [], foundTimes: [] }), null); // nothing found in time
});

test('the summary says how many words came after time ran out', () => {
  const r = { found: 3, words: 40, score: 1, total: 60 };
  assert.equal(describeRound(r), 'You found 3 of 40 words and scored 1 of 60 points.');
  assert.match(describeRound({ ...r, late: 1 }), / 1 word came after time ran out and isn't part of your progress\.$/);
  assert.match(describeRound({ ...r, late: 2, helped: 1 }), / 2 words came after time ran out and aren't part of your progress\. First letter helped with 1\.$/);
});

test('nudges are saved with when they came and how long the next word took', () => {
  const nudges = [{ kind: 'longer', key: 'longer:cat', at: 20_400 }, { kind: 'start', key: 'start:r', at: 90_000 }];
  const r = makeRound({ ...full, nudges });
  assert.deepEqual(r.nudges, [['longer', 20, 50], ['start', 90, null]]);
  assert.ok(isCounted(r)); // a nudge is not a hint
  assert.deepEqual({ ...r, nudges: undefined }, { ...makeRound(full), nudges: undefined });
  assert.deepEqual(makeRound({ ...full, nudges: [] }).nudges, []);
  assert.ok(!('nudges' in makeRound(full)));
});

test('backups keep nudges, and rounds without them or with damaged ones still load', () => {
  const nudges = [['longer', 20, 50], ['area', 95, null], ['newkind', 120, 0]];
  const bad = [[['longer', 20]], [['longer', -1, null]], [['Longer!', 1, null]], [['start', 1.5, null]], [['start', 1, 'soon']], 'x', [null]];
  const history = [round(1, ['cat'], []), { ...round(2, ['cat'], []), nudges }, { ...round(3, ['cat'], []), nudges: [] },
    ...bad.map((n, i) => ({ ...round(4 + i, ['cat'], []), nudges: n }))];
  const read = parseHistory(serialize(history));
  assert.equal(read.length, history.length);
  assert.deepEqual(read.map((r) => r.nudges), [undefined, nudges, [], ...bad.map(() => undefined)]);
  assert.equal(JSON.parse(serialize(read)).version, 1);
  assert.deepEqual(summarize(read), summarize(read.map(({ nudges: _, ...rest }) => rest)));
});
