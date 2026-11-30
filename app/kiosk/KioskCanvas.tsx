"use client";

// The visitor kiosk's topic screen, drawn from a demo you pass in, at any size. The business portal uses it as a live
// preview of the draft: it is the same Hub component the kiosk shows, so what the business sees is what visitors see.
//
// It is only the picture. No camera, hand tracking, idle timers or window-wide keyboard / mouse listeners (those live
// in Kiosk.tsx), so typing in the portal never reaches it, and nothing is recorded or sent. Buttons and rows respond to
// clicks so the business can look around, the same way a visitor's touch would. With `edit`, the text can be typed
// into where it appears; `onOverflow` reports when it runs past the space the kiosk has for it.

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PART_TOPICS, TOPICS, viewOf } from "@/lib/product";
import type { PublishedDemo } from "@/lib/published";
import type { HoldState } from "./Kiosk";
import { BigEditContext, Brochure, Contact, DemoContext, Hub, ModelFileContext, OverviewProbe, overviewOverflow, Team, type HubEdit } from "./Screens";
import { newSession, type Session } from "@/lib/session";
import styles from "./kiosk.module.css";

const STAGE_W = 1280;
const STAGE_H = 720;
/** The panel's text must end above this line (stage px), clear of the bottom nav bar (Talk to our team, Get digital
 *  brochure, Give us your contact). */
export const PANEL_LIMIT = 628;
const ACCENT = "#BFD8FF";
/** Nobody's hand on the model: it keeps turning, nothing is zoomed. */
const STILL: HoldState = { holding: false, part: null, zoomed: false, zoomPart: null, origin: "50% 50%", shift: [0, 0], scale: 1.6 };

// The kiosk's own guide text (Kiosk.tsx): a visitor with the camera on, and nobody there (the idle loop).
const GUIDE = { title: "HOLD A HAND OVER A BUTTON", sub: "It opens after a second", tip: false };
const PART_GUIDE = { title: "POINT AT A PART OR A ROW", sub: "The matching part and details light up", tip: false };
const IDLE_GUIDE = { title: "RAISE A HAND TO START", sub: "Pick what you want to know, in any order", tip: false };

export type KioskAction = "team" | "brochure" | "contact";

/** Which kiosk screen to show: the topic screen, or one of the follow-up screens. */
export type CanvasScreen = "hub" | KioskAction;

