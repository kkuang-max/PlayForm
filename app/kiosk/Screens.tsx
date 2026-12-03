"use client";

import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { MODEL, PAGE_LABEL, PART_TOPICS, PRODUCT, TOPICS, topicIndex, viewOf, type PartId } from "@/lib/product";
import type { AttractScene } from "@/lib/attract";
import { contactText, DEFAULT_CONTACT_TEXT, type ContactText } from "@/lib/contactText";
import { demoSpec } from "@/lib/demoFill";
import { blocksFromSections, kindOf, overviewBlocks, type Block, type BlockType } from "@/lib/overview";
import { SAMPLE_GESTURE_TEXT, SAMPLE_PART_NAMES, type GestureText } from "@/lib/gestureText";
import type { HoldState } from "./Kiosk";
import { createPortal } from "react-dom";
import { PhoneQr, TypingPanel } from "./Keyboard";
import { type LeadKind, type LeadMethod, type Session } from "@/lib/session";
import { kioskBooth, matchPart, type PublishedDemo } from "@/lib/published";
import Model3D from "./Model3D";
import LiveModel from "./LiveModel";
import styles from "./kiosk.module.css";
import { announce } from "../a11y/announce";
import { focusIsLost, focusQuietly, useFocusWhenLost } from "../a11y/focus";

// Hold a hand over anything marked data-dwell for that many ms and it activates (Kiosk.tsx runs it).
// Topics also open when the mouse rests on them (data-dwell-mouse), as in the design.
export const DWELL_TOPIC_MS = 600; // page tabs, Back / Next
export const DWELL_BUTTON_MS = 800; // every other button (the on-screen keyboard keeps its own KEY_MS)

// Button icons, one per job.
const ICON = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "#BFD8FF", style: { stroke: "var(--k-accent, #BFD8FF)" }, strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
/** Talk to our team: a speech bubble with a person. */
const HandIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8" /><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15" /></svg>
);

export const TeamIcon = () => (
  <svg {...ICON}>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
    <circle cx="13" cy="10" r="2.2" />
    <path d="M9.4 15.4a4 4 0 0 1 7.2 0" />
  </svg>
);
/** Get the brochure: download. */
export const DownloadIcon = () => (
  <svg {...ICON}>
    <path d="M12 4v11M7 10.5l5 5 5-5" />
    <path d="M5 19.5h14" />
  </svg>
);
/** Give us your contact: a contact card. */
export const ContactIcon = () => (
  <svg {...ICON}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <circle cx="9" cy="11" r="2" />
    <path d="M5.8 16a3.4 3.4 0 0 1 6.4 0M14.5 10h4M14.5 13.5h3" />
  </svg>
);
const SendIcon = () => (
  <svg {...ICON} stroke="currentColor">
    <path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" />
  </svg>
);

// ---- What the business portal published ------------------------------------------
/** The demo published from /business, or null to show the built-in Orbit Earbuds content. */
export const DemoContext = createContext<PublishedDemo | null>(null);
/** Screen readers and keyboards (the visitor kiosk only; the portal's preview keeps the defaults, so nothing changes
 *  there). manageFocus: move focus to the new screen's heading when a screen change drops it. assistive: someone is
 *  using a keyboard or a screen reader on this visit (Kiosk.tsx decides), so give them time and keep focus with them. */
export const KioskA11yContext = createContext({ manageFocus: false, assistive: false });
/** The published model file, once loaded, for the live 3D view. */
export const ModelFileContext = createContext<{ name: string; data: ArrayBuffer } | null>(null);
/** The product's name: what the portal filled in (maybe nothing yet), or the built-in sample's when nothing was published. */
const useProductName = () => {
  const demo = useContext(DemoContext);
  return demo ? demo.productName.toUpperCase() : PRODUCT.name;
};
/** "ORBIT EARBUDS" → "Orbit Earbuds", for names inside a sentence. */
const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** The product in the middle of the hub: the uploaded model's picture for this topic, or the sample earbud in 3D. */
function ProductModel(props: { topicId: string; explode: number; highlight: readonly PartId[]; glow: readonly PartId[]; accent: string; rowPart?: string | null; zoomPart?: string | null; interactive?: boolean; paused?: boolean; frozen?: boolean; zoomScale?: number }) {
  const demo = useContext(DemoContext);
  const file = useContext(ModelFileContext);
  const [failed, setFailed] = useState<ArrayBuffer | null>(null); // the file the live view couldn't show
  if (demo?.model) {
    // Hovering only lights a part up; nothing moves. Zooming in on a part turns the rest see-through.
    const part = props.rowPart ?? null;
    // How it works and Specs: every part apart, the same way on both. Other topics: the whole model turning.
    const mode = !props.interactive ? "Slow turn" : "Explode apart";
    if (file && failed !== file.data) {
      return (
        <>
          <div className={styles.modelShadow} />
          <div className={styles.modelPicture}>
            <LiveModel name={file.name} data={file.data} part={props.zoomPart ?? null} glow={part} mode={mode} accent={props.accent} onFail={() => setFailed(file.data)} paused={props.paused} frozen={props.frozen} zoomScale={props.zoomScale} />
          </div>
        </>
      );
    }
    const src = (part && demo.model.parts[part]) || demo.model.whole;
    return (
      <>
        <div className={styles.modelShadow} />
        <div className={styles.modelPicture} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={src} src={src} alt="" />
        </div>
      </>
    );
  }
  if (demo) return <NoModel />;
  return <Model3D geo={MODEL} accent={props.accent} explode={props.explode} highlight={props.highlight} glow={props.glow} interactive={props.interactive} paused={props.paused} zoomed={props.frozen} />;
}

/** The portal's demo has no 3D model yet: say so instead of showing the sample earbud. */
function NoModel() {
  return (
    <div className={styles.noModel}>
      <span>No 3D model uploaded yet</span>
    </div>
  );
}

/** A button a hand can hold over to press: shows a filling bar while the hand dwells. */
function HandButton(props: { className: string; onClick: () => void; children: ReactNode; ms?: number; label?: string }) {
  return (
    <button type="button" className={props.className} onClick={props.onClick} data-dwell={props.ms ?? DWELL_BUTTON_MS} aria-label={props.label}>
      {props.children}
      <span className={styles.dwellBar} aria-hidden="true" />
    </button>
  );
}

// ---- Editing in place (business portal preview only) --------------------------------------
/** Given only by the business portal's live preview: the topic's text becomes editable where visitors read it. The
 *  visitor kiosk never passes it. */
export type HubEdit = {
  // Explore the parts (Parts, Key specs): the topic's headline and rows.
  onTitle: (v: string) => void;
  onRow: (i: number, patch: { a?: string; b?: string }) => void;
  onAddRow: () => void;
  onRemoveRow: (i: number) => void;
  maxRows: number;
  // Overview: the product name and its content blocks.
  blocks?: {
    onName: (v: string) => void;
    onText: (id: string, v: string) => void;
    /** undefined removes the block's detail line. */
    onDetail: (id: string, v: string | undefined) => void;
    onAdd: (type: BlockType) => void;
    onRemove: (id: string) => void;
    onMove: (id: string, by: -1 | 1) => void;
    /** A block just added: its text box takes the cursor. */
    focusId?: string | null;
  };
};

/** A text box styled like the kiosk text it replaces, growing with its text. Kiosk copy is one line of text per
 *  field: Enter doesn't add a line. Alt + ↑ / ↓ moves the block it belongs to (when it is one). */
/** Editor only: when a box is clicked, a larger copy of it opens beside it (readable size, with its character count),
 *  over the dimmed, blurred preview, and the typing happens there. The business portal's preview turns it on. */
export const BigEditContext = createContext(false);
/** The portal's preview only: the business links its own brochure to the brochure screen's QR code (click the code). */
export type BrochureEdit = { url?: string; name?: string; busy?: boolean; onConnect: (url: string) => void; onUpload?: (file: File) => void };
export const BrochureEditContext = createContext<BrochureEdit | null>(null);
/** The editor's Contact form page: the wording is editable in place (key, new text). */
export const ContactEditContext = createContext<((key: keyof ContactText, value: string) => void) | null>(null);

// When the mouse (or a finger) last pressed anything: a box focused right after that was clicked, not tabbed to.
let lastPointerAt = -1e9;
if (typeof window !== "undefined") window.addEventListener("pointerdown", () => { lastPointerAt = performance.now(); }, true);

