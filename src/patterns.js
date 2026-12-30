// Looks through past rounds for one kind of word the player misses more than they should.
// No browser code, so it can be tested in Node.
//
// Longer words are harder, and so are crowded boards. So the words that fit a pattern are only
// compared with the other words of the same length on the same board: if the player found 4 of its
// 10 five-letter words, about 4 in 10 of those with SH should be among them.

import { baseOf } from './game.js';
import { WINDOW, isCounted } from './progress.js';

// These were set by trying them on simulated players. README.md has the results.
export const LIMITS = {
  minRounds: 10, // counted rounds before anything is said
  maxRounds: 60, // only the latest rounds are used, so that old habits fade out
  latest: 20, // and the gap must still be there in this many of the most recent ones
  minChances: 25, // times the pattern came up
  minWords: 8, // different words missed
  minGap: 0.1, // how far the share missed is above the usual share
  chance: 3.5, // the gap in standard deviations. High, because about 45 patterns are tried
  chanceMain: 3, // the same for the three broad patterns, which are likelier to be real
  keep: 0.7, // the focus stays until its gap falls below this much of the limits above
  lead: 1.3, // or until another pattern costs this many times more words
};
const MIN_ROUNDS_BEFORE = 5; // earlier rounds needed to compare the recent ones with, as in progress.js
const MIN_TO_COMPARE = 15; // chances needed in the recent rounds, and in those before, to compare them
const CLEAR_CHANGE = 1.5; // standard deviations
const EXAMPLES = 3;
const OTHERS = 3;

// The longer endings are too rare to judge one by one, apart from -ed and -er, so they are also taken together.
const ENDINGS = { s: /..[^s]s$/, ed: /...ed$/, er: /...ers?$/, long: /...(ed|ers?|est|ings?|ly)$/ };
const GROUPS = ['sh', 'ch', 'th', 'wh', 'ck', 'st', 'tr', 'ea', 'ee', 'oo', 'ou', 'ai', 'oa', 'ie'];

const MAIN = ['longer', 'rearranged', 'ending:long'];

/** The patterns a word's own letters put it in. */
export function letterPatterns(word) {
  return [
    ...Object.keys(ENDINGS).filter((ending) => ENDINGS[ending].test(word)).map((ending) => `ending:${ending}`),
    ...GROUPS.filter((group) => word.includes(group)).map((group) => `group:${group}`),
    `start:${word[0]}`,
    ...(/^[aeiou]/.test(word) ? ['start:vowel'] : []),
  ];
}

const remember = (work) => {
  const known = new Map();
  return (word) => {
    if (!known.has(word)) known.set(word, work(word));
    return known.get(word);
  };
};

/**
 * What one round says about each pattern: a map from its id to
 * - `chances`: how many times the pattern came up
 * - `missed`: how many of those were missed
 * - `expected`: how many would be, at the rate for the other words of that length on the board
 * - `surprise` and `variance`: how far `missed` is from pure chance, and how much chance varies
 * - `words`: the missed words, each with the found word it goes with, if any
 */
