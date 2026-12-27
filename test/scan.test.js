import test from 'node:test';
import assert from 'node:assert/strict';
import { GLYPH, matchLetter, readBoard, unpackPattern } from '../src/scan.js';
import { LETTERS } from '../src/letters.js';

const patterns = Object.fromEntries(Object.entries(LETTERS).map(([letter, text]) => [letter, unpackPattern(text)]));

/** Draws a phone-shaped picture with a board on it. '' is a gap and '-' a faded, unused tile. */
function draw(rows, { size = 90, gap = 8, letter = 42, tile = 20, ink = 255, page = 170, faded = 110, top = 300, left = 30 } = {}) {
  const [width, height] = [660, 1200];
  const gray = new Float32Array(width * height).fill(page);
  const box = (x, y, w, h, v) => { for (let j = y; j < y + h; j++) gray.fill(v, j * width + x, j * width + x + w); };
  box(200, 60, 80, 60, tile); // a button, which is not part of the board
  box(300, 60, 140, 60, tile);
  rows.forEach((row, r) => row.forEach((text, c) => {
    if (!text) return;
    const [x, y] = [left + c * (size + gap), top + r * (size + gap)];
    box(x, y, size, size, text === '-' ? faded : tile);
    if (text === '-') return;
    const scale = (text.length > 1 ? letter * 0.7 : letter) / GLYPH.height;
    const spread = text.length > 1 ? size * 0.4 : 0;
    [...text].forEach((ch, n) => {
      const middle = x + size / 2 + (n - (text.length - 1) / 2) * spread;
      const start = Math.round(y + (size - GLYPH.height * scale) / 2);
      for (let j = 0; j < GLYPH.height * scale; j++) {
        for (let i = 0; i < GLYPH.width * scale; i++) {
          const v = patterns[ch][Math.floor(j / scale) * GLYPH.width + Math.floor(i / scale)];
          const at = (start + j) * width + Math.round(middle - (GLYPH.width * scale) / 2 + i);
          if (v > 0) gray[at] = tile + (ink - tile) * v;
        }
      }
    });
  }));
  const data = new Uint8ClampedArray(width * height * 4);
  gray.forEach((v, i) => data.fill(v, i * 4, i * 4 + 3));
  return { width, height, data };
}

const board = [['e', 'qu', 'v', 't'], ['j', 't', 'a', 'd'], ['e', 's', 't', 'd'], ['i', 'n', 'o', 'i']];

test('every letter matches its own pattern clearly', () => {
  for (const [letter, glyph] of Object.entries(patterns)) {
    const match = matchLetter(glyph, patterns);
    assert.equal(match.letter, letter);
    assert.ok(match.sure, `${letter} is too close to ${match.second.letter}`);
  }
});

test('reads light letters on dark tiles, including Qu', () => {
  assert.deepEqual(readBoard(draw(board), patterns), { rows: 4, cols: 4, tiles: board.flat(), unsure: [] });
});

test('reads dark letters on light tiles', () => {
  const read = readBoard(draw(board, { tile: 250, ink: 20, page: 90 }), patterns);
  assert.deepEqual(read.tiles, board.flat());
});

test('reads every letter of the alphabet from a picture', () => {
  const letters = [...'abcdefghijklmnoprstuvwxy'];
  const rows = [0, 1, 2, 3].map((r) => letters.slice(r * 6, r * 6 + 6));
  assert.deepEqual(readBoard(draw(rows), patterns).tiles, letters);
});

test('leaves out unused tiles around the board', () => {
  const read = readBoard(draw([['-', 'c', 'a', 't'], ['-', 'o', 'r', 'e'], ['-', '-', '-', '-']]), patterns);
  assert.deepEqual([read.rows, read.cols, read.tiles.join('')], [2, 3, 'catore']);
});

test('keeps a gap inside the board', () => {
  const read = readBoard(draw([['c', 'a', 't'], ['o', '', 'e'], ['s', 'i', 'n']]), patterns);
  assert.deepEqual(read.tiles, ['c', 'a', 't', 'o', '', 'e', 's', 'i', 'n']);
});

test('a picture without a board gives null', () => {
  assert.equal(readBoard(draw([]), patterns), null);
});
