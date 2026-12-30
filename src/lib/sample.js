const BORDER = 4;
const SAME = 0.5;
const EDGE = 0.1;
const WRONG_TIMING = 0.2;
const LEARN_FROM_EVERY = 7;
const MOST_TRIES = 12;

/* Gauss-Jordan. Each row holds the coefficients, then one or more right-hand sides. */
function solve(rows) {
  const size = rows.length;
  for (let i = 0; i < size; i++) {
    let best = i;
    for (let j = i + 1; j < size; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[best][i])) best = j;
    [rows[i], rows[best]] = [rows[best], rows[i]];
    const pivot = rows[i][i];
    if (Math.abs(pivot) < 1e-12) return null;
    for (let k = i; k < rows[i].length; k++) rows[i][k] /= pivot;
    for (let j = 0; j < size; j++) {
      const factor = rows[j][i];
      if (j === i || !factor) continue;
      for (let k = i; k < rows[j].length; k++) rows[j][k] -= factor * rows[i][k];
    }
  }
  return rows.map(row => row.slice(size));
}

/* Samples lie one after the other: the terms, then the values to match. */
function leastSquares(samples, length, terms, every = 1) {
  const rows = Array.from({ length: terms }, () => new Float64Array(length));
  for (let at = 0; at < samples.length; at += length * every) {
    for (let i = 0; i < terms; i++) {
      const row = rows[i];
      const factor = samples[at + i];
      for (let j = 0; j < length; j++) row[j] += factor * samples[at + j];
    }
  }
  for (let i = 0; i < terms; i++) rows[i][i] += 1e-6;
  return solve(rows);
}

function perspective(pairs) {
  const rows = pairs.flatMap(({ u, v, x, y }) => [
    [u, v, 1, 0, 0, 0, -u * x, -v * x, x],
    [0, 0, 0, u, v, 1, -u * y, -v * y, y],
  ]);
  const solved = solve(rows);
  if (!solved) return null;
  const [a, b, c, d, e, f, g, h] = solved.flat();
  return (u, v) => {
    const depth = g * u + h * v + 1;
    return [(a * u + b * v + c) / depth, (d * u + e * v + f) / depth];
  };
}

/* A straight fit needs 3 terms. All 6 also follow perspective and the bend of the lens. */
const STRAIGHT = 3;
const BENT = 6;

function fitted(points, size, terms) {
  const samples = points.flatMap(({ u, v, x, y }) => {
    const [a, b] = [u / size, v / size];
    return [...[1, a, b, a * a, a * b, b * b].slice(0, terms), x, y];
  });
  const solved = leastSquares(samples, terms + 2, terms);
  if (!solved) return null;
  const [across, down] = [0, 1].map(axis => Array.from({ length: BENT }, (_, i) => solved[i]?.[axis] ?? 0));
  const follow = ([one, a, b, aa, ab, bb], u, v) => one + a * u + b * v + aa * u * u + ab * u * v + bb * v * v;
  return (u, v) => [follow(across, u / size, v / size), follow(down, u / size, v / size)];
}

export function marksOf(version) {
  const size = 17 + 4 * version;
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : 2 * Math.ceil((4 * version + 4) / (2 * count - 2));
  const lines = [6, ...Array.from({ length: count - 1 }, (_, i) => size - 7 - step * (count - 2 - i))];
  const corners = [[3, 3], [size - 4, 3], [3, size - 4]].map(([column, row]) => ({ column, row, reach: 3 }));
  const small = lines
    .flatMap(row => lines.map(column => ({ column, row, reach: 2 })))
    .filter(({ column, row }) => !((row === 6 && (column === 6 || column === size - 7)) || (column === 6 && row === size - 7)));
  return { size, corners, small };
}

const endsOf = size => [[0, 0], [size, 0], [size, size], [0, size]];
const isDark = (reach, distance) => (reach === 3 ? distance !== 2 : distance !== 1);

