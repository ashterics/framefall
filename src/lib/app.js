import { fillBoxes } from './boxes.js';
import { MAX_FILE } from './codec.js';
import { cover, fall, paint, uncover } from './mosaic.js';
import { cameraLevel, durationText, expectedSeconds, hintFor, secondsBeforeSlowing, timeText, topLevel, worthReading } from './pace.js';
import { placeCodes } from './qr.js';
import { Receiver } from './receiver.js';
import { createCode, prepareTransfer, readCode } from './secret.js';

const PICTURES_AHEAD = 48;
const READERS = 6;
const REFRESH_SLACK = 4;
const STAGGER = 1000 / 60;
/* Four codes on a phone would force the camera too close to focus. Checks the size, because computers can report a touch screen. */
const CODES = Math.min(screen.width, screen.height) < 600 ? 1 : 4;
const STRUGGLE_LIMIT = 30;
const WORKER_FAILED = { icon: 'alert', title: 'Part of the app did not load', text: 'Go online, reload the page and try again.' };

const $ = id => document.getElementById(id);

function show(screen) {
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== screen;
  $(screen).querySelector('h1, h2')?.focus();
}

function note(id, { icon = 'alert', text }) {
  const element = $(id);
  element.hidden = !text;
  if (element.dataset.icon === icon && element.textContent === text) return;
  element.dataset.icon = icon;
  element.querySelector('use').setAttribute('href', `#icon-${icon}`);
  element.querySelector('span').textContent = text;
}

function fillTiles(id, share) {
  const step = String(Math.floor(share * 200) / 200);
  if ($(id).dataset.share === step) return;
  $(id).dataset.share = step;
  paint($(id));
}
const stillness = matchMedia('(prefers-reduced-motion: reduce)');
const tileSizes = new ResizeObserver(() => {
  for (const canvas of document.querySelectorAll('.mosaic')) {
    if (!canvas.clientWidth) continue;
    const first = 'fall' in canvas.dataset && !stillness.matches;
    delete canvas.dataset.fall;
    (first ? fall : paint)(canvas);
  }
});
for (const element of document.querySelectorAll('.mosaic, .send-choice, .phone, .card, #pattern')) tileSizes.observe(element);

function sizeText(bytes) {
  const [unit, value] = bytes < 1e6 ? ['kilobyte', bytes / 1e3] : ['megabyte', bytes / 1e6];
  return new Intl.NumberFormat('en', { style: 'unit', unit, maximumFractionDigits: 1 }).format(value);
}

let awake = false;
let wakeLock;
async function keepAwake(on) {
  awake = on;
  if (!on) return wakeLock?.release();
  wakeLock = await navigator.wakeLock?.request('screen').catch(() => undefined);
  if (!awake) wakeLock?.release();
}
document.addEventListener('visibilitychange', () => {
  if (awake && !document.hidden) keepAwake(true);
});

/* Send */

let chosen = null;
let sending = null;
let refreshRate = 60;
let animation;

const boxes = [...document.querySelectorAll('#code-boxes input')];
const typedCode = () => boxes.map(box => box.value).join('');

function measureRefresh() {
  return new Promise(resolve => {
    const times = [];
    const count = now => {
      if (times.push(now) <= 20) return requestAnimationFrame(count);
      const gaps = times.slice(1).map((time, i) => time - times[i]).sort((a, b) => a - b);
      refreshRate = 1000 / gaps[10];
      resolve();
    };
    requestAnimationFrame(count);
  });
}

const startLevel = code => topLevel(CODES, code.level, refreshRate);

function pickFile() {
  $('file').value = '';
  $('file').click();
}

function choose(file) {
  if (!file) return;
  chosen = file;
  describeSend();
  if ($('send').hidden) show('send');
  measureRefresh().then(() => describeSend());
}

function describeSend(pressed = false) {
  const code = readCode(typedCode());
  const tooLarge = chosen.size > MAX_FILE;
  const wrong = !code && (pressed || boxes.every(box => box.value.length === 4));
  $('file-name').textContent = chosen.name;
  $('file-size').textContent = sizeText(chosen.size);
  fillTiles('file-tiles', tooLarge ? 0 : 1);
  for (const box of boxes) box.ariaInvalid = wrong;
  note('file-problem', { text: tooLarge ? `This file is too large. The limit is ${sizeText(MAX_FILE)}.` : '' });
  note('send-problem', { text: '' });
  if (wrong) note('code-note', { text: 'That code is not right. Compare it with the other device and type it again.' });
  else if (!code) note('code-note', { icon: '', text: 'Tap Receive a file on the other device to see its code.' });
  else {
    const time = tooLarge ? '' : `, ${timeText(expectedSeconds(chosen.size, CODES, startLevel(code))).toLowerCase()} to send`;
    note('code-note', { icon: 'check', text: `Code is valid${time}` });
  }
}

