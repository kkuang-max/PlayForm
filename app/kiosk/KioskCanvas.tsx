"use client";

// The visitor kiosk's topic screen, drawn from a demo you pass in, at any size. The business portal uses it as a live
// preview of the draft: it is the same Hub component the kiosk shows, so what the business sees is what visitors see.
//
// It is only the picture. No camera, hand tracking, idle timers or window-wide keyboard / mouse listeners (those live
// in Kiosk.tsx), so typing in the portal never reaches it, and nothing is recorded or sent. Buttons and rows respond to
// clicks so the business can look around, the same way a visitor's touch would. With `edit`, the text can be typed
// into where it appears; `onOverflow` reports when it runs past the space the kiosk has for it.

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PAGE_LABEL, PART_TOPICS, TOPICS, viewOf } from "@/lib/product";
import type { PublishedDemo } from "@/lib/published";
import type { HoldState } from "./Kiosk";
import { BigEditContext, BrochureEditContext, ContactEditContext, type BrochureEdit, Brochure, Contact, DemoContext, Hub, ModelFileContext, OverviewProbe, overviewOverflow, PanelProbe, OVERVIEW_LIMIT, Team, type HubEdit } from "./Screens";
import type { ContactText } from "@/lib/contactText";
import { newSession, type Session } from "@/lib/session";
import { attractScenes } from "@/lib/attract";
import styles from "./kiosk.module.css";
import { loadThemeFont, safeTheme, themeVars } from "@/lib/theme";
import { focusQuietly } from "../a11y/focus";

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

export default function KioskCanvas({ demo, modelFile, topicId, screen = "hub", onPickTopic, onAction, onBack, edit, attract, onOverflow, footer, footerSummary, footerKey, width, bigEdit, className, brochureEdit, contactEdit }: {
  demo: PublishedDemo;
  /** Portal only: link the business's own brochure to the brochure screen's QR code. */
  brochureEdit?: BrochureEdit;
  /** The Contact form page: its wording is editable in place. */
  contactEdit?: (key: keyof ContactText, value: string) => void;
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
  /** Editor only: clicking a text box opens a larger box to type in, and the preview can go full screen. */
  bigEdit?: boolean;
  className?: string;
}) {
  // The idle show (Idle animation): the same scenes as the kiosk plays, each for its own time, looping. The demo is read
  // through a ref so the editor re-rendering doesn't restart a scene's timer.
  const demoNow = useRef(demo);
  useLayoutEffect(() => {
    demoNow.current = demo;
  });
  const [sceneAt, setSceneAt] = useState(0);
  // Keyboard focus inside the preview (a keyboard or screen reader user reading it), or the OS's Reduce Motion
  // setting: the idle show holds still on its scene.
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!attract || held || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scenes = attractScenes(demoNow.current);
    const t = setTimeout(() => setSceneAt((n) => n + 1), scenes[sceneAt % scenes.length].ms);
    return () => clearTimeout(t);
  }, [attract, sceneAt, held]);
  const scene = attract ? (() => { const sc = attractScenes(demo); return sc[sceneAt % sc.length]; })() : null;
  const index = Math.max(0, TOPICS.findIndex((t) => t.id === (scene ? scene.topic : topicId)));
  const id = TOPICS[index].id;
  const interactive = PART_TOPICS.has(id);
  // Editing the Overview: a hidden copy of its columns as visitors see them, to keep the text clear of the Next button.
  const probe = screen === "hub" && !!edit?.blocks && viewOf(id).id === "overview";
  // Editing Parts / Key specs: the same, for the page's headline and rows.
  const panelSection = screen === "hub" && edit && viewOf(id).id !== "overview" ? demo.sections.find((x) => x.id === id) : undefined;
  // The row clicked in Explore the parts lights its part, until another page shows.
  const [row, setRow] = useState<{ topic: string; i: number } | null>(null);
  const activeRow = scene ? (scene.row ?? null) : row && row.topic === id ? row.i : null;
  // Editor: the preview full screen (Esc or the button leaves it), drawn as large as the screen allows.
  const fsRef = useRef<HTMLDivElement>(null);
  const [fsWidth, setFsWidth] = useState<number | null>(null);
  useEffect(() => {
    const size = () => setFsWidth(document.fullscreenElement === fsRef.current ? Math.min(window.innerWidth, (window.innerHeight * STAGE_W) / STAGE_H) : null);
    document.addEventListener("fullscreenchange", size);
    window.addEventListener("resize", size);
    return () => {
      document.removeEventListener("fullscreenchange", size);
      window.removeEventListener("resize", size);
    };
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void fsRef.current?.requestFullscreen?.();
  };
  const shownWidth = fsWidth ?? width;
  const scale = shownWidth / STAGE_W;
  // The business's design system (portal: Design system), drawn here exactly as on the kiosk.
  const theme = demo.theme;
  const accent = theme ? safeTheme(theme).theme.accent : ACCENT;
  useEffect(() => { loadThemeFont(theme?.font); }, [theme?.font]);
  // The follow-up screens' form, kept only in this preview.
  const [session, setSession] = useState<Session>(newSession);
  const follow = {
    session,
    onChange: (patch: Partial<Session>) => setSession((s) => ({ ...s, ...patch })),
    onSent: () => { /* a preview: nothing is sent or saved */ },
    onBack: () => onBack?.(),
    accent,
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
    const panelProbe = stageRef.current?.querySelector<HTMLElement>("[data-panel-probe] [data-probe-panel]");
    if (panelProbe) {
      const px = Math.max(0, Math.ceil(panelProbe.offsetTop + panelProbe.offsetHeight - OVERVIEW_LIMIT));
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
    <div
      ref={fsRef}
      className={fsWidth ? styles.canvasFull : undefined}
      // Keyboard focus only: a button reached with Tab (a text box clicked into also shows as focus-visible, so those
      // don't count, and nothing changes for the mouse).
      onFocus={(e) => { if (attract) setHeld((e.target as Element).matches(":focus-visible:not(input, textarea, select)")); }}
      onBlur={(e) => { if (!fsRef.current?.contains(e.relatedTarget as Node)) setHeld(false); }}
    >
    <div className={`${styles.canvas} ${className ?? ""}`} style={{ width: shownWidth, height: STAGE_H * scale }}>
      <div ref={stageRef} data-stage="" className={styles.stage} style={{ transform: `scale(${scale})`, transformOrigin: "0 0", ...themeVars(theme) }}>
        <BigEditContext.Provider value={!!bigEdit}>
        <BrochureEditContext.Provider value={brochureEdit ?? null}>
        <ContactEditContext.Provider value={contactEdit ?? null}>
        <DemoContext.Provider value={demo}>
          <ModelFileContext.Provider value={modelFile}>
                {probe && <OverviewProbe demo={demo} />}
            {panelSection && <PanelProbe title={panelSection.title} rows={panelSection.rows} kicker={`EXPLORE THE PARTS · ${(PAGE_LABEL[id] ?? id).toUpperCase()}`} />}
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
              accent={accent}
              guide={attract ? IDLE_GUIDE : interactive ? PART_GUIDE : GUIDE}
              attract={!!attract}
              attractScene={scene}
              onTeam={() => onAction?.("team")}
              onBrochure={() => onAction?.("brochure")}
              onContact={() => onAction?.("contact")}
              edit={edit}
              editorPreview={!!edit}
              navLabel="Kiosk preview pages"
            />}
            {onOverflow && over > 0 && !probe && !panelSection && (
              // Editor only: where the text has to end, so the business can see how much to cut.
              <div className={styles.overflowLine} style={{ top: PANEL_LIMIT }} aria-hidden="true">
                <span>Text must end above this line · {over} px over</span>
              </div>
            )}
          </ModelFileContext.Provider>
        </DemoContext.Provider>
        </ContactEditContext.Provider>
        </BrochureEditContext.Provider>
        </BigEditContext.Provider>
      </div>
      {footer && fsWidth && (
        <FoldingFooter summary={footerSummary} scale={scale} changeKey={footerKey}>
          {footer}
        </FoldingFooter>
      )}
      {bigEdit && (
        <button type="button" className={styles.fullBtn} onClick={toggleFull} title={fsWidth ? "Leave full screen (Esc)" : "Show the preview full screen"} aria-label={fsWidth ? "Exit full screen" : "Full screen"}>
          {fsWidth ? "Exit full screen" : "⛶ Full screen"}
        </button>
      )}
    </div>
    {/* (Outside the preview's box, which clips: in the open space under it.) */}
    {footer && !fsWidth && (
      <FoldingFooter summary={footerSummary} scale={scale} changeKey={footerKey} below>
        {footer}
      </FoldingFooter>
    )}
    </div>
  );
}

