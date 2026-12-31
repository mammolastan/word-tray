// The Progress page, the line shown after a round, and saving history in this browser.
import { $, el, plural, svg } from './dom.js';
import { describePattern, findPatterns } from './patterns.js';
import { WINDOW, averagePace, isCounted, mergeHistory, parseHistory, saveFitting, serialize, shareFound, summarize } from './progress.js';
import { applyRounds, describeState, mergeTraining, packTraining, readTraining } from './training.js';

const KEY = 'word-tray-history';
const TRAINING_KEY = 'word-tray-training'; // see training.js
const NUDGES_KEY = 'word-tray-nudges';
const CHART_ROUNDS = 60; // the most recent rounds the chart has room for
const percent = (share) => `${Math.round(share * 100)}%`;
const rate = (n) => String(Math.round(n * 10) / 10); // 9, 8.3
const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// ---- Storage ----

export function loadHistory() {
  try {
    const text = localStorage.getItem(KEY);
    return text ? parseHistory(text) : [];
  } catch (error) {
    console.error(error);
    return [];
  }
}

function saveHistory(history) {
  return saveFitting(history, (text) => localStorage.setItem(KEY, text));
}

export function loadTraining() {
  try {
    return readTraining(JSON.parse(localStorage.getItem(TRAINING_KEY)));
  } catch (error) {
    console.error(error);
    return new Map();
  }
}

/** Saves the training, making room by dropping detail from old rounds if it has to. */
export function saveTraining(state) {
  const text = JSON.stringify(packTraining(state));
  try {
    localStorage.setItem(TRAINING_KEY, text);
    return true;
  } catch {
    return saveFitting(loadHistory(), (rounds) => {
      localStorage.setItem(KEY, rounds);
      localStorage.setItem(TRAINING_KEY, text);
    });
  }
}

let nudges = true;
try {
  nudges = localStorage.getItem(NUDGES_KEY) !== 'off';
} catch (error) {
  console.error(error);
}

export const nudgesOn = () => nudges;

function setNudges(on) {
  nudges = on;
  try {
    localStorage.setItem(NUDGES_KEY, on ? 'on' : 'off');
  } catch (error) {
    console.error(error); // it still holds until the page is closed
  }
}

// ---- After a round ----

const REASON_TEXT = {
  replay: 'you had played this board before',
  ended: 'you ended it early',
  paused: 'you paused the timer',
  hint: 'you used First letter',
};

/** Saves a round from makeRound and returns the line that says how it went. */
export function recordRound(round) {
  const line = el('p', { className: 'result' });
  if (!round) return line;
  const earlier = loadHistory();
  if (!saveHistory(mergeHistory(earlier, [round]))) {
    line.textContent = "This round couldn't be saved to your progress, because this browser isn't allowing storage.";
    return line;
  }
  // Ask the browser not to clear the history when it runs short of space.
  navigator.storage?.persist?.().catch(() => {});

  if (!isCounted(round)) {
    const reasons = round.practice.map((r) => REASON_TEXT[r]);
    line.textContent = reasons.length
      ? `Practice round, not in your trend: ${new Intl.ListFormat('en').format(reasons)}.`
      : 'Not in your trend: this board had no everyday words.';
    return line;
  }

  const before = earlier.filter(isCounted).slice(-WINDOW);
  const strong = el('strong', {}, `${percent(shareFound([round]))} of everyday words found.`);
  const context = before.length
    ? ` ${before.length === 1 ? 'Your round' : `Your average over the ${before.length} rounds`} before this was ${percent(shareFound(before))}.`
    : ' This is your first counted round.';
  const remove = el('button', { type: 'button', className: 'quiet' }, "Don't count this round");
  remove.addEventListener('click', () => {
    saveHistory(loadHistory().filter((r) => r.at !== round.at));
    line.textContent = 'This round was removed from your progress.';
  });
  const pace = averagePace([round]);
  const usual = averagePace(before);
  const speed = ` ${rate(pace.perMinute)} words a minute: ${pace.byMinute.join(', then ')}.${usual ? ` Your average was ${rate(usual.perMinute)}.` : ''}`;
  line.append(strong, context, speed, ' ', remove);
  return line;
}

// ---- Progress page ----