function brightness({ data, width, height }) {
  const grey = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (77 * data[j] + 150 * data[j + 1] + 29 * data[j + 2]) >> 8;
  return { grey, width, height };
}

function look({ grey, width, height }, x, y) {
  x -= 0.5;
  y -= 0.5;
  const left = x < 0 ? 0 : x > width - 2 ? width - 2 : Math.floor(x);
  const top = y < 0 ? 0 : y > height - 2 ? height - 2 : Math.floor(y);
  const right = Math.min(1, Math.max(0, x - left));
  const down = Math.min(1, Math.max(0, y - top));
  const i = top * width + left;
  return (grey[i] * (1 - right) + grey[i + 1] * right) * (1 - down) + (grey[i + width] * (1 - right) + grey[i + width + 1] * right) * down;
}

/* Moves one square mark around its expected place until light and dark differ the most. */
function findMark(view, place, { column, row, reach }, distance, step, from = { dx: 0, dy: 0 }) {
  const squares = [];
  let light = 0;
  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const dark = isDark(reach, Math.max(Math.abs(i), Math.abs(j)));
      light += !dark;
      const [x, y] = place(column + 0.5 + i, row + 0.5 + j);
      squares.push({ x, y, dark });
    }
  }
  const score = (dx, dy) => {
    let sum = 0;
    for (const { x, y, dark } of squares) {
      const value = look(view, x + dx, y + dy);
      sum += dark ? -value / (squares.length - light) : value / light;
    }
    return sum;
  };
  let best = { score: -Infinity, dx: 0, dy: 0 };
  for (let dx = from.dx - distance; dx <= from.dx + distance; dx += step) {
    for (let dy = from.dy - distance; dy <= from.dy + distance; dy += step) {
      const value = score(dx, dy);
      if (value > best.score) best = { score: value, dx, dy };
    }
  }
  const between = (before, after) => {
    const bend = before + after - 2 * best.score;
    return bend < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * bend))) * step : 0;
  };
  const dx = best.dx + between(score(best.dx - step, best.dy), score(best.dx + step, best.dy));
  const dy = best.dy + between(score(best.dx, best.dy - step), score(best.dx, best.dy + step));
  const [x, y] = place(column + 0.5, row + 0.5);
  return { u: column + 0.5, v: row + 0.5, x: x + dx, y: y + dy, dx, dy, score: best.score };
}

function placeBetween(corners, size) {
  const ends = endsOf(size);
  return perspective(corners.map(({ x, y }, i) => ({ u: ends[i][0], v: ends[i][1], x, y })));
}

/* Starts at the three large marks and follows the small ones outward, because a tilted code drifts away from any first guess. */
function followMarks(view, large, small, size) {
  const place = fitted(large, size, STRAIGHT);
  if (!place) return [];
  const apart = (a, b) => Math.hypot(a.u - b.u, a.v - b.v);
  const found = large.map(mark => ({ ...mark, dx: 0, dy: 0 }));
  const enough = Math.min(...large.map(({ score }) => score)) / 3;
  const nearest = (mark, others) => others.reduce((best, other) => (apart(mark, other) < apart(mark, best) ? other : best));
  const outward = small
    .map(mark => ({ ...mark, u: mark.column + 0.5, v: mark.row + 0.5 }))
    .sort((a, b) => apart(a, nearest(a, large)) - apart(b, nearest(b, large)));
  for (const mark of outward) {
    const next = findMark(view, place, mark, 3, 1, nearest(mark, found));
    if (next.score > enough) found.push(next);
  }
  return found;
}

function fitClosely(marks, size) {
  const first = fitted(marks, size, BENT);
  if (!first) return null;
  const close = marks.filter(({ u, v, x, y }) => {
    const [px, py] = first(u, v);
    return Math.hypot(px - x, py - y) < 1.5;
  });
  return close.length < 8 ? null : fitted(close, size, BENT);
}

