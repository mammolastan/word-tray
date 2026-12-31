// Training: brings back words the player has missed, at growing gaps, until they come easily.
// No browser code, and times are passed in, so it can be tested in Node.
//
// The state is a Map from each word to what is known about it:
// - `gap`: its place in LIMITS.gaps
// - `due`: the day it comes back, or null once it is learned. Days are numbered, see dayOf
// - `began`: the day it was first trained
// - `at`: when it was last trained, or found in a round, in milliseconds
// - `log`: its latest turns, each [day, seconds, clues asked for or given, words tried, 1 if the board was made up, result]

import { DICE, SIZE, areAdjacent, baseOf, findPath, rollBoard, wordFromPath } from './game.js';
import { letterPatterns } from './patterns.js';

export const LIMITS = {
  gaps: [1, 3, 7, 16, 35], // days until a word comes back. After the last one it is learned
  back: 2, // how many places a word drops when it needed a clue
  session: 12, // words at a time
  newPerDay: 8, // words begun in a day
  perBoard: 3, // words in a session from one real board
  quick: 20, // seconds in which a word counts as found quickly
  firstClue: 40, // seconds until a clue comes by itself
  nextClue: 20, // and until each one after that
  crowded: 4, // with more everyday words than this of the same length, the first letter is shown from the start
  lately: 6, // how many of the last times a word came up decide whether it is still being missed
  log: 6, // turns kept for each word
};

