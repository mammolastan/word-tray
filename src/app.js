import {
  MIN_LENGTH, SIZE, areAdjacent, canShowMore, checkWord, describeHint, findPath, findTyped, fitsHint, parseWordList, pickHint, reviewGroups, rollBoard, scoreWord, solve, stepTo, totalScore, wordFromPath,
} from './game.js';
import { recordDetail } from './detail.js';
import { $, el, plural, svg } from './dom.js';
import { pickNudge, pickWrittenHint, watchPlayer } from './nudges.js';
import { findPatterns } from './patterns.js';
import { describeRound, makeRound, weakWords } from './progress.js';
import { loadHistory, nudgesOn, recordRound, setUpProgress } from './progress-view.js';
import { LETTERS } from './letters.js';
import { readBoard, unpackPattern } from './scan.js';
import { setUpTraining } from './training-view.js';

const ROUND_SECONDS = 180;
const DOUBLE_TAP = 400; // milliseconds in which a second tap on Hint or First letter is taken for a slip
const grid = $('grid');

let dictionary;
let common;
let board = Array(SIZE * SIZE).fill('');
let cols = SIZE;
let unsure = []; // tiles of a screenshot whose letter may be wrong
let allWords = []; // every word on this board
let found = [];
let foundTimes = []; // when each was found, in milliseconds from the start
let notWords = []; // traceable guesses that aren't in the dictionary
let hint = null; // the word First letter is hinting at
let hintShown = 0; // how many of its tiles are shown, in order
let hintedAt = 0; // when First letter was last pressed
let askedAt = 0; // when Hint last gave a written hint
let lastHint = null; // the last word First letter hinted at, kept after it is found
let hinted = new Set(); // every word First letter hinted at this round
let weak = new Map(); // words this player keeps missing, which hints favor
let entry = ''; // the letters of the word being entered
let path = []; // its tiles, or none if the letters typed can't be traced
let startedAt = 0;
let endsAt = 0;
let everPaused = false; // whether this round was paused at any point
let replay = false;
let pausedWith = null; // milliseconds left while paused, otherwise null
let timed = null; // once time runs out: how many words were found in time, and the line about progress
let settling; // the wait before the choices at the end of the timer can be pressed
let flashes = []; // tile animations still running
let ticker;
let watch = null; // follows the player during a round, to notice when they are stuck
let watcher; // its interval, which goes on in extra time
let nudges = []; // those given this round, and when, in milliseconds from the start
let given = []; // the nudges and the written hints this round, in order
let used = new Set(); // tiles of every word entered this round
let log = null; // records what the player does in the 3 minutes
let focus = null; // the kind of word to work on
let drag = null;
let wakeLock = null;

const phase = () => document.body.dataset.phase;
const setPhase = (name) => { document.body.dataset.phase = name; };
/** Whether words can be entered: in a round, or while training. */
const takesWords = () => phase() === 'playing' || phase() === 'training';

// ---- Board ----

const pathOf = (word) => findPath(board, word, cols);

function drawBoard() {
  const rows = board.length / cols;
  $('tray').style.setProperty('--cols', cols);
  $('tray').style.setProperty('--rows', rows);
  $('lines').setAttribute('viewBox', `0 0 ${cols * 100} ${rows * 100}`);
  grid.replaceChildren(...board.map((tile, i) => {
    const className = `tile${tile.length > 1 ? ' wide' : ''}`;
    if (phase() === 'scan') return el('div', { className: 'cell' }, letterField(i, className));
    return el('div', { className: 'cell' }, el('div', { className }, tile === 'qu' ? 'Qu' : tile.toUpperCase()));
  }));
}

/** A tile read from a screenshot. Typing in it corrects the letter. */
function letterField(i, className) {
  const field = el('input', {
    className: `${className}${unsure.includes(i) ? ' unsure' : ''}${board[i] ? '' : ' empty'}`,
    value: board[i], maxLength: 3, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, enterKeyHint: 'done',
  });
  field.setAttribute('aria-label', `Letter in row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}`);
  field.addEventListener('focus', () => field.select());
  field.addEventListener('keydown', (event) => { if (event.key === 'Enter') field.blur(); });
  field.addEventListener('change', () => {
    const text = field.value.toLowerCase().replace(/[^a-z]/g, '');
    board[i] = text === 'q' ? 'qu' : text;
    unsure = unsure.filter((n) => n !== i);
    // Wait until the next field has the focus, so redrawing can hand it back.
    setTimeout(() => {
      if (phase() !== 'scan') return;
      const next = [...grid.querySelectorAll('input')].indexOf(document.activeElement);
      solveScan();
      if (next >= 0) grid.children[next].firstChild.focus();
    });
  });
  return field;
}