function EditText({ value, onChange, className, placeholder, label, a11yLabel, onFocus, autoFocus, onMove, max, fits }: {
  value: string;
  onChange: (v: string) => void;
  className: string;
  placeholder: string;
  label: string;
  /** What a screen reader calls the box, when the visible label repeats (e.g. "Selling point 2 of 3"). */
  a11yLabel?: string;
  onFocus?: () => void;
  autoFocus?: boolean;
  onMove?: (by: -1 | 1) => void;
  /** Most characters: what fits its space on the kiosk (it stops there, rather than running past). */
  max?: number;
  /** Would this text still fit on the kiosk? Typing that makes it longer is refused when it wouldn't. */
  fits?: (v: string, el: HTMLElement) => boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const big = useContext(BigEditContext);
  const name = a11yLabel ?? label;
  // Keyboard and screen reader use of the larger box: Tab reaches Done, and closing it puts focus back on the small box
  // (only when the box was reached by keyboard, so a mouse user's page looks exactly as before).
  const uid = useId();
  const doneRef = useRef<HTMLButtonElement>(null);
  const bigRef = useRef<HTMLTextAreaElement>(null);
  const byKeyboard = useRef(false); // the larger box was opened by tabbing to the small one (or VoiceOver moving there)
  const noReopen = useRef(false); // focus coming back to the small box after closing: don't open the larger one again
  const lastFull = useRef(0);
  const [full, setFull] = useState(false); // the last keystroke was refused: no room left
  // The larger box: where it opens (beside the small one, on screen), while it is open.
  const [at, setAt] = useState<{ left: number; top: number; width: number; above: boolean; dim: { left: number; top: number; width: number; height: number } } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  // Typed text goes in only if it still fits the kiosk (checked against the box on the kiosk, wherever it was typed).
  const commit = (raw: string) => {
    const v = raw.replace(/\s*\n\s*/g, " ");
    // Longer text that wouldn't fit is refused (React puts the box back as it was); shorter text always goes in.
    if (fits && ref.current && v.length > value.length && !fits(v, ref.current)) {
      setFull(true);
      // Said on every refused key (at most every 1.5 s), not just the first: the tip on screen doesn't change.
      if (Date.now() - lastFull.current > 1500) { lastFull.current = Date.now(); announce("Out of space", { force: true }); }
      return;
    }
    setFull(false);
    onChange(v);
  };
  const keys = (e: ReactKeyboardEvent<HTMLTextAreaElement>, close?: (restore: boolean) => void) => {
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      close?.(byKeyboard.current);
    }
    // While the larger box is open, Tab doesn't move on to another box: Enter, Esc or Done finishes first. Tab goes to
    // Done (so a keyboard or screen reader can reach it); Tab from Done comes back here and shakes the box.
    if (close && e.key === "Tab") {
      e.preventDefault();
      doneRef.current?.focus();
    }
    if (onMove && e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      onMove(e.key === "ArrowUp" ? -1 : 1);
    }
  };
  const openBig = () => {
    const el = ref.current;
    if (!big || !el) return;
    const r = el.getBoundingClientRect();
    const width = Math.min(window.innerWidth - 24, Math.max(r.width, 460));
    const left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12));
    const above = r.bottom + 190 > window.innerHeight; // no room under it: open above
    // The dimmed area: just the kiosk preview this box is on, not the rest of the page.
    const c = (el.closest("[data-stage]")?.parentElement ?? el).getBoundingClientRect();
    setAt({ left, top: above ? r.top - 10 : r.bottom + 10, width, above, dim: { left: c.left, top: c.top, width: c.width, height: c.height } });
  };
  /** restore: closed from the keyboard, so focus goes back to the small box (without opening the larger one again). */
  const closeBig = (restore = false) => {
    setAt(null);
    setFull(false);
    setNudged(false);
    if (restore) {
      noReopen.current = true;
      requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }));
    }
  };
  // Tab while the larger box is open doesn't move to another box: the box shakes and says how to finish.
  const [nudged, setNudged] = useState(false);
  const nudgeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nudge = () => {
    setNudged(false);
    requestAnimationFrame(() => setNudged(true));
    clearTimeout(nudgeTimer.current);
    nudgeTimer.current = setTimeout(() => setNudged(false), 1600);
    announce("Finish this box first: Enter, Done or Escape");
  };
  const tip = "Out of space";
  return (
    <>
    <textarea
      ref={ref}
      rows={1}
      className={`${className} ${styles.editText}`}
      data-big-open={at ? "" : undefined}
      value={value}
      placeholder={placeholder}
      aria-label={name}
      aria-haspopup={big ? "dialog" : undefined}
      maxLength={max}
      spellCheck
      onFocus={() => {
        onFocus?.();
        if (noReopen.current) { noReopen.current = false; return; }
        byKeyboard.current = performance.now() - lastPointerAt > 800;
        openBig();
      }}
      onBlur={() => { if (!at) setFull(false); }}
      onChange={(e) => commit(e.target.value)}
      onKeyDown={(e) => keys(e)}
    />
    {full && !at && <span className={styles.fitTip} data-editor-only="">{tip}</span>}
    {at && createPortal(
      // Catches every click outside the box: it finishes the box, and goes no further, so that click doesn't also open
      // another box (pick the next one with a second click). Only the preview is dimmed.
      <div className={styles.bigEditCatch} onMouseDown={(e) => { e.preventDefault(); closeBig(); }} aria-hidden="true">
        <div className={styles.bigEditBackdrop} style={at.dim} />
      </div>,
      document.fullscreenElement ?? document.body,
    )}
    {at && createPortal(
      <div
        className={styles.bigEdit}
        role="dialog"
        aria-modal="true"
        aria-label={name}
        data-nudged={nudged ? "" : undefined}
        style={{ left: at.left, top: at.top, width: at.width, transform: at.above ? "translateY(-100%)" : undefined }}
        data-editor-only=""
      >
        <div className={styles.bigEditHead}>
          <span>{label}</span>
          {max ? <span id={`${uid}-count`} className={styles.bigEditCount} data-near={value.length >= max - 5 ? "" : undefined}>{value.length} / {max}<span className="sr-only"> characters used</span></span> : null}
        </div>
        <textarea
          ref={bigRef}
          className={styles.bigEditText}
          autoFocus
          rows={3}
          value={value}
          placeholder={placeholder}
          aria-label={name}
          aria-describedby={[max ? `${uid}-count` : "", !full && !nudged ? `${uid}-hint` : ""].filter(Boolean).join(" ") || undefined}
          maxLength={max}
          spellCheck
          onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          onBlur={(e) => {
            const el = e.currentTarget;
            // Focus moving to Done (Tab, or VoiceOver's cursor) stays there; anywhere else comes back to the box.
            if (e.relatedTarget && el.parentElement?.contains(e.relatedTarget as Node)) return;
            requestAnimationFrame(() => { if (el.isConnected && document.hasFocus()) el.focus(); });
          }}
          onChange={(e) => commit(e.target.value)}
          onKeyDown={(e) => keys(e, closeBig)}
        />
        <div className={styles.bigEditFoot}>
          {full ? <span className={styles.bigEditTip}>{tip}</span>
            : nudged ? <span className={styles.bigEditNudge}>Finish this box first: Enter, Done or click outside</span>
            : <span id={`${uid}-hint`} className={styles.bigEditHint}>Enter, Esc or click outside to finish · it shows on the kiosk as you type</span>}
          <button
            ref={doneRef}
            type="button"
            className={styles.bigEditDone}
            onMouseDown={(e) => e.preventDefault()}
            // A click (detail 1+) closes as before; a keyboard or VoiceOver press (detail 0) also puts focus back.
            onClick={(e) => closeBig(e.detail === 0)}
            onKeyDown={(e) => { if (e.key === "Tab") { e.preventDefault(); bigRef.current?.focus(); nudge(); } }}
          >
            Done
          </button>
        </div>
      </div>,
      // In full screen only the full-screen preview shows, so the box goes in there.
      document.fullscreenElement ?? document.body,
    )}
    </>
  );
}

// ---- Overview content blocks ----------------------------------------------------------------
/** Each block type's look: the class of its main text and of its detail line. */
const BLOCK_TEXT: Record<BlockType, string> = {
  headline: styles.panelTitle,
  description: styles.blockDesc,
  feature: styles.rowA,
  use: styles.blockUse,
  spec: styles.blockSpecName,
  text: styles.blockText,
};
const BLOCK_DETAIL: Record<BlockType, string> = {
  headline: styles.rowB,
  description: styles.rowB,
  feature: styles.rowB,
  use: styles.rowB,
  spec: styles.blockSpecValue,
  text: styles.rowB,
};

/** A block as visitors see it (empty blocks show nothing). */
function ShowBlock({ b }: { b: Block }) {
  if (!b.text.trim() && !(b.detail ?? "").trim()) return null;
  if (b.type === "headline") return <h2 className={styles.panelTitle}>{b.text}</h2>;
  if (b.type === "spec")
    return (
      <div className={styles.blockSpec} data-id={b.id}>
        <span className={styles.blockSpecName} data-f="text">{b.text}</span>
        <span className={styles.blockSpecValue} data-f="detail">{b.detail}</span>
      </div>
    );
  return (
    <div className={styles.block} data-type={b.type} data-id={b.id} data-fit-item="">
      <span className={BLOCK_TEXT[b.type]} data-f="text">{b.text}</span>
      {b.detail?.trim() && <span className={BLOCK_DETAIL[b.type]} data-f="detail">{b.detail}</span>}
    </div>
  );
}

/** A block in the business portal's preview: its text typed in place, with small tools (move, detail, remove) that
 *  show on hover or focus. */
function EditBlock({ b, first, last, edit, n, total }: { b: Block; first: boolean; last: boolean; edit: NonNullable<HubEdit["blocks"]>; n: number; total: number }) {
  const kind = kindOf(b.type);
  const spec = b.type === "spec";
  // Screen readers: number the boxes when a kind repeats ("Selling point 2 of 3"); what's on screen doesn't change.
  const nth = total > 1 ? ` ${n}` : "";
  const move = (by: -1 | 1) => { if (!(by < 0 ? first : last)) edit.onMove(b.id, by); };
  return (
    <div className={`${spec ? styles.blockSpec : styles.block} ${styles.editBlock}`} data-type={b.type}>
      <EditText
        className={BLOCK_TEXT[b.type]}
        value={b.text}
        placeholder={kind.placeholder}
        label={kind.label}
        a11yLabel={total > 1 ? `${kind.label} ${n} of ${total}` : undefined}
        max={BLOCK_MAX[b.type][0]}
        fits={kind.detail ? (v, el) => overviewFits(el, b, "text", v) : undefined}
        autoFocus={edit.focusId === b.id}
        onChange={(v) => edit.onText(b.id, v)}
        onMove={move}
      />
      {kind.detail && (
        <EditText
          className={BLOCK_DETAIL[b.type]}
          value={b.detail ?? ""}
          placeholder={spec ? "Value" : "Description"}
          label={`${kind.label} ${spec ? "value" : "detail"}`}
          a11yLabel={`${kind.label}${nth} ${spec ? "value" : "detail"}`}
          max={BLOCK_MAX[b.type][1]}
          fits={(v, el) => overviewFits(el, b, "detail", v)}
          onChange={(v) => edit.onDetail(b.id, v)}
          onMove={move}
        />
      )}
      {/* The headline and description are fixed (one each); points can be moved and removed. */}
      {kind.detail && (
        <div className={styles.blockTools} role="toolbar" aria-label={`${kind.label}: tools`}>
          <span className={styles.blockKind}>{kind.label}</span>
          <button type="button" aria-label="Move up" title="Move up (Alt + ↑)" disabled={first} onClick={() => move(-1)}>↑</button>
          <button type="button" aria-label="Move down" title="Move down (Alt + ↓)" disabled={last} onClick={() => move(1)}>↓</button>
          <button type="button" aria-label={`Remove this ${kind.label.toLowerCase()}`} title="Remove" onClick={() => edit.onRemove(b.id)}>×</button>
        </div>
      )}
    </div>
  );
}

