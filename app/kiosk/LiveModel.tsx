"use client";

import { useEffect, useRef, useState } from "react";
import { parseModel } from "@/lib/modelParts";
import styles from "./kiosk.module.css";

// The exhibitor's uploaded 3D model, drawn live with three.js. It sways slowly like the sample earbud; the part mapped
// to the current topic lights up (the rest dims), and the gesture's model action moves it:
//   Explode apart → parts pull away from the centre · Put back together → parts return · Zoom in → camera closes on
//   the part · Slow turn → the model turns all the way round · Highlight → just the light-up.

/** Kiosk asks a live model which part is under a screen point (for hover). */
export const livePickers = new WeakMap<HTMLCanvasElement, (x: number, y: number) => string | null>();
/** Kiosk asks a live model which part is nearest a screen point (where to zoom in), and where that part is on screen. */
export const liveNearest = new WeakMap<HTMLCanvasElement, (x: number, y: number) => { part: string; cx: number; cy: number; size: number } | null>();
/** Where a named part is on screen right now (for centring a zoom on it), or with `settled`, where it will be once the
 *  model has turned to show it (so the page can zoom while the model turns, instead of after). */
export const liveBox = new WeakMap<HTMLCanvasElement, (part: string, settled?: boolean) => { l: number; t: number; r: number; b: number } | null>();

type Props = {
  name: string; data: ArrayBuffer; part: string | null; mode: string; accent: string; onFail: () => void; paused?: boolean; glow?: string | null; frozen?: boolean; zoomScale?: number;
  /** On a phone (the digital brochure): one finger turns the model any way round, top and bottom included; two fingers
   *  spreading pull it apart, pinching puts it back (the mouse wheel too); a tap picks the part under the finger
   *  (onPick; null for empty space). After a touch the model holds where it was left for a moment, then turns slowly on
   *  its own again; apart, it holds still. `mode` only matters on the kiosk. */
  touch?: boolean;
  onPick?: (part: string | null) => void;
  /** Touch: told when the model is pulled more than half apart, and when it goes back together. */
  onApart?: (apart: boolean) => void;
  /** The drawing's size in CSS px (default the kiosk's 460) and its class (default the kiosk's). */
  size?: number;
  className?: string;
};

const KIOSK_SIZE = 460; // CSS px, the same box as the sample earbud
const HOLD_AFTER_DRAG_MS = 3500; // touch: after a drag, the model stays where it was left this long
const SWAY_S = 14; // one sway cycle, as the sample earbud
const EASE = 3.5; // how fast explode / camera moves settle (per second)
/** Parts and Key specs: each part moves out from the middle by this many times its own distance from it (plus a little),
 *  so parts further out move further and nested pieces (a piston inside its cylinder) come apart too. The camera then
 *  frames the whole spread-out model (see `spread` below). */
const SPREAD = 1.6;
const SPREAD_MIN = 0.35; // at least this share of the model's radius, so pieces near the middle still move