function showPath(next) {
  path = next ?? [];
  if (path.length) stopFlashes(); // a new word matters more than the last one's result
  [...grid.children].forEach((cell, i) => cell.firstChild.classList.toggle('lit', path.includes(i)));
  $('trace').setAttribute('points', path.map((i) => tileCenter(i).join()).join(' '));
  $('shades').replaceChildren();
  $('arrows').replaceChildren();
}

const tileCenter = (i) => [(i % cols) * 100 + 50, Math.floor(i / cols) * 100 + 50];

// In the review, a path blends from the first color at its start to the second at its end.
const PATH_START = [0, 168, 240]; // bright blue
const PATH_END = [227, 0, 27]; // red
const pathColor = (t) => `rgb(${PATH_START.map((from, i) => Math.round(from + (PATH_END[i] - from) * t)).join()})`;

/** Shows which way the current path runs: its color blends from start to end, and arrows drift along it. */
function showDirection() {
  const points = path.map(tileCenter);
  const steps = points.slice(1).map(([x, y], i) => [x - points[i][0], y - points[i][1]]);
  const lengths = steps.map(([dx, dy]) => Math.hypot(dx, dy));
  const length = lengths.reduce((a, b) => a + b, 0);
  const reached = [0]; // how far along the path each tile is, from 0 to 1
  for (const l of lengths) reached.push(reached.at(-1) + l / length);

  // Each line gets its own stretch of the blend, so the color follows the path round corners.
  $('shades').replaceChildren(...steps.flatMap((_, i) => {
    const [[x1, y1], [x2, y2]] = [points[i], points[i + 1]];
    return [
      svg('linearGradient', { id: `shade-${i}`, gradientUnits: 'userSpaceOnUse', x1, y1, x2, y2 },
        svg('stop', { offset: 0, 'stop-color': pathColor(reached[i]) }),
        svg('stop', { offset: 1, 'stop-color': pathColor(reached[i + 1]) })),
      svg('line', { x1, y1, x2, y2, stroke: `url(#shade-${i})` }),
    ];
  }));

  const arrow = (t, ...children) => svg('path', { d: 'M-7,-9 L9,0 L-7,9 L-3,0 Z', fill: pathColor(t) }, ...children);
  if (calm.matches) {
    // One still arrow in the middle of each line.
    $('arrows').replaceChildren(...steps.map(([dx, dy], i) => {
      const node = arrow((reached[i] + reached[i + 1]) / 2);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      node.setAttribute('transform', `translate(${points[i][0] + dx / 2} ${points[i][1] + dy / 2}) rotate(${angle})`);
      return node;
    }));
    return;
  }
  // Each arrow moves up to where the next one started, then repeats, so the band never jumps.
  const count = Math.round(length / 45);
  const timing = { dur: '2.4s', repeatCount: 'indefinite' };
  $('arrows').replaceChildren(...Array.from({ length: count }, (_, i) => {
    const node = arrow(i / count, svg('animateMotion', {
      ...timing, path: `M${points.join(' L')}`, rotate: 'auto', calcMode: 'linear', keyTimes: '0;1', keyPoints: `${i / count};${(i + 1) / count}`,
    }), svg('animate', { ...timing, attributeName: 'fill', values: `${pathColor(i / count)};${pathColor((i + 1) / count)}` }));
    if (i === 0) node.append(svg('animate', { ...timing, attributeName: 'opacity', values: '0;1' }));
    if (i === count - 1) node.append(svg('animate', { ...timing, attributeName: 'opacity', values: '1;0' }));
    return node;
  }));
}

/** Changes the word being entered. `step` says how, for the record. */
function selectTiles(next, { at = Date.now(), ...step } = {}) {
  showPath(next);
  entry = wordFromPath(board, path);
  log?.entering(entry, path, at, step);
}

/**
 * Marks the first `count` tiles of a word, with the word's length on the first, and says so in the
 * hint line. Without a word, it clears whatever is there, a nudge or a written hint included.
 */
function showHint(word, count = 0) {
  hint = word;
  hintShown = word ? count : 0;
  markTiles(word ? findPath(board, word).slice(0, hintShown) : [], word?.length);
  sayClue(word ? describeHint(board, word, hintShown) : '');
  drawFirst();
}