/** How many points each Overview column holds (the + Add a point button goes away when it's full), and the most
 *  characters each box takes (line, description), so nothing can run past its space on the kiosk. */
const MAX_POINTS = 3;
const BLOCK_MAX: Record<BlockType, [number, number]> = {
  headline: [60, 0], description: [110, 0], feature: [40, 80], use: [40, 80], spec: [32, 40], text: [40, 80],
};

/** "+ Add a point": a line and its description, in this column (the headline and description are fixed). It goes
 *  quiet when even a one-line point would run into the kiosk's Next button. */
function AddBlock({ onAdd, type }: { onAdd: (type: BlockType) => void; type: BlockType }) {
  const ref = useRef<HTMLDivElement>(null);
  // Measured after every render (typing in the column above changes how much room is left). The result is written
  // straight onto the button: it is a measurement of the page, not React state.
  useLayoutEffect(() => {
    const el = ref.current;
    const btn = el?.querySelector("button");
    if (!el || !btn) return;
    const room = overviewHasRoom(el, colOf(type));
    btn.disabled = !room;
    btn.title = room ? "" : "No room for another point: on the kiosk it would run into the Next button";
    if (room) delete el.dataset.full;
    else el.dataset.full = "";
  });
  return (
    <div ref={ref} className={styles.addBlock} data-editor-only="">
      <button type="button" className={styles.editAdd} onClick={(e) => { if (!e.currentTarget.disabled) onAdd(type); }}>
        <span className={styles.addRoom}>+ Add a point</span>
        <span className={styles.addFull}>Column full</span>
      </button>
    </div>
  );
}

// ---- The Overview's columns start below its headline and description ------------------------------------------
/** The points start a clear gap below the headline and description (at least at the kiosk's 218 px): a longer
 *  headline or description pushes them down instead of running into them. Set on the section as --ov-top, in stage
 *  px (offsets aren't affected by the stage's scaling). */
const OV_TOP = 218;
const OV_GAP = 24;
function useOverviewTop(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const sec = ref.current;
    const head = sec?.querySelector<HTMLElement>(`.${styles.ovHead}`);
    if (!sec || !head) return;
    const top = Math.max(OV_TOP, Math.ceil(head.offsetTop + head.offsetHeight + OV_GAP));
    if (sec.style.getPropertyValue("--ov-top") !== `${top}px`) sec.style.setProperty("--ov-top", `${top}px`);
  });
}

// ---- Does the Overview fit? --------------------------------------------------------------------
/** The Overview's columns have to end above this line (stage px): the top of the Next button (.navBtn, 556) less a
 *  small gap. The editor draws its text larger than the kiosk does, so it is checked against a hidden copy of the
 *  columns as visitors see them (OverviewProbe), not against the editor's own boxes. */
export const OVERVIEW_LIMIT = 548;
type Col = "left" | "right";
const colOf = (type: BlockType): Col => (type === "feature" ? "left" : "right");
const probeCol = (from: Element, col: string) =>
  from.closest("[data-stage]")?.querySelector<HTMLElement>(`[data-fit-probe] [data-col="${col}"]`) ?? null;

/** Where a copy of a probe column ends (stage px) after `change` edits the copy; the probe itself isn't touched. */
function bottomWith(col: HTMLElement, change: (copy: HTMLElement, sample: HTMLElement | null) => void): number {
  const copy = col.cloneNode(true) as HTMLElement;
  const sample = col.parentElement?.querySelector<HTMLElement>('[data-col="sample"] > [data-id]') ?? null;
  change(copy, sample);
  col.parentElement!.appendChild(copy);
  const bottom = copy.offsetTop + copy.offsetHeight;
  copy.remove();
  return bottom;
}

/** Would the Overview still fit on the kiosk with this block's line (or description) set to `value`? */
function overviewFits(from: Element, b: Block, field: "text" | "detail", value: string): boolean {
  const col = probeCol(from, colOf(b.type));
  if (!col) return true;
  const text = field === "text" ? value : b.text;
  const detail = field === "detail" ? value : (b.detail ?? "");
  const bottom = bottomWith(col, (copy, sample) => {
    let el = copy.querySelector<HTMLElement>(`[data-id="${CSS.escape(b.id)}"]`);
    if (!el) {
      // Not on the kiosk yet (nothing written): it shows once it has text, at the end of its column.
      if (!sample) return;
      el = sample.cloneNode(true) as HTMLElement;
      copy.appendChild(el);
    }
    const t = el.querySelector<HTMLElement>('[data-f="text"]');
    if (t) t.textContent = text;
    let d = el.querySelector<HTMLElement>('[data-f="detail"]');
    if (!d && detail.trim()) {
      d = sample?.querySelector<HTMLElement>('[data-f="detail"]')?.cloneNode(true) as HTMLElement | null;
      if (d) el.appendChild(d);
    }
    if (d) { if (detail.trim()) d.textContent = detail; else d.remove(); }
  });
  return bottom <= OVERVIEW_LIMIT;
}

/** Is there room in this column for one more point (a one-line line and a one-line description)? */
function overviewHasRoom(from: Element, c: Col): boolean {
  const col = probeCol(from, c);
  if (!col) return true;
  return bottomWith(col, (copy, sample) => { if (sample) copy.appendChild(sample.cloneNode(true)); }) <= OVERVIEW_LIMIT;
}

/** How far (stage px) the Overview's columns run past OVERVIEW_LIMIT on the kiosk; 0 when they fit. */
export function overviewOverflow(stage: Element): number {
  let over = 0;
  for (const c of ["left", "right"]) {
    const col = stage.querySelector<HTMLElement>(`[data-fit-probe] [data-col="${c}"]`);
    if (col) over = Math.max(over, col.offsetTop + col.offsetHeight - OVERVIEW_LIMIT);
  }
  return Math.max(0, Math.ceil(over));
}

// ---- Does a Parts / Key specs page fit? ------------------------------------------------------
/** Where an element ends on the 1280 × 720 kiosk (stage px), however the preview is scaled. */
function stageBottom(el: Element): number {
  const stage = el.closest("[data-stage]");
  if (!stage) return 0;
  const s = stage.getBoundingClientRect();
  const k = s.width / 1280 || 1;
  return (el.getBoundingClientRect().bottom - s.top) / k;
}
const panelProbe = (from: Element) => from.closest("[data-stage]")?.querySelector<HTMLElement>("[data-panel-probe] [data-probe-panel]") ?? null;

/** Where a copy of the hidden kiosk panel ends (stage px) after `change` edits the copy; the probe isn't touched. */
function panelBottomWith(panel: HTMLElement, change: (copy: HTMLElement, sampleRow: HTMLElement | null) => void): number {
  const copy = panel.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-probe-panel");
  const sample = panel.parentElement?.querySelector<HTMLElement>("[data-sample-row] > *") ?? null;
  change(copy, sample);
  panel.parentElement!.appendChild(copy);
  const bottom = stageBottom(copy);
  copy.remove();
  return bottom;
}

/** Would the Parts / Key specs page still end above the kiosk's Next button with this headline or row text? */
function panelFits(from: Element, change: { title?: string; row?: number; a?: string; b?: string }): boolean {
  const panel = panelProbe(from);
  if (!panel) return true;
  return panelBottomWith(panel, (copy, sample) => {
    if (change.title !== undefined) {
      const h = copy.querySelector<HTMLElement>('[data-f="title"]');
      if (h) h.textContent = change.title;
      return;
    }
    const row = copy.querySelector<HTMLElement>(`[data-i="${change.row}"]`);
    if (!row) return;
    if (change.a !== undefined) { const a = row.querySelector<HTMLElement>('[data-f="a"]'); if (a) a.textContent = change.a; }
    if (change.b !== undefined) {
      let b = row.querySelector<HTMLElement>('[data-f="b"]');
      if (!b && change.b.trim() && sample) { b = sample.querySelector<HTMLElement>('[data-f="b"]')?.cloneNode(true) as HTMLElement; if (b) row.appendChild(b); }
      if (b) { if (change.b.trim()) b.textContent = change.b; else b.remove(); }
    }
  }) <= OVERVIEW_LIMIT;
}

/** "+ Add part / spec": goes quiet ("List full") when even a one-line row would run into the Next button. */
function AddRow({ onAdd, noun }: { onAdd: () => void; noun: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const btn = ref.current;
    const panel = btn ? panelProbe(btn) : null;
    if (!btn || !panel) return;
    const room = panelBottomWith(panel, (copy, sample) => { const rows = copy.querySelector("[data-rows]"); if (rows && sample) rows.appendChild(sample.cloneNode(true)); }) <= OVERVIEW_LIMIT;
    btn.disabled = !room;
    btn.title = room ? "" : "No room for another row: on the kiosk it would run into the Next button";
    if (room) delete btn.dataset.full;
    else btn.dataset.full = "";
  });
  return (
    <button ref={ref} type="button" className={styles.editAdd} data-editor-only="" onClick={(e) => { if (!e.currentTarget.disabled) onAdd(); }}>
      <span className={styles.addRoom}>+ Add {noun}</span>
      <span className={styles.addFull}>List full</span>
    </button>
  );
}

/** A Parts / Key specs page exactly as visitors see it (headline and rows), hidden: the editor measures it to keep the
 *  text clear of the Next button. Drawn outside the editing view, so the editor's own boxes don't count. */
export function PanelProbe({ title, rows, kicker }: { title: string; rows: { a: string; b: string }[]; kicker: string }) {
  return (
    <div className={styles.hub} data-view="explore" data-panel-probe="" aria-hidden="true" style={{ visibility: "hidden", pointerEvents: "none" }}>
      <section className={styles.panel} data-probe-panel="" style={{ animation: "none" }}>
        <span className={styles.panelKicker}>{kicker}</span>
        <h1 className={styles.panelTitle} data-f="title">{title}</h1>
        <div className={styles.rows} data-rows="">
          {rows.map((r, i) => (
            <div key={i} className={styles.row} data-i={i}>
              <span className={styles.rowA} data-f="a">{r.a}</span>
              {r.b && <span className={styles.rowB} data-f="b">{r.b}</span>}
            </div>
          ))}
        </div>
      </section>
      <div data-sample-row="" style={{ display: "none" }}>
        <div className={styles.row}><span className={styles.rowA} data-f="a">Xg</span><span className={styles.rowB} data-f="b">Xg</span></div>
      </div>
    </div>
  );
}

