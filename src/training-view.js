// The training page: finding missed words again, one at a time. app.js lends it the board.
import { $, el, plural } from './dom.js';
import { checkWord, findPath, solve } from './game.js';
import { findPatterns } from './patterns.js';
import { loadHistory, loadTraining, saveTraining } from './progress-view.js';
import {
  LIMITS, applyRounds, describeState, finishWord, fitsClue, freeClue, judge, lastClue, pickWords, planSession, readClue,
} from './training.js';

const SLIP = 400; // milliseconds in which a second tap is taken for a slip

const inDays = (n) => (n === 1 ? 'tomorrow' : `in ${n} days`);

/**
 * `stage` is what app.js lends: the word lists, and functions to show a board, mark tiles, show an
 * answer, write messages and go back to the start.
 */
export function setUpTraining(stage) {
  let plan = [];
  let at = 0;
  let item = null; // the word being looked for
  let results = [];
  let ticker;
  let ticked = 0;
  let pressed = 0; // when the clue button was last pressed

  const read = () => {
    const history = loadHistory();
    return { history, state: applyRounds(loadTraining(), history) };
  };
  const options = (history) => ({ dictionary: stage.dictionary(), focus: findPatterns(history).focus?.id ?? null });

  /** How many words are ready now. */
  function ready() {
    if (!stage.dictionary()) return 0;
    const { history, state } = read();
    return pickWords(state, history, Date.now(), { dictionary: stage.dictionary() }).length;
  }

  /** Why there is nothing to train. */
  function whyNot() {
    const { state } = read();
    const { nextIn, nextCount } = describeState(state, Date.now());
    return nextIn === null ? 'Play a round first. Training uses the words you miss.'
      : `Nothing more today. ${plural(nextCount, 'word')} ${nextCount === 1 ? 'comes' : 'come'} back ${inDays(nextIn)}.`;
  }

  /** Starts a session, or returns false if there is nothing to train. */
  function start() {
    const { history, state } = read();
    plan = planSession(state, history, Date.now(), options(history));
    if (!plan.length) return false;
    results = [];
    at = 0;
    clearInterval(ticker);
    ticker = setInterval(tick, 500);
    show();
    return true;
  }

  function show() {
    const { word, board, made } = plan[at];
    const words = solve(board, stage.dictionary());
    const free = freeClue(word, words, stage.common());
    item = { word, board, made, free, clue: free, found: [], tries: 0, seconds: 0, waited: 0, over: false };
    ticked = Date.now();
    stage.show(board, `Word ${at + 1} of ${plan.length}`);
    stage.say('');
    drawClue();
    $('skip').hidden = false;
  }

  function drawClue() {
    const { text, tiles } = readClue(item.board, item.word, item.clue);
    const answer = item.clue >= lastClue(item.board, item.word);
    stage.sayClue(text);
    stage.mark(tiles, item.word.length);
    if (answer) stage.answer(tiles);
    const button = $('more');
    button.textContent = item.clue === lastClue(item.board, item.word) - 1 ? 'Show the word' : 'Clue';
    button.className = '';
    button.setAttribute('aria-disabled', String(answer));
  }

  function giveClue() {
    if (item.clue >= lastClue(item.board, item.word)) return;
    item.clue++;
    item.waited = 0;
    drawClue();
  }

  /** Time only counts while the player can see the board. A clue comes by itself after a while, but never the whole word. */
  function tick() {
    const now = Date.now();
    const passed = (now - ticked) / 1000;
    ticked = now;
    if (!item || item.over || document.hidden || document.body.classList.contains('show-progress')) return;
    item.seconds += passed;
    item.waited += passed;
    const wait = item.clue === item.free ? LIMITS.firstClue : LIMITS.nextClue;
    if (item.waited >= wait && !stage.busy() && item.clue < lastClue(item.board, item.word) - 1) giveClue();
  }

  function press({ timeStamp }) {
    const slip = timeStamp - pressed <= SLIP;
    pressed = timeStamp;
    if (slip || !item) return;
    if (item.over) next();
    else giveClue();
    stage.focus();
  }

  /** Saves how the word went. Returns the days until it comes back, or null if it is learned. */
  function finish(result) {
    const now = Date.now();
    item.over = true;
    const { word, seconds, clue, free, tries, made } = item;
    const state = finishWord(read().state, { word, result, seconds, clues: clue - free, tries, made }, now);
    const { due, began } = state.get(word);
    const back = due === null ? null : describeState(new Map([[word, state.get(word)]]), now).nextIn;
    results.push({ word, result, back, began, saved: saveTraining(state) });
    return back;
  }

  /** A word was entered. The board has already been cleared for the next one. */
  function entered(word, tiles) {
    const name = word.toUpperCase();
    tick();
    item.tries++;
    if (word === item.word) {
      const shown = item.clue >= lastClue(item.board, item.word);
      const result = shown ? 'shown' : judge(item.seconds, item.clue - item.free);
      const back = finish(result);
      stage.over(tiles.length ? tiles : findPath(item.board, word));
      stage.bubble(shown ? 'That’s it' : 'Found it!', 'good', []);
      const how = { quick: 'Found quickly', slow: 'Found without a clue', clue: 'Found with a clue', shown: 'Traced' }[result];
      stage.say(`${name}: ${how.toLowerCase()}.`, 'good');
      stage.sayClue(back === null ? 'Learned. It won’t come back unless you miss it again.' : `It comes back ${inDays(back)}.`);
      const button = $('more');
      button.textContent = at + 1 < plan.length ? 'Next word' : 'See how it went';
      button.className = 'primary';
      button.setAttribute('aria-disabled', 'false');
      $('skip').hidden = true;
      pressed = performance.now(); // so that holding Enter doesn't go on by itself
      button.focus({ preventScroll: true });
      return;
    }
    const result = checkWord(word, { board: item.board, dictionary: stage.dictionary(), found: item.found });
    if (result === 'ok') {
      item.found.push(word);
      item.waited = 0;
      const fits = fitsClue(item.board, item.word, item.clue, word, tiles);
      stage.say(fits ? `${name} fits too. Look for another.` : `${name} is a word. Keep looking.`, 'good');
      stage.bubble('Also a word', 'repeat', []);
    } else {
      stage.say({
        short: 'Words need at least 3 letters.',
        repeat: `You already have ${name}.`,
        'not-on-board': `${name} can't be traced.`,
        'not-a-word': `${name} isn't in the word list.`,
      }[result], 'bad');
    }
    stage.flash(tiles, result === 'ok' || result === 'repeat' ? 'repeat' : 'bad');
    if (item.clue >= lastClue(item.board, item.word)) drawClue(); // the answer stays until it is traced
  }

  function next() {
    at++;
    if (at < plan.length) show();
    else stop();
  }

  function skip() {
    if (!item || item.over) return;
    finish('skip');
    next();
    stage.focus();
  }

  function stop() {
    clearInterval(ticker);
    item = null;
    stage.sayClue('');
    stage.home(summary());
  }

  function summary() {
    if (!results.length) return [];
    const alone = results.filter((r) => ['quick', 'slow'].includes(r.result)).length;
    const list = (title, words) => (words.length ? [el('div', { className: 'group' }, el('h2', {}, title),
      el('div', { className: 'row', style: 'grid-template-columns: 1fr' },
        el('ul', { className: 'chips' }, ...words.map((r) => el('li', { className: 'plain' }, r.word)))))] : []);
    const { nextIn, nextCount } = describeState(read().state, Date.now());
    const more = ready();
    const lines = [`You found ${alone} of ${plural(results.length, 'word')} without a clue.`];
    if (more) lines.push(`${plural(more, 'more word')} ${more === 1 ? 'is' : 'are'} ready if you want to go on.`);
    else if (nextIn !== null) lines.push(`${plural(nextCount, 'word')} ${nextCount === 1 ? 'comes' : 'come'} back ${inDays(nextIn)}.`);
    if (results.some((r) => !r.saved)) lines.push("This couldn't be saved, because this browser isn't allowing storage.");
    return [
      el('h2', {}, 'Training'), el('p', { className: 'summary result' }, lines.join(' ')),
      ...list('Learned', results.filter((r) => r.back === null)),
      ...list('Back tomorrow', results.filter((r) => r.back === 1)),
      ...list('Back later', results.filter((r) => r.back > 1)),
    ];
  }

  document.addEventListener('visibilitychange', () => { ticked = Date.now(); });
  $('more').addEventListener('click', press);
  $('skip').addEventListener('click', skip);
  $('stop').addEventListener('click', stop);

  return { start, ready, whyNot, entered };
}