/** Marks the tiles a hint shows, with the word's length on the first. */
function markTiles(shown, length) {
  [...grid.children].forEach(({ firstChild: tile }, i) => {
    tile.classList.toggle('hint', shown.includes(i));
    if (i === shown[0]) tile.dataset.length = length;
    else delete tile.dataset.length;
  });
}

/** First letter turns into +1 until its word is found or the hint is over. At the last step, +1 stays but is off. */
function drawFirst() {
  const button = $('first');
  const active = hint !== null;
  button.textContent = active ? '+1' : 'First letter';
  if (active) button.setAttribute('aria-label', 'Show one more tile');
  else button.removeAttribute('aria-label');
  // Not the disabled property, which would drop the focus if it is on the button.
  button.setAttribute('aria-disabled', String(active && !hasMore()));
}

/** Whether a First letter hint is showing that +1 can add to. */
const hasMore = () => hint !== null && canShowMore(board, hint, hintShown);

// ---- Board cues ----
// Each message about a word has a matching cue on the board.

const FLASH = { good: '#7fdca4', bad: '#ff9d94', repeat: '#a9c8f0', hint: '#ffd23f' };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function stopFlashes() {
  flashes.forEach((flash) => flash.cancel());
  flashes = [];
}

function flashTiles(tiles, tone) {
  stopFlashes();
  flashes = tiles.map((i) => grid.children[i].firstChild.animate(
    [{ background: FLASH[tone] }, { background: FLASH[tone], offset: 0.5 }, {}],
    { duration: 700 },
  ));
}

/** Floats a short label up from the word's last tile, or from the middle of the board. */
function showBubble(text, tone, tiles) {
  $('tray').querySelector('.bubble')?.remove();
  const last = tiles.at(-1);
  const at = (n) => `${3 + (94 * (n + 0.5)) / 4}%`;
  const bubble = el('div', { className: `bubble ${tone}` }, text);
  bubble.setAttribute('aria-hidden', 'true'); // the message area already announces it
  // Points sit over the last tile. Longer labels stay centred so they can't run off the screen.
  bubble.style.left = tone === 'good' && last !== undefined ? at(last % 4) : '50%';
  bubble.style.top = last === undefined ? '50%' : at(Math.floor(last / 4));
  $('tray').append(bubble);
  // It starts above the tile, where a finger doesn't cover it.
  const lift = (y, scale) => `translate(-50%, ${calm.matches ? -110 : y}%) scale(${calm.matches ? 1 : scale})`;
  bubble.animate([
    { opacity: 0, transform: lift(-60, 0.6) },
    { opacity: 1, transform: lift(-110, 1.1), offset: 0.15 },
    { opacity: 1, transform: lift(-120, 1), offset: 0.7 },
    { opacity: 0, transform: lift(-170, 1) },
  ], { duration: 1100, easing: 'ease-out', fill: 'forwards' }).onfinish = () => bubble.remove();
}

// ---- Round ----

function startRound(nextBoard, isReplay = false) {
  board = nextBoard;
  cols = SIZE;
  replay = isReplay;
  everPaused = false;
  allWords = solve(board, dictionary);
  hinted = new Set();
  lastHint = null;
  const history = loadHistory();
  weak = weakWords(history);
  focus = findPatterns(history).focus?.id ?? null;
  nudges = [];
  given = [];
  used = new Set();
  found = [];
  foundTimes = [];
  notWords = [];
  drag = null;
  setPhase('playing');
  drawBoard();
  showHint(null);
  selectTiles([]);
  pausedWith = null;
  timed = null;
  $('timer').disabled = false;
  $('timer').classList.remove('over');
  $('end').textContent = 'End round';
  say('');
  showScore();
  drawFound();
  startedAt = Date.now();
  endsAt = startedAt + ROUND_SECONDS * 1000;
  clearInterval(ticker);
  ticker = setInterval(tick, 200);
  watch = watchPlayer(startedAt);
  log = recordDetail(startedAt, board);
  clearInterval(watcher);
  watcher = setInterval(nudge, 500);
  tick();
  focusBoard();
  keepScreenOn();
}

/** Moves the focus off the buttons, so that Enter enters a word. Does nothing on a touch screen. */
const focusBoard = () => $('keys').focus({ preventScroll: true });

function togglePause() {
  if (phase() !== 'playing') return;
  if (pausedWith === null) {
    pausedWith = endsAt - Date.now();
    log.paused(Date.now());
    everPaused = true;
    say('Timer paused. You can keep playing.');
  } else {
    endsAt = Date.now() + pausedWith;
    log.resumed(Date.now());
    pausedWith = null;
    say('Timer running.');
  }
  tick();
  focusBoard();
}