export default function KioskCanvas({ demo, modelFile, topicId, screen = "hub", onPickTopic, onAction, onBack, edit, attract, onOverflow, footer, footerSummary, footerKey, width, zoomable, className }: {
  demo: PublishedDemo;
  /** The model file for the live 3D view (pictures show without it). */
  modelFile: { name: string; data: ArrayBuffer } | null;
  /** The topic shown (what: the Overview; how: Parts; specs: Key specs). */
  topicId: string;
  /** The follow-up screens (Talk to our team, the brochure, the contact form) show as visitors see them; what's typed
   *  into them stays in this preview (nothing is sent or saved). */
  screen?: CanvasScreen;
  /** A follow-up screen's Back was clicked. */
  onBack?: () => void;
  /** Explore the parts, Back to overview, Key specs or Parts was clicked. */
  onPickTopic?: (id: string) => void;
  /** Talk to our team, Get digital brochure or Give us your contact was clicked. */
  onAction?: (action: KioskAction) => void;
  /** Editor only: make the shown text editable where it appears. */
  edit?: HubEdit;
  /** Show it as the idle loop does (nobody at the kiosk). */
  attract?: boolean;
  /** Editor only: how far (stage px) the text runs past the bottom of its space; 0 when it fits. With it, an
   *  overflowing panel is marked with a line where the text has to end. */
  onOverflow?: (px: number) => void;
  /** Editor only: shown along the bottom, where visitors see the follow-up bar (the editor's preview leaves that
   *  out). Drawn at page size, not scaled with the kiosk. */
  footer?: ReactNode;
  /** The footer folded up: a one-line summary (e.g. the page's status). It starts folded, so it doesn't sit over the
   *  text being edited; clicking it opens it. */
  footerSummary?: ReactNode;
  /** Changes when what the footer says changes (another page, new notes): the folded pill then flags it. */
  footerKey?: string;
  /** Width on the page (px); the 1280×720 kiosk is scaled to it. */
  width: number;
  /** Editor only: zoom in to read and edit (the kiosk scrolls inside the same frame), and the larger typing box. */
  zoomable?: boolean;
  className?: string;
}) {
  const index = Math.max(0, TOPICS.findIndex((t) => t.id === topicId));
  const id = TOPICS[index].id;
  const interactive = PART_TOPICS.has(id);
  // Editing the Overview: a hidden copy of its columns as visitors see them, to keep the text clear of the Next button.
  const probe = screen === "hub" && !!edit?.blocks && viewOf(id).id === "overview";
  // The row clicked in Explore the parts lights its part, until another page shows.
  const [row, setRow] = useState<{ topic: string; i: number } | null>(null);
  const activeRow = row && row.topic === id ? row.i : null;
  // Editor: how far it's zoomed in (1 = the whole kiosk fits the frame), and whether clicking a box opens the larger
  // typing box (remembered in this browser).
  const [zoom, setZoom] = useState(1);
  const [bigBox, setBigBox] = useState(() => {
    try { return typeof window === "undefined" || localStorage.getItem("playform.bigEditBox") !== "off"; } catch { return true; }
  });
  const z = zoomable ? zoom : 1;
  const scale = (width / STAGE_W) * z;
  const scrollRef = useRef<HTMLDivElement>(null);
  // Zooming keeps the middle of what's in view in the middle.
  const lastZoom = useRef(z);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prev = lastZoom.current;
    lastZoom.current = z;
    if (!el || prev === z) return;
    const k = z / prev;
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * k - el.clientWidth / 2;
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * k - el.clientHeight / 2;
  }, [z]);
  const ZOOMS = [1, 1.25, 1.5, 2];
  const zi = ZOOMS.indexOf(zoom);
  // The follow-up screens' form, kept only in this preview.
  const [session, setSession] = useState<Session>(newSession);
  const follow = {
    session,
    onChange: (patch: Partial<Session>) => setSession((s) => ({ ...s, ...patch })),
    onSent: () => { /* a preview: nothing is sent or saved */ },
    onBack: () => onBack?.(),
    accent: ACCENT,
  };

  // Does the text fit? Measured after every render (typing changes it), in stage px, so the scaling doesn't matter.
  const stageRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(0);
  const report = useRef(onOverflow);
  useLayoutEffect(() => {
    report.current = onOverflow;
  });
  useLayoutEffect(() => {
    if (!report.current) return;
    // The Overview: measured on the hidden kiosk copy of its columns (the editor's own text is drawn larger).
    if (probe && stageRef.current) {
      const px = overviewOverflow(stageRef.current);
      if (px !== over) setOver(px);
      return;
    }
    // The bottom of the visitor's text: editor-only controls (+ Add content block) don't count.
    const panel = stageRef.current?.querySelector<HTMLElement>("[data-panel]");
    let bottom = 0;
    if (panel) for (const el of Array.from(panel.querySelectorAll<HTMLElement>(":scope > *, [data-panel] > * > *"))) {
      // Skip editor-only controls, and any box holding one (its own children are measured instead).
      if (el.closest("[data-editor-only]") || el.querySelector("[data-editor-only]")) continue;
      let y = el.offsetHeight;
      for (let n: HTMLElement | null = el; n && n !== stageRef.current; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
      bottom = Math.max(bottom, y);
    }
    const px = Math.max(0, Math.ceil(bottom - PANEL_LIMIT));
    if (px !== over) setOver(px);
  });
  useLayoutEffect(() => {
    report.current?.(over);
  }, [over]);

  return (
    <div className={`${styles.canvas} ${className ?? ""}`} style={{ width, height: (STAGE_H * width) / STAGE_W }}>
      <div ref={scrollRef} className={styles.canvasScroll} data-zoomed={z > 1 ? "" : undefined}>
      <div style={{ width: STAGE_W * scale, height: STAGE_H * scale }}>
      <div ref={stageRef} data-stage="" className={styles.stage} style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}>
        <BigEditContext.Provider value={!!zoomable && bigBox}>
        <DemoContext.Provider value={demo}>
          <ModelFileContext.Provider value={modelFile}>
            <div aria-hidden="true" className={styles.frame} />
            {probe && <OverviewProbe demo={demo} />}
            {screen === "team" && <Team key="team" {...follow} />}
            {screen === "brochure" && <Brochure key="brochure" {...follow} />}
            {screen === "contact" && <Contact key="contact" {...follow} onBrochure={() => onAction?.("brochure")} />}
            {screen === "hub" && <Hub
              topic={index}
              onPick={(i) => onPickTopic?.(TOPICS[i].id)}
              activeRow={activeRow}
              modelPart={null}
              hold={STILL}
              onRow={(i) => setRow({ topic: id, i })}
              explode={interactive ? 1 : 0}
              accent={ACCENT}
              guide={attract ? IDLE_GUIDE : interactive ? PART_GUIDE : GUIDE}
              attract={!!attract}
              onTeam={() => onAction?.("team")}
              onBrochure={() => onAction?.("brochure")}
              onContact={() => onAction?.("contact")}
              edit={edit}
              editorPreview={!!edit}
            />}
            {onOverflow && over > 0 && !probe && (
              // Editor only: where the text has to end, so the business can see how much to cut.
              <div className={styles.overflowLine} style={{ top: PANEL_LIMIT }} aria-hidden="true">
                <span>Text must end above this line · {over} px over</span>
              </div>
            )}
          </ModelFileContext.Provider>
        </DemoContext.Provider>
        </BigEditContext.Provider>
      </div>
      </div>
      </div>
      {zoomable && (
        // Editor: zoom in to read and edit; the larger typing box on or off.
        <div className={styles.zoomBar} role="toolbar" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" title="Zoom out" disabled={zi <= 0} onClick={() => setZoom(ZOOMS[Math.max(0, zi - 1)])}>−</button>
          <button type="button" className={styles.zoomValue} title="Fit the whole kiosk" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="Zoom in" title="Zoom in" disabled={zi >= ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, zi + 1)])}>+</button>
          <span className={styles.zoomSep} />
          <button
            type="button"
            className={styles.zoomToggle}
            aria-pressed={bigBox}
            title="When on, clicking a text box opens a larger box to type in"
            onClick={() => setBigBox((b) => { try { localStorage.setItem("playform.bigEditBox", b ? "off" : "on"); } catch { /* not saved */ } return !b; })}
          >
            Large typing box {bigBox ? "on" : "off"}
          </button>
        </div>
      )}
      {footer && (
        <FoldingFooter summary={footerSummary} scale={width / STAGE_W} changeKey={footerKey}>
          {footer}
        </FoldingFooter>
      )}
    </div>
  );
}

