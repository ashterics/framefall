const SIZE = 4;

export function fillBoxes(values, box, text) {
  const typed = text.replace(/[^0-9a-z]/gi, '');
  const parts = values.map((_, i) => typed.slice(i * SIZE, (i + 1) * SIZE));
  if (typed.length >= values.length * SIZE) return { values: parts, box: values.length - 1 };
  const next = values.with(box, parts[0]);
  if (parts[0].length < SIZE || box === values.length - 1) return { values: next, box };
  const rest = typed.slice(SIZE);
  return rest && !next[box + 1] ? fillBoxes(next, box + 1, rest) : { values: next, box: box + 1 };
}