async function startSending(event) {
  event.preventDefault();
  const file = chosen;
  const code = readCode(typedCode());
  describeSend(true);
  if (file.size > MAX_FILE) return $('change').focus();
  if (!code) return boxes[0].focus();

  if (sending?.file !== file || sending.secret !== code.secret) {
    sending?.worker.terminate();
    sending = null;
    $('start').disabled = true;
    try {
      await measureRefresh();
      const transfer = await prepareTransfer(file.name, new Uint8Array(await file.arrayBuffer()), code.secret);
      const worker = new Worker(new URL('./send-worker.js', import.meta.url), { type: 'module' });
      worker.postMessage({ transfer });
      sending = { file, secret: code.secret, worker, top: startLevel(code), length: transfer.sealed.length, pictures: [] };
    } catch {
      note('send-problem', { text: 'This file could not be read. Choose it again.' });
      return;
    } finally {
      $('start').disabled = false;
    }
  }
  play();
}

function play() {
  const { file, worker, pictures, length } = sending;
  const canvas = $('pattern');
  const context = canvas.getContext('2d', { alpha: false });
  let struggle = 0;
  let levelSince = performance.now();
  const slots = Array.from({ length: CODES }, (_, i) => ({ dueAt: levelSince + (i % 2) * STAGGER, started: false, late: false }));

  show('playing');
  keepAwake(true);
  fitPattern();
  $('playing-name').textContent = file.name;
  $('playing-slow').hidden = true;
  $('playing-time').textContent = `${timeText(expectedSeconds(length, CODES, sending.top))}.`;

  const request = () => worker.postMessage({ codes: CODES, top: sending.top });
  const fail = () => stopSending(WORKER_FAILED);
  worker.onerror = fail;
  worker.onmessage = ({ data }) => (data.error ? fail() : pictures.push(data));
  for (let i = pictures.length; i < PICTURES_AHEAD; i++) request();

  const slowDown = now => {
    sending.top--;
    levelSince = now;
    struggle = 0;
    $('playing-slow').hidden = false;
    $('playing-time').textContent = `${timeText(expectedSeconds(length, CODES, sending.top))} more.`;
  };

  const refresh = now => {
    animation = requestAnimationFrame(refresh);
    slots.forEach((slot, i) => {
      if (now < slot.dueAt - REFRESH_SLACK) return;
      const next = pictures.shift();
      if (!next) {
        slot.late = slot.started;
        return;
      }
      request();
      draw(context, next.picture, placeCodes(canvas.width, canvas.height, CODES, devicePixelRatio)[i]);
      struggle = Math.max(0, struggle + (slot.late ? 1 : -0.25));
      Object.assign(slot, { dueAt: now + next.hold, started: true, late: false });
    });
    const overdue = (now - levelSince) / 1000 > secondsBeforeSlowing(length, CODES, sending.top);
    if (sending.top > 0 && (overdue || struggle > STRUGGLE_LIMIT)) slowDown(now);
  };
  animation = requestAnimationFrame(refresh);
}

const enlarged = document.createElement('canvas').getContext('2d', { alpha: false });

/* Enlarged in whole steps, then shrunk to fit. Whole steps alone left codes up to a third too small for the camera. */
function draw(context, picture, { x, y, side }) {
  const size = picture.width * Math.ceil(side / picture.width);
  Object.assign(enlarged.canvas, { width: size, height: size });
  enlarged.imageSmoothingEnabled = false;
  enlarged.drawImage(picture, 0, 0, size, size);
  context.imageSmoothingQuality = 'high';
  context.drawImage(enlarged.canvas, x, y, side, side);
  picture.close();
}