function readPatterns(round, patternsOf, lettersOf) {
  const got = new Set(round.got);
  const all = [...round.got, ...round.missed];
  const onBoard = new Set(all);
  const result = new Map();
  const add = (id, values) => {
    if (!result.has(id)) result.set(id, { chances: 0, missed: 0, expected: 0, surprise: 0, variance: 0, words: [] });
    const total = result.get(id);
    for (const key of Object.keys(values)) total[key] += values[key];
    return total;
  };

  /** The closest word this one is a longer form of that was found, or undefined. */
  const foundBase = (word) => {
    const base = baseOf(word, onBoard);
    return base && (got.has(base) ? base : foundBase(base));
  };

  for (const words of groupBy(all, (word) => word.length).values()) {
    const n = words.length;
    if (n < 2) continue; // nothing to compare with
    const missedHere = words.filter((w) => !got.has(w)).length;

    const matching = new Map();
    const match = (id, word, from) => {
      if (!matching.has(id)) matching.set(id, { count: 0, missed: [] });
      const m = matching.get(id);
      m.count++;
      if (!got.has(word)) m.missed.push({ word, from });
    };
    for (const word of words) {
      for (const id of patternsOf(word)) match(id, word);
      const base = foundBase(word);
      if (base) match('longer', word, base);
    }
    for (const [id, { count, missed }] of matching) {
      if (count === n) continue;
      const share = missedHere / n;
      add(id, {
        chances: count,
        missed: missed.length,
        expected: (count * (missedHere - missed.length)) / (n - count),
        surprise: missed.length - count * share,
        variance: (count * share * (1 - share) * (n - count)) / (n - 1),
      }).words.push(...missed);
    }

    // Every found word is a chance to find each of the others made of the same letters.
    for (const group of groupBy(words, lettersOf).values()) {
      const m = group.length;
      if (m < 2 || m === n) continue;
      const found = group.filter((w) => got.has(w));
      const share = missedHere / (n - 1); // of the words other than the one found
      const surprise = (j) => j * (m - j) - j * (m - 1) * share;
      const odds = drawOdds(n, n - missedHere, m);
      const values = {
        chances: found.length * (m - 1),
        missed: found.length * (m - found.length),
        expected: found.length * (m - 1) * share,
        surprise: surprise(found.length),
        variance: odds.reduce((sum, p, j) => sum + p * surprise(j) ** 2, 0),
      };
      const total = add('rearranged', values);
      if (found.length) total.words.push(...group.filter((w) => !got.has(w)).map((word) => ({ word, from: found[0] })));
    }
  }
  return result;
}

