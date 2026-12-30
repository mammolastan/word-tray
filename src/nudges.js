// Notices when the player seems stuck, and picks one short line to get them going again. The Hint
// button gives the same kind of line.
// No browser code, and times are passed in, so it can be tested in Node.
//
// A nudge points at a way of looking, not at a word: it is always true for the board at that
// moment, but never names the word it is about.

import { SIZE, baseOf, findPath } from './game.js';
import { letterPatterns } from './patterns.js';

// Times are in milliseconds.
export const LIMITS = {
  stuck: 20_000, // without a new word
  misses: 3, // or this many in a row that were already found or aren't in the word list
  between: 20_000, // the least time from one nudge to the next
  reading: 3_000, // how long a message about a word, or the end of a word being entered, is left alone
  ending: 10_000, // none in this last stretch of the round
  ignored: 3, // nudges in a row without a touch or key press before they stop
};

/** Follows the player through a round. Every function takes the time now. */
export function watchPlayer(startedAt, limits = LIMITS) {
  let since = startedAt; // when the player last got somewhere
  let settled = startedAt; // when the last message appeared, or a word was last being entered
  let nudgedAt = -Infinity;
  let misses = 0;
  let ignored = 0;
  const restart = (now) => {
    since = now;
    misses = 0;
  };
  return {
    /** Starts the clock again: a word was found, or there is nothing to say. */
    restart,
    /** A word that was already found, or isn't in the word list. */
    missed() { misses++; },
    /** A message appeared that the player may want to read. */
    said(now) { settled = now; },
    /** Any touch or key press. */
    acted(now) {
      if (ignored >= limits.ignored) restart(now); // back from a break
      ignored = 0;
    },
    nudged(now) {
      restart(now);
      nudgedAt = now;
      ignored++;
    },
    /**
     * Whether to nudge now. `resting` covers all the times that don't count as being stuck, such as
     * a paused timer or a hint. `entering` is while a word is being entered. `left` is the time left.
     */
    isStuck(now, { resting = false, entering = false, left = Infinity } = {}) {
      if (resting) restart(now);
      if (resting || entering) settled = now;
      if (resting || entering || left <= limits.ending || ignored >= limits.ignored) return false;
      if (now - settled < limits.reading || now - nudgedAt < limits.between) return false;
      return misses >= limits.misses || now - since >= limits.stuck;
    },
  };
}

// ---- What to say ----

// No longer words than these are named, to keep the lines short.
const LONGEST = { longer: 6, rearranged: 5 };

// Each corner is four tiles, and only counts if a word goes right into it. Then the line is true
// whether "corner" is taken to mean one tile or a few.
const AREAS = [
  ...[['top left', 0, 0], ['top right', 0, SIZE - 2], ['bottom left', SIZE - 2, 0], ['bottom right', SIZE - 2, SIZE - 2]]
    .map(([name, row, col]) => {
      const first = row * SIZE + col;
      return { name: `${name} corner`, tiles: [first, first + 1, first + SIZE, first + SIZE + 1], reach: [(row && SIZE - 1) * SIZE + (col && SIZE - 1)] };
    }),
  ...[['top row', (i) => i], ['bottom row', (i) => SIZE * (SIZE - 1) + i], ['left column', (i) => i * SIZE], ['right column', (i) => i * SIZE + SIZE - 1]]
    .map(([name, tileAt]) => {
      const tiles = Array.from({ length: SIZE }, (_, i) => tileAt(i));
      return { name, tiles, reach: tiles };
    }),
];

// Everyday words that only look like a longer form of another everyday word, such as "letter" and
// "let". baseOf goes by spelling, which is close enough for hints, but a nudge has to be true.
const LOOKALIKES = new Set(`
  after alter archer attest badger banner banter barber beaker belly besides better bitter blazer blither blubber bother
  broker brother buffer bugger bully bunker burger burly butcher butler butter canter caper cater center chapter
  charter chatter chipper clover coffer comply congest contest cooper copper corner corps cover cower crater
  customer dagger dally danger dapper dinner divest doer dolly early earnest earring elder ether evening ever fetter
  filly fiver flicker flitter flower forest former fritter gingerly glimmer glower goner gully gutter halter hammer hamper hanker
  heather herring hers hinder holly honest hover hunger imply inner inning interest jabber jagged jeans jelly
  ladder lather latter ledger letter limber linger liter litter liver lumber luster manger manner master matter meter
  miser modest molest mother muster mutter never news number offer offing order other ours outing overseas patter
  pepper pester pier platter ponder porter portly power premier priest proffer proper prosper pucker pudding quarter
  rafter ragged rally rather recenter render reply river rubber rudder rugged saber sally saucer scamper scatter shatter
  shilling shimmer shiver shoulder shower sideways simmer skewer skipper slipper slobber smother snicker snooker
  solder sometimes spanner spatter species splatter splinter stagger summer super supper supply swagger tamper taper
  tatter teeter temper tempest terrier tether theirs tier titter totter tower trigger twitter under upstairs utter
  wager wander waver welter whisker wicked wicker wither yonder yours
`.trim().split(/\s+/));