// Phones dim the screen when it isn't touched, which happens while you look for words.
// The browser drops the lock when the page is hidden, so it is requested again on return.
async function keepScreenOn() {
  if (!takesWords() || document.hidden || (wakeLock && !wakeLock.released)) return;
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
    if (!takesWords()) wakeLock?.release();
  } catch {
    // Not supported or refused, for example in low-power mode. The game works without it.
  }
}
document.addEventListener('visibilitychange', keepScreenOn);

/** What nudges and written hints are picked from. */
const roundNow = () => ({ board, words: allWords, common, dictionary, found, used });

/**
 * Writes a hint of the same kinds as the nudges. It gives no word away, so the round still counts.
 * A First letter hint stays on the board, and so does any word being entered.
 */
function giveHint({ timeStamp }) {
  focusBoard();
  if (timeStamp - askedAt <= DOUBLE_TAP) return;
  askedAt = timeStamp;
  const next = pickWrittenHint(roundNow(), { given, focus });
  if (!next) {
    sayNoneLeft();
    return;
  }
  given.push(next);
  log.clue('hint', next.key, Date.now());
  watch.nudged(Date.now()); // so that a nudge doesn't replace it right away
  sayClue(next.text);
}

function giveFirst() {
  const word = pickHint(allWords, { common, found, hinted, weak, current: lastHint, dictionary });
  if (!word) {
    sayNoneLeft();
    return;
  }
  selectTiles([]);
  showHint(word, 1);
  log.clue('first', word, Date.now(), 1);
  hinted.add(word);
  lastHint = word;
  flashTiles(findPath(board, word).slice(0, 1), 'hint');
}

function sayNoneLeft() {
  selectTiles([]);
  showBubble('All found!', 'good', []);
  say('No words left. You found them all.', 'good');
}

/** Gives a First letter hint, or shows one more tile of the one already there. */
function pressFirst({ timeStamp }) {
  if (hint === null) {
    hintedAt = timeStamp;
    giveFirst();
  } else if (timeStamp - hintedAt > DOUBLE_TAP) {
    if (hasMore()) showMore();
    else showHint(hint, hintShown); // no more tiles, but a written hint may have replaced its line
  }
  focusBoard(); // even if the press did nothing
}

/** Adds the next tile to a First letter hint. Any word being entered is left alone. */
function showMore() {
  showHint(hint, hintShown + 1);
  log.showing(hintShown);
  flashTiles([findPath(board, hint)[hintShown - 1]], 'hint');
}

function tick() {
  const paused = pausedWith !== null;
  const left = Math.max(0, Math.ceil((pausedWith ?? endsAt - Date.now()) / 1000));
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('time').textContent = time;
  $('timer').setAttribute('aria-label', `${paused ? 'Resume' : 'Pause'} timer, ${time} left`);
  $('timer').classList.toggle('paused', paused);
  $('timer').classList.toggle('low', left <= 20);
  if (left === 0) timeUp();
}

/** Says something helpful if the player seems stuck. It isn't a hint, so the round still counts. */
function nudge() {
  const now = Date.now();
  const stuck = watch.isStuck(now, {
    resting: !nudgesOn() || phase() !== 'playing' || pausedWith !== null || hint !== null || document.hidden
      || document.body.classList.contains('show-progress'),
    entering: drag !== null || entry !== '',
    left: timed ? Infinity : endsAt - now,
  });
  if (!stuck) return;
  const next = pickNudge(roundNow(), { given, focus });
  if (!next) {
    watch.restart(now); // nothing new to say, so look again later
    return;
  }
  given.push(next);
  nudges.push({ kind: next.kind, key: next.key, at: now - startedAt });
  log.clue('nudge', next.key, now);
  watch.nudged(now);
  sayClue(next.text);
}

for (const type of ['pointerdown', 'keydown']) {
  document.addEventListener(type, () => watch?.acted(Date.now()), true);
}
// The interval may not run at all while the page is hidden, so the clock is also restarted here.
document.addEventListener('visibilitychange', () => watch?.restart(Date.now()));

/** Stops the countdown and shows `text` in its place. */
function stopTimer(text) {
  clearInterval(ticker);
  $('timer').classList.remove('low', 'paused');
  $('timer').disabled = true;
  $('timer').removeAttribute('aria-label');
  $('time').textContent = text;
}

/** Saves the round as it stands and returns the line about it. */
const record = (finished) => recordRound(makeRound({
  at: startedAt, elapsed: Date.now() - startedAt, board, words: allWords, found, foundTimes, hinted, common, finished,
  paused: everPaused, replay, nudges: nudgesOn() || nudges.length ? nudges : undefined,
  detail: log.finish(Date.now()),
}));