function fitPattern() {
  const { clientWidth, clientHeight } = $('pattern-area');
  const canvas = $('pattern');
  const [{ side }] = placeCodes(Math.floor(clientWidth * devicePixelRatio), Math.floor(clientHeight * devicePixelRatio), CODES, devicePixelRatio);
  canvas.width = canvas.height = side * Math.sqrt(CODES);
  canvas.style.width = `${canvas.width / devicePixelRatio}px`;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
}

function stopSending(problem) {
  cancelAnimationFrame(animation);
  keepAwake(false);
  if (!problem) {
    const box = $('pattern').getBoundingClientRect();
    show('stopped');
    if (!stillness.matches) cover($('stopped-tiles'), box, $('pattern'));
    return;
  }
  sending.worker.terminate();
  sending = null;
  note('send-problem', { text: `${problem.title}. ${problem.text}` });
  show('send');
}

/* Receive */

let receiving = null;

/* iPhones answer "ideal: 60" with 30, so demand it. */
const CAMERA_CHOICES = [
  { width: { exact: 1280 }, height: { exact: 960 }, frameRate: { exact: 60 } },
  { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { exact: 60 } },
  { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { exact: 60 } },
  { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } },
];

async function openCamera() {
  for (const choice of CAMERA_CHOICES) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...choice } });
      const { frameRate: offered = 60 } = stream.getVideoTracks()[0].getSettings();
      if (choice.frameRate.ideal || offered >= 50) return stream;
      end({ stream });
    } catch (error) {
      if (error.name !== 'OverconstrainedError') throw error;
    }
  }
}

const CAMERA_PROBLEMS = {
  NotAllowedError: {
    title: 'Camera access is blocked',
    text: 'Allow it for this page in the browser settings, then try again.',
  },
  NotFoundError: { title: 'No camera was found', text: 'Receiving needs a device with a camera.' },
  NotReadableError: { title: 'The camera is in use', text: 'Close other apps that use it, then try again.' },
};
const CAMERA_FAILED = { title: 'The camera could not start', text: 'Try again, or reload the page.' };
const DAMAGED = { icon: 'damaged', title: 'The file arrived damaged', text: 'It was thrown away. Try again.' };

function measureCamera(video) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new DOMException('', 'NotReadableError')), 5000);
    let calls = 0;
    let warmUntil;
    let first;
    const count = (now, { presentedFrames = ++calls }) => {
      warmUntil ??= now + 500;
      if (now >= warmUntil) first ??= { now, presentedFrames };
      if (!first || now - first.now < 1000) return video.requestVideoFrameCallback(count);
      clearTimeout(timeout);
      resolve({
        framesPerSecond: ((presentedFrames - first.presentedFrames) * 1000) / (now - first.now),
        width: video.videoWidth,
        height: video.videoHeight,
      });
    };
    video.requestVideoFrameCallback(count);
  });
}

function showCode(code) {
  const parts = code.split('-');
  $('code-shown').querySelectorAll('span').forEach((chip, i) => (chip.textContent = parts[i] ?? ''));
  $('code-shown').disabled = !code;
  $('code-shown').ariaLabel = `Copy the code ${code}`;
  $('code-copy').textContent = code && 'Tap the code to copy it.';
  $('code-private').hidden = !code;
}

async function copyCode() {
  const code = Array.from($('code-shown').querySelectorAll('span'), chip => chip.textContent).join('-');
  const copied = await navigator.clipboard.writeText(code).then(() => true, () => false);
  $('code-copy').textContent = copied ? 'Copied.' : 'Copying did not work. Type the code instead.';
}

async function startReceiving() {
  stopReceiving();
  const session = (receiving = {});
  const video = $('camera');
  $('receive-title').textContent = 'Your code';
  $('receive-text').textContent = 'It appears when the camera is ready.';
  showCode('');
  $('code-panel').hidden = false;
  $('progress-panel').hidden = true;
  note('hint', { icon: 'camera', text: 'Starting the camera. Allow it if your browser asks.' });
  show('receive');
  try {
    session.stream = await openCamera();
    if (session !== receiving) return end(session);
    video.srcObject = session.stream;
    await video.play();
    session.camera = await measureCamera(video);
    session.level = cameraLevel(session.camera);
  } catch (error) {
    if (session === receiving) failReceiving(CAMERA_PROBLEMS[error.name] ?? CAMERA_FAILED);
    else end(session);
    return;
  }
  if (session !== receiving) return end(session);
  keepAwake(true);
  const code = createCode(session.level);
  showCode(code);
  $('receive-text').textContent = 'Type it on the sending device.';
  scan(session, readCode(code).secret);
}

