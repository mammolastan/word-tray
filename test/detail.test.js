import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDetail, readTries, recordDetail } from '../src/detail.js';
import { makeRound, mergeHistory, parseHistory, saveFitting, serialize, summarize } from '../src/progress.js';

// c a t s / r e q o / n i d g / l u p h, with Qu for the q
const board = ['c', 'a', 't', 's', 'r', 'e', 'qu', 'o', 'n', 'i', 'd', 'g', 'l', 'u', 'p', 'h'];
const START = 1_000_000;
const at = (seconds) => START + seconds * 1000;
const wordOf = (tiles) => tiles.map((i) => board[i]).join('');

/** A recorder with short ways to do what a player does. */
function play() {
  const log = recordDetail(START, board);
  const enter = (how) => (tiles, seconds, fresh = false) => log.entering(wordOf(tiles), tiles, at(seconds), { how, fresh });
  return {
    log, drag: enter('drag'), tap: enter('tap'),
    type: (letters, tiles, seconds) => log.entering(letters, tiles, at(seconds), { how: 'type' }),
    clear: (seconds) => log.entering('', [], at(seconds)),
    enter: (result, seconds) => log.entered(result, at(seconds)),
    tries: () => log.finish(at(180)).tries,
  };
}

test('a dragged word is saved with its times, tiles and result', () => {
  const p = play();
  p.drag([0, 1], 12.3, true);
  p.drag([0, 1, 2], 13);
  p.enter('ok', 14.1);
  p.clear(14.1); // the board is cleared after every word
  assert.equal(p.tries(), '123+18dn:012');
  assert.deepEqual(readTries({ board, detail: p.log.finish() }), [
    { began: 123, ended: 141, how: 'drag', result: 'ok', tiles: [0, 1, 2], word: 'cat' },
  ]);
});

test('every way a word can end is told apart', () => {
  const p = play();
  const results = ['ok', 'repeat', 'not-a-word', 'short', 'not-on-board'];
  results.forEach((result, i) => {
    p.tap([10, 15], i, true);
    p.enter(result, i + 0.5);
  });
  p.tap([10, 15], 10, true);
  p.clear(11);
  p.tap([10, 15], 12, true);
  assert.deepEqual(readTries({ board, detail: p.log.finish(at(13)) }).map((t) => t.result), [...results, 'given-up', 'cut-off']);
});

test('a typed word is marked as typed, and keeps its letters if it has no tiles', () => {
  const p = play();
  p.type('c', [0], 1);
  p.type('ca', [0, 1], 2);
  p.type('caz', [], 3);
  p.enter('not-on-board', 4);
  p.type('ca', [0, 1], 5);
  p.type('caq', [0, 1, 6], 6); // the Qu tile lights up, but its u wasn't typed
  p.enter('not-on-board', 7);
  assert.equal(p.tries(), '10+30kx=caz 50+20kx=caq');
  const [tried] = readTries({ board, detail: p.log.finish() });
  assert.deepEqual([tried.how, tried.tiles, tried.word], ['type', null, 'caz']);
});

test('one key makes a tapped word typed, since the game then chooses its tiles', () => {
  const p = play();
  p.tap([0], 1, true);
  p.tap([0, 1], 2);
  p.type('cat', [0, 1, 2], 3);
  p.tap([0, 1, 2, 3], 4);
  p.enter('ok', 5);
  assert.equal(p.tries(), '10+40kn:0123');
});

test('a word given up is saved as it was at its longest', () => {
  const p = play();
  p.drag([0, 1], 1, true);
  p.drag([0, 1, 2], 2);
  p.drag([0, 1], 3);
  p.drag([0], 4);
  p.clear(5); // let go on the first tile
  p.tap([0], 10, true);
  p.tap([0, 1], 11);
  p.tap([0, 1, 5], 12);
  p.type('ca', [0, 1], 13); // Backspace
  p.type('c', [0], 14);
  p.clear(15);
  assert.equal(p.tries(), '10+40dg:012 100+50tg:015');
});