function locate(view, corners, version, distance) {
  const { size, corners: large, small } = marksOf(version);
  const rough = placeBetween(corners, size);
  if (!rough) return null;
  const marks = followMarks(view, large.map(mark => findMark(view, rough, mark, distance, 1)), small, size);
  if (marks.length < (large.length + small.length) / 2) return null;
  const close = fitClosely(marks, size);
  const place = close && fitClosely([...large, ...small].map(mark => findMark(view, close, mark, 1, 0.5)), size);
  if (!place) return null;
  const corner = ([u, v]) => {
    const [x, y] = place(u, v);
    return { x, y };
  };
  return { place, corners: endsOf(size).map(corner) };
}

/* How far two squares are apart, sorted into the six distances of a 5 x 5 neighbourhood. */
const RINGS = [[[0, 0]], [], [], [], [], []];
for (let i = -2; i <= 2; i++) {
  for (let j = -2; j <= 2; j++) {
    const [near, far] = [Math.abs(i), Math.abs(j)].sort();
    if (far) RINGS[far === 1 ? 1 + near : 3 + near].push([i, j]);
  }
}

/* The mean of the 9 x 9 squares around each one. The outermost squares have none. */
function localMeans(values, across) {
  const sums = new Float64Array((across + 1) ** 2);
  const wide = across + 1;
  for (let row = 0; row < across; row++) {
    let line = 0;
    for (let column = 0; column < across; column++) {
      line += values[row * across + column];
      sums[(row + 1) * wide + column + 1] = sums[row * wide + column + 1] + line;
    }
  }
  const means = new Float32Array(across * across);
  for (let row = BORDER; row < across - BORDER; row++) {
    for (let column = BORDER; column < across - BORDER; column++) {
      const [top, bottom, left, right] = [row - BORDER, row + BORDER + 1, column - BORDER, column + BORDER + 1];
      means[row * across + column] =
        (sums[bottom * wide + right] - sums[top * wide + right] - sums[bottom * wide + left] + sums[top * wide + left]) /
        (2 * BORDER + 1) ** 2;
    }
  }
  return means;
}

/* Blur mixes each square with its neighbours. The weights that undo it are learned from a first guess at this very code. */
function readSquares(view, place, size) {
  const across = size + 2 * BORDER;
  const values = new Float32Array(across * across);
  for (let row = 0; row < across; row++) {
    for (let column = 0; column < across; column++) {
      const [x, y] = place(column - BORDER + 0.5, row - BORDER + 0.5);
      values[row * across + column] = look(view, x, y);
    }
  }
  const means = localMeans(values, across);
  const terms = RINGS.length + 1;
  const count = size * size;
  const length = terms + 1;
  const features = new Float32Array(count * length);
  const light = new Uint8Array(count);
  const rings = RINGS.map(ring => Int32Array.from(ring, ([i, j]) => j * across + i));
  for (let i = 0, k = 0; i < count; i++) {
    const at = (Math.floor(i / size) + BORDER) * across + (i % size) + BORDER;
    for (let ring = 0; ring < rings.length; ring++) {
      const offsets = rings[ring];
      let sum = 0;
      for (let n = 0; n < offsets.length; n++) sum += values[at + offsets[n]];
      features[k++] = (sum / offsets.length - means[at]) / 255;
    }
    features[k++] = 1;
    features[k++] = features[i * length] > 0 ? 1 : -1;
  }
  for (let pass = 0; pass < 2; pass++) {
    const weights = leastSquares(features, length, terms, LEARN_FROM_EVERY)?.map(([weight]) => weight);
    if (!weights) return null;
    for (let i = 0, k = 0; i < count; i++) {
      let sum = 0;
      for (let term = 0; term < terms; term++) sum += features[k++] * weights[term];
      features[k++] = sum > 0 ? 1 : -1;
      light[i] = sum > 0 ? 1 : 0;
    }
  }
  return light;
}

