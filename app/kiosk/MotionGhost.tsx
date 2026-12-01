"use client";

// The idle show's "someone's walking by" effect: a soft glowing outline of whatever moves in front of the kiosk.
// It compares each camera frame with the last one at a very low resolution (96×54), keeps where it changed as a
// fading glow, and draws that, mirrored like a mirror, across the screen. Frames stay in memory for that one
// comparison: nothing is recorded, stored or sent. `onMotion` says when someone is moving (to greet them).

import { useEffect, useRef, type RefObject } from "react";
import styles from "./kiosk.module.css";

const W = 96;
const H = 54;
const THRESHOLD = 18; // brightness change (0–255) that counts as movement
const FADE = 0.82; // how much of the glow stays each frame (a trail)
const MOVING_SHARE = 0.015; // this much of the picture changing = someone is moving
const MOVING_HOLD_MS = 1500;

export default function MotionGhost({ videoRef, active, onMotion }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  active: boolean;
  onMotion: (moving: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const report = useRef(onMotion);
  useEffect(() => {
    report.current = onMotion;
  });

  useEffect(() => {
    if (!active) return;
    const out = canvasRef.current;
    const video = videoRef.current;
    if (!out || !video) return;
    const src = document.createElement("canvas");
    src.width = W;
    src.height = H;
    const sctx = src.getContext("2d", { willReadFrequently: true });
    const octx = out.getContext("2d");
    if (!sctx || !octx) return;
    let prev: Float32Array | null = null;
    const glow = new Float32Array(W * H);
    const img = octx.createImageData(W, H);
    let moving = false;
    let lastMove = 0;
    const timer = setInterval(() => {
      if (video.readyState < 2) return;
      sctx.save();
      sctx.translate(W, 0);
      sctx.scale(-1, 1);
      sctx.drawImage(video, 0, 0, W, H);
      sctx.restore();
      const d = sctx.getImageData(0, 0, W, H).data;
      const cur = new Float32Array(W * H);
      let changed = 0;
      for (let i = 0; i < W * H; i++) {
        const g = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
        cur[i] = g;
        const diff = prev ? Math.abs(g - prev[i]) : 0;
        if (diff > THRESHOLD) changed++;
        glow[i] = Math.max(glow[i] * FADE, diff > THRESHOLD ? Math.min(1, diff / 60) : 0);
        img.data[i * 4] = 191;
        img.data[i * 4 + 1] = 216;
        img.data[i * 4 + 2] = 255;
        img.data[i * 4 + 3] = Math.round(glow[i] * 255);
      }
      prev = cur;
      octx.putImageData(img, 0, 0);
      const now = performance.now();
      if (changed > W * H * MOVING_SHARE) lastMove = now;
      const m = now - lastMove < MOVING_HOLD_MS;
      if (m !== moving) {
        moving = m;
        report.current(m);
      }
    }, 90);
    return () => {
      clearInterval(timer);
      octx.clearRect(0, 0, W, H);
      report.current(false);
    };
  }, [active, videoRef]);

  return <canvas ref={canvasRef} width={W} height={H} className={styles.motionGhost} data-on={active ? "" : undefined} aria-hidden="true" />;
}
