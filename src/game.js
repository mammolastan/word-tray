// Game rules, with no browser code, so they can be tested in Node.
// A board is an array of lowercase tiles, row by row; the Qu tile is 'qu'. Rolled boards are 4x4.
// Boards read from a screenshot can be other sizes, so some functions take the number of columns,
// and an empty string marks a gap where there is no tile.
// A path is an array of tile indexes.

export const SIZE = 4;
export const MIN_LENGTH = 3;

// The 16 letter dice of the modern 4x4 game. 'q' stands for the Qu face.
export const DICE = [
  'aaeegn', 'abbjoo', 'achops', 'affkps',
  'aoottw', 'cimotu', 'deilrx', 'delrvy',
  'distty', 'eeghnw', 'eeinsu', 'ehrtvw',
  'eiosst', 'elrtty', 'himnuq', 'hlnnrz',
];

export function rollBoard(random = Math.random) {
  const dice = [...DICE];
  for (let i = dice.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [dice[i], dice[j]] = [dice[j], dice[i]];
  }
  return dice.map((die) => {
    const face = die[Math.floor(random() * die.length)];
    return face === 'q' ? 'qu' : face;
  });
}

export function areAdjacent(a, b, cols = SIZE) {
  const down = Math.abs(Math.floor(a / cols) - Math.floor(b / cols));
  const across = Math.abs((a % cols) - (b % cols));
  return a !== b && down <= 1 && across <= 1;
}

const neighborLists = new Map(); // worked out once for each board shape

function neighborsOf(count, cols) {
  const key = `${count}/${cols}`;
  if (!neighborLists.has(key)) {
    const tiles = Array.from({ length: count }, (_, i) => i);
    neighborLists.set(key, tiles.map((a) => tiles.filter((b) => areAdjacent(a, b, cols))));
  }
  return neighborLists.get(key);
}

/** Returns the first path that spells the word, or null if it can't be traced. */
export function findPath(board, word, cols = SIZE) {
  if (!word) return null;
  const neighbors = neighborsOf(board.length, cols);
  const path = [];
  const visit = (tile, at) => {
    if (!board[tile] || path.includes(tile) || !word.startsWith(board[tile], at)) return false;
    path.push(tile);
    const next = at + board[tile].length;
    if (next === word.length || neighbors[tile].some((n) => visit(n, next))) return true;
    path.pop();
    return false;
  };
  return board.some((_, tile) => visit(tile, 0)) ? path : null;
}

/** The path for letters typed so far. A last q counts as the Qu tile, since its u may be on the way. */
export const findTyped = (board, letters) => findPath(board, letters) ?? (letters.endsWith('q') ? findPath(board, `${letters}u`) : null);

export const wordFromPath = (board, path) => path.map((tile) => board[tile]).join('');

export function scoreWord(word) {
  const n = word.length;
  if (n < MIN_LENGTH) return 0;
  if (n <= 4) return 1;
  if (n === 5) return 2;
  if (n === 6) return 3;
  if (n === 7) return 5;
  return 11;
}

export const totalScore = (words) => words.reduce((sum, word) => sum + scoreWord(word), 0);

/** Returns 'ok', 'short', 'repeat', 'not-on-board' or 'not-a-word'. */
export function checkWord(word, { board, dictionary, found }) {
  if (word.length < MIN_LENGTH) return 'short';
  if (found.includes(word)) return 'repeat';
  if (!findPath(board, word)) return 'not-on-board';
  if (!dictionary.has(word)) return 'not-a-word';
  return 'ok';
}

/** Every dictionary word on the board: shortest first, then by starting tile, then alphabetical. */
export function solve(board, dictionary, cols = SIZE) {
  const letters = new Set(board.join(''));
  const starts = new Map(); // word -> the tile its path starts on
  for (const word of dictionary) {
    if (word.length < MIN_LENGTH) continue;
    // Cheap test first: most words use a letter the board doesn't have.
    let possible = true;
    for (let i = 0; i < word.length && possible; i++) possible = letters.has(word[i]);
    const path = possible && findPath(board, word, cols);
    if (path) starts.set(word, path[0]);
  }
  return [...starts.keys()].sort((a, b) => a.length - b.length || starts.get(a) - starts.get(b) || (a < b ? -1 : 1));
}

/**
 * The words this one could be made from with a common ending, likeliest first, going by spelling
 * only. Some may not be real words. All are shorter than the word itself.
 */
function possibleBases(word) {
  if (word.endsWith('s')) {
    const [, stem] = word.match(/^(.*(?:[sxzoi]|[cs]h))es$/) ?? [];
    if (!stem) return [word.slice(0, -1)];
    const bases = [word.slice(0, -1), stem.replace(/i$/, 'y'), stem.replace(/([sz])\1$/, '$1')];
    return stem.endsWith('ss') ? [stem, ...bases] : bases; // "passes" is from "pass", not "passe"
  }
  const [, stem, ending] = word.match(/^(.*[aeiouy].*)(ed|er|est|ing|ly)$/) ?? [];
  if (!stem || /^.e$/.test(stem)) return []; // "feed" isn't from "fee"
  const changed = stem.replace(/i$/, 'y').replace(/([aeiou])([^aeiou])\2$/, '$1$2'); // tried, running
  if (ending === 'ly') return [stem, stem.replace(/i$/, 'y')];
  // A short word like "hat" doubles its last letter, so "hater" can only be from "hate".
  // Likewise "she" would add only an r, so "sheer" isn't from it.
  if (/^(qu|[^aeiou])*[aeiou][^aeiouwxy]$/.test(stem) || (ending !== 'ing' && stem.endsWith('e'))) return [`${stem}e`];
  // "singer" is from "sing", not "singe", but "teaser" is from "tease", not "teas".
  return /([^aeiou][^aeioush]|ss)$/.test(stem) ? [stem, `${stem}e`, changed] : [`${stem}e`, stem, changed];
}