/* The dotted lines between the large marks are the same in every code, so they tell a real code from noise. */
function timingErrors(light, size) {
  let wrong = 0;
  for (let i = 8; i < size - 8; i++) wrong += (light[6 * size + i] !== i % 2) + (light[i * size + 6] !== i % 2);
  return wrong / (2 * (size - 16));
}

function drawClean(light, version) {
  const { size, corners, small } = marksOf(version);
  const set = (column, row, dark) => {
    if (column >= 0 && row >= 0 && column < size && row < size) light[row * size + column] = dark ? 0 : 1;
  };
  for (let i = 8; i < size - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (const { column, row, reach } of [...small, ...corners]) {
    const edge = reach === 3 ? 4 : 2;
    for (let i = -edge; i <= edge; i++) {
      for (let j = -edge; j <= edge; j++) {
        const distance = Math.max(Math.abs(i), Math.abs(j));
        set(column + i, row + j, distance <= reach && isDark(reach, distance));
      }
    }
  }
  const across = size + 2 * BORDER;
  const data = new Uint8ClampedArray(across * across * 4).fill(255);
  const words = new Uint32Array(data.buffer);
  for (let i = 0; i < size * size; i++) {
    if (!light[i]) words[(Math.floor(i / size) + BORDER) * across + (i % size) + BORDER] = 0xff000000;
  }
  return { data, width: across, height: across, colorSpace: 'srgb' };
}

const middle = corners => ['x', 'y'].map(axis => corners.reduce((sum, corner) => sum + corner[axis], 0) / 4);
const widthOf = corners => Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);

function neighbours(corners, version) {
  const size = 17 + 4 * version;
  const place = placeBetween(corners, size);
  if (!place) return [];
  const apart = size + 2 * BORDER;
  return [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([across, down]) =>
    endsOf(size).map(([u, v]) => {
      const [x, y] = place(u + across * apart, v + down * apart);
      return { x, y };
    }),
  );
}

function mostSeen(seen) {
  const count = version => seen.filter(other => other.version === version).length;
  return seen.map(({ version }) => version).sort((a, b) => count(b) - count(a))[0];
}

/* Looks again at codes that were seen but not read, and at the places beside them. */
export async function readMissing(picture, seen, codes, read) {
  if (!seen.length) return [];
  const version = seen.find(({ ok }) => ok)?.version ?? mostSeen(seen);
  const same = seen.filter(other => other.version === version);
  const width = same.map(({ corners }) => widthOf(corners)).sort((a, b) => a - b)[same.length >> 1];
  const done = same.filter(({ ok }) => ok).map(({ corners }) => corners);
  const todo = same.filter(({ ok }) => !ok).map(({ corners }) => ({ corners, distance: 8 }));
  const beside = corners => neighbours(corners, version).map(place => ({ corners: place, distance: 12 }));
  todo.push(...done.flatMap(beside));
  let tries = 0;
  const found = [];
  const view = brightness(picture);
  while (todo.length && done.length < codes && tries < MOST_TRIES) {
    const { corners, distance } = todo.shift();
    const near = other => Math.hypot(middle(other)[0] - middle(corners)[0], middle(other)[1] - middle(corners)[1]) < width * SAME;
    const edge = width * EDGE;
    const outside = corners.some(({ x, y }) => x < -edge || y < -edge || x > picture.width + edge || y > picture.height + edge);
    if (outside || Math.abs(widthOf(corners) - width) > width / 4 || done.some(near)) continue;
    tries++;
    const located = locate(view, corners, version, distance);
    const light = located && readSquares(view, located.place, 17 + 4 * version);
    if (!light || timingErrors(light, 17 + 4 * version) > WRONG_TIMING) continue;
    done.push(located.corners);
    todo.push(...beside(located.corners));
    const code = await read(drawClean(light, version));
    if (code) found.push(code);
  }
  return found;
}
