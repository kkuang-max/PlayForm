"use client";

// Interactions screen: how a gesture looks on the kiosk, played on the whole product. Picking a gesture row plays it:
//   Hover      the model stops turning and the part lights up, with its short label
//   Pinch      ...then the model turns so the part is easy to see, the rest goes see-through, and the part is centred
//              and fitted, with what it says when zoomed in
//   Specs      the same zoom, with the part's specs
//   Open palm  from a zoom, everything goes back to the start
// Uses the kiosk's own live 3D view (LiveModel), so it looks the same as on the kiosk. Without the model file (still
// loading, or it couldn't be read) it plays the same steps with the part pictures.

import { useEffect, useRef, useState } from "react";
import LiveModel, { liveBox } from "../kiosk/LiveModel";
import styles from "./business.module.css";
import { announce } from "../a11y/announce";

export type DemoGesture = "hover" | "pinch" | "specs" | "palm";
type Phase = "idle" | "lit" | "zoom" | "reset";

const LIT_AT = 700; // ms: hold starts (the spin stops, the part lights up)
const ZOOM_AT = 1500; // ms: the pinch
const TURN_MS = 480; // the model turns to the part before it is centred (as on the kiosk)
const RESET_AT = 1600; // ms after the start of an Open palm (which starts zoomed in)
const MAX_ZOOM = 3;

const GESTURE_NAME: Record<DemoGesture, string> = { hover: "Hover", pinch: "Pinch", specs: "Pinch", palm: "Open palm" };

export default function GestureDemo(props: {
  file: { name: string; data: ArrayBuffer } | null;
  part: string; // the part's name, or "Whole product"
  gesture: DemoGesture;
  does: string;
  says: string; // what the kiosk shows for this gesture ("" when nothing is written yet)
  images: { whole: string; context?: string; part?: string };
  accent: string;
  playKey: number; // changes on Replay
  onReplay: () => void;
  onClose: () => void;
}) {
  const { gesture, part, file } = props;
  const whole = part === "Whole product";
  const first: Phase = gesture === "palm" && !whole ? "zoom" : "idle";
  const [phase, setPhase] = useState<Phase>(first);
  const [aim, setAim] = useState<{ x: number; y: number; s: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const live = !!file && !failed;

  // The timeline, from the start each time it's played.
  useEffect(() => {
    const t: number[] = [];
    const at = (ms: number, f: () => void) => t.push(window.setTimeout(f, ms));
    at(0, () => { setAim(null); setPhase(first); }); // replay: back to the first step (the 3D view stays loaded)
    if (gesture === "palm") {
      at(RESET_AT, () => { setPhase("reset"); setAim(null); });
    } else {
      at(LIT_AT, () => setPhase("lit"));
      if ((gesture === "pinch" || gesture === "specs") && !whole) at(ZOOM_AT, () => setPhase("zoom"));
    }
    return () => t.forEach(clearTimeout);
  }, [gesture, whole, first, props.playKey]);

  // Zoomed: once the model has turned, centre the part in the box and fit it whole.
  useEffect(() => {
    if (phase !== "zoom") return;
    const id = window.setTimeout(() => {
      const el = box.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const k = r.width / el.offsetWidth; // the page is scaled to fit the window
      let b: { l: number; t: number; r: number; b: number } | null = null;
      const canvas = el.querySelector("canvas[data-live-model][data-ready]");
      if (canvas instanceof HTMLCanvasElement) b = liveBox.get(canvas)?.(part) ?? null;
      if (!b) { setAim({ x: 0, y: 0, s: 1.6 }); return; } // pictures: a gentle zoom on the part picture
      const w = (b.r - b.l) / k, h = (b.b - b.t) / k;
      const cx = (b.l + b.r) / 2 / k - r.left / k, cy = (b.t + b.b) / 2 / k - r.top / k;
      const s = Math.min(Math.max(Math.min((el.offsetWidth * 0.62) / Math.max(w, 1), (el.offsetHeight * 0.55) / Math.max(h, 1)), 1), MAX_ZOOM);
      setAim({ x: el.offsetWidth / 2 - cx * s, y: el.offsetHeight * 0.42 - cy * s, s });
    }, live ? TURN_MS : 200);
    return () => clearTimeout(id);
  }, [phase, part, live, props.playKey]);

  const lit = phase === "lit" || phase === "zoom";
  const zoomed = phase === "zoom";
  const caption =
    phase === "reset" ? "Back to the start: the model turns again and the topics come back."
    : gesture === "palm" ? (whole ? "An open palm resets the demo…" : "Zoomed in on this part. An open palm resets everything…")
    : lit ? props.says
    : whole ? "On the Overview the product just turns slowly."
    : "Explore the parts: the product turns slowly, its parts apart.";

  // Screen readers: the caption changes as the demo plays; say it (it isn't a live region, and focus stays put).
  const spoken = `${whole ? "Whole product" : part}: ${lit && !props.says && gesture !== "palm" ? "nothing written yet" : caption}`;
  useEffect(() => {
    if (phase !== "idle") announce(spoken);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={styles.gdemo} role="group" aria-label={`${GESTURE_NAME[gesture]} on ${part}, as visitors see it`}>
      <div ref={box} className={styles.gdemoStage}>
        <div
          className={styles.gdemoZoom}
          style={{ transform: zoomed && aim ? `translate(${aim.x}px, ${aim.y}px) scale(${aim.s})` : "none" }}
          data-zoomed={zoomed && aim ? "" : undefined}
        >
          {live ? (
            <LiveModel
              key={part}
              name={file!.name}
              data={file!.data}
              part={zoomed ? part : null}
              glow={lit && !whole ? part : null}
              mode={whole ? "Highlight" : "Explode apart"}
              accent={props.accent}
              onFail={() => setFailed(true)}
              paused={lit}
              frozen={zoomed}
              zoomScale={zoomed && aim ? aim.s : 1}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.gdemoImg} alt="" src={(zoomed ? props.images.part : lit ? props.images.context : null) ?? props.images.whole} />
          )}
        </div>
      </div>

      <div className={styles.gdemoTop}>
        <span className={styles.gdemoChip} data-on={phase !== "idle" ? "" : undefined}>
          {GESTURE_NAME[gesture]} · {props.does}
        </span>
        <span className={styles.gdemoBtns}>
          <button type="button" className={styles.gdemoBtn} onClick={props.onReplay} aria-label="Replay">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
            REPLAY
          </button>
          <button type="button" className={styles.gdemoClose} onClick={props.onClose} aria-label="Back to the parts">×</button>
        </span>
      </div>

      <div className={styles.gdemoCaption} data-on={lit || phase === "reset" ? "" : undefined}>
        <span className={styles.gdemoPart}>{whole ? "Whole product" : part}</span>
        <span className={styles.gdemoSays} data-empty={lit && !props.says && gesture !== "palm" ? "" : undefined}>
          {lit && !props.says && gesture !== "palm" ? "Nothing written yet: type it in the table on the right." : caption}
        </span>
      </div>
    </div>
  );
}