/**
 * Saves the round, then asks whether to keep playing. Whatever comes later doesn't change what was saved.
 * A word being entered isn't submitted, but stays as it is for a player who keeps going.
 */
function timeUp() {
  stopTimer("Time's up");
  $('timer').classList.add('over');
  timed = { count: found.length, progressLine: record(true) };
  drag = null;
  setPhase('timeup'); // this hides the hint line, which is still there after Keep playing
  wakeLock?.release(); // an unanswered question shouldn't keep the screen on
  settleChoice();
  // Focus goes to the question, not to a button, so that Enter can't answer it by accident.
  $('choice').focus();
}

/** Keeps the choices off until the player has stopped tapping and typing for a moment. */
function settleChoice() {
  const buttons = [$('keep'), $('see')];
  buttons.forEach((button) => { button.disabled = true; });
  clearTimeout(settling);
  settling = setTimeout(() => buttons.forEach((button) => { button.disabled = false; }), 800);
}
for (const type of ['pointerdown', 'pointerup', 'keydown']) {
  document.addEventListener(type, () => { if (phase() === 'timeup' && $('keep').disabled) settleChoice(); }, true);
}

function keepPlaying() {
  setPhase('playing');
  $('end').textContent = 'View summary';
  say('No time limit now. Take your time.');
  focusBoard();
  keepScreenOn();
}

function endRound() {
  clearInterval(watcher);
  stopTimer(timed ? "Time's up." : 'Round over');
  $('timer').classList.remove('over');
  drag = null;
  log.finish(Date.now()); // before the word being entered is cleared, which isn't giving it up
  showHint(null);
  selectTiles([]);
  setPhase('review');
  wakeLock?.release();
  say('Select a word to see its path.');
  drawReview(timed?.progressLine ?? record(false));
  scrollTo(0, 0);
}

/** Says what just happened, such as a word's score. During a round it gets one row, so keep it short. */
function say(text, tone = '') {
  $('message').textContent = text;
  $('message').className = `message ${tone}`;
  if (text) watch?.said(Date.now());
}

/** Shows a hint or a nudge, in place of the last one. It has its own line, so that what happens next doesn't replace it. */
const sayClue = (text) => { $('clue').textContent = text; };

function showScore() {
  const points = totalScore(found);
  $('score').textContent = points;
  $('score-unit').textContent = points === 1 ? 'point' : 'points';
  const everyday = (words) => words.filter((w) => common.has(w)).length;
  const line = (count, total, name) => el('span', {}, el('strong', {}, `${count}/${total}`), ` ${name}`);
  $('tally').replaceChildren(
    line(everyday(found), everyday(allWords), 'everyday'), ' ',
    line(found.length, allWords.length, 'in all'));
}

function submit() {
  const word = entry;
  if (!takesWords() || !word) return;
  if (phase() === 'training') {
    const tiles = path;
    selectTiles([]);
    training.entered(word, tiles);
    return;
  }
  const result = checkWord(word, { board, dictionary, found });
  const name = word.toUpperCase();
  const tiles = path;
  tiles.forEach((i) => used.add(i));
  log.entered(result, Date.now());
  if (result === 'ok') {
    watch.restart(Date.now());
    found.push(word);
    foundTimes.push(Date.now() - startedAt);
    showScore();
    drawFound();
    say(`${name} scores ${plural(scoreWord(word), 'point')}.`, 'good');
    // Any new word ends a nudge or a written hint. Only its own word ends a First letter hint, whose line comes back.
    showHint(word === hint ? null : hint, hintShown);
    if (hint && fitsHint(board, hint, tiles, hintShown)) {
      say(`${name} counts, but isn't the hint.`, 'good');
    }
    showBubble(`+${scoreWord(word)}`, 'good', tiles);
  } else {
    if (result === 'repeat' || result === 'not-a-word') watch.missed();
    if (result === 'not-a-word' && !notWords.includes(word)) notWords.push(word);
    say({
      short: `Words need at least ${MIN_LENGTH} letters.`,
      repeat: `You already have ${name}.`,
      'not-on-board': `${name} can't be traced.`,
      'not-a-word': `${name} isn't in the word list.`,
    }[result], 'bad');
    const label = { short: 'Too short', repeat: 'Already found', 'not-on-board': 'Not on the board', 'not-a-word': 'Not a word' };
    showBubble(label[result], result === 'repeat' ? 'repeat' : 'bad', tiles);
  }
  selectTiles([]);
  flashTiles(tiles, { ok: 'good', repeat: 'repeat' }[result] ?? 'bad');
}

