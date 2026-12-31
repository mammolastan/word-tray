// Turns finished rounds into a record of progress. No browser code, so it can be tested in Node.
//
// The measure is the share of a board's everyday words that were found. Scores can't be
// compared between rounds, because some boards hold several times as many words as others.

import { checkDetail } from './detail.js';
import { plural } from './dom.js';
import { SIZE } from './game.js';

export const WINDOW = 10; // rounds in each average
const MIN_TO_COMPARE = 5; // fewer earlier rounds than this say too little to compare with
const MINUTES = 3; // in a round
const LEARN_AFTER_MS = MINUTES * 60_000; // a round given up sooner says nothing about the words it missed
export const LENGTHS = ['3', '4', '5', '6+'];

/**
 * The record kept for a round, or null if no words were found (most likely nobody was playing).
 * `practice` lists why it doesn't count towards the trend; it is empty for a counted round.
 * `got` and `missed` hold everyday words only. A word found with a hint is still one to learn.
 * `pace` is how many words of any kind were found in each minute. Only counted rounds have it, and
 * rounds saved before it was added don't. `board` is there for looking at where words were missed;
 * rounds saved before it was added don't have it either.
 * `nudges` is there for looking at whether they help. Each is [kind, when it came, how long until
 * the next new word], in seconds, with null for no word after it. The list is empty if nudges were on
 * but none came, and absent if they were off or the round is older than they are.
 * `detail` is every word tried, hint seen and pause, for looking at patterns later. Its format is at the
 * top of detail.js. Older rounds don't have it, and it goes first when storage runs short.
 */
export function makeRound({ at, elapsed, board, words, found, foundTimes, hinted, common, finished, paused, replay, nudges, detail }) {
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
    ...(practice.length ? {} : { pace: countByMinute(foundTimes) }),
    ...(board ? { board: [...board] } : {}),
    ...(nudges ? { nudges: nudges.map((nudge) => describeNudge(nudge, foundTimes)) } : {}),
    ...(detail ? { detail: structuredClone(detail) } : {}),
  };
}

/** How a round went, for the top of the review. `late` is how many words came after time ran out. */
export function describeRound({ found, words, score, total, helped = 0, late = 0 }) {
  const parts = [`You found ${found} of ${plural(words, 'word')} and scored ${score} of ${plural(total, 'point')}.`];
  if (late) parts.push(`${plural(late, 'word')} came after time ran out and ${late === 1 ? "isn't" : "aren't"} part of your progress.`);
  if (helped) parts.push(`First letter helped with ${helped}.`);
  return parts.join(' ');
}

function describeNudge({ kind, at }, foundTimes) {
  const next = foundTimes.find((ms) => ms >= at);
  return [kind, Math.round(at / 1000), next === undefined ? null : Math.round((next - at) / 1000)];
}

function countByMinute(times) {
  const counts = Array(MINUTES).fill(0);
  // A word found as the timer runs out still belongs to the last minute.
  for (const ms of times) counts[Math.min(MINUTES - 1, Math.floor(ms / 60_000))]++;
  return counts;
}

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);

