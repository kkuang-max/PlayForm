"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { buildModel, type ModelGeometry } from "@/lib/model3d";
import styles from "./kiosk.module.css";

/** Zoomed in: a near-front three-quarter view, where every part reads clearly. */
const ZOOM_VIEW = "rotateX(-10deg) rotateY(-18deg)";
const SWAY_START = "rotateX(-14deg) rotateY(-46deg)"; // the sway keyframes' 0%
const TURN_MS = 450;

// The product as a stack of extruded SVG slices under CSS perspective. It sways slowly on its own.
export default function Model3D<Id extends string>(props: {
  geo: ModelGeometry<Id>;
  accent: string;
  explode: number;
  highlight: readonly Id[];
  interactive?: boolean; // parts can be pointed at (Kiosk reads data-model-part)
  paused?: boolean; // the visitor is holding over it: stop turning
  glow?: readonly Id[]; // parts the visitor points at: lit up
  zoomed?: boolean; // zoomed in on a part: stop swaying and turn to an angle where the parts are easy to see
}) {
  const { geo, accent, explode, highlight, glow } = props;
  const ref = useRef<HTMLDivElement>(null);
  const zoomed = !!props.zoomed;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (zoomed) {
      // From wherever the sway is right now, turn smoothly to a near-front three-quarter view.
      const now = getComputedStyle(el).transform;
      el.style.animation = "none";
      el.style.transition = "none";
      el.style.transform = now === "none" ? "" : now;
      void el.offsetWidth;
      el.style.transition = `transform ${TURN_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;
      el.style.transform = ZOOM_VIEW;
      return;
    }
    if (!el.style.animation) return;
    // Back out: turn to where the sway starts, then hand back to the sway so nothing jumps.
    el.style.transform = SWAY_START;
    const done = () => { el.style.animation = ""; el.style.transition = ""; el.style.transform = ""; };
    const t = window.setTimeout(done, TURN_MS + 30);
    return () => window.clearTimeout(t);
  }, [zoomed]);
  const slices = useMemo(() => buildModel({ geo, w: 460, accent, explode, highlight, glow }), [geo, accent, explode, highlight, glow]);
  return (
    <>
      <div className={styles.modelShadow} />
      <div className={styles.modelWrap} data-interactive={props.interactive ? "" : undefined}>
        <div ref={ref} className={styles.model} data-paused={props.paused ? "" : undefined}>
          {slices.map((sl, i) => (
            <svg
              key={i}
              viewBox="-60 -110 520 560"
              width="460"
              height="495"
              aria-hidden="true"
              className={styles.slice}
              style={{ transform: `translateZ(${sl.z}px)` }}
            >
              {sl.paths.map((p) => (
                <path
                  key={p.key}
                  data-model-part={p.part}
                  d={p.d}
                  transform={p.tf}
                  fill={p.fill}
                  fillRule="evenodd"
                  stroke={p.stroke}
                  strokeWidth={p.sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={p.op}
                />
              ))}
            </svg>
          ))}
        </div>
      </div>
    </>
  );
}
