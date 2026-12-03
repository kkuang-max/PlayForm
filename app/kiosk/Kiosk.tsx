"use client";

import { loadThemeFont, safeTheme, themeVars } from "@/lib/theme";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PART_TOPICS, STORY, TOPICS, topicIndex } from "@/lib/product";
import { attractScenes, type AttractScene } from "@/lib/attract";
import { newSession, saveLead, saveVisit, type LeadKind, type LeadMethod, type Session } from "@/lib/session";
import { DEFAULT_SWIPE, SwipeDetector, type SwipeDir } from "@/lib/swipe";
import { hasSavedSwipeOptions, loadSwipeOptions, saveSwipeOptions } from "@/lib/swipeTeach";
import { loadCameraId, nextCamera, saveCameraId, useHandTracking, type HandFrame } from "@/lib/useHandTracking";
import styles from "./kiosk.module.css";
import { Brochure, Contact, DemoContext, Hub, KioskA11yContext, ModelFileContext, ReachOut, Team } from "./Screens";
import { announce } from "../a11y/announce";
import { isQuietFocus } from "../a11y/focus";
import { liveBox, liveNearest, livePickers } from "./LiveModel";
import { kioskBooth, loadBuiltinDemo, matchPart, loadPreviewDemo, loadPublishedDemo, loadPublishedModelFile, watchPreview, type PublishedDemo } from "@/lib/published";

/** A preview whose draft hasn't loaded yet: shows nothing rather than the built-in sample. */
const EMPTY_PREVIEW: PublishedDemo = { version: 1, preview: true, publishedAt: "", productName: "", sections: [], mappings: [] };
import TeachSwipes, { type TeachResult, type TeachSink } from "./TeachSwipes";

const ACCENT = "#BFD8FF";
const STAGE_W = 1280;
const STAGE_H = 720;

type Screen = "hub" | "reach" | "staff" | "brochure" | "contact";
const DEFAULT_TOPIC = 0; // "What it is": every visitor starts here (and the kiosk goes back here when it starts over)

// Timing.
const PRESENT_MS = 8000; // no hand and no touch/mouse for this long → nobody is at the kiosk
// A keyboard or screen reader in use ("assistive mode", for this visit only): there is no hand, mouse or touch to keep
// the visit going, and VoiceOver reading makes no events at all, so wait much longer, and say so (spoken only) before
// letting go. Hand, touch and mouse visits never switch it on.
const AT_PRESENT_MS = 180000;
const AT_WARN_MS = 30000; // the spoken warning comes this long before the visit ends
// Nobody here: the idle tour plays (lib/attract.ts): the kiosk walks through its own pages, scene by scene.
const RESET_MS = 45000; // nobody here this long → clear the visitor's session, back to the start
const RESET_STAFF_MS = 180000; // they were told to look around while staff come over, so wait longer
// Nobody using the kiosk: a hand only takes over from the idle show when it is deliberately raised: upright (fingers
// above the wrist), in the top part of the camera's view, close enough to be someone at the kiosk rather than someone
// walking past, and held up for a moment. Once someone is using it, any hand works as before.
const RAISE_MS = 900; // held up this long
const RESET_KEY_MS = 450; // staff: Space twice within this long starts over (back to the idle show)
const RAISE_MIN_SIZE = 0.06; // wrist to middle knuckle, as a share of the camera's height (smaller: too far away)
const RAISE_MAX_Y = 0.62; // the palm in the top part of the camera's view
const ZOOM_ABANDON_MS = 180000; // zoomed in and nobody seen this long: they walked away mid-zoom, start over
const HAND_GRACE_MS = 250; // keep a dwell going through brief tracking misses
const HAND_MARGIN = 0.12; // ignore the outer edge of the camera frame
// The pointer's reach follows how far away the visitor stands, judged by their hand's size in the camera: the same
// arm movement crosses the screen whether they're at a laptop or a few metres back from a TV with its own camera.
// The screen maps to a box REACH_HANDS hand sizes tall (and the camera's shape wide), centred in the camera's view.
// Up close that box is bigger than the view, so it's the whole view minus HAND_MARGIN, exactly as before.
const REACH_HANDS = 3.8; // a hand about 0.2 of the view's height (at a laptop) gets the whole view, as before
// At most this much more pointer movement than at a laptop. Further back the camera's small tracking errors are
// boosted by the same amount, so more than this turns the pointer shaky.
const REACH_MAX_BOOST = 1.7;
// The hand's size is measured for this long after it comes into view, then held until it leaves: re-measuring all
// the time resized the box as the hand turned, and the pointer drifted with the hand held still.
const REACH_LEARN_MS = 700;
const PALM_TO_LENGTH = 1.25; // palm width (index to little-finger knuckle) × this ≈ wrist to middle knuckle
// Pointer smoothing: each frame the pointer moves this share of the way to where the hand points. When it's only a
// little way off (the camera's jitter with the hand held still) it gets the slow share, a steady pointer to aim and
// hold with; when it's far off (the hand has really moved) the fast share, so it keeps up. In between it blends by
// that gap. (Going by the gap rather than the hand's speed means it reacts on the first frame of a move.)
const POINTER_SLOW = 0.3;
const POINTER_FAST = 0.7;
const POINTER_GAP_FAST = 0.04; // a gap this big (share of the screen's width) gets the fast share
const TRAIL_LEN = 10;
const TAU_EXPLODE = 0.35; // easing time constant (s) for the earbud coming apart

// Hold and pinch on the 3D model.
const HOLD_MS = { hand: 300, mouse: 120 }; // resting over the model this long stops it turning
const PART_SETTLE_MS = [220, 90]; // hand, mouse: stay on a part this long before it lights up
const PART_LEAVE_MS = [350, 150]; // hand, mouse: off the parts this long before the light goes out
const HOLD_GRACE_MS = 450; // keep holding through brief slips off the model
// Pinch: thumb–index spread, in hand sizes (wrist to middle knuckle). Opening by this much within PINCH_WINDOW_MS zooms
// in; closing by this much zooms back out. Zoom stays on until then.
const PINCH_OPEN = 0.45;
const PINCH_CLOSE = 0.2;
const PINCH_WINDOW_MS = 900;
const PINCH_QUIET_MS = 700; // after a zoom in / out, ignore the hand settling
// After any hand action (a press, a zoom, a swipe), wait this long before the next one, so opening or closing the hand
// as it settles doesn't set off another. The on-screen keyboard's keys are exempt: typing needs quick presses.
const ACTION_QUIET_MS = 1000;
// A pinch only counts from a hand that is held fairly still, in view and facing the camera. A hand being lowered or
// taken away also brings the fingers together, so zooming out also needs the fingers to stay closed for a moment.
const PINCH_MAX_SPEED = 1.5; // palm speed (camera frames per second) above which the hand is moving, not pinching
const PINCH_MAX_TURN = 1.45; // hand size changing by more than this within the window: turning or moving away
const PINCH_OPEN_AT = 0.75; // fingers clearly apart (in hand sizes) to count as spread
const PINCH_SHUT_AT = 0.4; // thumb and index tips close together (in hand sizes): a real pinch, not relaxed fingers
// Zoom-out debounce: the fingers must stay together this long, with the hand still and in view, before it counts. A
// quick close, or fingers relaxing after a spread (resting the hand), doesn't zoom out; reopening starts it over.
const PINCH_HOLD_MS = 600;
// Once together, small flickers in the tracking don't break the hold: they only count as apart again past this.
const PINCH_SHUT_RELEASE = 0.55;
// The other hand never points, so it can't zoom by accident while aiming: a smaller spread is enough.
const PINCH_OPEN_OTHER = 0.3;
const PINCH_OPEN_AT_OTHER = 0.6;
const OTHER_LOST_MS = 300; // the other hand dropping out of the camera this briefly doesn't restart its pinch
const WHEEL_STEP = 60; // accumulated wheel / trackpad-pinch delta for one zoom in / out
const CAM_NOTICE_MS = 2500; // how long the camera's name shows after staff switch camera (C + N)
const TOUCH_IN = 1.25; // two-finger distance ratio that zooms in on a touchscreen
const TOUCH_OUT = 0.8;

// The camera loses a hand near the edge of its view. Held there this long → ask the visitor to move it.
const EDGE_WARN_MS = 700;
const EDGE_TIPS = {
  low: "Raise your hand a little",
  high: "Lower your hand a little",
  side: "Move your hand to the middle",
} as const;
type Edge = keyof typeof EDGE_TIPS;
const edgeOf = (x: number, y: number): Edge | null =>
  y > 0.85 ? "low" : y < 0.12 ? "high" : x < 0.1 || x > 0.9 ? "side" : null;

export type HoldState = { holding: boolean; part: string | null; zoomed: boolean; zoomPart: string | null; origin: string; shift: [number, number]; scale: number };
const NO_HOLD: HoldState = { holding: false, part: null, zoomed: false, zoomPart: null, origin: "50% 50%", shift: [0, 0], scale: 1.6 };
/** Where the model sits on the 1280×720 stage (matches .modelZone). */
const MODEL_AREA = { x: 90, y: 70, w: 560, h: 500 };
/** A zoomed part is centred here and fits inside this box, between the topics and the text (stage px). */
// A pinch a little outside the model still zooms (into the nearest part). Stage px; less on the right, where the text is.
const ZOOM_MARGIN = { l: 60, r: 40, t: 60, b: 40 };
const ZOOM_CENTER = { x: 370, y: 320 };
const ZOOM_FIT = { w: 440, h: 420 };
const ZOOM_MAX = 3; // never blow a small part up so far that it turns blurry
// The sample earbud first turns to an easy angle (see Model3D), then the part is centred. An uploaded model knows where
// the part will end up, so it turns and zooms at the same time (see LiveModel).
const ZOOM_TURN_MS = 480;