/** Average words found per minute, overall and in each minute, or null if no round has a pace. */
export function averagePace(rounds) {
  const paces = rounds.map((r) => r.pace).filter(Boolean);
  if (!paces.length) return null;
  const byMinute = Array.from({ length: MINUTES }, (_, m) => sum(paces.map((p) => p[m])) / paces.length);
  return { rounds: paces.length, perMinute: sum(byMinute) / MINUTES, byMinute };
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
  const paced = counted.filter((round) => round.pace);
  const pacedBefore = paced.slice(-2 * WINDOW, -WINDOW);
  return {
    counted: counted.length,
    practice: history.length - counted.length,
    recentRounds: recent.length,
    previousRounds: previous.length,
    // How many more counted rounds until there is something to compare with.
    roundsToCompare: Math.max(0, WINDOW + MIN_TO_COMPARE - counted.length),
    recent: shareFound(recent),
    previous: shareFound(previous),
    pace: averagePace(paced.slice(-WINDOW)),
    previousPace: pacedBefore.length >= MIN_TO_COMPARE ? averagePace(pacedBefore) : null,
    byLength: LENGTHS.map((group) => {
      const keep = (w) => lengthGroup(w) === group;
      return { group, recent: shareFound(recent, keep), previous: shareFound(previous, keep) };
    }),
    trend: counted.map((round, i) => ({
      at: round.at,
      got: round.got.length,
      total: round.got.length + round.missed.length,
      share: shareFound([round]),
      perMinute: averagePace([round])?.perMinute ?? null,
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

/** Words to practice: missed on two or more boards, and more often than found. Higher is weaker. */
export function weakWords(history) {
  return new Map(missedWords(history, Infinity).filter((s) => s.missed > s.got).map((s) => [s.word, s.missed - s.got]));
}

// ---- Saving and backups ----

const isWordArray = (list) => Array.isArray(list) && list.every((w) => typeof w === 'string' && /^[a-z]{3,17}$/.test(w));
const isSeconds = (n) => Number.isInteger(n) && n >= 0;
// Any kind is kept, so that a backup from a newer version with more kinds keeps its nudges here.
const isNudge = (n) => Array.isArray(n) && n.length === 3 && /^[a-z]{1,20}$/.test(n[0]) && isSeconds(n[1]) && (n[2] === null || isSeconds(n[2]));
const REASONS = ['replay', 'ended', 'paused', 'hint'];

function readRound(raw) {
  const ok = raw && Number.isFinite(raw.at) && raw.at > 0 && Array.isArray(raw.practice)
    && raw.practice.every((r) => REASONS.includes(r)) && isWordArray(raw.got) && isWordArray(raw.missed);
  if (!ok) return null;
  const round = { at: raw.at, practice: raw.practice, got: raw.got, missed: raw.missed };
  const paceOk = Array.isArray(raw.pace) && raw.pace.length === MINUTES && raw.pace.every((n) => Number.isInteger(n) && n >= 0);
  const boardOk = Array.isArray(raw.board) && raw.board.length === SIZE * SIZE
    && raw.board.every((tile) => typeof tile === 'string' && /^([a-pr-z]|qu)$/.test(tile));
  const nudgesOk = Array.isArray(raw.nudges) && raw.nudges.every(isNudge);
  const detail = checkDetail(raw.detail);
  return {
    ...round,
    ...(paceOk ? { pace: raw.pace } : {}),
    ...(boardOk ? { board: raw.board } : {}),
    ...(nudgesOk ? { nudges: raw.nudges } : {}),
    ...(detail ? { detail } : {}),
  };
}

export const serialize = (history, extra = {}) => JSON.stringify({ app: 'word-tray', version: 1, ...extra, rounds: history });

/** Reads saved history or a backup file. Throws if it isn't one. */
export function parseHistory(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'word-tray' || data.version !== 1 || !Array.isArray(data.rounds)) throw new Error('Not a Word Tray history');
  return mergeHistory(data.rounds.map(readRound).filter(Boolean), []);
}

/**
 * Joins two histories. Rounds are told apart by when they started. For one in both, `b` is kept, with
 * the detail from `a` if it has none of its own.
 */
export function mergeHistory(a, b) {
  const rounds = new Map();
  for (const round of [...a, ...b]) {
    const detail = round.detail ?? rounds.get(round.at)?.detail;
    rounds.set(round.at, detail ? { ...round, detail } : round);
  }
  return [...rounds.values()].sort((x, y) => x.at - y.at);
}

// The most characters to save while there is detail to drop. Browsers allow about 5 million for
// everything on the same address, which other games may share.
export const ROOM = 3_500_000;

/**
 * Saves a history, oldest round first, with `write`, which throws if there is no room. If it is too
 * long or doesn't fit, the oldest rounds lose their detail, and nothing else, until it does. Returns
 * whether it was saved.
 */
export function saveFitting(history, write, room = ROOM) {
  const sizes = history.map(({ detail }) => (detail ? JSON.stringify({ detail }).length - 1 : 0)); // with its comma, without the braces
  const total = sum(sizes);
  let bare = 0; // how many of the oldest rounds go without
  const drop = (size) => {
    for (let freed = 0; freed < size && bare < sizes.length; bare++) freed += sizes[bare];
  };
  const text = () => serialize(history.map((round, i) => {
    if (i >= bare || !round.detail) return round;
    const { detail, ...rest } = round;
    return rest;
  }));
  let next = text();
  if (next.length > room) {
    drop(next.length - room);
    next = text();
  }
  for (;;) {
    try {
      write(next);
      return true;
    } catch (error) {
      if (!sum(sizes.slice(bare))) {
        console.error(error); // storage is full or blocked, for example in private browsing
        return false;
      }
      drop(total / 8); // enough at a time that a full history doesn't take long
      next = text();
    }
  }
}