function headline(s) {
  const now = percent(s.recent);
  const box = el('div', { className: 'headline' },
    el('p', { className: 'figure' }, now),
    el('p', {}, `of everyday words found, ${s.recentRounds === 1 ? 'in your first counted round' : `over your last ${s.recentRounds} counted rounds`}`));
  let change;
  if (s.previous === null) {
    change = `Play ${s.roundsToCompare} more counted ${s.roundsToCompare === 1 ? 'round' : 'rounds'} to see how you're changing.`;
  } else {
    const was = percent(s.previous);
    const way = was === now ? 'The same as' : s.recent > s.previous ? 'Up from' : 'Down from';
    change = `${way} ${was} in the ${s.previousRounds} rounds before that.`;
  }
  box.append(el('p', { className: 'change' }, change));
  return box;
}

/** One kind of word to work on, with any others that stand out behind a closed line. */
function focusSection(history) {
  const section = el('section', {}, el('h2', {}, 'What to work on'));
  const { rounds, needed, focus, others } = findPatterns(history);
  if (needed) {
    section.append(el('p', {}, `Play ${needed} ${rounds ? 'more ' : ''}counted ${needed === 1 ? 'round' : 'rounds'} to start finding patterns in the words you miss.`));
    return section;
  }
  if (!focus) {
    section.append(
      el('p', {}, 'Nothing stands out right now. No kind of word is clearly harder for you than your other words of the same length.'),
      el('p', { className: 'soft detail' }, 'This is checked again after every counted round. Some patterns take 40 rounds or more to show.'));
    return section;
  }
  const text = describePattern(focus);
  section.append(
    el('p', { className: 'focus' }, text.title),
    el('p', {}, text.finding),
    el('p', { className: 'detail' }, `Recent examples: ${text.examples}.`),
    el('p', { className: 'detail' }, el('strong', {}, 'Habit to try: '), text.habit));
  if (text.change) section.append(el('p', { className: 'soft detail' }, text.change));
  if (others.length) {
    section.append(el('details', {}, el('summary', {}, 'Show other patterns'), ...others.map((other) => {
      const { title, finding, examples } = describePattern(other);
      return el('p', { className: 'detail' }, el('strong', {}, `${title}. `), `${finding} Recent examples: ${examples}.`);
    })));
  }
  return section;
}

let game; // what app.js lends: train() starts training, and ready() counts the words for it

function trainingSection(history) {
  const { active, learned } = describeState(applyRounds(loadTraining(), history), Date.now());
  const ready = game.ready();
  const section = el('section', {}, el('h2', {}, 'Training'),
    el('p', { className: 'soft' }, 'Find words you missed again, one at a time. Each comes back after a few days, then weeks, until you find it quickly every time.'));
  if (active || learned) section.append(el('p', {}, `${plural(active, 'word')} in training, ${learned} learned.`));
  if (ready) {
    const button = el('button', { type: 'button' }, `Train ${plural(ready, 'word')}`);
    button.addEventListener('click', game.train);
    section.append(el('div', { className: 'actions detail' }, button));
  } else if (!active) section.append(el('p', {}, 'Play a round first. The words you miss will be ready to train.'));
  else section.append(el('p', {}, 'Nothing more to train today.'));
  return section;
}

function nudgeSection() {
  const box = el('input', { type: 'checkbox', checked: nudges });
  box.addEventListener('change', () => setNudges(box.checked));
  return el('section', {},
    el('h2', {}, 'Nudges'),
    el('label', { className: 'setting' }, box, "Nudge me when I'm stuck"),
    el('p', { className: 'soft detail' }, 'A short tip appears under the board when you go a while without a new word. It never names the word, and the round still counts.'));
}

function paceSection(s) {
  const section = el('section', {}, el('h2', {}, 'Pace'));
  if (!s.pace) {
    section.append(el('p', { className: 'soft' }, 'Your words per minute will show here after your next counted round.'));
    return section;
  }
  const { pace, previousPace: was } = s;
  const change = was ? ` It was ${rate(was.perMinute)} in the ${was.rounds} rounds before that.` : '';
  const fastest = Math.max(1, ...pace.byMinute);
  section.append(
    el('p', {}, el('strong', { className: 'speed' }, rate(pace.perMinute)), ' words a minute, ',
      pace.rounds === 1 ? 'in 1 round.' : `over your last ${pace.rounds} rounds.`, change),
    ...pace.byMinute.map((n, m) => barRow(`Minute ${m + 1}`, n / fastest, rate(n), was && rate(was.byMinute[m]))),
    el('p', { className: 'soft after' }, 'Boards with more words make a fast pace easier.'));
  return section;
}

