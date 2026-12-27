// Turns finished rounds into a record of progress. No browser code, so it can be tested in Node.
//
// The measure is the share of a board's everyday words that were found. Scores can't be
// compared between rounds, because some boards hold several times as many words as others.

export const WINDOW = 10; // rounds in each average
const MIN_TO_COMPARE = 5; // fewer earlier rounds than this say too little to compare with
const LEARN_AFTER_MS = 180_000; // a round given up sooner says nothing about the words it missed
export const LENGTHS = ['3', '4', '5', '6+'];

/**
 * The record kept for a round, or null if no words were found (most likely nobody was playing).
 * `practice` lists why it doesn't count towards the trend; it is empty for a counted round.
 * `got` and `missed` hold everyday words only. A word found with a hint is still one to learn.
 */
export function makeRound({ at, elapsed, words, found, hinted, common, finished, paused, replay }) {
  if (!found.length) return null;
  const practice = [];
  if (replay) practice.push('replay');
  if (!finished) practice.push('ended');
  if (paused) practice.push('paused');
  if (hinted.size) practice.push('hint');
  const learn = !replay && elapsed >= LEARN_AFTER_MS;
  const everyday = learn ? words.filter((w) => common.has(w)) : [];
  const unaided = (w) => found.includes(w) && !hinted.has(w);
  return {
    at,
    practice,
    got: everyday.filter(unaided),
    missed: everyday.filter((w) => !unaided(w)),
  };
}

export const isCounted = (round) => round.practice.length === 0 && round.got.length + round.missed.length > 0;

/** The share found over several rounds taken together, or null if there is nothing to measure. */
export function shareFound(rounds, keep = () => true) {
  let got = 0;
  let total = 0;
  for (const round of rounds) {
    const n = round.got.filter(keep).length;
    got += n;
    total += n + round.missed.filter(keep).length;
  }
  return total ? got / total : null;
}

const lengthGroup = (word) => (word.length >= 6 ? '6+' : String(word.length));

export function summarize(history) {
  const counted = history.filter(isCounted);
  const recent = counted.slice(-WINDOW);
  const before = counted.slice(-2 * WINDOW, -WINDOW);
  const previous = before.length >= MIN_TO_COMPARE ? before : [];
  return {
    counted: counted.length,
    practice: history.length - counted.length,
    recentRounds: recent.length,
    previousRounds: previous.length,
    // How many more counted rounds until there is something to compare with.
    roundsToCompare: Math.max(0, WINDOW + MIN_TO_COMPARE - counted.length),
    recent: shareFound(recent),
    previous: shareFound(previous),
    byLength: LENGTHS.map((group) => {
      const keep = (w) => lengthGroup(w) === group;
      return { group, recent: shareFound(recent, keep), previous: shareFound(previous, keep) };
    }),
    trend: counted.map((round, i) => ({
      at: round.at,
      got: round.got.length,
      total: round.got.length + round.missed.length,
      share: shareFound([round]),
      average: shareFound(counted.slice(Math.max(0, i + 1 - WINDOW), i + 1)),
    })),
    missedWords: missedWords(history),
  };
}

/** Everyday words missed on at least two boards, most often missed first. */
export function missedWords(history, limit = 30) {
  const stats = new Map();
  const count = (word, key) => {
    if (!stats.has(word)) stats.set(word, { word, got: 0, missed: 0 });
    stats.get(word)[key]++;
  };
  for (const round of history) {
    round.got.forEach((w) => count(w, 'got'));
    round.missed.forEach((w) => count(w, 'missed'));
  }
  return [...stats.values()]
    .filter((s) => s.missed >= 2)
    .sort((a, b) => b.missed - a.missed || a.got - b.got || b.word.length - a.word.length || (a.word < b.word ? -1 : 1))
    .slice(0, limit);
}

// ---- Saving and backups ----

const isWordArray = (list) => Array.isArray(list) && list.every((w) => typeof w === 'string' && /^[a-z]{3,17}$/.test(w));
const REASONS = ['replay', 'ended', 'paused', 'hint'];

function readRound(raw) {
  const ok = raw && Number.isFinite(raw.at) && raw.at > 0 && Array.isArray(raw.practice)
    && raw.practice.every((r) => REASONS.includes(r)) && isWordArray(raw.got) && isWordArray(raw.missed);
  return ok ? { at: raw.at, practice: raw.practice, got: raw.got, missed: raw.missed } : null;
}

export const serialize = (history) => JSON.stringify({ app: 'word-tray', version: 1, rounds: history });

/** Reads saved history or a backup file. Throws if it isn't one. */
export function parseHistory(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'word-tray' || data.version !== 1 || !Array.isArray(data.rounds)) throw new Error('Not a Word Tray history');
  return mergeHistory(data.rounds.map(readRound).filter(Boolean), []);
}

/** Joins two histories. Rounds are told apart by when they started. */
export function mergeHistory(a, b) {
  return [...new Map([...a, ...b].map((round) => [round.at, round])).values()].sort((x, y) => x.at - y.at);
}