/** A part's box on screen right now (sample earbud or uploaded model), or with `settled`, once the model has turned to
 *  show it (uploaded models only; null for the sample earbud). */
function partBox(part: string, settled = false): { l: number; t: number; r: number; b: number } | null {
  const canvas = document.querySelector("canvas[data-live-model][data-ready]");
  if (canvas instanceof HTMLCanvasElement) return liveBox.get(canvas)?.(part, settled) ?? null;
  // The sample earbud can't tell where a part will be after it turns (only where it is now).
  if (settled) return null;
  let box: { l: number; t: number; r: number; b: number } | null = null;
  for (const el of document.querySelectorAll(`[data-model-part="${CSS.escape(part)}"]`)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    box = box ? { l: Math.min(box.l, r.left), t: Math.min(box.t, r.top), r: Math.max(box.r, r.right), b: Math.max(box.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }
  return box;
}

/** The part of the model nearest a screen point: the sample earbud's drawn parts, or the uploaded model's 3D parts. */
function nearestPart(x: number, y: number): { part: string; cx: number; cy: number; size: number } | null {
  const canvas = document.querySelector("canvas[data-live-model][data-ready]");
  if (canvas instanceof HTMLCanvasElement) return liveNearest.get(canvas)?.(x, y) ?? null;
  const boxes = new Map<string, { l: number; t: number; r: number; b: number }>();
  for (const el of document.querySelectorAll("[data-model-part]")) {
    const id = el.getAttribute("data-model-part")!;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const b = boxes.get(id);
    boxes.set(id, b ? { l: Math.min(b.l, r.left), t: Math.min(b.t, r.top), r: Math.max(b.r, r.right), b: Math.max(b.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom });
  }
  let best: { part: string; cx: number; cy: number; size: number } | null = null;
  let bestD = Infinity;
  for (const [part, b] of boxes) {
    const dx = Math.max(b.l - x, 0, x - b.r);
    const dy = Math.max(b.t - y, 0, y - b.b);
    const d = Math.hypot(dx, dy) + Math.hypot(x - (b.l + b.r) / 2, y - (b.t + b.b) / 2) * 0.01; // inside several: the closer centre
    if (d < bestD) { bestD = d; best = { part, cx: (b.l + b.r) / 2, cy: (b.t + b.b) / 2, size: Math.max(b.r - b.l, b.b - b.t) }; }
  }
  return best;
}

type PinchTrack = {
  spread: number; // smoothed thumb–index spread, in hand sizes (-1 = not measured yet)
  hist: [number, number, number, number, number][]; // recent [time, spread, hand size, pointer x, pointer y]
  palm: [number, number, number] | null; // last [time, x, y] of the palm, for its speed
  shutSince: number; // when the fingers came together while zoomed in (0 = not pinched in)
};
const newPinch = (): PinchTrack => ({ spread: -1, hist: [], palm: null, shutSince: 0 });

/**
 * One hand's pinch, frame by frame. Calls fire(true, x, y) for a pinch out (zoom in at x, y) and fire(false) for a
 * pinch in. Either hand zooms where the pointer was when the pinch started.
 */
function pinchStep(
  t: PinchTrack,
  lm: { x: number; y: number }[],
  palmX: number,
  palmY: number,
  aspect: number,
  now: number,
  px: number,
  py: number,
  zoomed: boolean,
  pointing: boolean,
  fire: (open: boolean, x: number, y: number) => boolean,
) {
  const prev = t.palm;
  t.palm = [now, palmX, palmY];
  const speed = prev ? Math.hypot(palmX - prev[1], palmY - prev[2]) / Math.max((now - prev[0]) / 1000, 1e-3) : 0;
  // In view: the camera still sees the wrist, thumb and fingertip. (Not the palm-based edge warning: pointing at the
  // bottom of the model puts the palm low in the camera's view while the hand is still tracked fine.)
  const inView = lm.length >= 10 && [0, 4, 8].every((i) => lm[i].y > 0.02 && lm[i].y < 0.98 && lm[i].x > 0.02 && lm[i].x < 0.98);
  const d = (a: number, b: number) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
  const size = inView ? d(0, 9) : 0;
  if (!(speed < PINCH_MAX_SPEED && inView && size > 1e-3)) {
    // Moving or near the edge: start over once the hand is still again.
    t.hist = [];
    t.shutSince = 0;
    return;
  }
  const raw = d(4, 8) / size;
  t.spread = t.spread < 0 ? raw : t.spread * 0.5 + raw * 0.5;
  t.hist.push([now, t.spread, size, px, py]);
  while (t.hist.length && now - t.hist[0][0] > PINCH_WINDOW_MS) t.hist.shift();
  const sizes = t.hist.map((h) => h[2]);
  const turning = Math.max(...sizes) / Math.min(...sizes) > PINCH_MAX_TURN;
  if (turning) {
    t.shutSince = 0;
    return;
  }
  if (t.hist.length <= 3) return;
  const vals = t.hist.map((h) => h[1]);
  const opened = t.spread - Math.min(...vals);
  const closed = Math.max(...vals) - t.spread;
  if (!zoomed) {
    if (pointing ? opened > PINCH_OPEN && t.spread > PINCH_OPEN_AT : opened > PINCH_OPEN_OTHER && t.spread > PINCH_OPEN_AT_OTHER) {
      // Where the pointer was when the fingers started opening: spreading moves the fingertip, and people tend to move
      // the pointing hand a little while the other hand pinches.
      const start = t.hist.reduce((a, h) => (h[1] < a[1] ? h : a));
      fire(true, start[3], start[4]);
    }
    return;
  }
  // Pinched in: the fingers came together and stayed together, with the hand steady and in view.
  if (t.shutSince) {
    if (t.spread >= PINCH_SHUT_RELEASE) t.shutSince = 0; // opened again: not a pinch in
    else if (now - t.shutSince >= PINCH_HOLD_MS) fire(false, px, py);
  } else if (t.spread < PINCH_SHUT_AT && closed > PINCH_CLOSE) t.shutSince = now; // just came together: start the hold
}

const KEY_DIRS: Record<string, SwipeDir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

export default function Kiosk() {
  const [screen, setScreen] = useState<Screen>("hub");
  const [topic, setTopic] = useState(DEFAULT_TOPIC);
  const [present, setPresent] = useState(false); // someone is using the kiosk (else attract loop)
  const [raising, setRaising] = useState(false); // nobody using it yet: a hand is being held up to start
  const [attractScene, setAttractScene] = useState<AttractScene | null>(null); // the idle show's current scene
  // On Explore the parts (Parts and Specs): the row a visitor is pointing at or swiped to (its part lights up).
  const [activeRow, setActiveRow] = useState<number | null>(null);
  const [modelPart, setModelPart] = useState<string | null>(null); // the part of the model under the pointer
  // Holding over the model stops it turning (and on How it works / Specs pulls the pointed part out); pinching zooms in.
  const [hold, setHold] = useState<HoldState>(NO_HOLD);
  const [explode, setExplode] = useState(topicExplode(DEFAULT_TOPIC));
  // The session lives in a ref (time per topic grows every frame); screens get a snapshot of it.
  const [view, setView] = useState<Session>(newSession);
  const [handVisible, setHandVisible] = useState(false);
  const [swipeMode, setSwipeMode] = useState(false); // top-right switch: hands swipe instead of pointing
  const [teaching, setTeaching] = useState(false); // 't' (swipe mode): record how someone swipes and tune to it
  const [hasSaved, setHasSaved] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  // Which camera tracks hands: C + N switches to the next one, like in a video call. Null: the usual front camera.
  // Read once, in the browser (on the server there's no storage, so it's null there and nothing is drawn from it).
  const [cameraId, setCameraId] = useState<string | null>(() => loadCameraId());
  const [camNotice, setCamNotice] = useState<string | null>(null); // the camera just switched to, shown briefly
  const camNoticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The camera view in the corner: shows people what it sees and which point moves the pointer (staff can hide it).
  const [showSelf, setShowSelf] = useState(true);
  const [scale, setScale] = useState(1);
  const [debug, setDebug] = useState<string | null>(null); // 'd': tracking rate and last swipe
  const [edge, setEdge] = useState<Edge | null>(null);
  const [camAspect, setCamAspect] = useState(16 / 9);
  const [demo, setDemo] = useState<PublishedDemo | null>(null); // what the business portal published
  const demoRef = useRef<PublishedDemo | null>(null);
  useEffect(() => {
    demoRef.current = demo;
  }, [demo]);
  const [modelFile, setModelFile] = useState<{ key: string; name: string; data: ArrayBuffer } | null>(null);
  // Loading: nothing shows (no demo earbud) until we know what's published and its model file has arrived.
  const [demoLoaded, setDemoLoaded] = useState(false);
  const [modelGaveUp, setModelGaveUp] = useState(""); // file key the kiosk stopped waiting for (failed or too slow)

  // The open demo (no booth): the visit is saved in this browser every few seconds while it goes on, so the editor's
  // Kiosk insights shows it straight away (a booth's kiosk sends it once, when the visitor leaves).
  useEffect(() => {
    const t = setInterval(() => {
      if (!session.current.start || demoRef.current?.preview || demoRef.current?.booth || kioskBooth()) return;
      saveVisit(session.current, null);
    }, 4000);
    return () => clearInterval(t);
  }, []);

  // A kiosk closed or reloaded mid-visit still records the visit.
  useEffect(() => {
    const bye = () => { if (!demoRef.current?.preview) saveVisit(session.current, demoRef.current?.booth ?? kioskBooth()); };
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, []);

  // Show what the business portal published; check for a newer version every minute.
  // With ?preview=1 ("Try it" in the portal) show the portal's current draft instead, and reload it whenever the
  // portal saves a new one.
  const [preview, setPreview] = useState(false);
  // The preview tab was opened by the portal's Try it: close it and go back there. If the browser won't let this tab
  // close (it was opened some other way), go to the portal instead.
  const exitPreview = () => {
    window.close();
    setTimeout(() => { if (!window.closed) window.location.href = "/business"; }, 150);
  };
  // Before the first paint, so a preview never flashes the built-in sample content.
  useLayoutEffect(() => {
    if (new URLSearchParams(window.location.search).has("preview")) setPreview(true);
  }, []);
  useEffect(() => {
    let cancelled = false;
    const isPreview = new URLSearchParams(window.location.search).has("preview");
    // Nothing came back (offline, a failed refresh): the built-in engine sample, and never back to nothing, so the
    // kiosk (and its idle show) always describe a real demo and its model.
    const load = () => (isPreview ? loadPreviewDemo() : loadPublishedDemo()).catch(() => null)
      .then((d) => d ?? (isPreview ? null : loadBuiltinDemo()))
      .then((d) => {
        if (cancelled) return;
        setDemoLoaded(true);
        setDemo((prev) => (!d ? prev : prev?.publishedAt === d.publishedAt && prev.productName === d.productName ? prev : d));
      });
    load();
    if (isPreview) {
      const stop = watchPreview(load);
      const onShow = () => { if (document.visibilityState === "visible") load(); };
      document.addEventListener("visibilitychange", onShow);
      return () => { cancelled = true; stop(); document.removeEventListener("visibilitychange", onShow); };
    }
    const id = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  // Fetch the published model file for the live 3D view (pictures show until it arrives).
  const fileKey = demo?.model?.file ? `${demo.model.file.name}|${demo.model.file.path ?? ""}|${demo.publishedAt}` : "";
  useEffect(() => {
    if (!fileKey || !demo) return;
    let cancelled = false;
    // Don't wait forever on a slow connection: after 30 s show the model's pictures instead.
    const slow = setTimeout(() => setModelGaveUp(fileKey), 30000);
    loadPublishedModelFile(demo)
      .catch(() => null)
      .then((f) => {
        if (cancelled) return;
        if (f) setModelFile({ key: fileKey, ...f });
        else setModelGaveUp(fileKey);
      });
    return () => { cancelled = true; clearTimeout(slow); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the published file changes
  }, [fileKey]);
  const liveFile = modelFile && modelFile.key === fileKey ? modelFile : null;
  const loading = !demoLoaded || (!!fileKey && !liveFile && modelGaveUp !== fileKey);

  const videoRef = useRef<HTMLVideoElement>(null);
  const camCanvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const trailRef = useRef<SVGPolylineElement>(null);
  const swipes = useRef<SwipeDetector | null>(null);
  const teachSink = useRef<TeachSink | null>(null);
  const swipeModeRef = useRef(false);
  const debugRef = useRef({ on: false, last: "no swipe yet", text: "", since: 0, frames: 0, handFrames: 0, stats: "" });
  const session = useRef<Session>(newSession());

  // Mutable per-frame state that shouldn't re-render.
  const ix = useRef({
    assistive: false, // a keyboard or screen reader is in use on this visit
    warned: false, // assistive mode: the visit is about to end, and they've been told
    lastPointer: -1e9, // when a mouse, finger or pen last pressed (focus right after that isn't a keyboard's)
    dwellClick: false, // a hand's dwell is pressing something right now (not a keyboard or screen reader)
    windowAway: false, // the window lost focus: the focus that comes back with it isn't a keyboard's
    screen: "hub" as Screen,
    topic: DEFAULT_TOPIC,
    present: false,
    lastActive: 0, // last time a hand, touch or mouse was seen
    lastCycle: 0,
    scene: -1, // the idle show's scene (-1: start from the first)
    showZoom: false, // the idle show (not a visitor) is zoomed in on a part
    raiseSince: 0, // nobody using the kiosk: when a hand was first seen raised (0 = not raised)
    lastSpace: 0, // staff: when Space was last pressed (twice quickly starts over)
    showTimer: 0 as number | ReturnType<typeof setTimeout>, // the idle show's next zoom step
    hasPos: false,
    x: 0,
    y: 0,
    handSize: 0, // the pointing hand's size (share of the camera's height), averaged while it's measured, then held
    handSizeN: 0, // how many frames went into that average
    handSeenAt: 0, // when the hand came into view (its size is measured for REACH_LEARN_MS after this)
    reach: 1, // the share of the old whole-view movement needed now (1 = as at a laptop; 0.5 = half the arm movement)
    trail: [] as [number, number][],
    dwellEl: null as HTMLElement | null,
    dwellSince: 0,
    dwellHit: 0,
    dwellFired: false,
    activeRow: null as number | null,
    modelPart: null as string | null,
    partCand: null as string | null, // the part under the pointer, before it has settled
    partSince: 0,
    partTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    rowFromHover: false,
    edge: null as Edge | null,
    edgeSince: 0,
    // Hold and pinch on the model
    zoneSince: 0, // when the pointer came over the model (0 = not over it)
    zoneLeft: 0, // when it last left it
    holding: false,
    zoomed: false, // zoomed in on a part: stays until the visitor pinches in
    zoomPart: null as string | null, // the part zoomed in on
    zoomOrigin: "50% 50%",
    zoomShift: [0, 0] as [number, number],
    zoomScale: 1.6,
    // Pinch tracking for the pointing hand and the visitor's other hand (zoom only).
    pinch: [newPinch(), newPinch()] as [PinchTrack, PinchTrack],
    pinchQuiet: 0,
    actionQuiet: 0, // no hand action until then (ACTION_QUIET_MS)
    otherSeen: 0, // when the visitor's other hand was last in view
    wheelAcc: 0,
    wheelAt: 0,
    touchD0: 0,
    leaveTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  });

  const bump = useCallback(() => setView({ ...session.current, time: { ...session.current.time }, picked: [...session.current.picked] }), []);

  // ---- Session -------------------------------------------------------------
  const markPresent = useCallback((now: number) => {
    const s = ix.current;
    s.lastActive = now;
    if (!s.present) {
      s.present = true;
      s.scene = -1; // the show starts from the top next time nobody is here
      setAttractScene(null);
      // Whatever page the idle show was on, a visitor starts on the Overview.
      if (s.topic !== DEFAULT_TOPIC) {
        s.topic = DEFAULT_TOPIC;
        s.activeRow = null;
        setTopic(DEFAULT_TOPIC);
        setActiveRow(null);
      }
      clearTimeout(s.showTimer);
      if (s.showZoom) {
        // The show was zoomed in on a part: the visitor starts with the whole product.
        Object.assign(s, { showZoom: false, zoomed: false, zoomPart: null, zoomShift: [0, 0], zoomScale: 1 });
        setHold(NO_HOLD);
      }
      setPresent(true);
      if (!session.current.start) session.current.start = Date.now();
    }
  }, []);

  // ---- Keyboard and screen readers (assistive mode) --------------------------------------------------------------
  const [assistive, setAssistive] = useState(false);
  const [warn, setWarn] = useState(false); // assistive mode: "Keep my visit" is offered (screen readers only)
  /** A keyboard or screen reader did something: assistive mode for the rest of this visit, and the visitor is still
   *  here. While the idle show plays, only `wake` (Start exploring) starts a visit: tabbing to that button doesn't. */
  const atSignal = useCallback((wake = false) => {
    const s = ix.current;
    s.warned = false;
    setWarn(false);
    if (!s.assistive) {
      s.assistive = true;
      setAssistive(true);
    }
    if (s.present || wake) markPresent(performance.now());
  }, [markPresent]);
  const a11y = useMemo(() => ({ manageFocus: true, assistive }), [assistive]);

  const pickTopic = useCallback(
    (i: number, byVisitor = true) => {
      const n = TOPICS.length;
      i = ((i % n) + n) % n;
      if (i !== ix.current.topic) {
        // A new topic starts with no row picked (re-picking the same topic keeps it).
        setActiveRow(null);
        ix.current.activeRow = null;
      }
      ix.current.topic = i;
      setTopic(i);
      if (byVisitor) {
        const picked = session.current.picked;
        if (!picked.includes(TOPICS[i].id)) picked.push(TOPICS[i].id);
        bump();
      }
    },
    [bump],
  );

  const go = useCallback(
    (to: Screen) => {
      ix.current.screen = to;
      if (to === "staff" && !session.current.staffAsked) session.current.staffAsked = Date.now();
      clearDwell(ix.current);
      ix.current.activeRow = null;
      setActiveRow(null);
      setScreen(to);
      bump();
    },
    [bump],
  );

  const resetVisitor = useCallback(() => {
    // The visitor is done: a booth's kiosk records what they did (not in a Try it preview).
    if (!demoRef.current?.preview) saveVisit(session.current, demoRef.current?.booth ?? kioskBooth());
    session.current = newSession();
    // The next visitor starts without assistive mode (their own keyboard or screen reader turns it on again).
    Object.assign(ix.current, { assistive: false, warned: false });
    setAssistive(false);
    setWarn(false);
    clearTimeout(ix.current.showTimer);
    Object.assign(ix.current, { zoomed: false, zoomPart: null, holding: false, zoneSince: 0, scene: -1, showZoom: false });
    setHold(NO_HOLD);
    ix.current.screen = "hub";
    setScreen("hub");
    pickTopic(DEFAULT_TOPIC, false);
    bump();
  }, [pickTopic, bump]);

  /** Back to the idle show: the visit is cleared and the kiosk waits for the next person (Space twice). */
  const startOver = useCallback(() => {
    resetVisitor();
    const s = ix.current;
    s.present = false;
    s.lastActive = 0;
    s.lastCycle = performance.now();
    setPresent(false);
  }, [resetVisitor]);

  const updateSession = useCallback(
    (patch: Partial<Session>) => {
      Object.assign(session.current, patch);
      bump();
    },
    [bump],
  );

  const onSent = useCallback(
    (method: LeadMethod, kind: LeadKind) => {
      if (kind === "brochure") session.current.sent = method;
      else session.current.contacted = true;
      // A Try it preview is the business testing its draft: show the confirmation, but keep no lead.
      if (!demoRef.current?.preview) saveLead(session.current, method, kind, demoRef.current?.booth ?? kioskBooth());
      bump();
    },
    [bump],
  );

  // ---- Swipes: flip through topics like pages; on other screens, swipe right to go back ----
  const onSwipe = useCallback(
    (dir: SwipeDir) => {
      markPresent(performance.now());
      // Swipes only step through the rows of How it works and Specs (each lights its part). They never change topics
      // or screens: visitors pick those by holding a hand over them.
      const s = ix.current;
      const tp = TOPICS[s.topic];
      // Left / right step through Overview → Parts → Key specs (left goes on, right goes back).
      if (s.screen === "hub" && !s.zoomed && (dir === "left" || dir === "right")) {
        const at = Math.max(0, STORY.indexOf(tp.id));
        const to = STORY[at + (dir === "left" ? 1 : -1)];
        if (to) pickTopic(topicIndex(to));
        return;
      }
      if (s.screen !== "hub" || !PART_TOPICS.has(tp.id) || (dir !== "up" && dir !== "down")) return;
      const rows = demoRef.current ? (demoRef.current.sections.find((x) => x.id === tp.id)?.rows.length ?? 0) : tp.rows.length;
      const next = dir === "down" ? (s.activeRow === null ? 0 : s.activeRow + 1) : s.activeRow === null ? rows - 1 : s.activeRow - 1;
      const row = Math.min(Math.max(next, 0), rows - 1);
      s.activeRow = row;
      s.rowFromHover = false;
      setActiveRow(row);
    },
    [markPresent, pickTopic],
  );

  // ---- Hold and pinch on the model --------------------------------------------
  // Holding over the model stops it turning (and on How it works / Specs pulls the pointed part out). A pinch out
  // (fingers spreading apart) zooms in on the part nearest where the visitor points, and it stays zoomed in, with that
  // part's details on the right, until they pinch in.
  const pushHold = useCallback(() => {
    const s = ix.current;
    setHold((h) =>
      h.holding === s.holding && h.part === s.modelPart && h.zoomed === s.zoomed && h.zoomPart === s.zoomPart && h.origin === s.zoomOrigin && h.scale === s.zoomScale && h.shift[0] === s.zoomShift[0] && h.shift[1] === s.zoomShift[1]
        ? h
        : { holding: s.holding, part: s.modelPart, zoomed: s.zoomed, zoomPart: s.zoomPart, origin: s.zoomOrigin, shift: s.zoomShift, scale: s.zoomScale },
    );
  }, []);
  /** Is the point over the model's area (not just one of its parts)? */
  const overModel = (x: number, y: number, margin = { l: 0, r: 0, t: 0, b: 0 }) => {
    const zone = document.querySelector("[data-model-zone]");
    if (!zone) return false;
    const r = zone.getBoundingClientRect();
    const k = r.width / MODEL_AREA.w; // stage px → screen px
    return x >= r.left - margin.l * k && x <= r.right + margin.r * k && y >= r.top - margin.t * k && y <= r.bottom + margin.b * k;
  };
  /** Fit the zoomed part whole in the middle of the screen: scaled so it fills ZOOM_FIT, centred on ZOOM_CENTER. */
  /** Centre the zoomed part and scale it up. With `ahead`, aim at where the part will be once the model has turned
   *  (false if that can't be known yet, and nothing changes). */
  const aimZoom = useCallback((ahead = false) => {
    const s = ix.current;
    const box = s.zoomPart ? partBox(s.zoomPart, ahead) : null;
    const zone = document.querySelector("[data-model-zone]")?.getBoundingClientRect();
    if (!box || !zone) {
      if (!ahead) pushHold();
      return false;
    }
    // Screen px → stage px, then undo the current zoom to get where the part sits unzoomed.
    const k = zone.width / MODEL_AREA.w;
    const toStage = (x: number, y: number) => [MODEL_AREA.x + (x - zone.left) / k, MODEL_AREA.y + (y - zone.top) / k];
    const [l, t] = toStage(box.l, box.t);
    const [r, b] = toStage(box.r, box.b);
    const [tx, ty] = s.zoomShift, sc = s.zoomScale;
    const L = (l - tx) / sc, T = (t - ty) / sc, R = (r - tx) / sc, B = (b - ty) / sc;
    const scale = Math.min(Math.max(Math.min(ZOOM_FIT.w / Math.max(R - L, 1), ZOOM_FIT.h / Math.max(B - T, 1)), 1), ZOOM_MAX);
    s.zoomScale = scale;
    s.zoomShift = [ZOOM_CENTER.x - scale * ((L + R) / 2), ZOOM_CENTER.y - scale * ((T + B) / 2)];
    s.zoomOrigin = "0px 0px";
    pushHold();
    return true;
  }, [pushHold]);
  /** Zoom in on the part nearest (x, y). Only on the topics whose parts come apart (How it works, Specs). */
  /** Zoom in on a named part (a pinch near it, or picking its row on the side). */
  const zoomOnPart = useCallback((part: string) => {
    const s = ix.current;
    if (s.zoomed || s.screen !== "hub" || !PART_TOPICS.has(TOPICS[s.topic].id)) return false;
    if (demoRef.current?.gestureText?.parts[part]?.off?.includes("pinch")) return false; // pinch removed for this part
    s.zoomed = true;
    s.zoomPart = part;
    s.zoomShift = [0, 0];
    s.zoomScale = 1;
    // The model turns to an angle where the part is easy to see while the part moves to the centre of the model area
    // and scales up, all at once. (The sample earbud can't say where the part will end up, so there the part moves to
    // the centre once the turn has settled.) Nothing moves after that until the visitor zooms out.
    if (!aimZoom(true)) {
      pushHold();
      window.setTimeout(() => { if (ix.current.zoomed && ix.current.zoomPart === part) aimZoom(); }, ZOOM_TURN_MS);
    }
    if (!session.current.zoomed.includes(part)) session.current.zoomed.push(part);
    return true;
  }, [aimZoom, pushHold]);
  const zoomIn = useCallback((x: number, y: number) => {
    const s = ix.current;
    if (s.zoomed || s.screen !== "hub" || !PART_TOPICS.has(TOPICS[s.topic].id) || !overModel(x, y, ZOOM_MARGIN)) return false;
    const near = nearestPart(x, y);
    if (!near) return false;
    return zoomOnPart(near.part);
  }, [zoomOnPart]);
  /** The idle show: zoom in on a part (the rest fades back), or back out to the whole product (part null). Moving
   *  from one part to the next pulls back out first, then goes in again. */
  const showZoom = useCallback((part: string | null) => {
    const s = ix.current;
    clearTimeout(s.showTimer);
    const zoomTo = (p: string) => {
      Object.assign(s, { showZoom: true, zoomed: true, zoomPart: p, zoomShift: [0, 0], zoomScale: 1 });
      // Turn and zoom together, as for a visitor (the sample earbud turns first, then zooms).
      if (aimZoom(true)) return;
      pushHold();
      s.showTimer = setTimeout(() => { if (s.showZoom && s.zoomPart === p) aimZoom(); }, ZOOM_TURN_MS);
    };
    if (s.zoomed) {
      Object.assign(s, { showZoom: false, zoomed: false, zoomPart: null });
      pushHold();
      if (part) s.showTimer = setTimeout(() => { if (!s.present) zoomTo(part); }, 1000);
    } else if (part) s.showTimer = setTimeout(() => { if (!s.present) zoomTo(part); }, 300);
  }, [aimZoom, pushHold]);
  const zoomOut = useCallback(() => {
    const s = ix.current;
    if (!s.zoomed) return false;
    s.zoomed = false;
    s.zoomPart = null;
    pushHold();
    return true;
  }, [pushHold]);
  const updateHold = useCallback((x: number, y: number, source: "hand" | "mouse", now: number) => {
    const s = ix.current;
    const inside = s.screen === "hub" && overModel(x, y);
    clearTimeout(s.leaveTimer);
    if (inside) {
      if (!s.zoneSince) s.zoneSince = now;
      s.zoneLeft = 0;
    } else if (s.zoneSince) {
      if (!s.zoneLeft) s.zoneLeft = now;
      if (now - s.zoneLeft > HOLD_GRACE_MS) s.zoneSince = 0;
      // A mouse that stops moving off the model still lets go once the grace time is up.
      else s.leaveTimer = setTimeout(() => updateHoldRef.current(x, y, source, performance.now()), HOLD_GRACE_MS - (now - s.zoneLeft) + 20);
    }
    s.holding = !!s.zoneSince && now - s.zoneSince >= HOLD_MS[source];
    // A pointer that comes to rest on the model before the hold time is up still holds once it is.
    if (inside && !s.holding) s.leaveTimer = setTimeout(() => updateHoldRef.current(x, y, source, performance.now()), HOLD_MS[source] - (now - s.zoneSince) + 20);
    pushHold();
  }, [pushHold]);
  const updateHoldRef = useRef(updateHold);
  useEffect(() => {
    updateHoldRef.current = updateHold;
  }, [updateHold]);
  /** The pointer is gone (hand out of view, mouse left). A zoom stays until the visitor pinches in. */
  const releaseHold = useCallback(() => {
    const s = ix.current;
    s.zoneSince = 0;
    s.holding = false;
    s.pinch = [newPinch(), newPinch()];
    pushHold();
  }, [pushHold]);
  // A new topic or screen starts un-zoomed.
  useEffect(() => {
    const s = ix.current;
    s.zoomed = false;
    s.zoomPart = null;
    pushHold();
  }, [topic, screen, pushHold]);

  // ---- Pointing: whatever the hand (or mouse) is over ------------------------
  // Hands press things by holding still over them (dwell); the mouse only dwells on topics and clicks the rest.
  const pointAt = useCallback((x: number, y: number, source: "hand" | "mouse", now: number) => {
    const s = ix.current;
    const hit = document.elementFromPoint(x, y);
    let target = (hit?.closest("[data-dwell]") as HTMLElement | null) ?? null;
    if (target && (target.hasAttribute("data-current") || (source === "mouse" && !target.hasAttribute("data-dwell-mouse")))) target = null;
    if (target) s.dwellHit = now;
    else if (source === "hand" && s.dwellEl && now - s.dwellHit < HAND_GRACE_MS) target = s.dwellEl;
    if (target !== s.dwellEl) {
      clearDwell(s);
      if (target) {
        s.dwellEl = target;
        s.dwellSince = now;
        const ms = Number(target.dataset.dwell) || 1000;
        target.style.setProperty("--dwell", `${ms}ms`);
        target.setAttribute("data-dwelling", "");
        cursorRef.current?.style.setProperty("--dwell", `${ms}ms`);
      }
    }
    const cursor = cursorRef.current;
    cursor?.toggleAttribute("data-over", !!target);
    cursor?.toggleAttribute("data-dwelling", !!target && !s.dwellFired);
    updateHold(x, y, source, now);

    // In swipe mode a hand picks rows by swiping, so its pointer doesn't also hover them.
    if (source === "hand" && swipeModeRef.current) return;

    // A part of the model under the pointer (sample earbud slices, or the uploaded model's 3D view).
    let part: string | null = hit?.closest("[data-model-part]")?.getAttribute("data-model-part") ?? null;
    if (!part && hit instanceof HTMLCanvasElement && hit.hasAttribute("data-live-model")) part = livePickers.get(hit)?.(x, y) ?? null;
    // Steady the highlight: a new part (or leaving the parts) only takes over once the pointer has stayed on it a
    // moment, so a hand wobbling on the edge between two parts doesn't make them flicker.
    // A part whose hover the business removed doesn't light up.
    if (part && demoRef.current?.gestureText?.parts[part]?.off?.includes("hover")) part = null;
    if (part !== s.partCand) {
      s.partCand = part;
      s.partSince = now;
    }
    if (part !== s.modelPart && now - s.partSince >= (part ? PART_SETTLE_MS : PART_LEAVE_MS)[source === "hand" ? 0 : 1]) {
      s.modelPart = part;
      setModelPart(part);
    } else if (part !== s.modelPart) {
      clearTimeout(s.partTimer);
      s.partTimer = setTimeout(() => {
        if (ix.current.partCand === part && ix.current.modelPart !== part) {
          ix.current.modelPart = part;
          setModelPart(part);
        }
      }, (part ? PART_SETTLE_MS : PART_LEAVE_MS)[source === "hand" ? 0 : 1] - (now - s.partSince) + 10);
    }

    const rowEl = hit?.closest("[data-row]");
    const row = rowEl ? Number(rowEl.getAttribute("data-row")) : null;
    if (row !== null ? row !== s.activeRow : s.rowFromHover && s.activeRow !== null) {
      s.activeRow = row;
      s.rowFromHover = row !== null;
      setActiveRow(row);
    }
    if (part !== null || !s.holding) pushHold();
  }, [updateHold, pushHold]);

  const pointerGone = useCallback(() => {
    const s = ix.current;
    clearDwell(s);
    cursorRef.current?.removeAttribute("data-over");
    cursorRef.current?.removeAttribute("data-dwelling");
    if (s.rowFromHover && s.activeRow !== null) {
      s.activeRow = null;
      setActiveRow(null);
    }
    clearTimeout(s.partTimer);
    s.partCand = null;
    if (s.modelPart) {
      s.modelPart = null;
      setModelPart(null);
    }
    releaseHold();
  }, [releaseHold]);

  // ---- Hand input -------------------------------------------------------
  const onHand = useCallback(
    (hand: HandFrame | null) => {
      const s = ix.current;
      const now = performance.now();
      const cursor = cursorRef.current;

      const dbg = debugRef.current;
      if (dbg.on) {
        dbg.frames++;
        if (hand) dbg.handFrames++;
        if (now - dbg.since >= 1000) {
          // SIZE and REACH: the hand's size in the camera and the arm movement needed (100% = as at a laptop), for
          // tuning REACH_HANDS at a new setup.
          dbg.stats = `${Math.round((dbg.frames * 1000) / (now - dbg.since))} FPS · HAND ${Math.round((100 * dbg.handFrames) / Math.max(dbg.frames, 1))}% · SIZE ${s.handSize.toFixed(2)} · REACH ${Math.round(s.reach * 100)}%`;
          dbg.since = now;
          dbg.frames = dbg.handFrames = 0;
        }
      }

      // While teaching, frames go to the teach screen instead.
      const teach = teachSink.current;
      if (teach) teach(now, hand ? hand.palmX * hand.aspect : null, hand ? hand.palmY : null);
      // Swipes are only read on How it works / Specs; everywhere else the hand just points.
      const swiping = swipeModeRef.current && s.screen === "hub" && PART_TOPICS.has(TOPICS[s.topic].id);

      // Nobody using the kiosk: hands passing by are ignored until one is raised and held up (RAISE_MS).
      if (hand && !s.present && !teach) {
        const lm = hand.landmarks;
        const size = Math.hypot((lm[9].x - lm[0].x) * hand.aspect, lm[9].y - lm[0].y);
        const upright = lm[12].y < lm[0].y - size * 1.2 && lm[8].y < lm[0].y - size;
        if (size < RAISE_MIN_SIZE || !upright || hand.palmY > RAISE_MAX_Y) {
          s.raiseSince = 0;
          setRaising(false);
          return;
        }
        if (!s.raiseSince) s.raiseSince = now;
        setRaising(true);
        if (now - s.raiseSince < RAISE_MS) return;
      }
      s.raiseSince = 0;
      setRaising(false);
      if (!hand) {
        const swipe = teach || !swiping ? null : swipes.current?.lost(now);
        if (swipe && now >= s.actionQuiet) {
          onSwipe(swipe.dir);
          s.actionQuiet = now + ACTION_QUIET_MS;
        }
        if (s.hasPos) {
          s.hasPos = false;
          s.trail = [];
          trailRef.current?.setAttribute("points", "");
          cursor?.style.setProperty("opacity", "0");
          pointerGone();
          setHandVisible(false);
        }
        return;
      }

      if (!swipes.current) swipes.current = new SwipeDetector(loadSwipeOptions());
      const swipe = teach || !swiping ? null : swipes.current.push(now, hand.palmX * hand.aspect, hand.palmY);
      if (swipe && now >= s.actionQuiet) {
        onSwipe(swipe.dir);
        s.actionQuiet = now + ACTION_QUIET_MS;
      }

      if (dbg.on && swiping) { // pointing: the pinch line below
        if (swipe) dbg.last = `${swipe.dir.toUpperCase()} (dx ${swipe.dx.toFixed(2)}, dy ${swipe.dy.toFixed(2)})`;
        const miss = swipes.current.miss;
        const text = swiping ? `${dbg.stats} · LAST: ${dbg.last}${miss ? ` · MISSED: ${miss}` : ""}` : `POINT · ${dbg.stats}`;
        if (text !== dbg.text) {
          dbg.text = text;
          setDebug(text);
        }
      }

      const e = edgeOf(hand.palmX, hand.palmY);
      if (e !== s.edge) {
        s.edge = e;
        s.edgeSince = now;
      }
      if (now - s.edgeSince >= EDGE_WARN_MS) setEdge(s.edge);

      // How far away the visitor is: the hand's size in the camera. Wrist to middle knuckle shrinks when the hand tips
      // toward the camera (as it does when pointing), so the palm's width stands in if it says the hand is bigger.
      // Averaged over the first REACH_LEARN_MS the hand is in view, then held until it leaves (a hand that comes back
      // is measured fresh), so the reach doesn't change while someone is aiming.
      const lm = hand.landmarks;
      const length = Math.hypot((lm[9].x - lm[0].x) * hand.aspect, lm[9].y - lm[0].y);
      const width = Math.hypot((lm[17].x - lm[5].x) * hand.aspect, lm[17].y - lm[5].y) * PALM_TO_LENGTH;
      const size = Math.max(length, width);
      if (!s.hasPos) {
        s.handSeenAt = now;
        s.handSize = 0;
        s.handSizeN = 0;
      }
      if (now - s.handSeenAt < REACH_LEARN_MS || !s.handSizeN) {
        s.handSizeN++;
        s.handSize += (size - s.handSize) / s.handSizeN; // running average
      }

      // The on-screen pointer follows the index fingertip, within a box sized to the visitor's distance (REACH_HANDS),
      // centred in the camera's view. Far away (a small hand), the box is smaller, so a shorter movement crosses the
      // screen, but never more than REACH_MAX_BOOST times shorter than at a laptop.
      const full = 1 - HAND_MARGIN * 2;
      const span = Math.min(Math.max(s.handSize * REACH_HANDS, full / REACH_MAX_BOOST), full);
      s.reach = span / full;
      const tx = Math.min(Math.max((hand.x - 0.5) / span + 0.5, 0), 1) * window.innerWidth;
      const ty = Math.min(Math.max((hand.y - 0.5) / span + 0.5, 0), 1) * window.innerHeight;
      if (!s.hasPos) {
        s.x = tx;
        s.y = ty;
        s.hasPos = true;
        pointerGone(); // a hand takes over from the mouse
        setHandVisible(true);
      }
      // Steady when aiming, quick when moving: the smoothing depends on how far the pointer is from where the hand
      // points (see POINTER_GAP_FAST).
      const gap = Math.hypot(tx - s.x, ty - s.y) / Math.max(window.innerWidth, 1);
      const follow = POINTER_SLOW + (POINTER_FAST - POINTER_SLOW) * Math.min(gap / POINTER_GAP_FAST, 1);
      s.x += (tx - s.x) * follow;
      s.y += (ty - s.y) * follow;
      markPresent(now);

      if (teach) return;
      if (cursor) {
        cursor.style.opacity = "1";
        cursor.style.transform = `translate(${s.x}px, ${s.y}px)`;
      }
      s.trail.push([s.x, s.y]);
      if (s.trail.length > TRAIL_LEN) s.trail.shift();
      trailRef.current?.setAttribute("points", s.trail.map((p) => p.join(",")).join(" "));
      pointAt(s.x, s.y, "hand", now);

      // Pinch: spreading the thumb and index fingertips apart zooms in on the nearest part (as on a touchscreen) and it
      // stays zoomed; bringing them back together, and keeping them together for a moment, zooms out. Measured in hand
      // sizes so it works near and far from the camera. A hand that's moving, turning, near the edge of the camera's
      // view or leaving it never counts, so taking the hand away doesn't close the zoom.
      // Either hand can pinch: the pointing hand, or the visitor's other hand while the pointing hand holds still on a
      // part (then the zoom goes where the pointer is).
      if (swiping) return;
      const fire = (open: boolean, x: number, y: number) => {
        if (now < s.pinchQuiet || now < s.actionQuiet) return false;
        const fired = open ? zoomIn(x, y) : zoomOut();
        if (fired) {
          s.pinch = [newPinch(), newPinch()];
          s.pinchQuiet = now + PINCH_QUIET_MS;
          s.actionQuiet = now + ACTION_QUIET_MS;
        }
        return fired;
      };
      pinchStep(s.pinch[0], hand.landmarks, hand.palmX, hand.palmY, hand.aspect, now, s.x, s.y, s.zoomed, true, fire);
      if (hand.other) {
        s.otherSeen = now;
        pinchStep(s.pinch[1], hand.other.landmarks, hand.other.palmX, hand.other.palmY, hand.aspect, now, s.x, s.y, s.zoomed, false, fire);
      } else if (now - s.otherSeen > OTHER_LOST_MS) s.pinch[1] = newPinch();
      if (dbg.on) {
        const o = hand.other ? `2ND HAND: ZOOM · SPREAD ${s.pinch[1].spread.toFixed(1)}` : hand.otherIgnored ? `2ND HAND IGNORED (${hand.otherIgnored === "far" ? "TOO FAR APART" : "SIZE DIFFERS"})` : "2ND HAND: NONE";
        const text = `POINT · ${dbg.stats} · SPREAD ${s.pinch[0].spread.toFixed(1)} · ${o}${s.zoomed ? " · ZOOMED" : ""}`;
        if (text !== dbg.text) {
          dbg.text = text;
          setDebug(text);
        }
      }
    },
    [onSwipe, pointAt, pointerGone, markPresent, zoomIn, zoomOut],
  );

  const status = useHandTracking(videoRef, camCanvasRef, onHand, ACCENT, cameraOn, cameraId);
  const camOk = status !== "off" && status !== "no-camera" && status !== "error";

  // Staff: C + N moves hand tracking to the next camera (an external webcam, say) and remembers it on this machine.
  // The camera's name shows for a moment so staff can see which one they're on.
  const switchCamera = useCallback(async () => {
    let text = "ONLY ONE CAMERA FOUND";
    try {
      const next = await nextCamera(videoRef.current);
      if (next) {
        saveCameraId(next.id);
        setCameraId(next.id);
        text = `CAMERA: ${next.label}`;
      }
    } catch {
      text = "COULDN'T LIST CAMERAS";
    }
    setCamNotice(text);
    clearTimeout(camNoticeTimer.current);
    camNoticeTimer.current = setTimeout(() => setCamNotice(null), CAM_NOTICE_MS);
  }, []);

  const toggleSwipeMode = useCallback(() => {
    const on = !swipeModeRef.current;
    swipeModeRef.current = on;
    pointerGone();
    cursorRef.current?.style.setProperty("opacity", "0");
    if (!on) setTeaching(false);
    setSwipeMode(on);
  }, [pointerGone]);

  const onTeachClose = useCallback((result: TeachResult) => {
    if (result) {
      const options = result === "reset" ? null : result;
      saveSwipeOptions(options);
      swipes.current = new SwipeDetector(options ?? DEFAULT_SWIPE);
    }
    setTeaching(false);
  }, []);

  // ---- Mouse / touch / keys -------------------------------------------------
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const now = performance.now();
      // While the idle show plays, a mouse just moving (say, the presenter's) doesn't count as a visitor: a click, a
      // touch or a raised hand does. Once someone is using the kiosk, moving the mouse keeps them here.
      if (!ix.current.present && e.pointerType === "mouse") return;
      markPresent(now);
      if (ix.current.hasPos || e.pointerType === "touch") return; // a tracked hand takes priority
      pointAt(e.clientX, e.clientY, "mouse", now);
    };
    const down = (e: PointerEvent) => {
      const now = performance.now();
      markPresent(now);
      // Taps: pick the row or model part under the finger (touch has no hover).
      if (e.pointerType === "touch") pointAt(e.clientX, e.clientY, "mouse", now);
    };
    // Staff shortcuts are chords on C (held) so a visitor can't trigger them by accident:
    // C + Space camera on/off · C + Option/Alt + Space camera view · C + N next camera · C + S swipe mode.
    // Space twice: start over.
    const held = new Set<string>();
    const up = (e: KeyboardEvent) => held.delete(e.code);
    const blur = () => held.clear();
    const key = (e: KeyboardEvent) => {
      const target = e.target as Element;
      if (target.closest("input, textarea")) {
        // Typing in a field (a name, an email): someone is here. Only Tab out of it counts as keyboard navigation
        // (assistive mode): someone who clicked the field and types keeps the kiosk exactly as before.
        if (e.key === "Tab") atSignal();
        else if (ix.current.present) markPresent(performance.now());
        return;
      }
      // Staff shortcuts (full screen, camera…) don't count as a visitor, so they don't stop the idle show. The arrow
      // keys act as swipes, which do.
      held.add(e.code);
      // Keyboard and screen readers: Tab, Enter on a button, or Escape from something focused is a visitor using a
      // keyboard (assistive mode). Staff keys (C chords, Space twice on the page, d, f, r, t) never count.
      const control = !!target.closest('button, a[href], [role="button"], summary, select');
      const onPage = target === document.body || target === document.documentElement;
      if (e.key === "Tab" || (e.key === "Enter" && control) || (e.key === "Escape" && !onPage)) atSignal();
      // Space on a button reached by keyboard or screen reader presses it, as in any page (it doesn't count toward
      // the staff's Space twice). Anywhere else (the page itself, as staff use it), Space works as before.
      if (e.code === "Space" && control && ix.current.assistive && !held.has("KeyC")) {
        ix.current.lastSpace = 0;
        return;
      }
      // Space twice quickly (without C): start over, back to the idle show.
      if (e.code === "Space" && !held.has("KeyC") && !e.repeat) {
        e.preventDefault();
        const t = performance.now();
        if (t - ix.current.lastSpace < RESET_KEY_MS) {
          ix.current.lastSpace = 0;
          startOver();
        } else ix.current.lastSpace = t;
        return;
      }
      if (held.has("KeyC") && e.code === "Space") {
        e.preventDefault();
        if (e.altKey) setShowSelf((v) => !v);
        else setCameraOn((v) => !v);
        return;
      }
      if (held.has("KeyC") && e.code === "KeyN") {
        e.preventDefault();
        if (!e.repeat) switchCamera(); // holding the keys down doesn't flick through every camera
        return;
      }
      if (held.has("KeyC") && e.code === "KeyS") {
        e.preventDefault();
        toggleSwipeMode();
        return;
      }
      if (KEY_DIRS[e.key] && !teachSink.current) onSwipe(KEY_DIRS[e.key]); // arrow keys act like swipes
      // Single-letter staff keys are off while a keyboard or screen reader visitor is here (they'd press them by
      // accident while typing or reading); the C chords and Space twice still work.
      const letters = !ix.current.assistive;
      if (letters && e.key === "t" && swipeModeRef.current) {
        setHasSaved(hasSavedSwipeOptions());
        setTeaching((v) => !v);
      }
      if (e.key === "Escape") {
        setTeaching(false);
        // Zoomed in on a part: Escape zooms back out (the keyboard's pinch).
        if (ix.current.zoomed && !ix.current.showZoom) zoomOut();
      }
      if (letters && e.key === "d") {
        const dbg = debugRef.current;
        dbg.on = !dbg.on;
        dbg.text = "";
        setDebug(dbg.on ? `LAST: ${dbg.last}` : null);
      }
      if (letters && e.key === "r") resetVisitor(); // staff: start fresh for the next visitor
      if (letters && e.key === "f") {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
      }
    };
    // Trackpad pinch (the browser reports it as a wheel with Ctrl) or the scroll wheel: up / spread zooms in on the part
    // nearest the pointer, down / pinch zooms back out.
    const wheel = (e: WheelEvent) => {
      const s = ix.current;
      if (s.screen !== "hub" || (!s.zoomed && !overModel(e.clientX, e.clientY))) return;
      e.preventDefault();
      const now = performance.now();
      markPresent(now);
      if (now - s.wheelAt > 300) s.wheelAcc = 0;
      s.wheelAt = now;
      s.wheelAcc += e.deltaY * (e.ctrlKey ? 5 : 1);
      if (s.wheelAcc <= -WHEEL_STEP && zoomIn(e.clientX, e.clientY)) s.wheelAcc = 0;
      else if (s.wheelAcc >= WHEEL_STEP && zoomOut()) s.wheelAcc = 0;
    };
    // Touchscreen: a finger on the model holds it; two fingers spreading apart zoom in, pinching together zooms out.
    let touchTimer: ReturnType<typeof setTimeout> | undefined;
    const touchDist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const touchMid = (t: TouchList) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2] as const;
    const touchStart = (e: TouchEvent) => {
      const s = ix.current;
      const t = e.touches[0];
      if (s.screen !== "hub" || (!s.zoomed && !overModel(t.clientX, t.clientY))) return;
      clearTimeout(touchTimer);
      s.zoneSince = performance.now() - HOLD_MS.mouse;
      s.holding = true;
      if (e.touches.length >= 2) s.touchD0 = touchDist(e.touches);
      pushHold();
    };
    const touchMove = (e: TouchEvent) => {
      const s = ix.current;
      if (e.touches.length < 2 || !s.touchD0) return;
      e.preventDefault();
      const ratio = touchDist(e.touches) / s.touchD0;
      if (ratio > TOUCH_IN && zoomIn(...touchMid(e.touches))) s.touchD0 = touchDist(e.touches);
      else if (ratio < TOUCH_OUT && zoomOut()) s.touchD0 = touchDist(e.touches);
    };
    const touchEnd = (e: TouchEvent) => {
      const s = ix.current;
      if (e.touches.length < 2) s.touchD0 = 0;
      if (e.touches.length === 0 && s.holding) touchTimer = setTimeout(releaseHold, 1500);
    };
    window.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: false });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down);
    // Keyboard and screen readers: focus that moves without a press of the mouse, a finger or a pen (Tab, VoiceOver's
    // cursor), and a button pressed without one (Enter, Space, VoiceOver's VO+Space: a click with detail 0) turn on
    // assistive mode. Our own focus moves (to a new screen's heading) and a hand's dwell don't.
    const pressed = () => { ix.current.lastPointer = performance.now(); };
    const away = (e: FocusEvent) => { if (e.target === window) ix.current.windowAway = true; };
    const back = () => { setTimeout(() => { ix.current.windowAway = false; }, 100); };
    const focusIn = (e: FocusEvent) => {
      const s = ix.current;
      if (isQuietFocus() || s.windowAway || performance.now() - s.lastPointer < 600) return;
      // A text field taking focus isn't enough on its own (Tab into it already counts, above).
      if ((e.target as Element).closest?.("input, textarea, select")) return;
      atSignal();
    };
    const click = (e: MouseEvent) => { if (e.detail === 0 && !ix.current.dwellClick) atSignal(); };
    window.addEventListener("pointerdown", pressed, true);
    window.addEventListener("blur", away);
    window.addEventListener("focus", back);
    document.addEventListener("focusin", focusIn);
    document.addEventListener("click", click, true);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    document.documentElement.addEventListener("pointerleave", pointerGone);
    return () => {
      window.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("blur", away);
      window.removeEventListener("focus", back);
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("click", click, true);
      clearTimeout(touchTimer);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      document.documentElement.removeEventListener("pointerleave", pointerGone);
    };
  }, [pointAt, pointerGone, onSwipe, markPresent, resetVisitor, startOver, toggleSwipeMode, switchCamera, zoomIn, zoomOut, pushHold, releaseHold, atSignal]);

  // ---- Frame loop: dwell, time per topic, attract loop, reset, explode easing ----
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let cur = topicExplode(ix.current.topic);

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const s = ix.current;
      const dt = Math.min(now - last, 100);
      last = now;

      // Held long enough over something: press it.
      const dwellKey = !!s.dwellEl?.hasAttribute("data-dwell-key");
      if (s.dwellEl && !s.dwellFired && (dwellKey || now >= s.actionQuiet) && now - s.dwellSince >= (Number(s.dwellEl.dataset.dwell) || 1000)) {
        const el = s.dwellEl;
        if (!dwellKey) s.actionQuiet = now + ACTION_QUIET_MS;
        if (el.hasAttribute("data-dwell-repeat")) {
          // Keys like Delete keep pressing while the hand stays on them (a little slower after the first press).
          s.dwellSince = now + 250;
          el.removeAttribute("data-dwelling");
          requestAnimationFrame(() => { if (ix.current.dwellEl === el) el.setAttribute("data-dwelling", ""); });
        } else {
          s.dwellFired = true;
          el.removeAttribute("data-dwelling");
          cursorRef.current?.removeAttribute("data-dwelling");
        }
        s.dwellClick = true; // a hand's press, not a keyboard's or a screen reader's
        el.click();
        s.dwellClick = false;
      }

      const idle = now - s.lastActive;
      // Zoomed in on a part: it stays until the visitor pinches in, even with no hand or finger in view, so they still
      // count as here (no attract loop, no reset) unless nobody has been seen for a long while.
      // (The idle show's own zoom doesn't count: the show carries on to the next part.)
      if (s.zoomed && !s.showZoom && idle < ZOOM_ABANDON_MS) {
        s.lastCycle = now;
        // Insights: time zoomed in on a part counts as looking at it.
        if (s.zoomPart && idle < PRESENT_MS) session.current.partMs[s.zoomPart] = (session.current.partMs[s.zoomPart] ?? 0) + dt;
      } else if (s.present) {
        if (s.screen === "hub") {
          const id = TOPICS[s.topic].id;
          session.current.time[id] = (session.current.time[id] ?? 0) + dt;
          // Insights: the part the visitor is pointing at.
          if (s.modelPart) session.current.partMs[s.modelPart] = (session.current.partMs[s.modelPart] ?? 0) + dt;
        }
        const limit = s.assistive ? AT_PRESENT_MS : PRESENT_MS;
        if (s.assistive && !s.warned && idle > limit - AT_WARN_MS) {
          // Keyboard / screen reader: a spoken warning, with time to answer (any key or button keeps the visit).
          s.warned = true;
          announce("Are you still there? Press any button in the next 30 seconds to keep your visit.");
          setWarn(true);
        }
        if (idle > limit) {
          s.present = false;
          s.lastCycle = now;
          setPresent(false);
          setWarn(false);
        }
      } else if (s.screen === "hub") {
        // Nobody here (no hand, touch or mouse for PRESENT_MS): play the idle show, built from the demo's own content.
        // A visit left unfinished is still cleared after RESET_MS, below; the show just doesn't wait for it.
        // Only ever about the demo that's loaded (its own words and its model's parts); with none loaded yet, it waits.
        const shown = demoRef.current;
        const scenes = shown ? attractScenes(shown) : [];
        if (scenes.length && (s.scene < 0 || s.scene >= scenes.length || now - s.lastCycle > scenes[s.scene].ms)) {
          s.scene = s.scene < 0 ? 0 : (s.scene + 1) % scenes.length;
          s.lastCycle = now;
          const scene = scenes[s.scene];
          pickTopic(topicIndex(scene.topic), false);
          // A Parts scene lights its part (and row); the others light nothing.
          s.activeRow = scene.row ?? null;
          setActiveRow(scene.row ?? null);
          setAttractScene(scene);
          // Parts: zoom in on that part; every other scene shows the whole product.
          // (With Reduce Motion on, the show stays on the whole product.)
          showZoom(scene.kind === "part" && !matchMedia("(prefers-reduced-motion: reduce)").matches ? (scene.part ?? null) : null);
        }
      }
      if (session.current.start && !s.present && !(s.zoomed && !s.showZoom && idle < ZOOM_ABANDON_MS) && idle > (s.screen !== "hub" ? RESET_STAFF_MS : RESET_MS)) {
        s.lastCycle = now;
        resetVisitor();
      }

      const target = topicExplode(s.topic);
      if (cur !== target) {
        cur += (target - cur) * (1 - Math.exp(-dt / 1000 / TAU_EXPLODE));
        if (Math.abs(target - cur) < 0.003) cur = target;
        setExplode(Math.round(cur * 1000) / 1000);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pickTopic, resetVisitor, showZoom]);

  // ---- Fit the 1280×720 artboard to any screen -----------------------------
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const tip = camOk && handVisible && edge ? EDGE_TIPS[edge] : null;
  const guide = !present
    ? {
        title: camOk ? "RAISE A HAND TO START" : "TOUCH A TOPIC TO START",
        sub: "Pick what you want to know, in any order",
      }
    : !camOk
      ? { title: "TOUCH A BUTTON", sub: "The tabs below open the other pages" }
      : swipeMode
        ? { title: "SWIPE LEFT TO EXPLORE", sub: "Right goes back · up or down through parts" }
        : { title: "HOVER ON A BUTTON TO PRESS IT", sub: "The tabs below open the other pages" };

  // In Explore the parts (Parts, Key specs), tell visitors the rows respond.
  const partTopic = present && PART_TOPICS.has(TOPICS[topic].id);
  const rowGuide = !partTopic
    ? guide
    : !camOk
      ? { title: "SPREAD TWO FINGERS ON A PIECE TO ZOOM", sub: TOPICS[topic].id === "how" ? "Pinch them together, or scroll down, to zoom back out · or tap a row to see its piece" : "Pinch them together, or scroll down, to zoom back out" }
      : swipeMode
        ? { title: handVisible ? "SWIPE UP OR DOWN THROUGH PARTS" : "RAISE A HAND, THEN SWIPE", sub: "Swipe right to go back" }
        : { title: "SPREAD FINGERS ON A PIECE TO ZOOM", sub: TOPICS[topic].id === "how" ? "Pinch them together to zoom back out · or hold a hand over a row to see its piece" : "Pinch them together to zoom back out" };
  // On a part: tell the visitor about the pinch, and how to get back out of a zoom.
  const pinchGuide = !partTopic
    ? null
    : hold.zoomed
      ? { title: "PINCH AND HOLD TO ZOOM OUT", sub: camOk ? "Thumb and finger, on either hand" : "Pinch two fingers together, or scroll down" }
      : hold.holding
        ? { title: "SPREAD FINGERS TO ZOOM IN", sub: camOk ? "Thumb and finger apart, on this hand or your other one" : "Spread two fingers near a part, or scroll up" }
        : null;
  const hubGuide = pinchGuide ?? rowGuide;
  // The camera view carries the hand instruction (in place of a separate pill): one short line, or a nudge when the
  // hand nears the edge of the camera's view. Off the topic screens it's the plain press hint.
  const camShown = camOk && ((present && showSelf) || teaching);
  const camHint = tip ?? (screen === "hub" ? hubGuide.title : guide.title);
  const camHintText = camHint.charAt(0) + camHint.slice(1).toLowerCase();

  // The business's design system, if it uploaded one (portal: Design system): colours, font and corners.
  const theme = demo?.theme;
  const accent = theme ? safeTheme(theme).theme.accent : ACCENT;
  useEffect(() => { loadThemeFont(theme?.font); }, [theme?.font]);

  const s = view;
  return (
    <DemoContext.Provider value={demo ?? (preview ? EMPTY_PREVIEW : null)}>
    <ModelFileContext.Provider value={liveFile}>
    <KioskA11yContext.Provider value={a11y}>
    <main className={styles.viewport}>
      <div className={styles.stage} style={{ transform: `scale(${scale})`, ...themeVars(theme) }}>
        {preview && (
          <div className={styles.previewTag}>
            PREVIEW · NOT PUBLISHED
            <button type="button" className={styles.previewExit} onClick={exitPreview} title="Close this preview and go back to editing">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              EXIT PREVIEW
            </button>
          </div>
        )}

        {loading && (
          <div className={styles.loadingScreen} role="status" aria-live="polite">
            <span className={styles.loadingSpinner} aria-hidden="true" />
            <span className={styles.loadingTitle}>LOADING THE DEMO</span>
            <span className={styles.loadingSub}>{demoLoaded ? "Bringing in the 3D model…" : "One moment…"}</span>
          </div>
        )}
        {!loading && screen === "hub" && (
          <Hub
            raising={!present && raising}
            raiseMs={RAISE_MS}
            topic={topic}
            onPick={(i) => pickTopic(i)}
            activeRow={activeRow}
            modelPart={modelPart}
            hold={hold}
            onRow={(i) => {
              ix.current.activeRow = i;
              ix.current.rowFromHover = false;
              setActiveRow(i);
              // Picking a row on the side (a tap, a click, or holding a hand over it) zooms in on the part it's about.
              const d = demoRef.current;
              const row = d?.sections.find((x) => x.id === TOPICS[ix.current.topic].id)?.rows[i];
              // In natural order, so a row about copies ("Pistons") goes to the first one (Piston 1).
              const names = (d?.model ? (d.model.partNames ?? Object.keys(d.model.parts)) : []).slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
              const part = row ? matchPart(row.a, names) : null;
              if (part) zoomOnPart(part);
            }}
            explode={explode}
            accent={accent}
            guide={{ ...hubGuide, sub: tip ?? hubGuide.sub, tip: !!tip }}
            hintInCamera={camShown}
            attract={!present}
            attractScene={present ? null : attractScene}
            onTeam={() => go("staff")}
            onBrochure={() => go("brochure")}
            onContact={() => go("reach")}
            onStart={() => atSignal(true)}
            onZoomOut={() => zoomOut()}
          />
        )}

        {screen === "reach" && (
          <ReachOut onNow={() => go("staff")} onLater={() => go("contact")} onBack={() => go("hub")} />
        )}
        {screen === "staff" && (
          <Team session={s} onChange={updateSession} onSent={onSent} onBack={() => go("hub")} accent={accent} />
        )}
        {screen === "brochure" && (
          <Brochure session={s} onChange={updateSession} onSent={onSent} onBack={() => go("hub")} accent={accent} />
        )}
        {screen === "contact" && (
          <Contact session={s} onChange={updateSession} onSent={onSent} onBack={() => go("hub")} onBrochure={() => go("brochure")} accent={accent} />
        )}

        {/* Screen readers only, near the end of a keyboard / screen reader visit (not drawn). */}
        {warn && <button type="button" className="sr-only" onClick={() => atSignal()}>Keep my visit</button>}

        {/* Staff shortcuts (C + key chords) still work; no on-screen icon, so visitors aren't distracted by it. */}
        {debug && <div className={styles.debugLine}>{debug}</div>}
        {camNotice && <div className={styles.camNotice}>{camNotice}</div>}

        <div
          className={teaching && camOk ? `${styles.cam} ${styles.camTeach}` : styles.cam}
          // Only for hand tracking (no controls): hidden from screen readers.
          aria-hidden="true"
          // The idle show has no camera view at all (the invitation pill reacts to a raised hand instead); once someone
          // is using the kiosk it sits in the top-left corner. The video keeps running either way, for hand tracking.
          data-on={camOk && ((present && showSelf) || teaching) ? "" : undefined}
          style={{ opacity: camOk && ((present && showSelf) || teaching) ? 1 : 0, ...(teaching ? { height: 456 / camAspect } : null) }}
        >
          <video
            ref={videoRef}
            className={styles.camVideo}
            muted
            playsInline
            onLoadedMetadata={(e) => setCamAspect(e.currentTarget.videoWidth / Math.max(e.currentTarget.videoHeight, 1))}
          />
          <canvas ref={camCanvasRef} width={320} height={180} className={styles.camVideo} />
          {!teaching && (
            <div className={styles.camLabel}>
              <span className={styles.camDot} style={{ background: accent }} />
              <span key={camHintText} className={styles.camHint} style={tip ? { color: accent } : undefined}>{camHintText}</span>
            </div>
          )}
          {teaching && (
            <>
              <div className={styles.camGuide} />
              <div className={styles.camGuideLabel}>KEEP YOUR HAND INSIDE THE BOX</div>
            </>
          )}
        </div>

        {teaching && camOk && (
          <TeachSwipes sinkRef={teachSink} handVisible={handVisible} hasSaved={hasSaved} onClose={onTeachClose} />
        )}
      </div>

      {/* Hand pointer (pointing mode). Outside the scaled stage so it maps 1:1 to the screen.
          Its ring fills while the hand holds over something that can be pressed. */}
      {camOk && (
        <>
          <svg className={styles.trail} aria-hidden="true">
            <polyline ref={trailRef} fill="none" stroke={accent} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div ref={cursorRef} className={styles.cursor} aria-hidden="true">
            <svg width="64" height="64" viewBox="-32 -32 64 64">
              <circle r="9" fill={accent} />
              <circle r="22" fill="none" stroke={accent} strokeWidth="3" className={styles.cursorRing} />
              <circle r="22" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeDasharray="138.3" className={styles.cursorDwell} />
            </svg>
          </div>
        </>
      )}
    </main>
    </KioskA11yContext.Provider>
    </ModelFileContext.Provider>
    </DemoContext.Provider>
  );
}

/** How it works and Specs show every part fully apart, the same way; every other topic shows the model whole. */
function topicExplode(i: number) {
  return PART_TOPICS.has(TOPICS[i].id) ? 1 : 0;
}

function clearDwell(s: { dwellEl: HTMLElement | null; dwellFired: boolean }) {
  s.dwellEl?.removeAttribute("data-dwelling");
  s.dwellEl = null;
  s.dwellFired = false;
}

