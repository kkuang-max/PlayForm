// Tuning branch only: the pinch timings as live values, so the sliders in PinchTuner can change them while the kiosk
// runs. Saved in this browser (localStorage) so a page reload keeps them. Defaults are the values on prototype-6.

export const PINCH_TUNE_DEFAULTS = {
  windowMs: 900, // PINCH_WINDOW_MS: how quickly the fingers must open (or close) to count as a pinch
  holdMs: 600, // PINCH_HOLD_MS: zoom-out debounce, how long a real pinch must be held to zoom out
  quietMs: 700, // PINCH_QUIET_MS: after a zoom, ignore the hand settling this long
  actionQuietMs: 1000, // ACTION_QUIET_MS: after any hand action, wait this long before the next
};
export type PinchTune = typeof PINCH_TUNE_DEFAULTS;

const KEY = "playform-pinch-tune-v2"; // v2: new zoom-out hold default (saved v1 values are ignored)

function load(): PinchTune {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...PINCH_TUNE_DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return { ...PINCH_TUNE_DEFAULTS };
}

/** The live values (read every frame by the pinch code). */
export const pinchTune: PinchTune = typeof window === "undefined" ? { ...PINCH_TUNE_DEFAULTS } : load();

export function setPinchTune(patch: Partial<PinchTune>) {
  Object.assign(pinchTune, patch);
  try { localStorage.setItem(KEY, JSON.stringify(pinchTune)); } catch {}
}

/** What the pinch code is seeing, for the tuner's meter and log. */
export const pinchLive = {
  spread: 0, // thumb–index spread of the pointing hand, in hand sizes
  shutMs: 0, // how long the fingers have been held together so far (zoom-out hold)
  zoomed: false,
  log: [] as { t: number; text: string }[],
};

export function pinchLog(text: string) {
  pinchLive.log.unshift({ t: performance.now(), text });
  if (pinchLive.log.length > 8) pinchLive.log.length = 8;
}