/** A labelled bar with its value, and the earlier value if there is one. */
function barRow(label, fraction, value, was) {
  const fill = el('span', { className: 'fill' });
  fill.style.width = `${fraction * 100}%`;
  return el('div', { className: 'length' },
    el('span', {}, label),
    el('span', { className: 'track' }, fill),
    el('span', { className: 'value' }, el('strong', {}, value), was === null ? '' : ` was ${was}`));
}

function trendChart(all, width) {
  const trend = all.slice(-CHART_ROUNDS);
  const height = 220;
  const box = { left: 40, right: width - 12, top: 12, bottom: height - 26 };
  const highest = Math.max(...trend.map((t) => Math.max(t.share, t.average)));
  const max = [0.2, 0.4, 0.6, 0.8, 1].find((m) => highest <= m);
  const x = (i) => box.left + 8 + ((box.right - box.left - 16) * i) / (trend.length - 1);
  const y = (share) => box.bottom - ((box.bottom - box.top) * share) / max;
  const text = (value, attributes) => svg('text', attributes, value);
  const chart = svg('svg', {
    width, height, role: 'img', tabindex: 0,
    'aria-label': `Share of everyday words found per round. The running average went from ${percent(trend[0].average)} to ${percent(trend.at(-1).average)}. The table below has every value.`,
  });
  for (const share of [0, max / 2, max]) {
    chart.append(
      svg('line', { class: 'gridline', x1: box.left, x2: box.right, y1: y(share), y2: y(share) }),
      text(percent(share), { x: box.left - 8, y: y(share) + 4, 'text-anchor': 'end' }));
  }
  const first = all.length - trend.length + 1;
  chart.append(
    text(`Round ${first}`, { x: box.left, y: height - 6 }),
    text(`Round ${all.length}`, { x: box.right, y: height - 6, 'text-anchor': 'end' }),
    ...trend.map((t, i) => svg('circle', { class: 'dot', cx: x(i), cy: y(t.share), r: 4 })),
    svg('polyline', { class: 'average', points: trend.map((t, i) => `${x(i)},${y(t.average)}`).join(' ') }));

  // Pointing at the chart, or using the arrow keys, reads out the nearest round.
  const hair = svg('line', { class: 'hair', y1: box.top, y2: box.bottom });
  const mark = svg('circle', { class: 'mark', r: 5 });
  const tip = el('div', { className: 'tip' });
  tip.setAttribute('role', 'status');
  const frame = el('div', { className: 'chart' }, chart, tip);
  let at = trend.length - 1;
  const hide = () => { hair.remove(); mark.remove(); tip.hidden = true; };
  const show = (i) => {
    at = Math.min(trend.length - 1, Math.max(0, i));
    const t = trend[at];
    hair.setAttribute('x1', x(at));
    hair.setAttribute('x2', x(at));
    mark.setAttribute('cx', x(at));
    mark.setAttribute('cy', y(t.share));
    chart.append(hair, mark);
    tip.replaceChildren(
      el('strong', {}, percent(t.share)), ` (${t.got} of ${t.total})`, el('br'),
      `Average ${percent(t.average)}`, el('br'), `Round ${first + at}, ${day(t.at)}`);
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(width - half, Math.max(half, x(at)))}px`;
  };
  hide();
  const nearest = (event) => {
    const across = event.clientX - chart.getBoundingClientRect().left - x(0);
    show(Math.round((across / (x(1) - x(0)))));
  };
  chart.addEventListener('pointermove', nearest);
  chart.addEventListener('pointerdown', nearest);
  chart.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') hide(); });
  chart.addEventListener('focus', () => { if (chart.matches(':focus-visible')) show(at); });
  chart.addEventListener('blur', hide);
  chart.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    show(at + step);
  });
  return frame;
}

function trendSection(s, width) {
  const table = el('table', {},
    el('thead', {}, el('tr', {}, ...['Round', 'Date', 'Found', 'Average', 'A minute'].map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, ...s.trend.map((t, i) => el('tr', {},
      el('td', {}, String(i + 1)), el('td', {}, day(t.at)),
      el('td', {}, `${percent(t.share)} (${t.got} of ${t.total})`), el('td', {}, percent(t.average)),
      el('td', {}, t.perMinute === null ? '–' : rate(t.perMinute)))).reverse()));
  return el('section', {},
    el('h2', {}, 'Round by round'),
    el('p', { className: 'key' },
      el('span', { className: 'key-dot' }), 'Each round ', el('span', { className: 'key-line' }), `Average of the last ${WINDOW}`),
    trendChart(s.trend, width),
    el('details', {}, el('summary', {}, 'Show as a table'), table));
}

function lengthSection(s) {
  return el('section', {},
    el('h2', {}, 'By word length'),
    ...s.byLength.filter((l) => l.recent !== null).map((l) =>
      barRow(`${l.group} letters`, l.recent, percent(l.recent), l.previous === null ? null : percent(l.previous))));
}

function missedSection(s) {
  const section = el('section', {}, el('h2', {}, 'Words you keep missing'));
  if (!s.missedWords.length) {
    section.append(el('p', { className: 'soft' }, "Everyday words you've missed on two or more boards will be listed here."));
    return section;
  }
  section.append(
    el('p', { className: 'soft' }, 'How often you found each word when it was on the board. Words found with First letter count as missed.'),
    el('ul', { className: 'missed' }, ...s.missedWords.map((w) =>
      el('li', {}, el('strong', {}, w.word), ` ${w.got} of ${w.got + w.missed}`))));
  return section;
}

function backupSection(history) {
  const status = el('p', { className: 'soft' });
  status.setAttribute('role', 'status');
  const save = el('button', { type: 'button', disabled: !history.length }, 'Save a backup');
  save.addEventListener('click', () => saveBackup(status));
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', () => restoreBackup(file.files[0]));
  const restore = el('button', { type: 'button' }, 'Restore a backup');
  restore.addEventListener('click', () => file.click());
  return el('section', {},
    el('h2', {}, 'Your data'),
    el('p', { className: 'soft' }, 'Your history is kept only in this browser on this device. Clearing browser data erases it. '
      + 'Restoring a backup adds its rounds and training to what is here, so you can also use it to move to another device.'),
    el('div', { className: 'actions' }, save, restore, file), status);
}

async function saveBackup(status) {
  const date = new Date();
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const file = new File([serialize(loadHistory(), { training: packTraining(loadTraining()) })], `word-tray-progress-${stamp}.json`, { type: 'application/json' });
  // Apps on a phone's home screen often can't download, so use the share sheet there if it takes the file.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  status.textContent = `Saved ${file.name}.`;
}

async function restoreBackup(file) {
  if (!file) return;
  let message;
  try {
    const now = loadHistory();
    const text = await file.text();
    const merged = mergeHistory(parseHistory(text), now);
    const added = merged.length - now.length;
    const saved = saveHistory(merged) && saveTraining(mergeTraining(readTraining(JSON.parse(text).training), loadTraining()));
    if (!saved) message = "The backup couldn't be saved, because this browser isn't allowing storage.";
    else message = added ? `Added ${plural(added, 'round')}.` : 'Every round in that backup was already here.';
  } catch {
    message = "That file isn't a Word Tray backup. Nothing was changed.";
  }
  drawProgress();
  $('progress').querySelector('[role="status"].soft').textContent = message;
}

export function drawProgress() {
  const history = loadHistory();
  const s = summarize(history);
  const body = [];
  if (s.recent === null) {
    body.push(el('p', { className: 'intro' },
      'Play a full 3-minute round to start your record. Rounds count when you play a new board to the end without First letter or pausing.'), focusSection(history), trainingSection(history), nudgeSection());
  } else {
    body.push(headline(s), focusSection(history), trainingSection(history), nudgeSection(), paceSection(s));
    if (s.trend.length > 1) body.push(trendSection(s, $('progress').clientWidth));
    body.push(lengthSection(s));
  }
  if (history.length) body.push(missedSection(s));
  body.push(backupSection(history));
  if (history.length) {
    body.push(el('p', { className: 'soft' },
      `${plural(s.counted, 'counted round')} and ${plural(s.practice, 'practice round')} so far. Rounds with First letter, pausing, an early end or a replayed board are practice.`));
  }
  $('progress').replaceChildren(
    el('header', {}, el('h1', {}, 'Your progress'), el('a', { className: 'button', href: '#' }, 'Back to the game')),
    ...body);
}

// The page has its own address, so the phone's back button leaves it.
function route() {
  const open = location.hash === '#progress';
  document.body.classList.toggle('show-progress', open);
  if (open) drawProgress();
  scrollTo(0, 0);
}

export function setUpProgress(lent) {
  game = lent;
  addEventListener('hashchange', route);
  let width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth === width || !document.body.classList.contains('show-progress')) return;
    width = innerWidth;
    drawProgress();
  });
  route();
}
