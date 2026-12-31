// Records what the player did in a round, step by step, for looking at patterns later.
// No browser code, and times are passed in, so it can be tested in Node.
//
// It is saved with the round as `detail`, which has up to three parts. Times are in tenths of a
// second from the start of the round. Paused time is included, because words can be entered while
// the timer is paused; take away `pauses` to get the time on the timer.
//
// - `tries` is a string with every word entered or given up, in order, separated by spaces.
//   "123+18dn:0459" is a word begun at 12.3 s that took 1.8 s, was dragged (d) and was new (n), on
//   tiles 0, 4, 5 and 9. The letters are the ones in HOW and RESULT below. Tiles are numbered row by
//   row from 0 to f. Letters that can't be traced have no tiles, so "=" and the letters come instead:
//   "300+25kx=zebra". readTries turns the string into objects.
// - `clues` lists the hints seen, in order. ["first", 412, "crate", 3] is a First letter hint for
//   "crate", with 3 tiles shown in the end. ["hint", 530, "start:s"] is one Hint wrote, and
//   ["nudge", 700, "area:top row"] one that came by itself, with its kind and what it was about.
//   The round's own `nudges` has the last ones too, but not what they were about.
// - `pauses` lists when the timer was paused and for how long: [[600, 85]].
//
// `clues` and `pauses` are left out when there were none.
//
// A word is given up when its tiles or letters are cleared, taken back one by one until none are left
// (or one, when a drag ends there), or dropped for another word or a First letter hint. It is saved
// as it was at its longest. A single tile is never saved as given up, and neither is taking back some
// tiles and going on. A word still being entered when the round ends is saved as cut off, not given up.

import { wordFromPath } from './game.js';

const HOW = { d: 'drag', t: 'tap', k: 'type' }; // once a key is used, findTyped chose the tiles, so it is typed
const RESULT = {
  n: 'ok', r: 'repeat', w: 'not-a-word', s: 'short', x: 'not-on-board', // as checkWord calls them
  g: 'given-up', u: 'cut-off',
};
const codeOf = (names, name) => Object.keys(names).find((code) => names[code] === name);

/** Follows one round. Every function takes the time now, and does nothing once the round is finished. */
export function recordDetail(startedAt, board) {
  const tries = [];
  const clues = [];
  const pauses = [];
  let current = null; // the word being entered, now and at its longest
  let pausedAt = null;
  let detail = null;
  const tenths = (now) => Math.max(0, Math.round((now - startedAt) / 100));

  const add = ({ how, entry, tiles }, result, now) => {
    const began = tenths(current.began);
    const traced = tiles.length && wordFromPath(board, tiles) === entry; // a last q also lights the Qu tile
    tries.push(`${began}+${Math.max(0, tenths(now) - began)}${codeOf(HOW, how)}${codeOf(RESULT, result)}${
      traced ? `:${tiles.map((i) => i.toString(16)).join('')}` : `=${entry}`}`);
  };
  /** Ends the current word without it being entered. */
  const leave = (state, result, now) => {
    if ((state.tiles.length || state.entry.length) > 1) add(state, result, now);
    current = null;
  };
  const resumed = (now) => {
    if (detail || pausedAt === null) return;
    pauses.push([tenths(pausedAt), Math.max(0, tenths(now) - tenths(pausedAt))]);
    pausedAt = null;
  };

  return {
    /**
     * The word being entered changed. `how` is 'drag', 'tap' or 'type', and `fresh` is true when this
     * is another word, not more of the last one. No letters means it was cleared.
     */
    entering(entry, tiles, now, { how, fresh = false } = {}) {
      if (detail) return;
      if (current && (fresh || !entry)) leave(current.longest, 'given-up', now);
      if (!entry) return;
      current ??= { began: now, now: null, longest: null };
      const state = { how: current.now?.how === 'type' ? 'type' : how, entry, tiles };
      current.now = state;
      if (!current.longest || entry.length >= current.longest.entry.length) current.longest = state;
    },
    /** The word being entered was submitted. `result` is what checkWord said. */
    entered(result, now) {
      if (detail || !current) return;
      add(current.now, result, now);
      current = null;
    },
    /** A hint appeared: 'first', 'hint' or 'nudge'. `about` is its word or key. */
    clue(source, about, now, shown) {
      if (!detail) clues.push([source, tenths(now), about, ...(shown ? [shown] : [])]);
    },
    /** The last First letter hint now shows this many tiles. */
    showing(shown) {
      const last = clues.findLast(([source]) => source === 'first');
      if (!detail && last) last[3] = shown;
    },
    paused(now) { pausedAt ??= now; },
    resumed,
    /** Ends the recording and returns it. Calling it again returns the same one. */
    finish(now) {
      if (detail) return detail;
      if (current) leave(current.now, 'cut-off', now);
      resumed(now);
      detail = { tries: tries.join(' '), ...(clues.length ? { clues } : {}), ...(pauses.length ? { pauses } : {}) };
      return detail;
    },
  };
}

// ---- Reading it back ----

const TRY = String.raw`(\d{1,9})\+(\d{1,9})([a-z])([a-z])(?::([0-9a-f]{1,16})|=([a-z]{1,17}))`;
const ONE_TRY = new RegExp(`^${TRY}$`);
const TRIES = new RegExp(`^(?:${TRY}(?: (?!$)|$))*$`);
const isCount = (n) => Number.isInteger(n) && n >= 0;
// Any source or kind is kept, so that a backup from a newer version with more of them keeps its detail here.
const isClue = (c) => Array.isArray(c) && (c.length === 3 || (c.length === 4 && isCount(c[3])))
  && typeof c[0] === 'string' && /^[a-z]{1,20}$/.test(c[0]) && isCount(c[1])
  && typeof c[2] === 'string' && /^[a-z]{1,20}(:[a-z ]{1,40})?$/.test(c[2]);
const isPause = (p) => Array.isArray(p) && p.length === 2 && p.every(isCount);
const isListOf = (check, list) => list === undefined || (Array.isArray(list) && list.every(check));

/** The saved detail with only the parts known here, or null if any of it is damaged: half of it could mislead. */
export function checkDetail(raw) {
  const ok = raw && typeof raw.tries === 'string' && TRIES.test(raw.tries) && isListOf(isClue, raw.clues) && isListOf(isPause, raw.pauses);
  if (!ok) return null;
  return { tries: raw.tries, ...(raw.clues ? { clues: raw.clues } : {}), ...(raw.pauses ? { pauses: raw.pauses } : {}) };
}

/**
 * A saved round's tries as objects, or an empty list if it has none. `tiles` is null for letters that
 * can't be traced. For a typed word the game chose the tiles, so they say nothing about the player.
 */
export function readTries({ board, detail }) {
  if (!detail?.tries) return [];
  return detail.tries.split(' ').map((text) => {
    const [, began, took, how, result, path, letters] = text.match(ONE_TRY);
    const tiles = path ? [...path].map((c) => parseInt(c, 16)) : null;
    return {
      began: Number(began), ended: Number(began) + Number(took), how: HOW[how] ?? how, result: RESULT[result] ?? result,
      tiles, word: tiles ? wordFromPath(board, tiles) : letters,
    };
  });
}