// ---- Word lists ----

function drawFound() {
  $('words').replaceChildren(
    el('h2', {}, found.length ? `${plural(found.length, 'word')} found` : 'Words you find appear here'),
    el('div', { className: 'row', style: 'grid-template-columns: 1fr' },
      el('ul', { className: 'chips' }, ...[...found].reverse().map((w) => el('li', { className: 'plain' }, w)))),
  );
}

function wordButton(word) {
  const button = el('button', { type: 'button' }, word);
  if (!found.includes(word) || hinted.has(word)) button.dataset.review = '';
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    const wasOn = button.getAttribute('aria-pressed') === 'true';
    for (const on of $('words').querySelectorAll('[aria-pressed="true"]')) on.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', String(!wasOn));
    showPath(wasOn ? [] : pathOf(word));
    if (!wasOn) showDirection();
    say(wasOn ? 'Select a word to see its path.' : `${word.toUpperCase()}: ${plural(scoreWord(word), 'point')}`);
  });
  return button;
}

/** Selects the next word missed or found with First letter, or the previous one when `step` is -1, going round at the ends. */
function stepReview(step) {
  const buttons = [...$('words').querySelectorAll('[aria-pressed]')];
  const current = buttons.findIndex((b) => b.getAttribute('aria-pressed') === 'true');
  const next = buttons[stepTo(buttons.map((b) => 'review' in b.dataset), current, step)];
  if (!next) return;
  if (next !== buttons[current]) next.click();
  // Keep it in view. On a phone the board covers the top of the list.
  const box = next.getBoundingClientRect();
  const play = document.querySelector('.play').getBoundingClientRect();
  const covered = play.right > box.left ? Math.max(0, play.bottom) : 0;
  if (box.top < covered + 8 || box.bottom > innerHeight - 8) {
    scrollBy({ top: box.top - covered - 48, behavior: calm.matches ? 'auto' : 'smooth' });
  }
}

function group(title, words) {
  const lengths = [...new Set(words.map((w) => w.length))].sort((a, b) => a - b);
  return el('div', { className: 'group' },
    el('h2', {}, `${title} (${words.length})`),
    ...lengths.map((n) => el('div', { className: 'row' },
      el('span', {}, `${n} letters`),
      el('ul', { className: 'chips' },
        ...words.filter((w) => w.length === n).map((w) => el('li', {}, wordButton(w)))))));
}

function drawReview(progressLine) {
  const all = allWords;
  const got = all.filter((w) => found.includes(w));
  const { missedCommon, helped, alone, missedRare } = reviewGroups(all, { found, hinted, common });
  $('previous').hidden = $('next').hidden = alone.length === all.length;
  const sections = [
    el('p', { className: 'summary' },
      describeRound({
        found: got.length, words: all.length, score: totalScore(got), total: totalScore(all), helped: helped.length, late: timed ? found.length - timed.count : 0,
      })),
    progressLine,
  ];
  const ready = training.ready();
  if (ready) {
    const train = el('button', { type: 'button', className: 'train' }, `Train ${plural(ready, 'missed word')}`);
    train.addEventListener('click', startTraining);
    sections.push(train);
  }
  if (missedCommon.length) sections.push(group('Everyday words you missed', missedCommon));
  if (helped.length) sections.push(group('Words you found with First letter', helped));
  if (alone.length) sections.push(group('Words you found', alone));
  if (missedRare.length) sections.push(group('Less common words you missed', missedRare));
  if (notWords.length) {
    sections.push(el('div', { className: 'group' },
      el('h2', {}, `Guesses not in the word list (${notWords.length})`),
      el('div', { className: 'row', style: 'grid-template-columns: 1fr' },
        el('ul', { className: 'chips' }, ...notWords.map((w) => el('li', { className: 'plain' }, w))))));
  }
  $('words').replaceChildren(...sections);
}

// ---- Screenshots ----

const LONGEST_SIDE = 2000; // larger pictures are shrunk first, to keep reading quick
let patterns;

