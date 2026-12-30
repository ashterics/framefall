const COLOURS = [
  { x: 0.05, y: 0.05, colour: '#f6b83d' },
  { x: 0.5, y: 0, colour: '#f28a52' },
  { x: 0.95, y: 0.12, colour: '#dd4a4f' },
  { x: 0.3, y: 0.45, colour: '#f9d9b8' },
  { x: 0.75, y: 0.5, colour: '#7fc0cf' },
  { x: 0.15, y: 0.9, colour: '#1f8c91' },
  { x: 0.75, y: 0.95, colour: '#0f4a5b' },
];
const EMPTY = '#e8eeef';
const TILES = 200;
const LARGEST = 56;
const THINNING = 0.42;
const FALL = 1100;
const COVER = 900;
const SPACE = 10;

const noise = n => (((Math.sin(n * 12.9898) * 43758.5453) % 1) + 1) % 1;

function colourAt(x, y, pick) {
  const weights = COLOURS.map(place => ((x - place.x) ** 2 + (y - place.y) ** 2 + 0.01) ** -1.9);
  let left = pick * weights.reduce((sum, weight) => sum + weight);
  return (COLOURS[weights.findIndex(weight => (left -= weight) <= 0)] ?? COLOURS[0]).colour;
}

export function grid(width, height, count) {
  const cols = Math.max(1, Math.round(width / Math.sqrt((width * height) / count)));
  return { cols, rows: Math.max(1, Math.round((height * cols) / width)) };
}

export function tiles(cols, rows) {
  const field = Array.from({ length: cols * rows }, (_, i) => {
    const x = (i % cols) / Math.max(1, cols - 1);
    const y = Math.floor(i / cols) / Math.max(1, rows - 1);
    return { colour: colourAt(x, y, noise(i + 1)), rank: 0 };
  });
  const order = field.map((_, i) => i).sort((a, b) => noise(a + 0.5) - noise(b + 0.5));
  order.forEach((tile, rank) => (field[tile].rank = rank));
  return field;
}

export const filledCount = (count, share) => Math.floor(count * share);

export function density(side, x, y) {
  const distance = { left: x, right: 1 - x, bottom: 1 - y }[side] ?? 1;
  return Math.min(1, distance / THINNING);
}

const eased = t => 1 - (1 - t) ** 3;

export function paint(canvas, time = 1) {
  const { dataset, clientWidth, clientHeight } = canvas;
  const width = Math.round(clientWidth * devicePixelRatio);
  const height = Math.round(clientHeight * devicePixelRatio);
  if (!width || !height) return;
  const count = Number(dataset.tiles ?? Math.max(TILES, (clientWidth * clientHeight) / LARGEST ** 2));
  const { cols, rows } = grid(width, height, count);
  const filled = filledCount(cols * rows, Number(dataset.share));
  const side = getComputedStyle(canvas).getPropertyValue('--thin').trim();
  const own = canvas.getBoundingClientRect();
  const clear = Array.from(dataset.clear ? document.querySelectorAll(dataset.clear) : [], element => {
    const box = element.getBoundingClientRect();
    return [box.left - own.left - SPACE, box.right - own.left + SPACE, box.top - own.top - SPACE, box.bottom - own.top + SPACE].map(
      edge => Math.round(edge * devicePixelRatio),
    );
  });

  const painted = [width, height, filled, side, clear, time].join();
  if (dataset.painted === painted) return;
  dataset.painted = painted;
  Object.assign(canvas, { width, height });

  const context = canvas.getContext('2d');
  const [w, h] = [width / cols, height / rows];
  const full = Math.min(w, h);
  const tile = (x, y, size) => {
    context.beginPath();
    context.roundRect(x + (w - w * size) / 2, y + (h - h * size) / 2, w * size, h * size, full * 0.12 * size);
    context.fill();
  };
  tiles(cols, rows).forEach(({ colour, rank }, i) => {
    const [col, row] = [i % cols, Math.floor(i / cols)];
    const [x, y] = [col * w, row * h];
    if (clear.some(([left, right, top, bottom]) => x < right && x + w > left && y < bottom && y + h > top)) return;
    const kept = density(side, col / (cols - 1), row / (rows - 1));
    if (noise(i + 0.25) >= kept) return;
    const landed = eased(Math.min(1, Math.max(0, time * 2 - noise(i + 0.75))));
    if (!landed) return;
    const size = 0.94 * (0.5 + 0.5 * kept);
    const fallen = y - (1 - landed) * height * 0.25;
    context.globalAlpha = landed;
    context.fillStyle = rank < filled ? colour : EMPTY;
    tile(x, fallen, size);
    if (rank >= filled) return;
    const tone = noise(i + 0.6) - 0.5;
    context.globalAlpha = landed * Math.abs(tone) * (tone > 0 ? 0.28 : 0.14);
    context.fillStyle = tone > 0 ? '#fff' : '#12262d';
    tile(x, fallen, size);
  });
}