test('single tiles and going back a step are not given up', () => {
  const p = play();
  p.tap([0], 1, true);
  p.tap([5], 2, true);
  p.clear(3);
  p.type('q', [6], 4);
  p.clear(5);
  p.drag([0, 1], 6, true);
  p.drag([0], 7);
  p.drag([0, 5], 8);
  p.enter('short', 9);
  assert.equal(p.tries(), '60+30ds:05');
});

test('starting another word gives up the last one, when the new one began', () => {
  const p = play();
  p.tap([0], 1, true);
  p.tap([0, 1], 2);
  p.drag([9, 8], 5, true);
  p.enter('short', 6);
  assert.equal(p.tries(), '10+40tg:01 50+10ds:98');
});

test('a word still being entered at the end is cut off, and nothing is added after that', () => {
  const p = play();
  p.log.paused(at(170));
  p.tap([0], 175, true);
  p.tap([0, 1], 176);
  const saved = p.log.finish(at(180));
  const before = structuredClone(saved);
  p.tap([0, 1, 2], 181);
  p.enter('ok', 182);
  p.log.clue('first', 'crate', at(183), 1);
  p.log.showing(2);
  p.log.resumed(at(184));
  p.log.paused(at(185));
  assert.deepEqual(before, { tries: '1750+50tu:01', pauses: [[1700, 100]] });
  assert.equal(p.log.finish(at(300)), saved);
  assert.deepEqual(saved, before);
});

test('hints and pauses are saved with their times', () => {
  const { log } = play();
  log.clue('hint', 'start:s', at(10));
  log.clue('first', 'crate', at(20), 1);
  log.clue('nudge', 'area:top left corner', at(30));
  log.showing(2);
  log.showing(3);
  log.paused(at(40));
  log.resumed(at(48.5));
  assert.deepEqual(log.finish(at(180)), {
    tries: '',
    clues: [['hint', 100, 'start:s'], ['first', 200, 'crate', 3], ['nudge', 300, 'area:top left corner']],
    pauses: [[400, 85]],
  });
  assert.deepEqual(play().log.finish(at(180)), { tries: '' });
});

test('a clock set back during a round gives no negative times', () => {
  const p = play();
  p.drag([0, 1], 5, true);
  p.enter('short', -20);
  p.log.paused(at(-1));
  p.log.resumed(at(-5));
  const detail = p.log.finish(at(180));
  assert.deepEqual(detail, { tries: '50+0ds:01', pauses: [[0, 0]] });
  assert.ok(checkDetail(detail));
});

// ---- Saving ----

const full = {
  at: 1000, elapsed: 180_000, board, words: ['cat'], found: ['cat'], foundTimes: [5_000], hinted: new Set(), common: new Set(['cat']),
  finished: true, paused: false, replay: false,
};
const detail = {
  tries: '123+18dn:012 300+25kx=zebra', clues: [['first', 412, 'crate', 3], ['hint', 530, 'rare:q']], pauses: [[600, 85]],
};
const rounds = (n, tries = detail.tries) => Array.from({ length: n }, (_, i) => makeRound({ ...full, at: i + 1, detail: { ...detail, tries } }));
const bare = (round) => { const { detail: _, ...rest } = round; return rest; };

test('detail survives a backup and changes nothing on the progress page', () => {
  const history = [makeRound(full), makeRound({ ...full, at: 2000, detail })];
  assert.ok(!('detail' in history[0]));
  const read = parseHistory(serialize(history));
  assert.deepEqual(read, history);
  assert.equal(JSON.parse(serialize(history)).version, 1);
  assert.deepEqual(summarize(read), summarize(read.map(bare)));
});