/** The editor's footer over the bottom of the preview: folded into a small pill (its status) so it never covers the
 *  boxes; Show opens the details, Hide folds them again. When what it says changes (another note, a new status), the
 *  pill says so (a pulsing dot and "New") until it's opened. */
function FoldingFooter({ children, summary, scale, changeKey }: { children: ReactNode; summary?: ReactNode; scale: number; changeKey?: string }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(changeKey); // the notes last shown open
  const changed = changeKey !== seen && !open;
  if (!open && summary) {
    return (
      <button
        type="button"
        className={styles.canvasFooterPill}
        data-changed={changed ? "" : undefined}
        style={{ left: 40 * scale, bottom: 14 * scale }}
        onClick={() => { setOpen(true); setSeen(changeKey); }}
        aria-expanded="false"
        title={changed ? "Something new needs a look: show the details" : "Show the details"}
      >
        {changed && <span className={styles.footerNew} aria-label="Changed">NEW</span>}
        {summary}
        <span className={styles.footerToggle} aria-hidden="true">Show ▴</span>
      </button>
    );
  }
  return (
    <div className={styles.canvasFooter} style={{ left: 40 * scale, right: 40 * scale, bottom: 14 * scale, minHeight: 60 * scale }}>
      {children}
      {summary && (
        <button type="button" className={styles.footerHide} onClick={() => { setOpen(false); setSeen(changeKey); }} aria-expanded="true" title="Hide the details">Hide ▾</button>
      )}
    </div>
  );
}