/** The word in `dictionary` that this one adds a common ending to, or undefined if there is none. */
export const baseOf = (word, dictionary) => possibleBases(word).find((base) => base.length >= MIN_LENGTH && dictionary.has(base));

/**
 * The words made from the same base as `word`, itself included, in the order to hint them:
 * shortest first, then alphabetical, but with a word's -s form right after it. The base is the
 * shortest word reached by taking off endings. It doesn't have to be in `words`.
 */
export function wordFamily(word, words, dictionary = new Set(words)) {
  const rootOf = (w) => {
    const base = baseOf(w, dictionary);
    return base ? rootOf(base) : w;
  };
  const root = rootOf(word);
  const family = words.filter((w) => rootOf(w) === root).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  const follows = (w) => w.endsWith('s') && family.includes(baseOf(w, dictionary));
  const withPlurals = (w) => [w, ...family.filter((v) => follows(v) && baseOf(v, dictionary) === w).flatMap(withPlurals)];
  return family.filter((w) => !follows(w)).flatMap(withPlurals);
}

/**
 * Picks an unfound word to hint at, or null if none are left. Words the player keeps missing
 * come first, then everyday words, then the rest. Words already hinted at only come round again
 * after all the others. `weak` maps the words to practice to a number, higher for weaker.
 *
 * Once a word is hinted, the rest of its family follows, one per hint and in order.
 * `current` is the last word hinted at, even if it has been found since.
 */
export function pickHint(words, { common, found, hinted, weak = new Map(), current = null, dictionary }, random = Math.random) {
  const left = words.filter((w) => !found.includes(w));
  const fresh = left.filter((w) => !hinted.has(w));
  const available = new Set(fresh.length ? fresh : left);
  if (current) {
    const family = wordFamily(current, words, dictionary);
    const next = family.slice(family.indexOf(current) + 1).find((w) => available.has(w));
    if (next) return next;
  }
  const others = left.filter((w) => w !== current);
  const weakness = Math.max(...fresh.map((w) => weak.get(w) ?? 0));
  const weakest = weakness > 0 ? fresh.filter((w) => weak.get(w) === weakness) : [];
  const pool = [weakest, fresh.filter((w) => common.has(w)), fresh, others, left].find((list) => list.length);
  if (!pool) return null;
  const word = pool[Math.floor(random() * pool.length)];
  return wordFamily(word, words, dictionary).find((w) => available.has(w));
}

/** Whether a hint showing `shown` of the word's tiles can show another. The last one is never shown. */
export const canShowMore = (board, word, shown) => shown < findPath(board, word).length - 1;

/** Says what a hint shows: the word's length, and its start when only `shown` of its tiles are, in order. */
export function describeHint(board, word, shown = null) {
  if (shown === null) return `Hint: these tiles make a word of ${word.length} letters.`;
  const start = wordFromPath(board, findPath(board, word).slice(0, shown)).toUpperCase();
  return `Hint: ${word.length} letters, starting with ${start}.`;
}

/**
 * Whether a word traced on these tiles fits what a hint shows. `shown` is how many of the hinted
 * word's tiles are shown, in order, along with its length. When null, all are shown without order.
 */
export function fitsHint(board, hint, tiles, shown = null) {
  const hintTiles = findPath(board, hint);
  if (shown === null) return [...hintTiles].sort().join() === [...tiles].sort().join();
  return wordFromPath(board, tiles).length === hint.length && hintTiles.slice(0, shown).every((tile, i) => tile === tiles[i]);
}

export function parseWordList(text) {
  return new Set(text.split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter((w) => /^[a-z]+$/.test(w)));
}

/** Sorts a round's words into the groups listed after it. Each word is in exactly one, in the order given. */
export function reviewGroups(words, { found, hinted, common }) {
  const got = words.filter((w) => found.includes(w));
  const missed = words.filter((w) => !found.includes(w));
  return {
    missedCommon: missed.filter((w) => common.has(w)),
    helped: got.filter((w) => hinted.has(w)),
    alone: got.filter((w) => !hinted.has(w)),
    missedRare: missed.filter((w) => !common.has(w)),
  };
}

/**
 * The index of the closest true flag after `current` (or before it, when `step` is -1), going round
 * at the ends. With no current item (-1) it starts at that end of the list. -1 if no flag is true.
 */
export function stepTo(flags, current, step) {
  const from = current < 0 && step < 0 ? flags.length : current;
  for (let n = 1; n <= flags.length; n++) {
    const i = (from + step * n + flags.length) % flags.length;
    if (flags[i]) return i;
  }
  return -1;
}
