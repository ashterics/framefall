import { Encoder, LEVELS } from './codec.js';
import { levelAt } from './pace.js';
import { makeQr } from './qr.js';

/* The ink colour #12262d. Its bytes are in reverse order here. */
const INK = 0xff2d2612;
const WHITE = 0xffffffff;

let encoder;
let seconds = 0;

onmessage = async ({ data: message }) => {
  if (message.transfer) {
    encoder = new Encoder(message.transfer);
    return;
  }
  try {
    const level = LEVELS[message.codes][levelAt(message.top, seconds)];
    seconds += 1 / level.framesPerSecond / message.codes;
    const { data: rows, size } = makeQr(encoder.frame(level.mixes), level.version);
    const image = new ImageData(size, size);
    new Uint32Array(image.data.buffer).set(rows.flat().map(dark => (dark ? INK : WHITE)));
    const picture = await createImageBitmap(image);
    postMessage({ picture, hold: 1000 / level.framesPerSecond }, [picture]);
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
