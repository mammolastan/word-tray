// Game rules, with no browser code, so they can be tested in Node.
// A board is an array of 16 lowercase tiles, row by row; the Qu tile is 'qu'.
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

export function areAdjacent(a, b) {
  const rows = Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE));
  const cols = Math.abs((a % SIZE) - (b % SIZE));
  return a !== b && rows <= 1 && cols <= 1;
}

const NEIGHBORS = Array.from({ length: SIZE * SIZE }, (_, a) =>
  Array.from({ length: SIZE * SIZE }, (_, b) => b).filter((b) => areAdjacent(a, b)),
);

/** Returns the first path that spells the word, or null if it can't be traced. */
export function findPath(board, word) {
  if (!word) return null;
  const path = [];
  const visit = (tile, at) => {
    if (path.includes(tile) || !word.startsWith(board[tile], at)) return false;
    path.push(tile);
    const next = at + board[tile].length;
    if (next === word.length || NEIGHBORS[tile].some((n) => visit(n, next))) return true;
    path.pop();
    return false;
  };
  return board.some((_, tile) => visit(tile, 0)) ? path : null;
}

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

/** Every dictionary word on the board, longest first, then alphabetical. */
export function solve(board, dictionary) {
  const letters = new Set(board.join(''));
  const words = [];
  for (const word of dictionary) {
    if (word.length < MIN_LENGTH) continue;
    // Cheap test first: most words use a letter the board doesn't have.
    let possible = true;
    for (let i = 0; i < word.length && possible; i++) possible = letters.has(word[i]);
    if (possible && findPath(board, word)) words.push(word);
  }
  return words.sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
}

/**
 * Picks an unfound word to hint at, or null if none are left. Everyday words come
 * first, and words already hinted at only come round again after all the others.
 */
export function pickHint(words, { common, found, hinted, current = null }, random = Math.random) {
  const left = words.filter((w) => !found.includes(w));
  const fresh = left.filter((w) => !hinted.has(w));
  const others = left.filter((w) => w !== current);
  const pool = [fresh.filter((w) => common.has(w)), fresh, others, left].find((list) => list.length);
  return pool ? pool[Math.floor(random() * pool.length)] : null;
}

export function parseWordList(text) {
  return new Set(text.split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter((w) => /^[a-z]+$/.test(w)));
}
