import { readBarcodes } from 'zxing-wasm/reader';
import { LEVELS } from './codec.js';
import { readMissing } from './sample.js';

const OPTIONS = {
  formats: ['QRCode'],
  /* Codes that were seen but not read take up places too. */
  maxNumberOfSymbols: 8,
  returnErrors: true,
  tryHarder: true,
  tryRotate: false,
  tryInvert: false,
  tryDownscale: false,
};
const VERSIONS = new Set(Object.values(LEVELS).flat().map(({ version }) => version));

const readable = codes => codes.filter(({ error }) => !error);

async function readClean(picture) {
  const [code] = readable(await readBarcodes(picture, { ...OPTIONS, maxNumberOfSymbols: 1, isPure: true }));
  return code && { ...code, sampled: true };
}

export async function readCodes(picture) {
  const seen = await readBarcodes(picture, OPTIONS);
  const found = readable(seen);
  /* Version 40 is only ever shown alone. */
  const alone = codes => codes.some(({ version }) => Number(version) === 40);
  if (found.length >= 4 || alone(found)) return found;
  const places = seen
    .map(({ error, version, position }) => ({
      ok: !error,
      version: Number(version),
      corners: [position.topLeft, position.topRight, position.bottomRight, position.bottomLeft],
    }))
    .filter(({ version }) => VERSIONS.has(version));
  found.push(...(await readMissing(picture, places, alone(seen) ? 1 : 4, readClean)));
  if (found.length > 1 || alone(found)) return found;
  /* Shrinking helps only with very blurred pictures, and takes several times longer. */
  const more = readable(await readBarcodes(picture, { ...OPTIONS, tryDownscale: true, downscaleFactor: 2 }));
  return more.length > found.length ? more : found;
}