/** The number of the day in the player's own time zone, so that a day ends at their midnight. */
export function dayOf(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

// ---- When a word comes back ----

/** 'quick', 'slow' or 'clue' for a word that was found, by how long it took and the clues beyond the free ones. */
export const judge = (seconds, clues, limits = LIMITS) => (clues ? 'clue' : seconds <= limits.quick ? 'quick' : 'slow');

function move(entry, result, day, limits) {
  if (result === 'quick') {
    if (entry.gap >= limits.gaps.length - 1) return { ...entry, due: null };
    return { ...entry, gap: entry.gap + 1, due: day + limits.gaps[entry.gap + 1] };
  }
  if (result === 'slow') return { ...entry, due: day + limits.gaps[entry.gap] };
  return { ...entry, gap: Math.max(0, entry.gap - limits.back), due: day + 1 };
}

/** The state after a turn. `result` is from judge, or 'shown' or 'skip' when the word wasn't found. */
export function finishWord(state, { word, result, seconds, clues, tries, made }, now, limits = LIMITS) {
  const day = dayOf(now);
  const old = state.get(word);
  const entry = old && old.due !== null ? old : { gap: 0, due: day, began: day, at: now, log: old?.log ?? [] };
  const log = [...entry.log, [day, Math.round(seconds), clues, tries, made ? 1 : 0, result]].slice(-limits.log);
  return new Map(state).set(word, { ...move(entry, result, day, limits), at: now, log });
}

/** Counts words found without help in a round since they were last trained as found quickly, once a day at most. */
export function applyRounds(state, history, limits = LIMITS) {
  const next = new Map(state);
  for (const round of history) {
    for (const word of round.got) {
      const entry = next.get(word);
      if (!entry || entry.due === null || round.at <= entry.at || dayOf(round.at) === dayOf(entry.at)) continue;
      next.set(word, { ...move(entry, 'quick', dayOf(round.at), limits), at: round.at });
    }
  }
  return next;
}

// ---- Which words ----

const keyOf = (board) => board.join();

/** Words worth starting, best first: missed most often, then by focus, then lately. Each has the last board it was missed on, if it was saved. */
function newWords(state, history, { dictionary, focus, limits }) {
  const words = new Map();
  for (const round of history) {
    for (const [list, got] of [[round.got, true], [round.missed, false]]) {
      for (const word of list) {
        const entry = state.get(word);
        // A learned word starts over only if it is missed again afterwards.
        if (entry && (entry.due !== null || round.at <= entry.at)) continue;
        if (!words.has(word)) words.set(word, { word, turns: [], at: 0, again: Boolean(entry) });
        const known = words.get(word);
        known.turns.push(got);
        if (!got) Object.assign(known, { at: round.at, board: round.board ? keyOf(round.board) : known.board });
      }
    }
  }
  const fits = (word) => (focus === 'longer' ? Boolean(baseOf(word, dictionary)) : letterPatterns(word).includes(focus));
  return [...words.values()].flatMap(({ word, turns, at, board, again }) => {
    const latest = turns.slice(-limits.lately);
    const misses = latest.filter((got) => !got).length;
    const net = 2 * misses - latest.length;
    if (net < (again ? 2 : 1) || !dictionary.has(word)) return [];
    return [{ word, net, at, board, fits: focus ? fits(word) : false, size: Math.abs(word.length - 5) }];
  }).sort((a, b) => b.net - a.net || b.fits - a.fits || b.at - a.at || a.size - b.size || (a.word < b.word ? -1 : 1));
}

/** The words for a session: those that are due, then new ones if there is room. */
export function pickWords(state, history, now, { dictionary, focus = null, limits = LIMITS }) {
  const today = dayOf(now);
  const due = [...state].filter(([word, e]) => e.due !== null && e.due <= today && dictionary.has(word))
    .sort(([, a], [, b]) => a.due - b.due || a.at - b.at).map(([word]) => word).slice(0, limits.session);
  const begun = [...state.values()].filter((e) => e.began === today).length;
  const room = Math.max(0, Math.min(limits.session - due.length, limits.newPerDay - begun));
  if (!room) return due;
  // One long round shouldn't fill the session, so words from a board that has its share wait behind the others.
  const uses = new Map();
  const [first, rest] = [[], []];
  for (const item of newWords(state, history, { dictionary, focus, limits })) {
    const count = (uses.get(item.board) ?? 0) + 1;
    if (item.board) uses.set(item.board, count);
    (item.board && count > limits.perBoard ? rest : first).push(item.word);
  }
  return [...due, ...[...first, ...rest].slice(0, room)];
}

/** How many words are being trained and learned, and when the next ones come back. */
export function describeState(state, now) {
  const today = dayOf(now);
  const active = [...state.values()].filter((e) => e.due !== null);
  const later = active.filter((e) => e.due > today).map((e) => e.due);
  const next = later.length ? Math.min(...later) : null;
  return {
    active: active.length, learned: state.size - active.length,
    nextIn: next === null ? null : next - today, nextCount: later.filter((d) => d === next).length,
  };
}

// ---- Boards ----

function shuffle(list, random) {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function randomPath(length, random) {
  const all = Array.from({ length: SIZE * SIZE }, (_, i) => i);
  const extend = (path) => {
    if (path.length === length) return path;
    for (const tile of shuffle(all.filter((i) => !path.includes(i) && (!path.length || areAdjacent(i, path.at(-1)))), random)) {
      const done = extend([...path, tile]);
      if (done) return done;
    }
    return null;
  };
  return extend([]);
}

/** A new board with the word on it, laid along a random path. The other tiles are rolled with the dice it doesn't need. */
export function makeBoard(word, random = Math.random) {
  const tiles = word.match(/qu|./g);
  const path = randomPath(tiles.length, random);
  if (!path) return null;
  const dice = shuffle(DICE, random);
  for (const tile of tiles) {
    const at = dice.findIndex((die) => die.includes(tile[0]));
    dice.splice(Math.max(0, at), 1); // some words need more of a letter than the dice have
  }
  const rest = dice.map((die) => die[Math.floor(random() * die.length)]).map((face) => (face === 'q' ? 'qu' : face));
  const board = rollBoard(random).map(() => null);
  path.forEach((at, i) => { board[at] = tiles[i]; });
  return board.map((tile) => tile ?? rest.pop());
}

/**
 * The session's words, each with a board. A word starts on the real board it was missed on, if that was
 * saved. After that it takes turns between made-up boards and real ones. The same board is never
 * used twice in a row.
 */
export function planSession(state, history, now, options, random = Math.random) {
  const { limits = LIMITS } = options;
  const words = pickWords(state, history, now, options);
  const boards = new Map(words.map((word) => [word, []]));
  for (const { board, missed } of [...history].reverse()) {
    if (board) for (const word of missed) if (boards.has(word) && findPath(board, word)) boards.get(word).push(board);
  }
  const uses = new Map();
  const items = words.map((word) => {
    const turns = state.get(word)?.log.length ?? 0;
    const real = boards.get(word);
    const board = turns % 2 === 0 && real.length ? real[(turns / 2) % real.length] : null;
    const count = board ? (uses.get(keyOf(board)) ?? 0) + 1 : 0;
    if (board) uses.set(keyOf(board), count);
    return { word, board: count > limits.perBoard ? null : board };
  });
  const ordered = [];
  const left = shuffle(items, random);
  while (left.length) {
    const last = ordered.at(-1)?.board;
    const at = left.findIndex(({ board }) => !board || !last || keyOf(board) !== keyOf(last));
    const [item] = left.splice(Math.max(0, at), 1);
    ordered.push(at < 0 ? { ...item, board: null } : item);
  }
  return ordered.map(({ word, board }) => ({ word, board: board ?? makeBoard(word, random), made: !board })).filter((item) => item.board);
}

// ---- Clues ----
// Clue 0 is the word's length, 1 its first letter, 2 that letter's tile, and each one after that another
// tile. The last shows the whole word.

const tilesShown = (clue) => Math.max(0, clue - 1);
export const lastClue = (board, word) => findPath(board, word).length + 1;

/** The clue a word starts with: its first letter too when many everyday words have the same length. */
export const freeClue = (word, words, common, limits = LIMITS) =>
  (words.filter((w) => w !== word && w.length === word.length && common.has(w)).length > limits.crowded ? 1 : 0);

/** What a clue says, and the tiles it marks, in order. */
export function readClue(board, word, clue) {
  const path = findPath(board, word);
  const tiles = path.slice(0, tilesShown(clue));
  if (clue === 0) return { text: `Find a word with ${word.length} letters.`, tiles };
  if (tiles.length === path.length) return { text: `The word is ${word.toUpperCase()}. Trace it to go on.`, tiles };
  const start = wordFromPath(board, path.slice(0, Math.max(1, tiles.length))).toUpperCase();
  return { text: `Find a word with ${word.length} letters, starting with ${start}.`, tiles };
}

/** Whether another word fits everything shown so far. */
export function fitsClue(board, word, clue, other, path) {
  const { tiles } = readClue(board, word, clue);
  return other.length === word.length && (clue === 0 || board[path[0]] === board[findPath(board, word)[0]])
    && tiles.every((tile, i) => tile === path[i]);
}

// ---- Saving ----

const RESULTS = ['quick', 'slow', 'clue', 'shown', 'skip'];
const isCount = (n) => Number.isInteger(n) && n >= 0;
const isTurn = (t) => Array.isArray(t) && t.length === 6 && t.slice(0, 5).every(isCount) && RESULTS.includes(t[5]);

/** The state as plain data, for saving. */
export const packTraining = (state) => [...state].map(([word, e]) => [word, e.gap, e.due, e.began, e.at, e.log]);

/** Reads what packTraining made. Anything damaged is left out. */
export function readTraining(raw) {
  if (!Array.isArray(raw)) return new Map();
  return new Map(raw.filter((r) => Array.isArray(r) && typeof r[0] === 'string' && /^[a-z]{3,17}$/.test(r[0])
    && isCount(r[1]) && r[1] < LIMITS.gaps.length && (r[2] === null || isCount(r[2])) && isCount(r[3])
    && Number.isFinite(r[4]) && r[4] > 0 && Array.isArray(r[5]) && r[5].every(isTurn))
    .map(([word, gap, due, began, at, log]) => [word, { gap, due, began, at, log }]));
}

/** Joins two states. For a word in both, the one trained last is kept. */
export function mergeTraining(a, b) {
  const merged = new Map(a);
  for (const [word, entry] of b) if (!(merged.get(word)?.at > entry.at)) merged.set(word, entry);
  return merged;
}