function scan(session, secret) {
  const video = $('camera');
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const receiver = new Receiver(secret);
  let startedAt = 0;
  let readAt = 0;
  let mismatchAt = -Infinity;
  let foundAt = -Infinity;
  let lookedAt = -Infinity;
  let mostMixes = 0;
  const pictures = { codes: 1, shown: 0, skipped: 0, read: 0, complete: 0, found: 0, sampled: 0, times: [], sizes: [] };

  const handle = event => {
    if (!event || session !== receiving) return;
    const now = performance.now();
    if (event.type === 'mismatch') mismatchAt = now;
    if (event.type === 'done') finishReceiving(event, { seconds: (now - startedAt) / 1000, pictures, mostMixes, video, ...session.camera });
    if (event.type === 'failed') failReceiving(DAMAGED);
    if (event.type !== 'progress') return;
    startedAt ||= now;
    readAt = now;
    mostMixes = Math.max(mostMixes, event.mixes);
    pictures.sizes.push(event.mixes);
    $('code-panel').hidden = true;
    $('progress-panel').hidden = false;
    $('progress').value = event.progress;
    fillTiles('progress-tiles', event.progress);
    const seconds = (now - startedAt) / 1000;
    $('receive-title').textContent = `Receiving, ${Math.floor(event.progress * 100)}%`;
    $('receive-text').textContent =
      seconds > 3 ? `${timeText((seconds / event.progress) * (1 - event.progress))} left` : 'Keep the camera on the pattern';
  };

  let steps = Promise.resolve();
  const idle = [];
  session.workers = Array.from({ length: READERS }, () => {
    const worker = new Worker(new URL('./read-worker.js', import.meta.url), { type: 'module' });
    worker.onerror = () => failReceiving(WORKER_FAILED);
    worker.onmessage = ({ data: { codes, sampled, milliseconds, error } }) => {
      if (error) return failReceiving(WORKER_FAILED);
      idle.push(worker);
      if (codes.length) foundAt = performance.now();
      if (codes.length > 1) pictures.codes = 4;
      if (startedAt) {
        pictures.read += codes.length > 0;
        pictures.complete += codes.length === pictures.codes;
        pictures.found += codes.length;
        pictures.sampled += sampled;
        pictures.times.push(milliseconds);
      }
      for (const code of codes) steps = steps.then(() => receiver.take(code)).then(handle);
    };
    idle.push(worker);
    return worker;
  });

  const look = () => {
    if (session !== receiving) return;
    video.requestVideoFrameCallback(look);
    const now = performance.now();
    if (!worthReading({ secondsSinceCode: (now - foundAt) / 1000, secondsSinceLook: (now - lookedAt) / 1000 })) return;
    lookedAt = now;
    const worker = idle.shift();
    if (startedAt) pictures[worker ? 'shown' : 'skipped']++;
    if (!worker) return;
    const { videoWidth: width, videoHeight: height } = video;
    const { canvas } = context;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.drawImage(video, 0, 0);
    const { buffer } = context.getImageData(0, 0, width, height).data;
    worker.postMessage({ pixels: buffer, width, height }, [buffer]);
  };
  video.requestVideoFrameCallback(look);

  const hint = () => {
    const now = performance.now();
    const next =
      now - mismatchAt < 2000
        ? { icon: 'alert', text: 'The other device was given a different code. Check it there, then start again.' }
        : hintFor({
            started: startedAt > 0,
            secondsSinceRead: (now - readAt) / 1000,
            secondsRunning: (now - startedAt) / 1000,
            mostMixes,
            codes: pictures.codes,
            cameraLevel: session.level,
          });
    note('hint', next);
    if (startedAt && next.icon === 'alert') $('receive-text').textContent = 'Your progress is kept';
  };
  hint();
  session.hints = setInterval(hint, 500);
}

function end({ stream, workers, hints }) {
  stream?.getTracks().forEach(track => track.stop());
  workers?.forEach(worker => worker.terminate());
  clearInterval(hints);
}

function stopReceiving() {
  if (!receiving) return;
  end(receiving);
  receiving = null;
  $('camera').srcObject = null;
  keepAwake(false);
}