/** The closest found everyday word that this one is a longer form of, or undefined. */
function foundBase(word, { common, dictionary, found }) {
  if (LOOKALIKES.has(word) || word.endsWith('ss')) return undefined;
  const base = baseOf(word, dictionary);
  if (!base) return undefined;
  return common.has(base) && found.includes(base) ? base : foundBase(base, { common, dictionary, found });
}

const lettersOf = (word) => [...word].sort().join('');

/**
 * Everything that could be said about the everyday words left on the board. `used` is the set of
 * tiles in the words entered so far. Each nudge has a `kind`, the `text`, the unfound `words` it is
 * about, and a `key` that tells it from the others.
 */
export function findNudges({ board, words, common, dictionary, found, used }) {
  const nudges = new Map();
  const add = (kind, about, word, text) => {
    const key = `${kind}:${about}`;
    if (!nudges.has(key)) nudges.set(key, { kind, key, words: [], text });
    nudges.get(key).words.push(word);
  };
  const byLetters = new Map(found.filter((w) => w.length <= LONGEST.rearranged).map((w) => [lettersOf(w), w]));
  for (const word of words) {
    if (!common.has(word) || found.includes(word)) continue;
    const base = foundBase(word, { common, dictionary, found });
    if (base?.length <= LONGEST.longer) add('longer', base, word, `${base.toUpperCase()} has a longer form on this board.`);
    const same = byLetters.get(lettersOf(word));
    if (same) add('rearranged', lettersOf(word), word, `The letters in ${same.toUpperCase()} make another word.`);
    add('start', word[0], word);
    if (!used.size) continue; // before the first word, every area is unused
    const path = findPath(board, word);
    for (const { name, tiles, reach } of AREAS) {
      if (tiles.some((i) => used.has(i)) || !reach.some((i) => path.includes(i))) continue;
      add('area', name, word, `You haven't used the ${name}.`);
    }
  }
  for (const nudge of nudges.values()) {
    if (nudge.kind !== 'start') continue;
    const letter = nudge.words[0][0] === 'q' ? 'QU' : nudge.words[0][0].toUpperCase();
    nudge.text = nudge.words.length > 1 ? `There are still words that start with ${letter}.` : `There's still a word that starts with ${letter}.`;
  }
  return [...nudges.values()];
}

/** What Hint can say once only less common words are left: one line for each letter they start with. */
function findRare({ words, found }) {
  const left = words.filter((w) => !found.includes(w));
  return [...new Set(left.map((w) => w[0]))].map((first) => {
    const starting = left.filter((w) => w[0] === first);
    const letter = first === 'q' ? 'QU' : first.toUpperCase();
    const text = left.length === 1 ? `Only one less common word is left. It starts with ${letter}.`
      : `Only less common words are left. ${starting.length > 1 ? 'Some start' : 'One starts'} with ${letter}.`;
    return { kind: 'rare', key: `rare:${first}`, words: starting, text };
  });
}

/** Whether a nudge practices the pattern the player is working on, by its id in patterns.js. */
function fitsFocus({ kind, words }, focus) {
  if (!focus) return false;
  if (focus === 'longer' || focus === 'rearranged') return kind === focus;
  const needs = { start: 'start', ending: 'longer' }[focus.split(':')[0]];
  return kind === needs && words.some((w) => letterPatterns(w).includes(focus));
}

/**
 * Picks what to say, or null if there is nothing new. `given` lists the nudges so far this round.
 * One that fits the focus comes first. Otherwise the kinds take turns.
 */
export function pickNudge(round, { given, focus = null }, random = Math.random) {
  return pickFresh(findNudges(round), { given, focus }, random);
}

/**
 * Picks what Hint says, or null if no words are left. Like a nudge, but when there is nothing new it
 * goes round again, starting with the one given longest ago. `given` has an entry for each time one was given.
 */
export function pickWrittenHint(round, { given, focus = null }, random = Math.random) {
  const everyday = findNudges(round);
  const options = everyday.length ? everyday : findRare(round);
  if (!options.length) return null;
  const lastGiven = ({ key }) => given.findLastIndex((g) => g.key === key);
  return pickFresh(options, { given, focus }, random) ?? options.reduce((a, b) => (lastGiven(b) < lastGiven(a) ? b : a));
}

function pickFresh(all, { given, focus }, random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const fresh = all.filter((n) => !given.some((g) => g.key === n.key));
  if (!fresh.length) return null;
  const fitting = fresh.filter((n) => fitsFocus(n, focus));
  const pool = fitting.length ? fitting : fresh;
  const kinds = [...new Set(pool.map((n) => n.kind))];
  const times = (kind) => given.filter((g) => g.kind === kind).length;
  const fewest = Math.min(...kinds.map(times));
  const kind = pick(kinds.filter((k) => times(k) === fewest));
  const options = pool.filter((n) => n.kind === kind);
  if (kind !== 'start') return pick(options);
  // The starting letter with the most words left has the best chance of helping.
  const most = Math.max(...options.map((n) => n.words.length));
  return pick(options.filter((n) => n.words.length === most));
}