/** The Overview's two columns exactly as visitors see them, hidden: the editor measures them to keep the text clear
 *  of the Next button. Drawn outside the editing view, so the editor's larger text doesn't apply to it. */
export function OverviewProbe({ demo }: { demo: PublishedDemo }) {
  const blocks = overviewBlocks(demo);
  const secRef = useRef<HTMLElement>(null);
  useOverviewTop(secRef);
  const head = blocks.filter((b) => (b.type === "headline" || b.type === "description") && b.text.trim());
  const shown = (b: Block) => b.text.trim() || b.detail?.trim();
  const left = blocks.filter((b) => b.type === "feature" && shown(b));
  const right = blocks.filter((b) => b.type !== "headline" && b.type !== "description" && b.type !== "feature" && shown(b));
  const sample: Block = { id: "fit-sample", type: "feature", text: "Xg", detail: "Xg" };
  return (
    <div className={styles.hub} data-view="overview" data-fit-probe="" aria-hidden="true" style={{ visibility: "hidden", pointerEvents: "none" }}>
      <section ref={secRef} className={styles.overview} style={{ animation: "none" }}>
        <div className={styles.ovHead}>{head.map((b) => <ShowBlock key={b.id} b={b} />)}</div>
        <div className={`${styles.ovCol} ${styles.ovLeft}`} data-col="left">{left.map((b) => <ShowBlock key={b.id} b={b} />)}</div>
        <div className={`${styles.ovCol} ${styles.ovRight}`} data-col="right">{right.map((b) => <ShowBlock key={b.id} b={b} />)}</div>
        {/* A one-line point, for "is there room for another?" (its first-child spacing doesn't matter: it is copied). */}
        <div className={`${styles.ovCol} ${styles.ovRight}`} data-col="sample"><div /><ShowBlock b={sample} /></div>
      </section>
    </div>
  );
}

// ---- Topic hub ---------------------------------------------------------------
// One stable array per part, so the 3D earbud only rebuilds when the lit part changes.
const NO_PARTS: PartId[] = [];
const ONE_PART = Object.fromEntries(MODEL.parts.map((p) => [p.id, [p.id]])) as Record<PartId, PartId[]>;

// ---- The idle show ------------------------------------------------------------------------------------------------
/** A person outline raising a hand: the invitation at the bottom of the idle show. */
const PersonIcon = () => (
  <svg className={styles.personIcon} width="34" height="40" viewBox="0 0 34 40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="14" cy="7" r="4.2" />
    <path d="M14 13v13M14 26l-5 11M14 26l5 11M14 16l-7 7" />
    <path className={styles.personArm} d="M14 16l8-6 3-8" />
  </svg>
);