/** The editor's notes, in the open space under the preview, across its width (over its bottom-left corner only in full screen, where
 *  there is no space under it), so they never cover the kiosk: folded into a small pill (its status); Show opens the
 *  details, Hide folds them again. When what it says changes (another note, a new status), the
 *  pill says so (a pulsing dot and "New") until it's opened. */
function FoldingFooter({ children, summary, scale, changeKey, below = false }: { children: ReactNode; summary?: ReactNode; scale: number; changeKey?: string; below?: boolean }) {
  // Under the preview: just below its bottom edge, from its left edge (opened, across its full width, kept short so it
  // stays clear of the editor's Next button below). In full screen: over its bottom-left corner.
  const place = below ? { left: 0, top: "calc(100% + 10px)" } : { left: 40 * scale, bottom: 14 * scale };
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(changeKey); // the notes last shown open
  const changed = changeKey !== seen && !open;
  // Keyboard and screen readers: Show and Hide each replace the button pressed, so focus goes on to the one that
  // takes its place (only for a keyboard or VoiceOver press, detail 0: a click leaves focus as it was).
  const panelId = useId();
  const pill = useRef<HTMLButtonElement>(null);
  const hide = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    focusQuietly(open ? hide.current : pill.current);
  }, [open]);
  if (!open && summary) {
    return (
      <button
        ref={pill}
        type="button"
        className={styles.canvasFooterPill}
        data-changed={changed ? "" : undefined}
        style={place}
        onClick={(e) => { refocus.current = e.detail === 0; setOpen(true); setSeen(changeKey); }}
        aria-expanded="false"
        aria-controls={panelId}
        title={changed ? "Something new needs a look: show the details" : "Show the details"}
      >
        {changed && <span className={styles.footerNew}>NEW</span>}
        {summary}
        <span className={styles.footerToggle} aria-hidden="true">Show ▴</span>
      </button>
    );
  }
  return (
    <div id={panelId} className={styles.canvasFooter} data-below={below ? "" : undefined} style={below ? { ...place, right: 0 } : { ...place, right: 40 * scale, minHeight: 60 * scale }}>
      {children}
      {summary && (
        <button ref={hide} type="button" className={styles.footerHide} onClick={(e) => { refocus.current = e.detail === 0; setOpen(false); setSeen(changeKey); }} aria-expanded="true" aria-controls={panelId} aria-label="Hide" title="Hide the details">Hide ▾</button>
      )}
    </div>
  );
}