export default function LiveModel({ name, data, part, mode, accent, onFail, paused = false, glow = null, frozen = false, zoomScale = 1, touch = false, onPick, onApart, size, className }: Props) {
  const SIZE = size ?? KIOSK_SIZE;
  const pickRef = useRef(onPick);
  const apartRef = useRef(onApart);
  useEffect(() => {
    pickRef.current = onPick;
    apartRef.current = onApart;
  });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef({ part, mode, paused, glow, frozen, zoomScale });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    target.current = { part, mode, paused, glow, frozen, zoomScale };
  }, [part, mode, paused, glow, frozen, zoomScale]);
  const failRef = useRef(onFail);
  useEffect(() => {
    failRef.current = onFail;
  });

  useEffect(() => {
    let disposed = false;
    let raf = 0;
    let cleanup = () => {};
    (async () => {
      const THREE = await import("three");
      let parsed;
      try {
        parsed = await parseModel(name, data.slice(0));
      } catch {
        if (!disposed) failRef.current();
        return;
      }
      if (disposed || !canvasRef.current) return;
      const { root, meshes, parts } = parsed;

      const canvas = canvasRef.current;
      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
      } catch {
        failRef.current();
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(SIZE, SIZE, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x2b3150, 1.6));
      const key = new THREE.DirectionalLight(0xffffff, 2.2);
      key.position.set(3, 5, 4);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xbfd8ff, 1.2);
      rim.position.set(-4, 2, -3);
      scene.add(rim);

      // Centre the model on a turntable.
      const pivot = new THREE.Group();
      scene.add(pivot);
      const wholeBox = new THREE.Box3().setFromObject(root);
      const center = wholeBox.getCenter(new THREE.Vector3());
      const radius = Math.max(wholeBox.getSize(new THREE.Vector3()).length() / 2, 1e-4);
      root.position.sub(center);
      pivot.add(root);
      root.updateMatrixWorld(true);
      // How far the model actually reaches from its turning centre (its furthest point, not its box's corner): the
      // assembled model is framed to this, so it stays wholly in view at every angle as it turns.
      let reach2 = 0;
      const pt = new THREE.Vector3();
      root.traverse((o) => {
        const pos = (o as import("three").Mesh).isMesh ? (o as import("three").Mesh).geometry?.attributes?.position : undefined;
        if (!pos) return;
        const step = Math.max(1, Math.floor(pos.count / 5000));
        for (let i = 0; i < pos.count; i += step) reach2 = Math.max(reach2, pt.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).lengthSq());
      });
      const fitRadius = reach2 > 0 ? Math.min(Math.sqrt(reach2), radius) : radius;

      // Per part: where it sits, and which way it moves when the model comes apart.
      const info = parts.map((p, i) => {
        const box = new THREE.Box3().setFromObject(p.node);
        const c = box.getCenter(new THREE.Vector3());
        let dir = c.clone();
        if (dir.lengthSq() < (radius * 0.05) ** 2) {
          const a = (i / Math.max(parts.length, 1)) * Math.PI * 2;
          dir = new THREE.Vector3(Math.cos(a), 0.3, Math.sin(a));
        }
        dir.normalize();
        // Movement happens in the part's parent's space.
        const parent = p.node.parent ?? root;
        const from = parent.worldToLocal(c.clone());
        const reach = c.length() * SPREAD + radius * SPREAD_MIN;
        const to = parent.worldToLocal(c.clone().addScaledVector(dir, reach));
        const local = to.sub(from);
        return { ...p, home: p.node.position.clone(), away: local, center: c, pulled: 0, size: Math.max(box.getSize(new THREE.Vector3()).length() / 2, radius * 0.08), box, dir, reach };
      });
      // The model fully apart: every part's box moved out along its direction. The camera frames this whole spread
      // (centred on it, far enough back to fit it) so no piece leaves the picture.
      const spread = new THREE.Box3();
      for (const p of info) spread.union(p.box.clone().translate(p.dir.clone().multiplyScalar(p.reach)));
      const spreadCenter = spread.getCenter(new THREE.Vector3());
      const spreadRadius = Math.max(spread.getSize(new THREE.Vector3()).length() / 2, radius);

      // Lit and dimmed versions of each mesh's material.
      const accentColor = new THREE.Color(accent);
      const looks = new Map<import("three").Mesh, { normal: import("three").Material | import("three").Material[]; lit: import("three").Material[]; dim: import("three").Material[] }>();
      for (const m of meshes) {
        const list = Array.isArray(m.material) ? m.material : [m.material];
        looks.set(m, {
          normal: m.material,
          lit: list.map((mat) => {
            const c = mat.clone() as import("three").MeshStandardMaterial;
            if ("emissive" in c && c.emissive) { c.emissive = accentColor.clone(); c.emissiveIntensity = 0.45; }
            else if ("color" in c && c.color) c.color = (c.color as import("three").Color).clone().lerp(accentColor, 0.45);
            return c;
          }),
          dim: list.map((mat) => {
            const c = mat.clone();
            c.transparent = true;
            c.opacity = 0.15;
            c.depthWrite = false;
            return c;
          }),
        });
      }
      let shownLook: string | undefined;
      const one = (list: import("three").Material[], normal: import("three").Material | import("three").Material[]) => (Array.isArray(normal) ? list : list[0]);
      // Zoomed in on a part: it keeps its own look and everything else goes see-through. Pointed at: it lights up.
      const applyLook = (focus: string | null, glowing: string | null) => {
        const focusMeshes = new Set(info.find((p) => p.name === focus)?.meshes ?? []);
        const glowMeshes = new Set(info.find((p) => p.name === glowing)?.meshes ?? []);
        for (const [m, look] of looks) {
          if (focusMeshes.size) m.material = focusMeshes.has(m) ? look.normal : one(look.dim, look.normal);
          else m.material = glowMeshes.has(m) ? one(look.lit, look.normal) : look.normal;
        }
      };

      const camera = new THREE.PerspectiveCamera(30, 1, radius / 100, radius * 100);
      const viewDir = new THREE.Vector3(1, 0.55, 1.4).normalize();
      const dist = (fitRadius / Math.sin(THREE.MathUtils.degToRad(15))) * 1.03; // the furthest point just inside the picture, whichever way the model faces
      const camPos = viewDir.clone().multiplyScalar(dist);
      const camLook = new THREE.Vector3();
      camera.position.copy(camPos);
      camera.lookAt(camLook);

      // Zoomed in on a part: the turn that faces it toward the viewer. Rotating by θ about y moves the part's direction
      // (atan2(x, z)) by θ, so aim it at the camera's side. A part near the middle needs no turn.
      const zoomTurn = (focus: (typeof info)[number]) => {
        const c = focus.center;
        return Math.hypot(c.x, c.z) > radius * 0.08 ? Math.atan2(viewDir.x, viewDir.z) - Math.atan2(c.x, c.z) : 0;
      };

      let explode = 0;
      let turn = 0;
      let turnTo: number | null = null; // while zoomed: the turn that shows the part best
      let shownHow = ""; // the turn mode last frame
      let shownRatio = 0;
      let swayClock = performance.now() / 1000;
      let last = performance.now();
      // Touch (phone): one finger turns the model any way round (sideways about the screen's up, up and down about its
      // side, so the top and bottom show too); two fingers spreading pull it apart, pinching puts it back together (the
      // mouse wheel does the same); a tap picks the part under the finger.
      const down = new Map<number, { x: number; y: number }>();
      let moved = 0;
      let twoFingers = false; // this touch had two fingers at some point: not a tap
      let pinchFrom = 0; // finger spread when the pinch began
      let explodeFrom = 0; // how far apart it was then
      let touchExplode = 0; // 0 together … 1 fully apart
      let heldUntil = 0;
      const camRight = new THREE.Vector3();
      const camUp = new THREE.Vector3();
      const spreadOf = () => {
        const [a, b] = [...down.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
      };
      const turnBy = (dx: number, dy: number) => {
        camera.matrixWorld.extractBasis(camRight, camUp, new THREE.Vector3());
        pivot.rotateOnWorldAxis(camUp, dx * 0.012);
        pivot.rotateOnWorldAxis(camRight, dy * 0.012);
      };
      const onDown = (e: PointerEvent) => {
        canvas.setPointerCapture?.(e.pointerId);
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (down.size === 1) { moved = 0; twoFingers = false; }
        if (down.size === 2) { twoFingers = true; pinchFrom = spreadOf(); explodeFrom = touchExplode; }
      };
      const onMove = (e: PointerEvent) => {
        const was = down.get(e.pointerId);
        if (!was) return;
        const dx = e.clientX - was.x, dy = e.clientY - was.y;
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved += Math.abs(dx) + Math.abs(dy);
        heldUntil = performance.now() + HOLD_AFTER_DRAG_MS;
        if (down.size === 1 && !twoFingers) turnBy(dx, dy);
        else if (down.size === 2 && pinchFrom > 0) touchExplode = Math.min(Math.max(explodeFrom + (spreadOf() / pinchFrom - 1) * 1.4, 0), 1);
      };
      const onUp = (e: PointerEvent) => {
        if (!down.has(e.pointerId)) return;
        down.delete(e.pointerId);
        if (down.size === 1) pinchFrom = 0; // one finger left: it doesn't turn until the next touch
        if (down.size === 0 && !twoFingers && moved < 10) pickRef.current?.(livePickers.get(canvas)?.(e.clientX, e.clientY) ?? null);
      };
      const onCancel = (e: PointerEvent) => { down.delete(e.pointerId); };
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        touchExplode = Math.min(Math.max(touchExplode - e.deltaY * 0.002, 0), 1);
        heldUntil = performance.now() + HOLD_AFTER_DRAG_MS;
      };
      if (touch) {
        canvas.addEventListener("pointerdown", onDown);
        canvas.addEventListener("pointermove", onMove);
        canvas.addEventListener("pointerup", onUp);
        canvas.addEventListener("pointercancel", onCancel);
        canvas.addEventListener("wheel", onWheel, { passive: false });
      }
      let toldApart = false;
      // The OS's Reduce Motion setting: the model holds still (as when a hand holds it), checked every frame.
      const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        const dt = Math.min((now - last) / 1000, 0.1);
        last = now;
        const k = 1 - Math.exp(-dt * EASE);
        const { part: want, mode: how, paused: hold, glow: glowing, frozen, zoomScale: zs } = target.current;
        const litName = want && want !== "Whole product" && want !== "None" ? want : null;
        const focus = info.find((p) => p.name === litName);
        const glowName = glowing && glowing !== "Whole product" && glowing !== "None" ? glowing : null;

        if (`${litName}|${glowName}` !== shownLook) {
          applyLook(litName, glowName);
          shownLook = `${litName}|${glowName}`;
        }
        // Zoomed in on a part: turn it toward the viewer (quickly, eased), then hold still so the part the page centred
        // doesn't drift. Rendered at a higher resolution, since the page scales the picture up.
        const ratio = Math.min((window.devicePixelRatio || 1) * (frozen ? Math.max(zs, 1) : 1), frozen ? 3 : 1.5);
        if (ratio !== shownRatio) { renderer.setPixelRatio(ratio); renderer.setSize(SIZE, SIZE, false); shownRatio = ratio; }
        if (frozen) {
          if (focus && turnTo === null) {
            let goal = zoomTurn(focus);
            while (goal - pivot.rotation.y > Math.PI) goal -= Math.PI * 2;
            while (goal - pivot.rotation.y < -Math.PI) goal += Math.PI * 2;
            turnTo = goal;
          }
          if (turnTo !== null) pivot.rotation.y += (turnTo - pivot.rotation.y) * (1 - Math.exp(-dt * 12));
          renderer.render(scene, camera);
          return;
        }
        turnTo = null;

        // Explode (set by the topic; pointing at a part never moves anything)
        const wantExplode = touch ? touchExplode : how === "Explode apart" ? 1 : 0;
        explode += (wantExplode - explode) * (touch ? 1 - Math.exp(-dt * 10) : k);
        if (touch && touchExplode > 0.5 !== toldApart) { toldApart = touchExplode > 0.5; apartRef.current?.(toldApart); }
        for (const p of info) p.node.position.copy(p.home).addScaledVector(p.away, explode);

        // Touch: the visitor turns it; on its own it turns slowly (whole) or holds still (apart).
        if (touch) {
          // On its own it turns slowly about the screen's up (only while together and left alone).
          if (!down.size && performance.now() > heldUntil && touchExplode < 0.05 && !hold && !reduceMotion.matches) {
            camera.matrixWorld.extractBasis(camRight, camUp, new THREE.Vector3());
            pivot.rotateOnWorldAxis(camUp, dt * ((Math.PI * 2) / 24));
          }
        } else {
        // Turn: slow full turn, or a gentle sway like the sample earbud
        // Holding over the model stops it turning; it picks up again from where it stopped.
        const still = hold || reduceMotion.matches;
        if (!still) swayClock += dt;
        // A slow turn carries on from wherever the model is facing, rather than snapping to its own count.
        if (how === "Slow turn" && shownHow !== "Slow turn") turn = pivot.rotation.y;
        shownHow = how;
        if (how === "Slow turn" && !still) turn += dt * ((Math.PI * 2) / 20);
        // Parts and Key specs (Explode apart): the model holds still, facing the viewer, so each piece stays where it is.
        const sway = how === "Slow turn" ? turn : how === "Explode apart" ? 0 : Math.sin((swayClock / SWAY_S) * Math.PI * 2) * 0.55;
        // Leaving the slow turn (Overview → Parts), the model may have turned round many times: it eases back the
        // short way (under half a turn), not by unwinding every turn it made.
        let gap = sway - pivot.rotation.y;
        if (how !== "Slow turn") {
          gap = ((gap % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
          pivot.rotation.y = sway - gap; // the same way round, counted within a turn of the sway
        }
        if (!hold) pivot.rotation.y += gap * (how === "Slow turn" ? 1 : k);
        }

        // Camera: whole model, or close on the part for Zoom in
        // Parts spread apart take more room: pull back so the whole exploded model stays in view.
        // Apart, it frames the whole spread: centred on it and far enough back to fit it, in the same picture area.
        const spreadDist = (spreadRadius / Math.sin(THREE.MathUtils.degToRad(15))) * 0.78;
        // (Touch: the model may be turned any way, so the spread's centre turns with it.)
        let wantLook = (touch ? spreadCenter.clone().applyQuaternion(pivot.quaternion) : spreadCenter.clone()).multiplyScalar(explode);
        let wantPos = wantLook.clone().add(viewDir.clone().multiplyScalar(dist + (spreadDist - dist) * explode));
        if (how === "Zoom in" && focus) {
          const c = focus.center.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), pivot.rotation.y);
          wantLook = c;
          wantPos = c.clone().add(viewDir.clone().multiplyScalar((focus.size / Math.sin(THREE.MathUtils.degToRad(15))) * 1.3));
        }
        camPos.lerp(wantPos, k);
        camLook.lerp(wantLook, k);
        camera.position.copy(camPos);
        camera.lookAt(camLook);

        renderer.render(scene, camera);
      };
      raf = requestAnimationFrame(tick);
      // Which part is under a screen point.
      const raycaster = new THREE.Raycaster();
      const partOfMesh = new Map<import("three").Object3D, string>();
      for (const p of info) for (const m of p.meshes) partOfMesh.set(m, p.name);
      livePickers.set(canvas, (x, y) => {
        const r = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hit = raycaster.intersectObjects(meshes, false)[0];
        return hit ? (partOfMesh.get(hit.object) ?? null) : null;
      });
      // A part's box on screen: its 3D box's 8 corners projected.
      const screenBox = (p: (typeof info)[number]) => {
        const r = canvas.getBoundingClientRect();
        const box = new THREE.Box3().setFromObject(p.node);
        let l = Infinity, t = Infinity, rr = -Infinity, bb = -Infinity;
        for (const cx of [box.min.x, box.max.x]) for (const cy of [box.min.y, box.max.y]) for (const cz of [box.min.z, box.max.z]) {
          const v = new THREE.Vector3(cx, cy, cz).project(camera);
          const sx = r.left + ((v.x + 1) / 2) * r.width, sy = r.top + ((1 - v.y) / 2) * r.height;
          l = Math.min(l, sx); rr = Math.max(rr, sx); t = Math.min(t, sy); bb = Math.max(bb, sy);
        }
        return { l, t, r: rr, b: bb };
      };
      liveBox.set(canvas, (name, settled) => {
        const p = info.find((x) => x.name === name);
        if (!p) return null;
        if (!settled) return screenBox(p);
        // Turn the model to where the zoom will leave it, measure, and turn it straight back (nothing is drawn in
        // between, so this never shows). The camera holds still while zoomed in, so the measurement stays true.
        const was = pivot.rotation.y;
        pivot.rotation.y = zoomTurn(p);
        pivot.updateMatrixWorld(true);
        const box = screenBox(p);
        pivot.rotation.y = was;
        pivot.updateMatrixWorld(true);
        return box;
      });
      liveNearest.set(canvas, (x, y) => {
        // The part right under the point wins; otherwise the part whose centre is nearest on screen.
        const under = livePickers.get(canvas)?.(x, y) ?? null;
        let best: { part: string; cx: number; cy: number; size: number } | null = null;
        let bestD = Infinity;
        for (const p of info) {
          const { l, t, r: rr, b: bb } = screenBox(p);
          const cx = (l + rr) / 2, cy = (t + bb) / 2;
          const d = p.name === under ? -1 : Math.hypot(cx - x, cy - y);
          if (d < bestD) { bestD = d; best = { part: p.name, cx, cy, size: Math.max(rr - l, bb - t) }; }
        }
        return best;
      });
      setReady(true);

      cleanup = () => {
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onCancel);
        canvas.removeEventListener("wheel", onWheel);
        livePickers.delete(canvas);
        liveNearest.delete(canvas);
        liveBox.delete(canvas);
        cancelAnimationFrame(raf);
        for (const look of looks.values()) [...look.lit, ...look.dim].forEach((m) => m.dispose());
        root.traverse((o) => {
          const mesh = o as import("three").Mesh;
          if (mesh.isMesh) mesh.geometry.dispose();
        });
        renderer.dispose();
      };
    })();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [name, data, accent, touch, SIZE]);

  return <canvas ref={canvasRef} className={className ?? styles.liveModel} data-ready={ready ? "" : undefined} data-live-model="" width={SIZE} height={SIZE} aria-hidden="true" />;
}
