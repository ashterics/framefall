import { Decoder, parseFrame } from './codec.js';
import { deriveKey, open } from './secret.js';

const FRAMES_BEFORE_SWITCHING = 3;

export class Receiver {
  #secret;
  #current = null;
  #candidate = { id: '', frames: 0 };
  #rejected = '';
  #finished = false;

  constructor(secret) {
    this.#secret = secret;
  }

  async take(bytes) {
    const frame = this.#finished ? null : parseFrame(bytes);
    if (!frame) return null;
    const id = `${frame.salt}/${frame.keyCheck}/${frame.length}`;
    if (id !== this.#current?.id && !(await this.#accept(id, frame))) {
      return id === this.#rejected && !this.#current ? { type: 'mismatch' } : null;
    }
    this.#candidate.frames = 0;
    const { decoder, key } = this.#current;
    frame.mixes.forEach((mix, i) => decoder.add(frame.first + i, mix));
    if (!decoder.done) return { type: 'progress', progress: decoder.progress, mixes: frame.mixes.length };
    try {
      const file = await open(key, decoder.result());
      this.#finished = true;
      return { type: 'done', ...file };
    } catch {
      this.#current = null;
      return { type: 'failed' };
    }
  }

  async #accept(id, { salt, keyCheck, length }) {
    this.#candidate = { id, frames: id === this.#candidate.id ? this.#candidate.frames + 1 : 1 };
    if (id === this.#rejected || this.#candidate.frames < FRAMES_BEFORE_SWITCHING) return false;
    const derived = await deriveKey(this.#secret, salt);
    if (`${derived.keyCheck}` !== `${keyCheck}`) {
      this.#rejected = id;
      return false;
    }
    this.#current = { id, key: derived.key, decoder: new Decoder(length) };
    return true;
  }
}
