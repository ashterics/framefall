import { LEVELS } from './codec.js';

const FAST_CAMERA = 50;
const FAST_SCREEN = 100;
const SHARP_PICTURE = 720;
const VERY_SHARP_PICTURE = 960;
const CYCLE_SECONDS = 2;
const TOP_SHARE = 0.8;
const LOSS_ALLOWANCE = 1.43;
const SEARCH_GAP = 0.1;

export function cameraLevel({ framesPerSecond, width, height }) {
  const side = Math.min(width, height);
  if (side < SHARP_PICTURE) return 0;
  if (framesPerSecond < FAST_CAMERA) return 1;
  return side < VERY_SHARP_PICTURE ? 2 : 4;
}

/* A 60 Hz screen can only show 30 or 60 changes per second, and at 60 the camera misses more than it gains. */
export function topLevel(codes, level, refreshRate) {
  const best = codes === 4 && level === 4;
  return best && refreshRate >= FAST_SCREEN ? LEVELS[4].length - 1 : level;
}

export function levelAt(top, seconds) {
  const phase = (seconds % CYCLE_SECONDS) / CYCLE_SECONDS;
  return phase < TOP_SHARE ? top : Math.floor(((phase - TOP_SHARE) / (1 - TOP_SHARE)) * top);
}

export function expectedSeconds(length, codes, top) {
  const slower = LEVELS[codes].slice(0, top);
  const { bytesPerSecond } = LEVELS[codes][top];
  const rate = slower.length
    ? bytesPerSecond * TOP_SHARE +
      (slower.reduce((sum, level) => sum + level.bytesPerSecond, 0) / slower.length) * (1 - TOP_SHARE)
    : bytesPerSecond;
  return (length * LOSS_ALLOWANCE) / rate;
}

export function secondsBeforeSlowing(length, codes, top) {
  return expectedSeconds(length, codes, top) * 1.5 + 10;
}

export function timeText(seconds) {
  if (seconds < 55) return `About ${Math.max(5, Math.round(seconds / 5) * 5)} seconds`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

export function durationText(seconds) {
  const whole = Math.max(1, Math.round(seconds));
  const part = (value, unit) => (value ? `${value} ${unit}${value === 1 ? '' : 's'}` : '');
  return [part(Math.floor(whole / 60), 'minute'), part(whole % 60, 'second')].filter(Boolean).join(' ');
}

/* Reading every picture keeps several processor cores busy, which only heats the phone while there is no code to read. */
export function worthReading({ secondsSinceCode, secondsSinceLook }) {
  return secondsSinceCode < CYCLE_SECONDS + 1 || secondsSinceLook >= SEARCH_GAP;
}

export function hintFor({ started, secondsSinceRead, secondsRunning, mostMixes, codes, cameraLevel }) {
  if (!started) return { icon: 'camera', text: 'Point the camera at the other screen, so that the square fills most of the picture.' };
  const tooFar = mostMixes < LEVELS[codes][cameraLevel].mixes;
  if (secondsSinceRead > (tooFar ? CYCLE_SECONDS + 1 : 2)) return { icon: 'alert', text: 'Lost the pattern. Point the camera at it again.' };
  if (secondsRunning > 10 && tooFar) return { icon: 'closer', text: 'Move closer until the square fills most of the picture.' };
  return { icon: '', text: '' };
}