async function readScreenshot(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = el('canvas', { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  patterns ??= Object.fromEntries(Object.entries(LETTERS).map(([letter, text]) => [letter, unpackPattern(text)]));
  return readBoard(context.getImageData(0, 0, canvas.width, canvas.height), patterns);
}

async function openScreenshot() {
  const file = $('shot').files[0];
  $('shot').value = ''; // so the same picture can be chosen again
  if (!file) return;
  say('Reading the screenshot…');
  await new Promise((done) => { setTimeout(done, 50); }); // let the message appear first
  let scan;
  try {
    scan = await readScreenshot(file);
  } catch (error) {
    console.error(error);
    say("That file couldn't be opened as a picture.", 'bad');
    return;
  }
  if (!scan) {
    say("No board found in that picture. It needs to show the whole grid, straight on.", 'bad');
    return;
  }
  ({ cols, unsure } = scan);
  board = scan.tiles;
  setPhase('scan');
  $('time').textContent = 'Screenshot';
  solveScan();
  scrollTo(0, 0);
}

function solveScan() {
  drawBoard();
  showPath([]);
  allWords = solve(board, dictionary, cols);
  say(unsure.length ? 'Check the outlined letters. Tap a letter to correct it.' : 'Select a word to see its path. Tap a letter to correct it.');
  const everyday = allWords.filter((w) => common.has(w));
  const others = allWords.filter((w) => !common.has(w));
  $('words').replaceChildren(
    el('p', { className: 'summary scan-summary' },
      `This board has ${plural(allWords.length, 'word')}, worth ${plural(totalScore(allWords), 'point')}.`),
    ...(everyday.length ? [group('Everyday words', everyday)] : []),
    ...(others.length ? [group('Less common words', others)] : []));
}

/** Back to the start, with `below` under it. */
function goHome(below = []) {
  board = Array(SIZE * SIZE).fill('');
  cols = SIZE;
  setPhase('ready');
  $('time').textContent = '3:00';
  say('');
  drawBoard();
  showPath([]);
  $('timer').classList.remove('over');
  $('words').replaceChildren(...below);
  drawTrainButton();
}

// ---- Training ----

const training = setUpTraining({
  dictionary: () => dictionary,
  common: () => common,
  say,
  sayClue,
  mark: markTiles,
  bubble: showBubble,
  flash: flashTiles,
  focus: () => { if (phase() === 'training') focusBoard(); },
  busy: () => drag !== null || entry !== '',
  show(nextBoard, title) {
    board = nextBoard;
    cols = SIZE;
    drag = null;
    setPhase('training');
    $('timer').classList.add('over');
    $('time').textContent = title;
    drawBoard();
    selectTiles([]);
    $('words').replaceChildren();
    focusBoard();
    keepScreenOn();
  },
  /** Shows which way a word runs, until the player starts to trace it. */
  answer(tiles) {
    showPath(tiles);
    showDirection();
    path = [];
  },
  /** The word was found: its path stays on the board. */
  over(tiles) {
    setPhase('trained');
    markTiles([]);
    showPath(tiles);
    showDirection();
  },
  home(below) {
    drag = null;
    wakeLock?.release();
    goHome(below);
    scrollTo(0, 0);
  },
});

function startTraining() {
  if (location.hash) location.hash = '';
  // Nothing from the last round should go on during training.
  clearInterval(watcher);
  watch = null;
  log = null;
  if (training.start()) scrollTo(0, 0);
  else say(training.whyNot());
}

function drawTrainButton() {
  const ready = training.ready();
  $('train').textContent = ready ? `Train (${ready})` : 'Train';
}

// ---- Typing ----
// Works with a physical keyboard, wherever the focus is.

const LONGEST_WORD = SIZE * SIZE + 1; // every tile, with Qu as two letters
const NO_PATH = "Those letters can't be traced.";

function typeWord(word) {
  entry = word;
  const tiles = findTyped(board, word);
  showPath(tiles);
  log?.entering(word, path, Date.now(), { how: 'type' });
  // Without this, a board with no tiles lit would look as if the letters were gone.
  const shown = $('message').textContent === NO_PATH;
  if (word && !tiles) { if (!shown) say(NO_PATH, 'bad'); } else if (shown) say('');
}

document.addEventListener('keydown', (event) => {
  const { key, repeat, target } = event;
  if (!takesWords() || drag || event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.body.classList.contains('show-progress')) return;
  const letter = /^[a-z]$/i.test(key);
  if (letter || key === 'Backspace') {
    event.preventDefault();
    if (letter && (repeat || entry.length >= LONGEST_WORD)) return;
    // Take the focus off a button, or Enter would press it instead of entering the word.
    if (target !== $('keys')) {
      target.blur();
      focusBoard();
    }
    $('tray').scrollIntoView({ block: 'nearest' });
    typeWord(letter ? entry + key.toLowerCase() : entry.slice(0, -1));
  } else if (key === 'Escape') {
    typeWord('');
  } else if (key === 'Enter') {
    if (!repeat && !target.closest('button')) submit();
  } else if (key === ' ' && target === $('keys')) {
    event.preventDefault(); // it would scroll the page
  }
});

// ---- Dragging and tapping ----

/** The tile under the pointer. While dragging, only its middle counts, so diagonals are easy. */
function tileAt(event, middleOnly) {
  const box = grid.getBoundingClientRect();
  const size = box.width / 4;
  const x = (event.clientX - box.left) / size;
  const y = (event.clientY - box.top) / size;
  if (x < 0 || y < 0 || x >= 4 || y >= 4) return null;
  if (middleOnly && Math.hypot((x % 1) - 0.5, (y % 1) - 0.5) > 0.4) return null;
  return Math.floor(y) * 4 + Math.floor(x);
}

grid.addEventListener('pointerdown', (event) => {
  if (!takesWords() || !event.isPrimary || event.button !== 0) return;
  event.preventDefault(); // keep focus where it is
  const tile = tileAt(event, false);
  if (tile === null) return;
  grid.setPointerCapture(event.pointerId);
  drag = { start: tile, before: path, moved: false, at: Date.now() };
  say('');
});

grid.addEventListener('pointermove', (event) => {
  if (!drag) return;
  // Fast drags skip positions between frames; use every recorded one.
  const events = event.getCoalescedEvents?.() ?? [];
  for (const e of events.length ? events : [event]) {
    const tile = tileAt(e, true);
    if (tile === null) continue;
    if (!drag.moved) {
      if (tile === drag.start || !areAdjacent(tile, drag.start)) continue;
      drag.moved = true;
      selectTiles([drag.start, tile], { how: 'drag', fresh: true, at: drag.at });
    } else if (tile === path.at(-2)) {
      selectTiles(path.slice(0, -1), { how: 'drag' }); // dragging back undoes
    } else if (!path.includes(tile) && areAdjacent(tile, path.at(-1))) {
      selectTiles([...path, tile], { how: 'drag' });
    }
  }
});

grid.addEventListener('pointerup', () => {
  if (!drag) return;
  const { start, before, moved, at } = drag;
  drag = null;
  if (moved) {
    if (path.length > 1) submit();
    else selectTiles([]);
  } else if (before.length && start === before.at(-1)) {
    if (before.length > 1) submit(); // tapping the last tile again enters the word
    else selectTiles([]);
  } else if (before.includes(start)) {
    selectTiles(before.slice(0, before.indexOf(start) + 1), { how: 'tap' });
  } else if (before.length && areAdjacent(start, before.at(-1))) {
    selectTiles([...before, start], { how: 'tap' });
  } else {
    selectTiles([start], { how: 'tap', fresh: true, at });
  }
});

grid.addEventListener('pointercancel', () => { drag = null; selectTiles([]); });

// ---- Buttons and loading ----

$('start').addEventListener('click', () => startRound(rollBoard()));
$('new').addEventListener('click', () => startRound(rollBoard()));
$('previous').addEventListener('click', () => stepReview(-1));
$('next').addEventListener('click', () => stepReview(1));
$('again').addEventListener('click', () => startRound(board, true));
$('scan').addEventListener('click', () => $('shot').click());
$('rescan').addEventListener('click', () => $('shot').click());
$('shot').addEventListener('change', openScreenshot);
$('done').addEventListener('click', () => goHome());
$('train').addEventListener('click', startTraining);
$('timer').addEventListener('click', togglePause);
$('hint').addEventListener('click', giveHint);
$('first').addEventListener('click', pressFirst);
$('end').addEventListener('click', endRound);
$('keep').addEventListener('click', keepPlaying);
$('see').addEventListener('click', endRound);

async function loadList(name) {
  const response = await fetch(`words/${name}.txt`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return parseWordList(await response.text());
}

// The offline copy is skipped during local development, where it would hide changes.
// Add ?offline to the address to try it there.
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
if (!isLocal || new URLSearchParams(location.search).has('offline')) {
  navigator.serviceWorker?.register('sw.js').catch(console.error);
}

setUpProgress({ train: startTraining, ready: training.ready });
drawBoard();
try {
  [dictionary, common] = await Promise.all([loadList('enable1'), loadList('common')]);
  $('start').textContent = 'Start a 3-minute round';
  $('start').disabled = false;
  setPhase('ready');
  drawTrainButton();
  addEventListener('hashchange', drawTrainButton); // a restored backup may have changed it
} catch (error) {
  console.error(error);
  $('start').textContent = "Couldn't load the word lists. Reload to try again.";
}
