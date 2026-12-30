import { encode } from 'uqr';

/* In CSS pixels. Multiples of the squares across at the top level, which look sharpest. */
const WIDEST = { 1: 4 * 185, 4: 3 * 274 };

export const makeQr = (bytes, version) =>
  encode([...bytes], { ecc: 'L', minVersion: version, maxVersion: version, maskPattern: 0, border: 4 });

export function placeCodes(width, height, codes, scale = 1) {
  const across = Math.sqrt(codes);
  const side = Math.floor(Math.min(width, height, WIDEST[codes] * scale) / across);
  const left = Math.floor((width - side * across) / 2);
  const top = Math.floor((height - side * across) / 2);
  return Array.from({ length: codes }, (_, i) => ({
    x: left + (i % across) * side,
    y: top + Math.floor(i / across) * side,
    side,
  }));
}