function groupBy(list, keyOf) {
  const groups = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (groups.has(key)) groups.get(key).push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** The odds of drawing 0, 1, 2... of `special` items when taking `taken` out of `n`. */
function drawOdds(n, special, taken) {
  const choose = (a, b) => {
    let ways = b <= a ? 1 : 0;
    for (let i = 0; i < b; i++) ways = (ways * (a - i)) / (i + 1);
    return ways;
  };
  return Array.from({ length: taken + 1 }, (_, j) => (choose(special, j) * choose(n - special, taken - j)) / choose(n, taken));
}

const KEYS = ['chances', 'missed', 'expected', 'surprise', 'variance'];

function addUp(rounds, id) {
  const total = { id, chances: 0, missed: 0, expected: 0, surprise: 0, variance: 0 };
  for (const round of rounds) {
    const values = round.get(id);
    if (values) for (const key of KEYS) total[key] += values[key];
  }
  return total;
}

const gap = (p) => (p.missed - p.expected) / p.chances;
const cost = (p) => p.missed - p.expected; // words missed beyond the usual
const deviations = (p) => (p.variance ? p.surprise / Math.sqrt(p.variance) : 0);

/** Whether a pattern is clear enough to show. A current focus is let off a little, so it doesn't come and go. */
function standsOut(p, limits, isFocus) {
  const ease = isFocus ? limits.keep : 1;
  return p.chances >= limits.minChances * ease
    && gap(p) >= limits.minGap * ease
    && deviations(p) >= (MAIN.includes(p.id) ? limits.chanceMain : limits.chance) * ease;
}

/** Whether the gap has closed in the latest rounds, if the pattern came up often enough to tell. */
function hasClosed(rounds, id, limits) {
  const latest = addUp(rounds.slice(-limits.latest), id);
  return latest.chances >= MIN_TO_COMPARE && gap(latest) < limits.minGap / 2;
}

const missedWordsOf = (rounds, id) => rounds.flatMap((round) => round.get(id)?.words ?? []);
const differentWords = (words) => new Set(words.map((w) => w.word)).size;

/**
 * Finds what to work on. Returns how many more counted rounds are `needed`, the `focus` or null,
 * and the `others` that also stand out. It goes through the rounds in order, so the same history
 * always gives the same answer and a focus can hold on without being saved.
 */
export function findPatterns(history, limits = LIMITS) {
  const counted = history.filter(isCounted);
  const needed = Math.max(0, limits.minRounds - counted.length);
  if (needed) return { rounds: counted.length, needed, focus: null, others: [] };

  const patternsOf = remember(letterPatterns);
  const lettersOf = remember((word) => [...word].sort().join(''));
  const rounds = counted.map((round) => readPatterns(round, patternsOf, lettersOf));
  const ids = [...new Set(rounds.flatMap((round) => [...round.keys()]))];

  const totals = new Map(ids.map((id) => [id, addUp([], id)]));
  const move = (round, sign) => {
    for (const [id, values] of round) {
      const total = totals.get(id);
      for (const key of KEYS) total[key] += sign * values[key];
    }
  };
  let focus = null;
  let clear = [];
  rounds.forEach((round, i) => {
    move(round, 1);
    if (i >= limits.maxRounds) move(rounds[i - limits.maxRounds], -1);
    if (i + 1 < limits.minRounds) return;
    const window = rounds.slice(Math.max(0, i + 1 - limits.maxRounds), i + 1);
    clear = [...totals.values()]
      .filter((p) => standsOut(p, limits, p.id === focus) && !hasClosed(window, p.id, limits)
        && differentWords(missedWordsOf(window, p.id)) >= limits.minWords)
      .sort((a, b) => cost(b) - cost(a));
    const current = clear.find((p) => p.id === focus);
    if (!current || cost(clear[0]) > cost(current) * limits.lead) focus = clear[0]?.id ?? null;
  });

  const window = rounds.slice(-limits.maxRounds);
  const describe = (p) => ({
    id: p.id,
    missed: p.missed / p.chances,
    usual: p.expected / p.chances,
    examples: pickExamples(window, p.id),
    change: compare(rounds, p.id),
  });
  const first = clear.find((p) => p.id === focus);
  if (!first) return { rounds: counted.length, needed, focus: null, others: [] };

  // Leave out a pattern that is mostly the same words again, such as -ed after longer forms.
  const shown = new Set(missedWordsOf(window, focus).map((w) => w.word));
  const others = [];
  for (const p of clear) {
    const words = [...new Set(missedWordsOf(window, p.id).map((w) => w.word))];
    if (p === first || others.length === OTHERS || words.filter((w) => shown.has(w)).length > words.length / 2) continue;
    others.push(describe(p));
    words.forEach((w) => shown.add(w));
  }
  return { rounds: counted.length, needed, focus: describe(first), others };
}

/** A few of the latest words missed, no two from the same found word. */
function pickExamples(rounds, id) {
  const examples = [];
  for (const { word, from } of [...rounds].reverse().flatMap((round) => round.get(id)?.words ?? [])) {
    if (examples.some((e) => e.word === word || (from && e.from === from))) continue;
    examples.push(from ? { word, from } : { word });
    if (examples.length === EXAMPLES) break;
  }
  return examples;
}

/** The share missed in the recent rounds and in those before, or null if there is too little to compare. */
function compare(rounds, id) {
  const earlier = rounds.slice(-2 * WINDOW, -WINDOW);
  const recent = addUp(rounds.slice(-WINDOW), id);
  const before = addUp(earlier, id);
  if (earlier.length < MIN_ROUNDS_BEFORE || Math.min(recent.chances, before.chances) < MIN_TO_COMPARE) return null;
  const share = (p) => p.missed / p.chances;
  const pooled = (recent.missed + before.missed) / (recent.chances + before.chances);
  const spread = Math.sqrt(pooled * (1 - pooled) * (1 / recent.chances + 1 / before.chances));
  const difference = share(recent) - share(before);
  const clear = spread > 0 && Math.abs(difference) >= CLEAR_CHANGE * spread;
  return { recent: share(recent), before: share(before), rounds: earlier.length, way: !clear ? 'same' : difference < 0 ? 'better' : 'worse' };
}

// ---- Wording ----

/** Two shares in the plainest form that still tells them apart: "7 times out of 10" and "5", or percentages. */
function sayShares(a, b) {
  const [x, y] = [a, b].map((share) => Math.round(share * 10));
  // "10 out of 10" would say that none were found.
  if (x !== y && Math.max(x, y) < 10) return [`${x} ${x === 1 ? 'time' : 'times'} out of 10`, String(y)];
  const [p, q] = [a, b].map((share) => `${Math.floor(share * 100)}%`);
  return [`${p} of the time`, q];
}

/** What to try for a pattern, and what kind of words it is about. */
function advise(id) {
  if (id === 'longer') {
    return { title: 'Try adding endings', habit: 'After each word you find, try -s, -ed, -er and -ing on the end.' };
  }
  if (id === 'rearranged') {
    return { title: 'Try rearranging the letters', habit: 'After each word you find, look for another word in the same letters.' };
  }
  const [kind, key] = id.split(':');
  const letters = key === 'q' ? 'QU' : key.toUpperCase();
  if (id === 'ending:long') {
    return { title: 'Look for longer endings', words: 'words with endings like -ed, -er and -ing', habit: 'When you see E next to D or R, or ING in a row, look for words that lead into it.' };
  }
  if (id === 'ending:s') {
    return { title: 'Look for words ending in -s', words: 'words ending in -s', habit: 'Find the S tiles first, and check whether each word you find can end on one.' };
  }
  if (kind === 'ending') {
    return { title: `Look for words ending in -${key}`, words: `words ending in -${key}`, habit: `When you see E next to ${key[1].toUpperCase()}, look for words that lead into it.` };
  }
  if (kind === 'group') {
    return { title: `Look for words with ${letters}`, words: `words with ${letters} in them`, habit: `When you see ${letters[0]} next to ${letters[0] === letters[1] ? 'another ' : ''}${letters[1]}, try to build words around the pair.` };
  }
  if (key === 'vowel') {
    return { title: 'Start more words with a vowel', words: 'words that start with a vowel', habit: 'Go to each vowel on the board in turn and try words that start there.' };
  }
  return { title: `Start more words with ${letters}`, words: `words that start with ${letters}`, habit: `When there's ${/^[aefhilmnorsx]$/.test(key) ? 'an' : 'a'} ${letters} on the board, take a moment to try words that start there.` };
}

/** The text for a pattern from findPatterns. `change` is empty when there is too little to compare. */
export function describePattern({ id, missed, usual, examples, change }) {
  const { title, words, habit } = advise(id);
  const [often, others] = sayShares(missed, usual);
  const what = {
    longer: `When you found a word, you missed its longer forms ${often}.`,
    rearranged: `When you found a word, you missed others with the same letters ${often}.`,
  }[id] ?? `You missed ${words} ${often}.`;
  let changed = '';
  if (change?.way === 'same') changed = `No clear change in your last ${WINDOW} rounds.`;
  else if (change) {
    const [now, was] = sayShares(change.recent, change.before);
    const better = change.way === 'better';
    changed = `${better ? "You're improving" : 'This has slipped'}: you missed them ${now} in your last ${WINDOW} rounds, ${better ? 'down' : 'up'} from ${was} in the ${change.rounds} before.`;
  }
  // Hyphens and spaces that don't let a line break inside "-ed" or "TEND → TENDER".
  const join = (text) => text.replace(/ -(?=[a-z])/g, ' \u2011').replace(/ → /g, '\u00a0→\u00a0');
  return {
    title: join(title),
    finding: join(`${what} For your other words of the same length, it was ${others}.`),
    examples: join(examples.map(({ word, from }) => (from ? `${from} → ${word}` : word).toUpperCase()).join(', ')),
    habit: join(habit),
    change: changed,
  };
}
