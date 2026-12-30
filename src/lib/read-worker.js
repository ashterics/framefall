import { prepareZXingModule } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { readCodes } from './read.js';

prepareZXingModule({ overrides: { locateFile: () => wasmUrl } });

onmessage = async ({ data: { pixels, width, height } }) => {
  const started = performance.now();
  try {
    const found = await readCodes(new ImageData(new Uint8ClampedArray(pixels), width, height));
    postMessage({
      codes: found.map(({ bytes }) => bytes),
      sampled: found.filter(({ sampled }) => sampled).length,
      milliseconds: performance.now() - started,
    });
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