test('damaged detail is dropped without losing the round, and unknown parts are left out', () => {
  const bad = [
    null, 'x', [], {}, { tries: 5 }, { tries: ' ' }, { tries: '1+2dn:01 ' }, { tries: '1+2dn:01  3+4dn:01' }, { tries: '1+2dn' }, { tries: '-1+2dn:01' },
    { tries: '1+2dn:0g' }, { tries: '1+2dn:' }, { tries: '1+2dn=<b>' }, { tries: '1+2dn:01\n' }, { ...detail, clues: 'x' }, { ...detail, clues: null }, { ...detail, clues: [null] },
    { ...detail, clues: [['first', -1, 'cat', 1]] }, { ...detail, clues: [['first', 1, '<b>', 1]] }, { ...detail, clues: [['first', 1, ['cat'], 1]] },
    { ...detail, clues: [['first', 1, 'cat', 'x']] }, { ...detail, clues: [[['first'], 1, 'cat']] }, { ...detail, pauses: [[1]] }, { ...detail, pauses: [[1, 1.5]] }, { ...detail, pauses: {} },
  ];
  const old = makeRound(full);
  for (const damaged of bad) assert.deepEqual(parseHistory(serialize([{ ...old, detail: damaged }])), [old], JSON.stringify(damaged));
  assert.deepEqual(parseHistory(serialize([{ ...old, detail: { ...detail, extra: 1 } }])), [{ ...old, detail }]);
  assert.equal(checkDetail({ tries: `${'1+2dn:01 '.repeat(20_000)}!` }), null); // and quickly
});

test('codes from a newer version are kept', () => {
  const tries = '1+2zy:01';
  assert.deepEqual(checkDetail({ tries, clues: [['voice', 1, 'other:cat', 2]] }), { tries, clues: [['voice', 1, 'other:cat', 2]] });
  assert.deepEqual(readTries({ board, detail: { tries } }), [{ began: 1, ended: 3, how: 'z', result: 'y', tiles: [0, 1], word: 'ca' }]);
  assert.deepEqual(readTries(makeRound(full)), []);
});

test('merging keeps the detail whichever side has it', () => {
  const [withDetail] = rounds(1);
  assert.deepEqual(mergeHistory([withDetail], [bare(withDetail)]), [withDetail]);
  assert.deepEqual(mergeHistory([bare(withDetail)], [withDetail]), [withDetail]);
  assert.deepEqual(mergeHistory([bare(withDetail)], [bare(withDetail)]), [bare(withDetail)]);
});

/** Storage that holds this many characters, like a full localStorage. */
function storage(room) {
  const box = { text: 'before', write(text) {
    if (text.length > room) throw new Error('QuotaExceededError');
    box.text = text;
  } };
  return box;
}
const saved = (box) => parseHistory(box.text);

test('everything is saved while there is room', () => {
  const box = storage(Infinity);
  assert.ok(saveFitting(rounds(20), box.write));
  assert.deepEqual(saved(box), rounds(20));
});

test('when storage is full, the oldest rounds lose their detail and nothing else', () => {
  const history = rounds(40);
  const box = storage(serialize(history).length - 1);
  assert.ok(saveFitting(history, box.write));
  const kept = saved(box);
  assert.deepEqual(kept.map(bare), history.map(bare));
  const first = kept.findIndex((r) => r.detail);
  assert.ok(first >= 1 && first <= 6, `lost ${first}`);
  assert.deepEqual(kept.slice(first), history.slice(first));
});

test('a history over the limit is cut to it before storage is full', () => {
  const history = rounds(40);
  const room = serialize(history).length - 1;
  const box = storage(Infinity);
  assert.ok(saveFitting(history, box.write, room));
  assert.ok(box.text.length <= room);
  assert.deepEqual(saved(box).map((r) => Boolean(r.detail)), history.map((_, i) => i > 0)); // only what it takes
});

test('all the detail goes before a round is refused, and a refused save changes nothing', (t) => {
  t.mock.method(console, 'error', () => {});
  const history = rounds(40);
  const core = serialize(history.map(bare));
  const tight = storage(core.length);
  assert.ok(saveFitting(history, tight.write));
  assert.equal(tight.text, core);
  const full = storage(core.length - 1);
  assert.equal(saveFitting(history, full.write), false);
  assert.equal(full.text, 'before');
  assert.equal(history.filter((r) => r.detail).length, 40); // the history passed in is left alone
  const noRoom = storage(Infinity);
  assert.ok(saveFitting(history.map(bare), noRoom.write, 10)); // without detail the limit doesn't matter
  assert.equal(noRoom.text, core);
});
