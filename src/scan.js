// Reads the letters of a word-game board from a picture. No browser code, so it can be tested in Node.
//
// 1. Look for a grid of equal, square tiles that are darker or lighter than what is around them.
// 2. Cut the letter out of each tile and scale it to a standard size.
// 3. Compare it with the stored patterns in letters.js.

export const GLYPH = { width: 32, height: 20 };
const MAX_SIDE = 10; // rows or columns

/** Reads `{ width, height, data }`, with data as RGBA bytes. Returns null if there is no board. */
export function readBoard(image, patterns) {
  const { width, height } = image;
  const gray = toGray(image);
  let best = null;
  for (const [dark, limit] of [[true, 50], [true, 90], [true, 130], [false, 210], [false, 170], [false, 130]]) {
    const mask = new Uint8Array(gray.length);
    for (let i = 0; i < gray.length; i++) mask[i] = (dark ? gray[i] < limit : gray[i] > limit) ? 1 : 0;
    const squares = findShapes(mask, width, height).filter((s) => {
      const ratio = s.width / s.height;
      return s.width >= width * 0.04 && s.width <= width * 0.45 && ratio > 0.85 && ratio < 1.18 && s.area > s.width * s.height * 0.5;
    });
    for (const s of squares) s.letters = cutLetters(gray, width, s);
    const grid = findGrid(squares.filter((s) => s.letters.length));
    if (grid && (!best || grid.tiles.length > best.tiles.length)) best = grid;
  }
  if (!best) return null;

  const { rows, cols } = best;
  const tiles = Array(rows * cols).fill('');
  const unsure = [];
  for (const tile of best.tiles) {
    const at = tile.row * cols + tile.col;
    const matches = tile.letters.map((glyph) => matchLetter(glyph, patterns));
    const text = matches.map((m) => m.letter).join('');
    tiles[at] = text === 'q' ? 'qu' : text;
    if (matches.some((m) => !m.sure)) unsure.push(at);
  }
  return { rows, cols, tiles, unsure };
}

function toGray({ width, height, data }) {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  return gray;
}

/** The bounding box and area of every connected shape in the mask. Clears the mask as it goes. */
function findShapes(mask, width, height) {
  const shapes = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    let left = width, right = 0, top = height, bottom = 0, area = 0;
    mask[start] = 0;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop();
      const x = p % width;
      const y = (p - x) / width;
      area++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x > 0 && mask[p - 1]) { mask[p - 1] = 0; stack.push(p - 1); }
      if (x < width - 1 && mask[p + 1]) { mask[p + 1] = 0; stack.push(p + 1); }
      if (y > 0 && mask[p - width]) { mask[p - width] = 0; stack.push(p - width); }
      if (y < height - 1 && mask[p + width]) { mask[p + width] = 0; stack.push(p + width); }
    }
    shapes.push({ left, top, width: right - left + 1, height: bottom - top + 1, area });
  }
  return shapes;
}

/** The largest set of same-sized squares that sit on one evenly spaced grid, or null. */
function findGrid(squares) {
  let best = null;
  const center = (s) => [s.left + s.width / 2, s.top + s.height / 2];
  for (const seed of squares) {
    const [x0, y0] = center(seed);
    const alike = squares.filter((s) => Math.abs(s.width / seed.width - 1) < 0.08);
    // Spacing: the nearest square level with this one.
    const gaps = alike.map((s) => {
      const [x, y] = center(s);
      const [dx, dy] = [Math.abs(x - x0), Math.abs(y - y0)];
      return Math.min(dx, dy) < seed.width * 0.1 ? Math.max(dx, dy) : 0;
    }).filter((gap) => gap > seed.width * 0.9 && gap < seed.width * 1.6);
    if (!gaps.length) continue;
    const pitch = Math.min(...gaps);
    const tiles = [];
    for (const s of alike) {
      const [x, y] = center(s);
      const [col, row] = [(x - x0) / pitch, (y - y0) / pitch];
      if (Math.abs(col - Math.round(col)) > 0.15 || Math.abs(row - Math.round(row)) > 0.15) continue;
      tiles.push({ ...s, col: Math.round(col), row: Math.round(row) });
    }
    if (best && tiles.length <= best.tiles.length) continue;
    const firstCol = Math.min(...tiles.map((t) => t.col));
    const firstRow = Math.min(...tiles.map((t) => t.row));
    for (const t of tiles) { t.col -= firstCol; t.row -= firstRow; }
    const cols = Math.max(...tiles.map((t) => t.col)) + 1;
    const rows = Math.max(...tiles.map((t) => t.row)) + 1;
    if (tiles.length >= 4 && rows >= 2 && cols >= 2 && rows <= MAX_SIDE && cols <= MAX_SIDE) best = { tiles, rows, cols };
  }
  return best;
}

