/**
 * Notification sound engine
 *
 * Plays a short WebAudio chime for new notifications.
 *
 * Why synthesised instead of an MP3?
 * ──────────────────────────────────
 * The previous implementation pointed an <audio> element at a third-party CDN.
 * That fails in three common cases: offline/PWA cold start, a school network
 * that blocks the CDN, and autoplay-policy rejections that surface as a silent
 * console warning. A tiny oscillator chime has no network dependency, no
 * decode latency, and is trivial to throttle.
 *
 * Autoplay policy
 * ───────────────
 * Browsers start an AudioContext in `suspended` state until a user gesture
 * occurs. `unlockAudio()` is wired to the first pointerdown/keydown by the
 * provider so that later notification sounds are permitted. If the context is
 * still suspended when a chime is requested, we resume it and play anyway —
 * Chrome allows this once the page has been interacted with at least once.
 *
 * Throttling
 * ──────────
 * A burst of ten notifications must not produce ten overlapping chimes. We
 * enforce a minimum gap between chimes and cap the number of chimes within a
 * rolling window, so the sound stays informative instead of becoming noise.
 */

const DEFAULTS = Object.freeze({
  /** Minimum gap between two chimes from the same page. */
  minGapMs: 1200,
  /** Rolling window for the burst cap. */
  burstWindowMs: 10 * 1000,
  /** Max chimes inside `burstWindowMs`. */
  burstMax: 3,
  /** Two-tone chime durations (seconds). */
  toneDuration: 0.16,
});

let audioContext = null;
let masterGain = null;
let unlocked = false;
let unlockListenersAttached = false;
let lastChimeAt = 0;
const chimeTimestamps = [];

const getAudioContextConstructor = () => {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
};

const ensureContext = () => {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!audioContext || audioContext.state === 'closed') {
    try {
      audioContext = new Ctor();
      masterGain = audioContext.createGain();
      masterGain.gain.value = 0.5;
      masterGain.connect(audioContext.destination);
    } catch {
      audioContext = null;
      masterGain = null;
    }
  }
  return audioContext;
};

const playTone = (ctx, { frequency, startAt, duration, gainValue }) => {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, startAt);

  // Short attack + exponential decay keeps the chime soft rather than clicky.
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainValue), startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  oscillator.connect(gain);
  gain.connect(masterGain || ctx.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.02);
};

/**
 * Attach persistent listeners that resume the AudioContext on user gestures.
 *
 * The listeners are NOT removed after the first gesture. Chrome starts the
 * context suspended and may suspend it again later (tab backgrounded for a
 * while, or an OS audio-route change), so a one-shot unlock can leave every
 * subsequent chime silent with no way to recover. Keeping the listeners
 * attached makes unlocking idempotent — they only resume when suspended.
 *
 * Safe to call repeatedly; listeners are attached once.
 */
export function unlockAudio() {
  if (typeof window === 'undefined' || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const handler = () => {
    const ctx = ensureContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      unlocked = true;
      return;
    }

    // Only path that returns: resume().catch(...). Do NOT fall through into
    // the success branch below — the previous version did, marking the
    // context "unlocked" even when resume() rejected.
    ctx.resume().then(() => {
      unlocked = true;
    }).catch(() => {
      unlocked = false;
    });
  };

  const opts = { passive: true };
  window.addEventListener('pointerdown', handler, opts);
  window.addEventListener('keydown', handler, opts);
  window.addEventListener('touchstart', handler, opts);
}

/** True once a user gesture has resumed the context (chimes are audible). */
export function isAudioUnlocked() {
  return unlocked;
}

/** True when the context is running and chimes will actually be audible. */
export function isAudioReady() {
  return Boolean(audioContext && audioContext.state === 'running');
}

/**
 * Decide whether a chime is allowed right now. Pure w.r.t. module state, so
 * exported for tests.
 */
export function canPlayChime(now = Date.now(), options = {}) {
  const { minGapMs = DEFAULTS.minGapMs, burstWindowMs = DEFAULTS.burstWindowMs, burstMax = DEFAULTS.burstMax } = options;

  if (now - lastChimeAt < minGapMs) return false;

  while (chimeTimestamps.length && now - chimeTimestamps[0] > burstWindowMs) {
    chimeTimestamps.shift();
  }
  return chimeTimestamps.length < burstMax;
}

const recordChime = (now) => {
  lastChimeAt = now;
  chimeTimestamps.push(now);
};

/**
 * Record a chime at an explicit timestamp. Exposed for tests: `playChime`
 * needs a live AudioContext, which jsdom does not provide.
 */
export const __recordChimeForTest = recordChime;

/** Reset throttle state (used by tests). */
export function resetChimeThrottle() {
  lastChimeAt = 0;
  chimeTimestamps.length = 0;
}

/**
 * Play the notification chime.
 *
 * @param {object} options
 * @param {number} [options.volume] 0..1
 * @param {boolean} [options.urgent] use a slightly higher, double-tone chime
 * @param {boolean} [options.force]  bypass the throttle (explicit preview)
 * @returns {boolean} whether a chime was actually scheduled
 */
export function playNotificationChime({ volume = 0.5, urgent = false, force = false } = {}) {
  const now = Date.now();
  if (!force && !canPlayChime(now)) return false;

  const ctx = ensureContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const level = Math.min(1, Math.max(0, Number(volume))) * 0.35;
  if (masterGain) masterGain.gain.value = Math.min(1, Math.max(0, Number(volume)));

  const startAt = ctx.currentTime + 0.01;
  const base = urgent ? 988 : 880; // B5 / A5

  try {
    playTone(ctx, { frequency: base, startAt, duration: DEFAULTS.toneDuration, gainValue: level });
    playTone(ctx, {
      frequency: urgent ? base * 1.5 : base * 1.335, // perfect 5th / 4th-ish
      startAt: startAt + DEFAULTS.toneDuration * 0.75,
      duration: DEFAULTS.toneDuration,
      gainValue: level * 0.85,
    });
  } catch {
    return false;
  }

  recordChime(now);
  return true;
}

/** Fire the vibration motor where supported (Android Chrome). Purely additive. */
export function vibrateNotification({ enabled = true, urgent = false } = {}) {
  if (!enabled) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try {
    navigator.vibrate(urgent ? [90, 60, 90] : [60]);
    return true;
  } catch {
    return false;
  }
}

export const NOTIFICATION_SOUND_TUNING = DEFAULTS;