export function fall(canvas) {
  const start = performance.now();
  const step = now => {
    const time = Math.min(1, Math.max(0, now - start) / FALL);
    paint(canvas, time);
    if (time < 1) requestAnimationFrame(step);
  };
  step(start);
}

/* The outer blocks start first, and all are full-sized at time 1. */
export function grown(time, depth, chance) {
  return eased(Math.min(1, Math.max(0, (time - Math.max(0, depth) * 0.5 - chance * 0.2) / 0.3)));
}

function copyOf(canvas) {
  const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
  copy.getContext('2d').drawImage(canvas, 0, 0);
  return copy;
}

function withoutClearing(canvas) {
  const { clear = '' } = canvas.dataset;
  canvas.dataset.clear = '';
  paint(canvas);
  canvas.dataset.clear = clear;
  return copyOf(canvas);
}

function animate(canvas, box, timeAt, picture) {
  const field = withoutClearing(canvas);
  paint(canvas);
  const end = copyOf(canvas);
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  context.globalAlpha = 1;
  const { cols, rows } = grid(width, height, Number(canvas.dataset.tiles));
  const [w, h] = [width / cols, height / rows];
  const own = canvas.getBoundingClientRect();
  const [left, top, side, space] = [box.left - own.left, box.top - own.top, box.width, SPACE].map(edge => Math.round(edge * devicePixelRatio));
  const start = performance.now();
  const step = now => {
    if (!canvas.clientWidth || canvas.width !== width || canvas.height !== height) {
      /* Makes paint() start afresh. Otherwise half-grown blocks could stay in front of the codes. */
      delete canvas.dataset.painted;
      return;
    }
    const passed = Math.min(1, Math.max(0, now - start) / COVER);
    const time = timeAt(passed);
    context.clearRect(0, 0, width, height);
    if (passed === 1) return context.drawImage(end, 0, 0);
    if (picture) context.drawImage(picture, left, top, side, side);
    context.fillStyle = '#fff';
    for (let i = 0; i < cols * rows; i++) {
      const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
      const inside = Math.min(x + w - left, left + side - x, y + h - top, top + side - y);
      const size = inside < -space ? 1 : grown(time, inside / (side / 2), noise(i + 0.75));
      if (!size) continue;
      const [wide, high] = [w * size, h * size];
      const [across, down] = [x + (w - wide) / 2, y + (h - high) / 2];
      /* Half a pixel wider on every side, or thin lines of the picture stay visible between the blocks. */
      context.fillRect(across - 0.5, down - 0.5, wide + 1, high + 1);
      context.drawImage(field, x, y, w, h, across, down, wide, high);
    }
    requestAnimationFrame(step);
  };
  step(start);
}

export const cover = (canvas, box, picture) => animate(canvas, box, passed => passed, picture);
export const uncover = (canvas, box) => animate(canvas, box, passed => 1 - passed);