/** The letters in a tile from left to right, each at the standard size. Usually one; two for Qu. */
export function cutLetters(gray, imageWidth, tile) {
  const edge = Math.round(tile.width * 0.06);
  const [left, top] = [tile.left + edge, tile.top + edge];
  const [width, height] = [tile.width - 2 * edge, tile.height - 2 * edge];
  if (width < 12 || height < 12) return [];
  const face = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const from = (top + y) * imageWidth + left;
    face.set(gray.subarray(from, from + width), y * width);
  }
  const sorted = [...face].sort((a, b) => a - b);
  const paper = sorted[sorted.length >> 1];
  const [low, high] = [sorted[Math.floor(sorted.length * 0.01)], sorted[Math.floor(sorted.length * 0.99)]];
  const ink = high - paper > paper - low ? high : low;
  if (Math.abs(ink - paper) < 60) return [];
  const strength = Float32Array.from(face, (v) => Math.min(1, Math.max(0, (v - paper) / (ink - paper))));
  const shapes = findShapes(Uint8Array.from(strength, (v) => (v > 0.5 ? 1 : 0)), width, height).filter((s) =>
    s.height > height * 0.2 && s.left > 0 && s.top > 0 && s.left + s.width < width && s.top + s.height < height);
  const tallest = Math.max(0, ...shapes.map((s) => s.height));
  const letters = shapes.filter((s) => s.height > tallest * 0.6).sort((a, b) => a.left - b.left);
  return letters.length <= 3 ? letters.map((s) => standardize(strength, width, height, s)) : [];
}

/** Scales a letter to the standard height, keeping its proportions, centred. */
function standardize(strength, width, height, box) {
  const glyph = new Float32Array(GLYPH.width * GLYPH.height);
  const step = box.height / GLYPH.height;
  const middle = box.left + box.width / 2;
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : strength[y * width + x]);
  const smooth = (x, y) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - x0, y - y0];
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
  const N = 4; // samples each way per cell
  for (let row = 0; row < GLYPH.height; row++) {
    for (let col = 0; col < GLYPH.width; col++) {
      let sum = 0;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const x = middle + (col + (i + 0.5) / N - GLYPH.width / 2) * step - 0.5;
          if (x < box.left - 1 || x > box.left + box.width) continue; // not a neighbouring letter
          sum += smooth(x, box.top + (row + (j + 0.5) / N) * step - 0.5);
        }
      }
      glyph[row * GLYPH.width + col] = sum / (N * N);
    }
  }
  return glyph;
}

/** The closest pattern. `difference` runs from 0 (identical) to 1 (nothing in common). */
export function matchLetter(glyph, patterns) {
  const ranked = Object.entries(patterns).map(([letter, pattern]) => {
    let apart = 0;
    let total = 0;
    for (let i = 0; i < glyph.length; i++) {
      apart += Math.abs(glyph[i] - pattern[i]);
      total += glyph[i] + pattern[i];
    }
    return { letter, difference: apart / total };
  }).sort((a, b) => a.difference - b.difference);
  const [first, second] = ranked;
  return { ...first, sure: first.difference < 0.3 && second.difference - first.difference > 0.03, second };
}

// Patterns are stored as text, one digit (0 to 9) per cell.
export const packPattern = (glyph) => Array.from(glyph, (v) => Math.round(v * 9)).join('');
export const unpackPattern = (text) => Float32Array.from(text, (c) => c / 9);
