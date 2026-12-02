"use client";

// Tuning branch only: sliders for the pinch timings, a live meter of the finger spread, and a log of what each pinch
// did, so the right values can be found by trying them. Changes apply at once and are kept in this browser.
// The panel swallows its own pointer, wheel and key events so using it doesn't move the kiosk pointer, zoom, swipe
// (arrow keys) or start over (Space).

import { useEffect, useState } from "react";
import { PINCH_TUNE_DEFAULTS, pinchLive, pinchTune, setPinchTune, type PinchTune } from "./pinchTune";

const SLIDERS: { key: keyof PinchTune; label: string; hint: string; min: number; max: number; step: number }[] = [
  { key: "windowMs", label: "Pinch window", hint: "How quickly the fingers must open or close to count as a pinch. Longer = slower pinches count, but more accidental ones.", min: 200, max: 2500, step: 50 },
  { key: "holdMs", label: "Pinch-out hold (debounce)", hint: "How long a real pinch (thumb and index tips close) must be held to zoom out. Longer = resting the hand is safer, but zooming out is slower.", min: 0, max: 2000, step: 25 },
  { key: "quietMs", label: "Wait after a zoom", hint: "After a zoom in / out, pinches are ignored this long (the hand settling).", min: 0, max: 4000, step: 50 },
  { key: "actionQuietMs", label: "Wait after any action", hint: "After any hand action (press, zoom, swipe), the next waits this long. A zoom waits for whichever wait is longer.", min: 0, max: 4000, step: 50 },
];

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

export default function PinchTuner() {
  const [open, setOpen] = useState(true);
  const [vals, setVals] = useState<PinchTune>({ ...PINCH_TUNE_DEFAULTS }); // saved values arrive on the first frame (no hydration mismatch)
  const [live, setLive] = useState({ now: 0, spread: 0, shutMs: 0, zoomed: false, log: [] as { t: number; text: string }[] });

  useEffect(() => {
    let raf = 0;
    let first = true;
    const tick = () => {
      if (first) { first = false; setVals({ ...pinchTune }); }
      setLive({ now: performance.now(), spread: pinchLive.spread, shutMs: pinchLive.shutMs, zoomed: pinchLive.zoomed, log: [...pinchLive.log] });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const set = (k: keyof PinchTune, v: number) => { setPinchTune({ [k]: v }); setVals({ ...pinchTune }); };
  const now = live.now;

  return (
    <div
      style={{ position: "fixed", left: 12, bottom: 12, zIndex: 1000, width: open ? 340 : "auto", padding: open ? 14 : 8, borderRadius: 12, background: "rgba(10,12,20,0.92)", border: "1px solid rgba(255,255,255,0.18)", color: "#e8ecf6", font: "12px/1.4 Inter, system-ui, sans-serif", boxShadow: "0 8px 30px rgba(0,0,0,0.5)" }}
      onPointerMove={stop} onPointerDown={stop} onPointerUp={stop} onWheel={stop} onKeyDown={stop} onKeyUp={stop} onTouchStart={stop} onTouchMove={stop}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <b style={{ letterSpacing: "0.12em", fontSize: 11 }}>PINCH TUNING</b>
        <span style={{ flex: 1 }} />
        {open && <button type="button" onClick={() => { setPinchTune({ ...PINCH_TUNE_DEFAULTS }); setVals({ ...pinchTune }); }} style={btn}>Reset</button>}
        <button type="button" onClick={() => setOpen((o) => !o)} style={btn}>{open ? "Hide" : "Show"}</button>
      </div>
      {open && (
        <>
          {SLIDERS.map((s) => (
            <label key={s.key} style={{ display: "block", marginTop: 12 }} title={s.hint}>
              <span style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{s.label}</span>
                <b style={{ fontVariantNumeric: "tabular-nums" }}>{vals[s.key]} ms{vals[s.key] !== PINCH_TUNE_DEFAULTS[s.key] ? <span style={{ color: "#8e94a8", fontWeight: 400 }}> (was {PINCH_TUNE_DEFAULTS[s.key]})</span> : null}</b>
              </span>
              <input type="range" min={s.min} max={s.max} step={s.step} value={vals[s.key]} onChange={(e) => set(s.key, Number(e.target.value))} style={{ width: "100%" }} />
              <span style={{ display: "block", color: "#8e94a8", fontSize: 11 }}>{s.hint}</span>
            </label>
          ))}
          <div style={{ marginTop: 12 }}>
            <span style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Finger spread (pointing hand)</span>
              <b style={{ fontVariantNumeric: "tabular-nums" }}>{live.spread.toFixed(2)}{live.zoomed ? " · zoomed" : ""}</b>
            </span>
            {/* 0 to 1.5 hand sizes; marks: pinched together (0.4, amber), the hold breaks past 0.55 (grey), apart for a spread (0.75, green). */}
            <div style={{ position: "relative", height: 10, marginTop: 4, borderRadius: 5, background: "rgba(255,255,255,0.1)" }}>
              <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.min(live.spread / 1.5, 1) * 100}%`, borderRadius: 5, background: "#bfd8ff" }} />
              <div style={{ position: "absolute", left: `${(0.4 / 1.5) * 100}%`, top: -3, bottom: -3, width: 1, background: "#f2c27a" }} />
              <div style={{ position: "absolute", left: `${(0.55 / 1.5) * 100}%`, top: -3, bottom: -3, width: 1, background: "#8e94a8" }} />
              <div style={{ position: "absolute", left: `${(0.75 / 1.5) * 100}%`, top: -3, bottom: -3, width: 1, background: "#7ee0a8" }} />
            </div>
            {live.zoomed && (
              <span style={{ display: "block", marginTop: 4, color: "#8e94a8" }}>
                Held together: {Math.round(live.shutMs)} / {vals.holdMs} ms
              </span>
            )}
          </div>
          <div style={{ marginTop: 12 }}>
            <span>What happened</span>
            <ul style={{ margin: "4px 0 0", padding: 0, listStyle: "none", maxHeight: 130, overflow: "hidden" }}>
              {live.log.length === 0 && <li style={{ color: "#8e94a8" }}>Pinch in front of the camera…</li>}
              {live.log.map((l, i) => (
                <li key={`${l.t}-${i}`} style={{ color: l.text.startsWith("ZOOM") ? "#bfd8ff" : "#8e94a8", fontWeight: l.text.startsWith("ZOOM") ? 700 : 400 }}>
                  {((now - l.t) / 1000).toFixed(1)} s ago · {l.text}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

const btn: React.CSSProperties = { padding: "3px 10px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.25)", background: "transparent", color: "#e8ecf6", font: "inherit", cursor: "pointer" };