/** The idle show's words on the right: they change scene by scene, each line easing in after the one before. */
function AttractSide({ scene }: { scene: AttractScene }) {
  return (
    <section key={scene.id} className={styles.attractSide} data-kind={scene.kind}>
      {scene.kicker && <span className={styles.attractKicker}>{scene.kicker}</span>}
      <h2 className={styles.attractTitle}>{scene.title}</h2>
      {scene.sub && <p className={styles.attractSub}>{scene.sub}</p>}
      {!!scene.items?.length && (
        <dl className={styles.attractSpecs}>
          {scene.items.map((x, i) => (
            <div key={i} className={styles.attractSpec} style={{ animationDelay: `${700 + i * 900}ms` }}>
              <dt>{x.a}</dt>
              {x.b && <dd>{x.b}</dd>}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** The idle show's invitation, along the bottom in place of the visitor buttons. While a raised hand is being held up,
 *  the pill fills from left to right over the time it takes to start (raiseMs), so the visitor can see it working. */
function AttractBeckon({ raising, raiseMs }: { raising: boolean; raiseMs: number }) {
  return (
    <div className={styles.attractBeckon} data-raising={raising ? "" : undefined} style={{ ["--raise" as string]: `${raiseMs}ms` }} aria-hidden="true">
      <span className={styles.beckonFill} />
      <PersonIcon />
      <span className={styles.beckonText}>{raising ? "Keep your hand up…" : "Step up and raise a hand to explore"}</span>
    </div>
  );
}

export function Hub(props: {
  topic: number;
  onPick: (i: number) => void;
  activeRow: number | null;
  modelPart: string | null; // the part of the model under the pointer
  /** Holding over the model (stops it turning, lights the part up) and pinch zoom on a part. */
  hold: HoldState;
  onRow: (i: number) => void;
  explode: number;
  accent: string;
  guide: { title: string; sub: string; tip: boolean };
  /** The camera view shows the hand instruction, so the pill at the top is left out (screen readers keep the note). */
  hintInCamera?: boolean;
  attract: boolean;
  /** Nobody at the kiosk: the idle show's current scene (lib/attract.ts). The page's own text, tabs and buttons make
   *  way for the show's words on the right and an invitation to step up. */
  attractScene?: AttractScene | null;
  /** The idle show: a raised hand is being held up to start (the invitation fills up), and how long that takes. */
  raising?: boolean;
  raiseMs?: number;
  onTeam: () => void;
  onBrochure: () => void;
  onContact: () => void;
  /** Business portal preview only: edit the topic's text in place. */
  edit?: HubEdit;
  /** Visitor kiosk only: a keyboard or screen reader starts a visit from the idle show (VoiceOver has no hand to raise). */
  onStart?: () => void;
  /** Visitor kiosk only: zoom back out of a part without a pinch (keyboard and screen readers). */
  onZoomOut?: () => void;
  /** The name screen readers give the page tabs (the portal has its own "Pages" list). */
  navLabel?: string;
  /** Business portal preview only: leave out what's only there to guide visitors: the instructions (hold a hand
   *  over…), the Explore the parts / Back to overview button, the Key specs / Parts toggle and the follow-up bar (the
   *  portal's sidebar switches between those). */
  editorPreview?: boolean;
}) {
  const demo = useContext(DemoContext);
  const { manageFocus, assistive } = useContext(KioskA11yContext);
  const productName = useProductName();
  const base = TOPICS[props.topic];
  const view = viewOf(base.id); // Overview or Explore the parts
  const edit = props.edit;
  const be = edit?.blocks; // editing the Overview's blocks (business portal preview only)
  // The Overview's blocks: the demo's own, or one built from its topic sections (older demos, and the built-in sample).
  const blocks: Block[] = demo ? overviewBlocks(demo) : blocksFromSections(TOPICS.map((x) => ({ id: x.id, title: x.title, rows: x.rows })));
  const published = demo?.sections.find((x) => x.id === base.id);
  // A demo from the portal shows exactly what was filled in, even if that's nothing; the built-in sample shows only
  // when nothing has been published.
  const t = demo
    ? { ...base, title: published?.title ?? "", rows: (published?.rows ?? []).map((r) => ({ a: r.a, b: r.b, part: undefined as PartId | undefined })) }
    : base;
  const interactive = PART_TOPICS.has(base.id);
  const active = interactive && props.activeRow !== null ? t.rows[props.activeRow] : undefined;
  // Sample earbud: the row's part. Uploaded model: the part whose name matches the row.
  const partNames = demo?.model ? (demo.model.partNames ?? Object.keys(demo.model.parts)) : [];
  const rowPart = (r: { a: string; part?: PartId }): string | null => (demo?.model ? matchPart(r.a, partNames) : (r.part ?? null));
  // Pointing at a part lights it and every row about it; pointing at (or swiping to) a row lights its part.
  const hoverPart = interactive ? props.modelPart : null;
  // Zoomed in on a part: that part stays lit; otherwise what's pointed at.
  const zoomPart = interactive && props.hold.zoomed ? props.hold.zoomPart : null;
  const litPart = zoomPart ?? hoverPart ?? (active ? rowPart(active) : null);
  const samplePart = (id: string | null) => (interactive && !demo?.model && id && id in ONE_PART ? ONE_PART[id as PartId] : NO_PARTS);
  // Pointing lights a part up; only a zoom turns the rest see-through.
  const highlight = samplePart(zoomPart);
  const glow = zoomPart ? NO_PARTS : samplePart(litPart);
  const rowLit = (r: (typeof t.rows)[number], i: number) => interactive && (hoverPart ? rowPart(r) === hoverPart : i === props.activeRow);
  // A published demo shows only what the business wrote (nothing is made up); before anything is published, the
  // built-in Orbit Earbuds example.
  const gestureText: GestureText = demo ? (demo.gestureText ?? { parts: {} }) : SAMPLE_GESTURE_TEXT;
  // Explore the parts: pointing at (or zooming into) a part shows just that part's details on the right.
  const focusPart = zoomPart ?? hoverPart;
  const focusRaw = focusPart ? gestureText.parts[focusPart] : undefined;
  // Text for gestures the business removed for this part isn't shown.
  const focusText = focusRaw && focusRaw.off?.length
    ? { ...focusRaw, pinch: focusRaw.off.includes("pinch") ? "" : focusRaw.pinch, specs: focusRaw.off.includes("pinch") || focusRaw.off.includes("specs") ? "" : focusRaw.specs }
    : focusRaw;
  const focusName = focusPart ? (demo ? focusPart : (SAMPLE_PART_NAMES[focusPart] ?? focusPart)) : "";
  const isOverview = view.id === "overview";
  // Visitors never see text run into the Next / Back buttons: whatever was published (an AI draft can be long), rows
  // and points that would end below the line are left out. Measured after every render; the editor shows everything
  // (it stops typing at the line instead).
  const hubRef = useRef<HTMLDivElement>(null);
  const ovRef = useRef<HTMLElement>(null);
  useOverviewTop(ovRef);
  useLayoutEffect(() => {
    const hub = hubRef.current;
    if (!hub || edit) return;
    const items = Array.from(hub.querySelectorAll<HTMLElement>("[data-panel] [data-fit-item]"));
    for (const el of items) el.hidden = false;
    const box = hub.getBoundingClientRect();
    const k = box.height / 720 || 1;
    for (const el of items) if ((el.getBoundingClientRect().bottom - box.top) / k > OVERVIEW_LIMIT) el.hidden = true;
  });
  // Overview: selling points on the left of the product; use cases, specs and other text on the right.
  const headBlocks = blocks.filter((b) => b.type === "headline" || b.type === "description");
  const leftBlocks = blocks.filter((b) => b.type === "feature");
  const rightBlocks = blocks.filter((b) => b.type !== "headline" && b.type !== "description" && b.type !== "feature");
  const showBlock = (b: Block) => {
    if (!be && !b.text.trim() && !b.detail?.trim()) return null; // nothing written: nothing shown
    const i = blocks.indexOf(b);
    const same = blocks.filter((x) => x.type === b.type);
    return be ? <EditBlock key={b.id} b={b} first={i === 0} last={i === blocks.length - 1} edit={be} n={same.indexOf(b) + 1} total={same.length} /> : <ShowBlock key={b.id} b={b} />;
  };
  // Screen readers (visitor kiosk only): each page has one heading to land on. A page change that takes focus away
  // (the button pressed is gone) moves it to the new page's heading, or to the part's name when zoomed in on a part.
  const h1 = useRef<HTMLHeadingElement>(null);
  const partH = useRef<HTMLHeadingElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  // Zooming back out: back to the row that was zoomed in on (before the page heading below gets a turn).
  const wasZoomed = useRef(false);
  useEffect(() => {
    if (wasZoomed.current && !zoomPart && manageFocus && focusIsLost() && props.activeRow !== null) focusQuietly(rowRefs.current[props.activeRow]);
    wasZoomed.current = !!zoomPart;
  }, [zoomPart]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusWhenLost(zoomPart ? partH : h1, [view.id, t.id, !!zoomPart, !!props.attractScene], manageFocus);
  const pageName = `${titleCase(productName)}: ${isOverview ? "Overview" : (PAGE_LABEL[t.id] ?? t.label)}`;
  const partName = (p: string) => (demo ? p : (SAMPLE_PART_NAMES[p] ?? p));
  // The same two buttons, in the same place, on every page: back on the left, forward on the right.
  const back = isOverview ? null : t.id === "specs" ? { label: "PARTS", to: "how" } : { label: "OVERVIEW", to: "what" };
  const forward = isOverview ? { label: "EXPLORE THE PARTS", to: "how" } : t.id === "how" ? { label: "KEY SPECS", to: "specs" } : null;
  return (
    <div ref={hubRef} className={styles.hub} data-view={view.id} data-editing={edit ? "" : undefined} data-attract={props.attractScene ? props.attractScene.kind : undefined}>
      {/* The idle show (nobody at the kiosk): plays like a product demo, and invites people over. */}
      {props.attractScene && (
        <>
          {/* Screen readers: the idle show's heading, and a way to start without raising a hand. Neither is drawn
              (the button shows as a small pill only while it has keyboard focus). */}
          {manageFocus && <h1 ref={h1} tabIndex={-1} className="sr-only">{titleCase(productName)}</h1>}
          {props.onStart && (
            <button type="button" className="sr-only-focusable" onClick={props.onStart}>
              Start exploring {titleCase(productName)}
            </button>
          )}
          <AttractBeckon raising={!!props.raising} raiseMs={props.raiseMs ?? 900} />
        </>
      )}
      {/* Screen readers: the page's heading (not drawn: the headline on the page is its title). */}
      {manageFocus && !props.attractScene && !edit && <h1 ref={h1} tabIndex={-1} className="sr-only">{pageName}</h1>}
      {/* No product name in the top-left corner: the headline says what it is. */}

      {/* The pages, as tabs along the top. */}
      {!zoomPart && !props.attractScene && (
        <nav className={styles.hubTabs} aria-label={props.navLabel ?? "Pages"}>
          {[{ id: "what", label: "OVERVIEW" }, { id: "how", label: "PARTS" }, { id: "specs", label: "KEY SPECS" }].map((x) => {
            const on = isOverview ? x.id === "what" : t.id === x.id;
            return (
              <button key={x.id} type="button" className={styles.hubTab} data-dwell={DWELL_TOPIC_MS} data-dwell-mouse="" data-current={on ? "" : undefined} aria-current={on ? "page" : undefined} onClick={() => props.onPick(topicIndex(x.id))}>
                {x.label}
                <span className={styles.dwellBar} aria-hidden="true" />
              </button>
            );
          })}
        </nav>
      )}

      {/* How to use it: a short pill along the top, centred; when the camera view is showing, the instruction is in it
          instead (Kiosk.tsx), and only the screen-reader note stays here. */}
      {!props.editorPreview && props.hintInCamera && (
        <span className="sr-only">With a keyboard or screen reader: use the page tabs, choose a row to zoom in on its part, and Escape to zoom out.</span>
      )}
      {!props.editorPreview && !props.hintInCamera && (
        <div className={styles.hubHint}>
          <HandIcon />
          {/* One short line: the instruction, or a nudge when the hand nears the camera's edge. */}
          {props.guide.tip
            ? <span key="tip" style={{ color: props.accent }}><b>{props.guide.sub}</b></span>
            : <span key={props.guide.title}><b>{props.guide.title.charAt(0) + props.guide.title.slice(1).toLowerCase()}</b></span>}
          <span className="sr-only">With a keyboard or screen reader: use the page tabs, choose a row to zoom in on its part, and Escape to zoom out.</span>
        </div>
      )}

      {/* The model, larger now there's no topic list: holding over it stops it turning (and in Explore the parts pulls
          the pointed part out); pinching zooms in on that part. data-model-zone is the area the kiosk treats as "over
          the model". */}
      <div className={styles.modelZone} data-model-zone="" aria-hidden="true" />
      <div className={styles.modelZoomClip}>
      <div
        className={styles.modelZoom}
        data-zoomed={zoomPart ? "" : undefined}
        style={{ transform: zoomPart ? `translate(${props.hold.shift[0]}px, ${props.hold.shift[1]}px) scale(${props.hold.scale})` : "none", transformOrigin: "0 0" }}
      >
        <ProductModel topicId={t.id} accent={props.accent} explode={props.explode} highlight={highlight} glow={glow} rowPart={litPart} zoomPart={zoomPart} interactive={interactive} paused={(interactive && props.hold.holding) || !!zoomPart} frozen={!!zoomPart} zoomScale={zoomPart ? props.hold.scale : 1} />
      </div>
      </div>
      {/* Screen readers: what the model (a drawing they can't see) shows right now. Read when reached, not spoken. */}
      {(!demo || demo.model) && (
        <p className="sr-only">
          {titleCase(productName)}, shown in 3D:{" "}
          {zoomPart ? `zoomed in on ${partName(zoomPart)}.` : litPart ? `${partName(litPart)} is lit up.` : interactive ? "pulled apart into its parts." : "turning slowly."}
        </p>
      )}

      {!zoomPart && !props.editorPreview && back && (
        <HandButton className={`${styles.navBtn} ${styles.navBack}`} ms={DWELL_TOPIC_MS} onClick={() => props.onPick(topicIndex(back.to))} label={`Back to ${back.label}`}>
          <span aria-hidden="true">←</span> {back.label}
        </HandButton>
      )}
      {/* The portal's preview: where Back and Next sit on the kiosk, drawn as markers (not buttons). */}
      {props.editorPreview && back && (
        <div className={`${styles.navBtn} ${styles.navBack} ${styles.navGhost}`} aria-hidden="true" data-editor-only="">
          <span>←</span> {back.label}
        </div>
      )}
      {props.editorPreview && forward && (
        <div className={`${styles.navBtn} ${styles.navForward} ${styles.navGhost}`} aria-hidden="true" data-editor-only="">
          {forward.label} <span>→</span>
        </div>
      )}
      {!zoomPart && !props.editorPreview && forward && (
        <HandButton className={`${styles.navBtn} ${styles.navForward}`} ms={DWELL_TOPIC_MS} onClick={() => props.onPick(topicIndex(forward.to))} label={`Next: ${forward.label}`}>
          {forward.label} <span aria-hidden="true">→</span>
        </HandButton>
      )}

      {props.attractScene ? (
        <AttractSide scene={props.attractScene} />
      ) : focusPart && !isOverview && !edit ? (
      <section key={`part-${focusPart}`} className={styles.panel} data-panel="">
        <span className={styles.panelKicker}>{zoomPart ? "ZOOMED IN" : "PARTS"}</span>
        <h2 ref={partH} tabIndex={-1} className={styles.panelTitle}>{focusName}</h2>
        {/* Keyboard and screen readers: the way out of a zoom without a pinch (Esc does the same). Not drawn unless it
            has keyboard focus. */}
        {zoomPart && props.onZoomOut && (
          <button type="button" className="sr-only-focusable" onClick={props.onZoomOut}>Zoom out, back to all parts</button>
        )}
        <div className={styles.partDetail}>
          {focusText?.hover && <span className={styles.partDetailLead}>{focusText.hover}</span>}
          {/* Parts: what the part does. Key specs: its numbers. */}
          {t.id !== "specs" && focusText?.pinch && <p className={styles.partDetailBody}>{focusText.pinch}</p>}
          {t.id === "specs" && focusText?.specs && (
            <div className={styles.partDetailSpecs}>
              <span className={styles.partDetailLabel}>SPECS</span>
              <span>{demoSpec(focusName, focusText.specs)}</span>
            </div>
          )}
          {!zoomPart && <span className={styles.partDetailHint}>Spread your fingers to zoom in</span>}
        </div>
      </section>
      ) : view.id === "overview" ? (
      // The Overview: the headline above the product, selling points on its left, the rest on its right.
      <section ref={ovRef} key="overview" className={styles.overview} data-panel="">
        <div className={styles.ovHead}>
          {/* The product name is in the top-left corner (typed there when editing). */}
          {headBlocks.map(showBlock)}
        </div>
        <div className={`${styles.ovCol} ${styles.ovLeft}`}>
          {leftBlocks.map(showBlock)}
          {be && leftBlocks.length < MAX_POINTS && <AddBlock onAdd={be.onAdd} type="feature" />}
        </div>
        <div className={`${styles.ovCol} ${styles.ovRight}`}>
          {rightBlocks.map(showBlock)}
          {be && rightBlocks.length < MAX_POINTS && <AddBlock onAdd={be.onAdd} type="use" />}
        </div>
      </section>
      ) : (
      // Explore the parts: the parts list (pointing at or swiping to a row lights its part), or the key specs.
      <section key={t.id} className={styles.panel} data-panel="">
        <span className={styles.panelKicker}>EXPLORE THE PARTS · {(PAGE_LABEL[t.id] ?? t.label).toUpperCase()}</span>
        {edit ? (
          <EditText className={styles.panelTitle} value={t.title} placeholder="Write a headline" label="Headline" fits={(v, el) => panelFits(el, { title: v })} onChange={edit.onTitle} />
        ) : t.title ? <h2 className={styles.panelTitle}>{t.title}</h2> : null}
        <div className={styles.rows}>
          {t.rows.map((r, i) => edit ? (
            // Keyed by position, so a row keeps its text box (and the cursor) while it is typed in.
            <div key={i} className={`${styles.row} ${styles.editRow}`} data-active={rowLit(r, i) ? "" : undefined}>
              <EditText max={32} className={styles.rowA} value={r.a} placeholder={t.id === "specs" ? "Spec" : "Part"} label={`Row ${i + 1}`} a11yLabel={`${PAGE_LABEL[t.id] ?? t.label} row ${i + 1}, ${t.id === "specs" ? "spec name" : "part name"}`} fits={(v, el) => panelFits(el, { row: i, a: v })} onChange={(v) => edit.onRow(i, { a: v })} onFocus={interactive ? () => props.onRow(i) : undefined} />
              <EditText max={70} className={styles.rowB} value={r.b} placeholder="Detail (optional)" label={`Row ${i + 1} detail`} a11yLabel={`${PAGE_LABEL[t.id] ?? t.label} row ${i + 1}, detail`} fits={(v, el) => panelFits(el, { row: i, b: v })} onChange={(v) => edit.onRow(i, { b: v })} onFocus={interactive ? () => props.onRow(i) : undefined} />
              <button type="button" className={styles.editRemove} aria-label={`Remove row ${i + 1}`} title="Remove this row" onClick={() => edit.onRemoveRow(i)}>×</button>
            </div>
          ) : (
            <div
              key={`${i}-${r.a}`}
              ref={(el) => { rowRefs.current[i] = el; }}
              className={styles.row}
              data-fit-item=""
              data-dwell={interactive ? DWELL_BUTTON_MS : undefined}
              data-row={interactive ? i : undefined}
              data-active={rowLit(r, i) ? "" : undefined}
              // Keyboard and screen readers: a row is a button (Enter or Space zooms in on its part, as a tap does).
              role={interactive ? "button" : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-current={interactive && rowLit(r, i) ? "true" : undefined}
              onKeyDown={interactive ? (e) => {
                if (e.key === "Enter" || (e.key === " " && assistive)) { e.preventDefault(); props.onRow(i); }
              } : undefined}
              onClick={interactive ? () => props.onRow(i) : undefined}
            >
              <span className={styles.rowA}>{r.a}</span>
              {/* Key specs left as placeholders show stand-in numbers to visitors (lib/demoFill.ts). */}
              {r.b && <span className={styles.rowB}>{t.id === "specs" ? demoSpec(r.a, r.b) : r.b}</span>}
            </div>
          ))}
          {edit && t.rows.length < edit.maxRows && <AddRow onAdd={edit.onAddRow} noun={t.id === "specs" ? "spec" : "part"} />}
        </div>
      </section>
      )}

      {/* The ways to follow up, two buttons in the top-right corner (the page tabs are along the bottom). The business
          portal's preview shows them too, as on the kiosk (a click there opens that screen in the editor). */}
      {(
      <div className={styles.hubActions}>
        <HandButton className={styles.pillBtn} onClick={props.onBrochure}>
          <DownloadIcon />
          Digital brochure
        </HandButton>
        <HandButton className={styles.pillBtn} onClick={props.onContact}>
          <TeamIcon />
          Contact our team
        </HandButton>
      </div>
      )}
    </div>
  );
}

/** One way to reach the team, two choices: someone comes over now, or the team follows up later. */
export function ReachOut(props: { onNow: () => void; onLater: () => void; onBack: () => void }) {
  const { manageFocus } = useContext(KioskA11yContext);
  const h1 = useRef<HTMLHeadingElement>(null);
  useFocusWhenLost(h1, [], manageFocus);
  return (
    <>
      <BackLink onBack={props.onBack} />
      {/* aria-label: in sentence case, so "US" isn't spelled out. */}
      <h1 ref={h1} tabIndex={-1} className={styles.reachTitle} aria-label="How would you like to reach us?">HOW WOULD YOU LIKE TO REACH US?</h1>
      <div className={styles.reachChoices}>
        {/* Each card is named by its title; the line under it is its description. */}
        <button type="button" className={styles.reachCard} data-dwell={DWELL_BUTTON_MS} onClick={props.onNow} aria-labelledby="reach-now-t" aria-describedby="reach-now-b">
          <TeamIcon />
          <span id="reach-now-t" className={styles.leadCardTitle}>TALK TO SOMEONE NOW</span>
          <span id="reach-now-b" className={styles.leadCardBody}>A team member comes over to you at the booth.</span>
          <span className={styles.dwellBar} aria-hidden="true" />
        </button>
        <button type="button" className={styles.reachCard} data-dwell={DWELL_BUTTON_MS} onClick={props.onLater} aria-labelledby="reach-later-t" aria-describedby="reach-later-b">
          <ContactIcon />
          <span id="reach-later-t" className={styles.leadCardTitle}>CONTACT ME LATER</span>
          <span id="reach-later-b" className={styles.leadCardBody}>Leave your details and we’ll follow up after the event.</span>
          <span className={styles.dwellBar} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}

// ---- Shared pieces for the "leave your details" screens --------------------------------
const CONFIRM_S = 10; // confirmation screens go back to the topics after this long
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A phone number: at least 7 digits, with the usual spaces, dashes, dots, brackets or a leading +. */
const PHONE_RE = /^\+?[\d\s().-]{7,}$/;
const isPhone = (v: string) => PHONE_RE.test(v) && v.replace(/\D/g, "").length >= 7;

type SendProps = {
  session: Session;
  onChange: (patch: Partial<Session>) => void;
  onSent: (method: LeadMethod, kind: LeadKind) => void;
  onBack: () => void;
};

function BackLink({ onBack }: { onBack: () => void }) {
  // Bottom left, in the same place and style as the demo pages' Back button, so it's as easy to hold a hand over.
  return (
    <HandButton className={`${styles.navBtn} ${styles.navBack} ${styles.navBackLow}`} onClick={onBack} label="Back to exploring">
      <span aria-hidden="true">←</span> BACK
    </HandButton>
  );
}

/** A follow-up screen's title, top left. It is the screen's heading for screen readers, which land on it when the
 *  screen opens (unless the confirmation's title takes focus instead). */
function ScreenTitle({ children, focus = true, className }: { children: ReactNode; focus?: boolean; className?: string }) {
  const { manageFocus } = useContext(KioskA11yContext);
  const ref = useRef<HTMLHeadingElement>(null);
  useFocusWhenLost(ref, [], manageFocus && focus);
  return <h1 ref={ref} tabIndex={-1} className={className ?? styles.eyebrow}>{children}</h1>;
}

/** The exploded earbud on the left of the team / brochure screens. */
function SideModel({ accent }: { accent: string }) {
  const demo = useContext(DemoContext);
  return (
    <div className={styles.sideModel} aria-hidden="true">
      {demo?.model ? (
        // eslint-disable-next-line @next/next/no-img-element
        <div className={styles.modelPicture}><img src={demo.model.whole} alt="" /></div>
      ) : demo ? (
        <NoModel />
      ) : (
        <Model3D geo={MODEL} accent={accent} explode={1} highlight={[]} />
      )}
    </div>
  );
}

/** Name / email / company (and optionally questions) form. */
function DetailsForm(props: {
  session: Session;
  onChange: (patch: Partial<Session>) => void;
  onSubmit: () => void;
  heading?: string;
  questions?: boolean;
  className?: string;
  /** Leave contact info: one "mode of contact" field that takes an email address or a phone number. */
  anyContact?: boolean;
  /** Which request this is, for the "type on your phone" form. */
  kind: "team" | "brochure" | "contact";
  /** The screen shows the phone QR code itself (Leave contact info): the form leaves out its own and passes the
   *  address up. Otherwise the form shows a small QR row of its own, always visible. */
  onPhoneUrl?: (url: string | null) => void;
  /** The Contact form's wording (the business's own, or Playform's): its labels, editable in the editor. */
  text?: ContactText;
}) {
  const s = props.session;
  const { assistive } = useContext(KioskA11yContext);
  const editCtx = useContext(ContactEditContext);
  const edit = props.text ? editCtx : null;
  // A field's label: the business's wording on the Contact form (editable there in the editor), else the default.
  const label = (key: "name" | "contact" | "company" | "questions", id: string, className: string, fallback: string) => {
    const v = props.text ? props.text[key] : fallback;
    return edit
      ? <EditText key={key} className={className} value={v} placeholder={DEFAULT_CONTACT_TEXT[key]} label={`${key[0].toUpperCase()}${key.slice(1)} label`} max={60} onChange={(x) => edit(key, x)} />
      : <label htmlFor={id} className={className}>{v}</label>;
  };
  const [emailError, setEmailError] = useState(false);
  // Screen readers: the field's error, said when it happens and tied to the field (the button's text says it on screen).
  const errorText = props.anyContact ? "Check the email or phone number, for example name@example.com or 555-123-4567." : "Check the email address, for example name@example.com.";
  // Screen readers on a tablet: use the device's own keyboard (VoiceOver types with it) instead of the on-screen one.
  const [deviceKeyboard, setDeviceKeyboard] = useState(false);
  // The field being typed into with the on-screen keyboard (null: keyboard closed).
  const [active, setActive] = useState<"name" | "email" | "company" | "questions" | null>(null);
  const order: ("name" | "email" | "company" | "questions")[] = ["name", "email", "company", ...(props.questions ? (["questions"] as const) : [])];
  const send = () => {
    const v = s.email.trim();
    if (!(EMAIL_RE.test(v) || (props.anyContact && isPhone(v)))) {
      setEmailError(true);
      setActive("email");
      announce(errorText);
      // Keyboard / screen reader: take them to the field to fix it (a hand user's screen stays as it is).
      if (assistive) requestAnimationFrame(() => focusQuietly(document.getElementById("lead-email")));
      return false;
    }
    setActive(null);
    props.onSubmit();
    return true;
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };

  // Type on your phone: a one-time code for this form; the kiosk checks every 2 s whether the phone has sent details.
  const [code] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("") + Date.now().toString(36));
  const [phoneOk, setPhoneOk] = useState<boolean | null>(null); // null: still checking; false: not set up here
  const submitRef = useRef(props.onSubmit);
  const changeRef = useRef(props.onChange);
  useEffect(() => {
    submitRef.current = props.onSubmit;
    changeRef.current = props.onChange;
  });
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const res = await fetch(`/api/handoff/${code}`, { cache: "no-store" });
        if (res.status === 503) { if (!stop) setPhoneOk(false); return; } // not set up on this deployment
        if (!stop) setPhoneOk(true);
        const json = await res.json();
        if (json.details && !stop) {
          const d = json.details as { name: string; email: string; company: string; questions: string };
          changeRef.current({ name: d.name, email: d.email, company: d.company, questions: d.questions });
          setActive(null);
          setTimeout(() => submitRef.current(), 0); // the session has the details now
          return;
        }
      } catch {
        /* offline: try again */
      }
      if (!stop) timer = setTimeout(check, 2000);
    };
    check();
    return () => { stop = true; clearTimeout(timer); };
  }, [code]);
  // The QR always shows; it only says it can't be used where the site has nowhere to pass the details through.
  const phoneUrl = phoneOk !== false && typeof window !== "undefined" ? `${window.location.origin}/type/${code}?k=${props.kind}` : null;
  const onPhoneUrl = props.onPhoneUrl;
  useEffect(() => { onPhoneUrl?.(phoneUrl); }, [phoneUrl, onPhoneUrl]);

  const fieldValue = (f: NonNullable<typeof active>) => (f === "name" ? s.name : f === "email" ? s.email : f === "company" ? s.company : s.questions);
  const setField = (f: NonNullable<typeof active>, v: string) => {
    if (f === "email") setEmailError(false);
    props.onChange({ [f]: v } as Partial<Session>);
  };
  const next = () => {
    const i = active ? order.indexOf(active) : -1;
    if (i >= 0 && i < order.length - 1) {
      setActive(order[i + 1]);
      // Keyboard / screen reader: focus follows NEXT to the next field.
      if (assistive) requestAnimationFrame(() => focusQuietly(document.getElementById(`lead-${order[i + 1]}`)));
    } else send();
  };
  const labels = { name: "Your name", email: props.anyContact ? "Mode of contact" : "Your email", company: "Company", questions: "Your questions" };
  // Picking a field (holding a hand over it, a tap or a click) opens the keyboard for it. inputMode "none" keeps a
  // tablet's own keyboard from popping up over ours; a real keyboard still types as usual.
  const pick = (f: NonNullable<typeof active>) => ({
    "data-dwell": DWELL_BUTTON_MS,
    "data-active": active === f ? "" : undefined,
    // (Not for a keyboard or screen reader user: VoiceOver on a tablet types with the device's own keyboard.)
    inputMode: assistive || deviceKeyboard ? undefined : ("none" as const),
    onFocus: () => setActive(f),
    onClick: () => setActive(f),
  });

  return (
    <form className={`${styles.formCard} ${props.className ?? ""}`} onSubmit={submit} noValidate aria-label={props.heading ? titleCase(props.heading) : "Your details"}>
      {props.heading && (edit && props.text ? <EditText className={styles.formHeading} value={props.heading} placeholder={DEFAULT_CONTACT_TEXT.heading} label="Form heading" max={40} onChange={(v) => edit("heading", v)} /> : <h2 className={styles.formHeading}>{props.heading}</h2>)}
      {label("name", "lead-name", styles.leadCardTitle, "TYPE YOUR NAME")}
      <input id="lead-name" type="text" placeholder="first name, last name" autoComplete="off" className={styles.input} value={s.name} onChange={(e) => props.onChange({ name: e.target.value })} {...pick("name")} />
      {label("contact", "lead-email", styles.leadCardTitle, props.anyContact ? "MODE OF CONTACT" : "TYPE YOUR EMAIL")}
      <input
        id="lead-email"
        type="text"
        placeholder={props.anyContact ? "name@example.com or (XXX-XXX-XXXX)" : "name@example.com"}
        autoComplete="off"
        className={styles.input}
        aria-required="true"
        aria-invalid={emailError || undefined}
        aria-describedby={emailError ? "lead-email-error" : undefined}
        value={s.email}
        onChange={(e) => setField("email", e.target.value)}
        {...pick("email")}
      />
      {emailError && <span id="lead-email-error" className="sr-only">{errorText}</span>}
      {label("company", "lead-company", styles.inputLabel, "COMPANY (OPTIONAL)")}
      <input id="lead-company" type="text" placeholder="company" autoComplete="off" className={`${styles.input} ${styles.inputSmall}`} value={s.company} onChange={(e) => props.onChange({ company: e.target.value })} {...pick("company")} />
      {props.questions && (
        <>
          {label("questions", "lead-questions", styles.inputLabel, "LET US KNOW IF YOU HAVE ANY SPECIFIC QUESTIONS")}
          <textarea id="lead-questions" placeholder="Type here" className={`${styles.input} ${styles.textarea}`} value={s.questions} onChange={(e) => props.onChange({ questions: e.target.value })} {...pick("questions")} />
        </>
      )}
      {/* The keyboard panel comes right after the fields it types into, so screen readers meet it in that order. It is
          drawn in a fixed place on the left of the screen, so where it sits here doesn't move it. */}
      {active && (
        <TypingPanel
          key={active}
          kind={active === "email" ? (props.anyContact ? "contact" : "email") : active}
          label={labels[active]}
          value={fieldValue(active)}
          onChange={(v) => setField(active, v)}
          onNext={next}
          onClose={() => {
            const f = active;
            setActive(null);
            // Keyboard / screen reader: back to the field it was typing into (the panel's own Close is gone).
            if (assistive) requestAnimationFrame(() => focusQuietly(document.getElementById(`lead-${f}`)));
          }}
          onDeviceKeyboard={() => {
            setDeviceKeyboard(true);
            requestAnimationFrame(() => document.getElementById(`lead-${active}`)?.focus());
          }}
          name={s.name}
        />
      )}
      {/* Typing on a phone: always visible (not hidden in the keyboard). Picking a field types on the screen. */}
      {!props.onPhoneUrl && phoneUrl && (
        <div className={styles.phoneInline}>
          <PhoneQr url={phoneUrl} className={styles.phoneInlineQr} />
          <span className={styles.phoneInlineText}>
            <b>TYPE ON YOUR PHONE</b>
            <span>Scan to fill this in on your phone, or pick a box to type here.</span>
          </span>
        </div>
      )}
      <button type="submit" className={styles.submitBtn} data-dwell={DWELL_BUTTON_MS}>
        {emailError ? (props.anyContact ? "CHECK THE EMAIL OR PHONE NUMBER" : "CHECK THE EMAIL ADDRESS") : <><SendIcon /> SUBMIT</>}
        <span className={styles.dwellBar} aria-hidden="true" />
      </button>
    </form>
  );
}

/** Confirmation with a ring that counts down, then goes back to the topics. */
function Confirmation(props: { title: string; body: string; onDone: () => void; accent: string; eyebrow: string; note?: string }) {
  const { assistive, manageFocus } = useContext(KioskA11yContext);
  // Screen readers land on the title, so they hear what happened; the body follows it.
  const title = useRef<HTMLHeadingElement>(null);
  useFocusWhenLost(title, [], manageFocus);
  const [left, setLeft] = useState(CONFIRM_S);
  const done = useRef(props.onDone);
  useEffect(() => {
    done.current = props.onDone;
  });
  useEffect(() => {
    // Keyboard / screen reader: no 10 s limit (there may be a lot to read); the visit's own timers still apply.
    if (assistive) return;
    const start = Date.now();
    const id = setInterval(() => {
      const l = Math.max(0, CONFIRM_S - Math.floor((Date.now() - start) / 1000));
      setLeft(l);
      if (l === 0) {
        clearInterval(id);
        done.current();
      }
    }, 250);
    return () => clearInterval(id);
  }, [assistive]);
  const C = 2 * Math.PI * 52;
  return (
    <>
      <ScreenTitle focus={false} className="sr-only">{props.eyebrow}</ScreenTitle>
      <BackLink onBack={props.onDone} />
      <SideModel accent={props.accent} />
      <div className={styles.confirm}>
        <h2 ref={title} tabIndex={-1} className={styles.confirmTitle}>{props.title}</h2>
        <span className={styles.confirmBody}>{props.body}</span>
        <button type="button" className={styles.countdown} data-dwell={DWELL_BUTTON_MS} onClick={props.onDone} aria-label={assistive ? "Back to home" : `Back to home in ${left} seconds`}>
          <svg width="124" height="124" viewBox="0 0 124 124" aria-hidden="true">
            <circle cx="62" cy="62" r="52" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1.5" />
            <circle cx="62" cy="62" r="52" fill="none" stroke="#C8D8FF" strokeWidth="6" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - left / CONFIRM_S)} transform="rotate(-90 62 62)" style={{ transition: "stroke-dashoffset 250ms linear" }} />
          </svg>
          <span className={styles.countdownText}>Back to Home<br />{left} sec</span>
        </button>
        {props.note && <span className={styles.confirmNote}>{props.note}</span>}
      </div>
    </>
  );
}

// ---- Talk to our team now ------------------------------------------------------------
export function Team(props: SendProps & { accent: string }) {
  const [done, setDone] = useState(false);
  const [phoneUrl, setPhoneUrl] = useState<string | null>(null);
  if (done) {
    return (
      <Confirmation
        eyebrow="ASK OUR TEAM"
        title="YOUR SPOT IS SAVED"
        body="Feel free to keep looking around. You have been emailed a ticket number and wait time to return."
        onDone={props.onBack}
        accent={props.accent}
      />
    );
  }
  const sent = (method: LeadMethod) => {
    props.onSent(method, "team");
    setDone(true);
  };
  return (
    <>
      <BackLink onBack={props.onBack} />
      {/* Same place as Leave contact info: the intro and the phone QR code on the left, the form on the right. */}
      <div className={styles.contactIntro}>
        <h2 className={styles.contactTitle}>TALK TO SOMEONE NOW</h2>
        <span className={styles.contactBody}>
          Leave your name and email, and a team member will come over to you at the booth.{" "}
          {phoneUrl && <b>Scan QR code to type on your phone.</b>}
        </span>
        <PhoneQr url={phoneUrl} className={styles.contactQr} />
      </div>
      {/* The page's name is for screen readers only (it isn't shown); the form card is centred top to bottom. */}
      <div className={styles.formColumn}>
        <ScreenTitle className="sr-only">ASK OUR TEAM</ScreenTitle>
        <DetailsForm kind="team" session={props.session} onChange={props.onChange} onSubmit={() => sent("email")} heading="OR TYPE IT HERE" onPhoneUrl={setPhoneUrl} />
      </div>
    </>
  );
}

// ---- Get the digital brochure -------------------------------------------------------
/** Where the brochure opens on a visitor's phone: the published demo as a page to read (app/brochure). */
const brochureUrl = () => {
  if (typeof window === "undefined") return null;
  const booth = kioskBooth();
  return `${window.location.origin}/brochure${booth ? `?booth=${encodeURIComponent(booth)}` : ""}`;
};

export function Brochure(props: SendProps & { accent: string }) {
  const [done, setDone] = useState(false);
  const [phoneUrl, setPhoneUrl] = useState<string | null>(null);
  const [openUrl] = useState(brochureUrl);
  const brochureEdit = useContext(BrochureEditContext);
  if (done) {
    return (
      <Confirmation
        eyebrow="DIGITAL BROCHURE"
        title="THE BROCHURE IS ON ITS WAY"
        body={`We’ll send it to ${props.session.email}, with the topics you explored.`}
        onDone={props.onBack}
        accent={props.accent}
      />
    );
  }
  const sent = (method: LeadMethod) => {
    props.onSent(method, "brochure");
    setDone(true);
  };
  return (
    <>
      <BackLink onBack={props.onBack} />
      {/* Two QR codes in the same place as Leave contact info: one opens the brochure on the visitor's phone right
          away (nothing to type); the other opens this form on their phone, to have it emailed. */}
      <div className={styles.contactIntro}>
        <h2 className={styles.contactTitle}>GET THE DIGITAL BROCHURE</h2>
        <span className={styles.contactBody}>Read it on your phone now, or have it emailed to you.</span>
        <div className={styles.qrPair}>
          {brochureEdit ? (
            <BrochureQrEdit edit={brochureEdit} qr={<PhoneQr url={openUrl} className={styles.contactQr} alt="QR code that opens the brochure on your phone" />} />
          ) : (
            <figure className={styles.qrTile}>
              <PhoneQr url={openUrl} className={styles.contactQr} alt="QR code that opens the brochure on your phone" />
              <figcaption><b>Open it on your phone</b>Nothing to type</figcaption>
            </figure>
          )}
          {phoneUrl && (
            <figure className={styles.qrTile}>
              <PhoneQr url={phoneUrl} className={styles.contactQr} />
              <figcaption><b>Email it to me</b>Type your email on your phone</figcaption>
            </figure>
          )}
        </div>
      </div>
      {/* The page's name is for screen readers only (it isn't shown); the form card is centred top to bottom. */}
      <div className={styles.formColumn}>
        <ScreenTitle className="sr-only">DIGITAL BROCHURE</ScreenTitle>
        <DetailsForm kind="brochure" session={props.session} onChange={props.onChange} onSubmit={() => sent("email")} heading="OR TYPE YOUR EMAIL HERE" onPhoneUrl={setPhoneUrl} />
      </div>
    </>
  );
}

// ---- Leave contact info for later -----------------------------------------------------
export function Contact(props: SendProps & { accent: string; onBrochure: () => void }) {
  const productName = useProductName();
  const demo = useContext(DemoContext);
  const text = contactText(demo?.contactText);
  const contactEdit = useContext(ContactEditContext);
  const [done, setDone] = useState(false);
  const [phoneUrl, setPhoneUrl] = useState<string | null>(null);
  if (done) {
    return (
      <Confirmation
        eyebrow="LEAVE CONTACT INFO"
        title="THANKS, WE’LL BE IN TOUCH"
        body={`Your details have been sent to the ${productName ? `${titleCase(productName)} team` : "team"}. They’ll be in touch about your inquiry.`}
        note={`Your contact information will be deleted after ${demo?.retentionDays ? `${demo.retentionDays} day${demo.retentionDays === 1 ? "" : "s"}` : demo ? "[X days]" : "30 days"}.`}
        onDone={props.onBack}
        accent={props.accent}
      />
    );
  }
  const sent = (method: LeadMethod) => {
    props.onSent(method, "contact");
    setDone(true);
  };
  return (
    <>
      <BackLink onBack={props.onBack} />
      {/* The phone QR code is right there on the screen (not hidden in the keyboard); the keyboard covers this side
          while it's open. */}
      <div className={styles.contactIntro}>
        {contactEdit ? (
          <EditText className={styles.contactTitle} value={text.title} placeholder={DEFAULT_CONTACT_TEXT.title} label="Contact form title" max={40} onChange={(v) => contactEdit("title", v)} />
        ) : <h2 className={styles.contactTitle}>{text.title}</h2>}
        {contactEdit ? (
          <EditText className={styles.contactBody} value={text.intro} placeholder={DEFAULT_CONTACT_TEXT.intro} label="Contact form intro" max={140} onChange={(v) => contactEdit("intro", v)} />
        ) : (
          <span className={styles.contactBody}>
            {text.intro}{" "}
            {phoneUrl && <b>Scan QR code to type on your phone.</b>}
          </span>
        )}
        <PhoneQr url={phoneUrl} className={styles.contactQr} />
      </div>
      {/* The page's name is for screen readers only (it isn't shown); the form card is centred top to bottom. */}
      <div className={styles.formColumn}>
        <ScreenTitle className="sr-only">LEAVE CONTACT INFO</ScreenTitle>
        <DetailsForm
          kind="contact"
          session={props.session}
          onChange={props.onChange}
          onSubmit={() => sent("email")}
          heading={text.heading}
          anyContact
          questions
          text={text}
          onPhoneUrl={setPhoneUrl}
        />
      </div>
    </>
  );
}

/** The portal's preview: the brochure QR code as a button. Until a brochure is linked it pulses, with a "Click to link
 *  your brochure" badge; a click opens a box over it (like the large typing box) to paste the link, or upload a PDF. */
function BrochureQrEdit({ edit, qr }: { edit: BrochureEdit; qr: ReactNode }) {
  const [at, setAt] = useState<{ left: number; top: number; width: number; dim: React.CSSProperties } | null>(null);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const linked = !!edit.url;
  const open = () => {
    const b = btn.current?.getBoundingClientRect();
    const stage = btn.current?.closest("[data-stage]")?.getBoundingClientRect();
    if (!b) return;
    const width = 420;
    const left = Math.max(12, Math.min(b.left, window.innerWidth - width - 12));
    setLink(edit.url ?? "");
    setError("");
    setAt({ left, top: b.top, width, dim: stage ? { left: stage.left, top: stage.top, width: stage.width, height: stage.height } : { inset: 0 } });
  };
  const close = () => { setAt(null); requestAnimationFrame(() => btn.current?.focus({ preventScroll: true })); };
  const connect = () => {
    let url = link.trim();
    if (!url) { setError("Paste the link to your brochure."); input.current?.focus(); return; }
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try { new URL(url); } catch { setError("That doesn't look like a link. Paste the full address."); input.current?.focus(); return; }
    edit.onConnect(url);
    close();
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={styles.qrTileEdit}
        data-unlinked={linked ? undefined : ""}
        data-editor-only=""
        onClick={open}
        aria-haspopup="dialog"
        aria-label={linked ? `Brochure QR code: opens ${edit.name ?? edit.url}. Change the link` : "Link your brochure to this QR code"}
      >
        <span className={styles.qrTileEditCode}>
          {qr}
          <span className={styles.qrTileBadge}>{linked ? "✓ Linked · change" : "Click to link your brochure"}</span>
        </span>
        <span className={styles.qrTileCaption}><b>Open it on your phone</b>{linked ? (edit.name ?? edit.url!.replace(/^https?:\/\//, "")) : "Nothing to type"}</span>
      </button>
      {at && createPortal(
        <div className={styles.bigEditCatch} onMouseDown={(e) => { e.preventDefault(); close(); }} aria-hidden="true">
          <div className={styles.bigEditBackdrop} style={at.dim} />
        </div>,
        document.fullscreenElement ?? document.body,
      )}
      {at && createPortal(
        <div className={`${styles.bigEdit} ${styles.linkEdit}`} role="dialog" aria-modal="true" aria-label="Link your brochure" style={{ left: at.left, top: at.top, width: at.width }} data-editor-only="">
          <div className={styles.bigEditHead}><span>Link your brochure</span></div>
          <input
            ref={input}
            className={styles.linkEditInput}
            autoFocus
            type="url"
            inputMode="url"
            value={link}
            placeholder="Paste the link to your brochure (https://…)"
            aria-label="Link to your brochure"
            aria-invalid={error ? true : undefined}
            onChange={(e) => { setLink(e.target.value); setError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); connect(); } if (e.key === "Escape") { e.preventDefault(); close(); } }}
          />
          {error ? <span className={styles.bigEditNudge} role="alert">{error}</span> : <span className={styles.bigEditHint}>Visitors’ phones open this when they scan the code, once you publish.</span>}
          <div className={styles.bigEditFoot}>
            {edit.onUpload ? (
              <label className={styles.linkEditUpload} data-busy={edit.busy ? "" : undefined}>
                {edit.busy ? "Uploading…" : "or upload a PDF"}
                <input type="file" accept=".pdf,application/pdf" disabled={edit.busy} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { edit.onUpload!(f); close(); } }} />
              </label>
            ) : <span />}
            <span style={{ display: "flex", gap: 8 }}>
              <button type="button" className={styles.linkEditCancel} onClick={close}>Cancel</button>
              <button type="button" className={styles.bigEditDone} onClick={connect}>Link</button>
            </span>
          </div>
        </div>,
        document.fullscreenElement ?? document.body,
      )}
    </>
  );
}