function failReceiving({ icon = 'camera', title, text }) {
  stopReceiving();
  $('failed-icon').setAttribute('href', `#icon-${icon}`);
  $('failed-title').textContent = title;
  $('failed-text').textContent = text;
  show('failed');
}

function finishReceiving({ name, bytes }, { seconds, pictures, mostMixes, video, framesPerSecond }) {
  const all = pictures.shown + pictures.skipped || 1;
  const percent = (part, whole = all) => `${Math.round((part / whole) * 100)}%`;
  const largest = pictures.sizes.filter(size => size === mostMixes).length;
  const times = pictures.times.toSorted((a, b) => a - b);
  const time = share => `${Math.round(times[Math.floor(times.length * share)] ?? 0)} ms`;
  $('done-name').textContent = name;
  $('done-time').textContent = `${sizeText(bytes.length)}, received in ${durationText(seconds)}`;
  $('done-camera').textContent =
    `Speed: ${sizeText(bytes.length / seconds)} per second. ` +
    `Camera: ${video.videoWidth} × ${video.videoHeight}, ${Math.round(framesPerSecond)} pictures per second. ` +
    (pictures.codes > 1
      ? `Codes found in ${percent(pictures.read)} of pictures, all ${pictures.codes} codes in ${percent(pictures.complete)}. `
      : `The code was found in ${percent(pictures.read)} of pictures. `) +
    `${percent(pictures.skipped)} skipped because this device was busy. ` +
    `Reading took ${time(0.5)} for a typical picture and ${time(0.95)} for a slow one. ` +
    `The second look found ${percent(pictures.sampled, pictures.found || 1)} of the codes. ` +
    `${percent(largest, pictures.sizes.length || 1)} of the codes were the largest size, with ${mostMixes} parts each.`;
  stopReceiving();
  const save = $('save');
  URL.revokeObjectURL(save.href);
  /* A binary type, so the browser never opens the file. */
  save.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  save.download = name;
  show('done');
}

/* Start */

$('choose-send').onclick = $('change').onclick = pickFile;
$('file').onchange = () => choose($('file').files[0]);
boxes.forEach((box, i) => {
  box.onfocus = () => box.select();
  box.oninput = () => {
    const { values, box: next } = fillBoxes(boxes.map(({ value }) => value), i, box.value);
    boxes.forEach((other, j) => other.value !== values[j] && (other.value = values[j]));
    if (next !== i) boxes[next].focus();
  };
  box.onkeydown = event => {
    if (event.key !== 'Backspace' || box.value || !i) return;
    event.preventDefault();
    boxes[i - 1].focus();
  };
});
$('code-boxes').oninput = () => describeSend();
for (const id of ['choose-receive', 'receive-again', 'another']) $(id).onclick = startReceiving;
$('code-shown').onclick = copyCode;
$('receive-back').onclick = () => {
  stopReceiving();
  show('start-screen');
};
for (const id of ['send-back', 'failed-back', 'done-back']) $(id).onclick = () => show('start-screen');
$('send-form').onsubmit = startSending;
$('stop').onclick = () => stopSending();
$('resume').onclick = () => {
  play();
  if (!stillness.matches) uncover($('playing-tiles'), $('pattern').getBoundingClientRect());
};
$('stopped-change').onclick = () => show('send');
$('stopped-done').onclick = () => {
  for (const box of boxes) box.value = '';
  show('start-screen');
};
new ResizeObserver(() => $('playing').hidden || fitPattern()).observe($('pattern-area'));

const holdsFile = event => event.dataTransfer.types.includes('Files');
const showDragging = on => document.body.toggleAttribute('data-dragging', on);
addEventListener('dragover', event => {
  if (!holdsFile(event)) return;
  event.preventDefault();
  showDragging(true);
});
addEventListener('dragleave', event => event.relatedTarget || showDragging(false));
addEventListener('drop', event => {
  if (!holdsFile(event)) return;
  event.preventDefault();
  showDragging(false);
  const open = !$('start-screen').hidden || !$('send').hidden;
  if (open && !$('choose-send').disabled) choose(event.dataTransfer.files[0]);
});

if (!isSecureContext) {
  note('start-problem', { text: 'Open this page with https:// in the address. Camera and encryption need it.' });
  $('choose-send').disabled = $('choose-receive').disabled = true;
}
if (import.meta.env.PROD) navigator.serviceWorker?.register(`${import.meta.env.BASE_URL}sw.js`);
