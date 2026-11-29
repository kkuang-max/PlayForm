"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PAGE_LABEL, STORY, TOPICS } from "@/lib/product";
import { buildModelParts, MODEL_ACCEPT, MODEL_EXT, STEP_EXT, type LoadedModel } from "@/lib/modelParts";
import { deleteFile, loadFile, saveFile } from "@/lib/fileStore";
import { EMPTY_PART_TEXT, type PartText } from "@/lib/gestureText";
import { MAX_ROWS, publishDemo, publishModelFile, savePreviewDemo, shrinkImage, type PublishedDemo } from "@/lib/published";
import { authHeader, supabase, supabaseEnabled, UPLOADS } from "@/lib/supabase";
import { AccountMenu, BoothsAndLeads, KioskIcon, SignIn, useAccount } from "./Account";
import KioskCanvas, { type CanvasScreen, type KioskAction } from "../kiosk/KioskCanvas";
import type { HubEdit } from "../kiosk/Screens";
import { blocksFromSections, newBlockId, overviewProblems, type Block, type BlockType } from "@/lib/overview";
import GestureDemo, { type DemoGesture } from "./GestureDemo";
import styles from "./business.module.css";

// Business portal: exhibitors set up their kiosk demo. Two ways in:
//  - Auto (default): upload a product doc + 3D model; the AI drafts every section, then review and edit them one by one.
//  - Manual: go section by section, uploading a pdf or pasting notes for each.
// Both end on the gesture mapping screens. Everything is drawn on a 1280×720 artboard that is
// scaled to fit the window, so it looks the same on any screen size or resolution.

type Row = { a: string; b: string };
type Section = {
  id: string;
  label: string;
  title: string;
  rows: Row[];
  // Filled in when the AI builds the section from the product doc:
  source?: string; // where in the doc, e.g. "p. 3"
  quote?: string; // supporting excerpt
  needsReview?: boolean;
  reviewNote?: string;
};
type Mapping = { gesture: string; sectionId: string; part: string; mode: string };
type Mode = "auto" | "manual";
type BusinessConfig = {
  productName: string;
  documentName: string;
  modelName: string;
  sections: Section[];
  mappings: Mapping[];
  /** What each gesture shows, per slide of the interactions viewer ("Whole product" or a part name). */
  partText?: Record<string, PartText>;
  notes: Record<string, string>; // manual: what was pasted per section
  sectionFiles: Record<string, string>; // manual: pdf chosen per section
  aiBuilt?: boolean; // sections were drafted by the AI from the product doc
  /** The Overview's content blocks, once the business has edited them. Until then they are built from the What it is,
   *  What's different and Where it's used sections (which are always kept, and still published for older kiosks). */
  overview?: { blocks: Block[] };
};
type Screen =
  | { name: "a-upload" }
  | { name: "a-edit"; id: string }
  | { name: "m-model" }
  | { name: "m-section"; index: number }
  | { name: "i-list" }
  | { name: "account" };

/** The last setup step: what each gesture does on the parts (Explore the parts: Parts and Key specs). */
const GESTURE_STEP = "Gestures for parts & specs";
const STAGE_W = 1280;
const STAGE_H = 720;
// Review: the kiosk preview sits beside the left sidebar, from just under the top bar. In a window wider than 16:9 the
// artboard widens (up to MAX_STAGE_W) so the preview, which keeps the kiosk's 16:9 shape, can reach the bottom.
const REVIEW_LEFT = 278; // 80 px page margin + the sidebar
const REVIEW_TOP = 128; // just under the title, so the preview can span to the progress bar's right edge
const MAX_STAGE_W = 1640;
const PAGE_X = 80; // side margin on every setup step
const PAGE_BOTTOM = 49; // the footer buttons end here on every step
const REVIEW_BOTTOM = 115; // the preview ends above the Back / Next row, like every step's content
const reviewWidth = (stageW: number) => Math.min(stageW - REVIEW_LEFT - PAGE_X, Math.floor(((STAGE_H - REVIEW_TOP - REVIEW_BOTTOM) * 16) / 9));
/** The preview's top: it ends just above the Back / Next row. */
const reviewTop = (w: number) => STAGE_H - REVIEW_BOTTOM - Math.round((w * STAGE_H) / STAGE_W);
/** The preview's left edge: it lines up on the right with the progress bar; the sidebar takes the space beside it. */
const reviewLeft = (stageW: number, w: number) => stageW - PAGE_X - w;
const STORAGE_KEY = "playform.business.draft.v2"; // v2: starts empty (v1 drafts held sample content)

// Nothing is filled in until the exhibitor uploads, types or asks the AI: every section starts empty.
const emptySection = (id: string): Section => {
  const t = TOPICS.find((topic) => topic.id === id) ?? TOPICS[0];
  return { id: t.id, label: t.short, title: "", rows: [] };
};
const EMPTY_SECTIONS: Section[] = TOPICS.map((t) => emptySection(t.id));
const GESTURES = ["1 swipe right", "2 swipes right", "3 swipes right", "4 swipes right", "Swipe up", "Swipe down", "Swipe left", "Point / hover"];

// What each section asks for (the subtitle on the section editor).
/** Manual setup: one step per kiosk page, the same pages visitors see (and the Auto editor lists). */
type ManualPage = { id: string; label: string; prompt: string; sections: string[]; topic: string };
const MANUAL_PAGES: ManualPage[] = [
  { id: "overview", label: "Overview", prompt: "What it is, what makes it different, and where it's used", sections: ["what", "different", "uses"], topic: "what" },
  { id: "how", label: "Parts", prompt: "Explain the parts and how they work together", sections: ["how"], topic: "how" },
  { id: "specs", label: "Key specs", prompt: "Add your spec sheet or key numbers", sections: ["specs"], topic: "specs" },
];

const defaultConfig: BusinessConfig = {
  productName: "",
  documentName: "",
  modelName: "",
  sections: EMPTY_SECTIONS,
  mappings: [],
  partText: {},
  notes: {},
  sectionFiles: {},
};

/** The draft's Overview blocks: its own, or (not edited yet) built from its sections. */
const currentBlocks = (config: BusinessConfig): Block[] => config.overview?.blocks ?? blocksFromSections(config.sections);

/** What the kiosk shows from a draft. Shared by the live preview, Try it and Publish, so they always match. */
const draftContent = (config: BusinessConfig) => ({
  productName: config.productName,
  overview: { blocks: currentBlocks(config) },
  sections: config.sections.map(({ id, title, rows }) => ({ id, title, rows: rows.slice(0, MAX_ROWS) })),
  mappings: config.mappings,
  gestureText: {
    whole: config.partText?.["Whole product"]?.hover ?? "",
    parts: Object.fromEntries(Object.entries(config.partText ?? {}).filter(([k]) => k !== "Whole product")),
  },
});

/** Publishing from a Vercel preview link would change the live kiosk (they share storage), so it is turned off there. */
const PREVIEW_DEPLOYMENT = process.env.NEXT_PUBLIC_VERCEL_ENV === "preview";

// ---- Icons -------------------------------------------------------------------
const Check = ({ size = 18, color = "#1B2036" }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
);
const Arrow = ({ dir = "right", size = 14, color = "currentColor" }: { dir?: "right" | "left" | "up" | "down"; size?: number; color?: string }) => {
  const d = { right: "M5 12h14M13 6l6 6-6 6", left: "M19 12H5M11 6l-6 6 6 6", up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6" }[dir];
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
};
const UploadIcon = ({ w = 26, h = 32, sw = 1.6 }: { w?: number; h?: number; sw?: number }) => (
  <svg width={w} height={h} viewBox="0 0 24 30" fill="none" stroke="#8E94A8" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 11H5.5A1.5 1.5 0 0 0 4 12.5v12A1.5 1.5 0 0 0 5.5 26h13a1.5 1.5 0 0 0 1.5-1.5v-12a1.5 1.5 0 0 0-1.5-1.5H17M12 19V3M8 7l4-4 4 4" /></svg>
);
const ResetIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
);
function GestureIcon({ gesture, compact }: { gesture: string; compact?: boolean }) {
  const g = gesture.toLowerCase();
  if (g.includes("up")) return <Arrow dir="up" size={16} color="#C8D8FF" />;
  if (g.includes("down")) return <Arrow dir="down" size={16} color="#C8D8FF" />;
  if (g.includes("left")) return <Arrow dir="left" size={16} color="#C8D8FF" />;
  if (g.includes("point")) return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#C8D8FF" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="8" /></svg>;
  const n = compact ? 1 : Math.max(1, Math.min(4, parseInt(g, 10) || 1));
  return <span className={styles.gestureArrows}>{Array.from({ length: n }, (_, i) => <Arrow key={i} dir="right" size={16} color="#C8D8FF" />)}</span>;
}

// ---- Small building blocks ---------------------------------------------------------
/** Setup progress, in the top bar: "STEP 2 OF 3 · Edit your demo" over a thin segmented bar. Each segment jumps to
 *  its step. */
function Progress({ steps, current, onJump }: { steps: string[]; current: number; onJump: (i: number) => void }) {
  return (
    <nav className={styles.progress} aria-label="Setup progress">
      <span className={styles.progressText}>
        <span className={styles.progressCount}>STEP {current + 1} OF {steps.length}</span>
        <span className={styles.progressName}>{steps[current]}</span>
      </span>
      <span className={styles.progressBar}>
        {steps.map((label, i) => (
          <button
            key={label + i}
            type="button"
            className={styles.progressSeg}
            data-state={i < current ? "done" : i === current ? "current" : "todo"}
            onClick={() => onJump(i)}
            aria-label={`Step ${i + 1}: ${label}`}
            aria-current={i === current ? "step" : undefined}
            title={label}
          />
        ))}
      </span>
    </nav>
  );
}

function FileButton({ accept, onFile, children, className, disabled }: { accept: string; onFile: (files: FileList | null) => void; children: ReactNode; className: string; disabled?: boolean }) {
  return (
    <label className={className} data-disabled={disabled ? "" : undefined}>
      {children}
      <input type="file" accept={accept} disabled={disabled} className={styles.hiddenInput} onChange={(e) => { onFile(e.target.files); e.target.value = ""; }} />
    </label>
  );
}

function Foot({ back, next }: { back?: { label: string; onClick: () => void }; next?: ReactNode }) {
  return (
    <>
      {back && <button type="button" className={styles.backLink} onClick={back.onClick}><Arrow dir="left" size={13} /> {back.label}</button>}
      {next && <div className={styles.footRight}>{next}</div>}
    </>
  );
}

// ---- Sheets-style cells: one line at rest, an editor that opens over its neighbours ----------------
// At rest a cell shows one line, ending in "…" (plus an expand icon) when the text is longer than the box. Click it
// and an editor opens on top of the cells around it, tall enough for the whole text, the way a spreadsheet cell does.
// The editor is drawn in a layer over the whole artboard so scrolling lists and card edges never clip it.
// Enter or clicking away keeps the change, Escape puts the old text back, Tab moves to the next cell.
const CellLayer = createContext<{ layer: HTMLDivElement | null; scale: number }>({ layer: null, scale: 1 });
const CELL_LINE = 22;
const CELL_MIN_H = 3 * CELL_LINE + 24; // the editor is always at least three lines tall
const WIDEN = 120; // a short cell (a part name) opens this much wider so it can be read

const ExpandIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
);

function Cell({ value, onChange, label, placeholder, widen, bold, span }: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  widen?: boolean;
  bold?: boolean;
  span?: boolean;
}) {
  const { layer, scale } = useContext(CellLayer);
  const wrap = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const before = useRef(value);
  const [over, setOver] = useState(false);
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);

  // Does the text fit on one line?
  useEffect(() => {
    const el = text.current;
    if (!el) return;
    const check = () => setOver(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);

  const open = () => {
    const w = wrap.current;
    if (!w || !layer) return;
    const r = w.getBoundingClientRect();
    const l = layer.getBoundingClientRect();
    const left = (r.left - l.left) / scale;
    const top = (r.top - l.top) / scale;
    const width = Math.min(r.width / scale + (widen ? WIDEN : 0), STAGE_W - 24 - left);
    before.current = value;
    setBox({ left, top, width });
  };
  const close = (refocus?: boolean) => {
    setBox(null);
    if (refocus) requestAnimationFrame(() => text.current?.focus());
  };

  // Grow the editor to fit the text (at least three lines). Near the bottom of the artboard it opens upwards.
  useLayoutEffect(() => {
    const ta = editor.current;
    if (!box || !ta) return;
    ta.style.height = "0px";
    const h = Math.min(Math.max(CELL_MIN_H, ta.scrollHeight + 4), STAGE_H - 32);
    ta.style.height = `${h}px`;
    ta.style.top = `${Math.max(16, Math.min(box.top, STAGE_H - 16 - h))}px`;
  }, [box, value]);

  // Anything that moves the cell (a list scrolling) closes the editor so it never floats away from it.
  useEffect(() => {
    if (!box) return;
    const onScroll = (e: Event) => { if (e.target !== editor.current) setBox(null); };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [box]);

  const tabTo = (dir: 1 | -1) => {
    const cells = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-cell]"));
    const next = cells[cells.indexOf(text.current!) + dir];
    close(!next);
    if (next) requestAnimationFrame(() => next.click());
  };

  return (
    <div ref={wrap} className={styles.cellWrap} data-span={span ? "" : undefined}>
      <div className={styles.cell} data-open={box ? "" : undefined}>
        <button ref={text} type="button" data-cell="" className={styles.cellText} data-bold={bold ? "" : undefined} data-empty={value ? undefined : ""} aria-label={label} title={over ? value : undefined} onClick={open}>
          {value || placeholder}
        </button>
        {over && <button type="button" className={styles.cellExpand} aria-label={`Show all of ${label}`} tabIndex={-1} onClick={open}><ExpandIcon /></button>}
      </div>
      {box && layer && createPortal(
        <textarea
          ref={editor}
          autoFocus
          className={styles.cellEditor}
          data-bold={bold ? "" : undefined}
          aria-label={label}
          placeholder={placeholder}
          value={value}
          style={{ left: box.left, width: box.width }}
          onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
          onBlur={() => close()}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); close(true); }
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onChange(before.current); close(true); }
            if (e.key === "Tab") { e.preventDefault(); tabTo(e.shiftKey ? -1 : 1); }
          }}
        />,
        layer,
      )}
    </div>
  );
}

// ---- Section status: shown as a coloured dot in the section list and a label on the section -----------
type Status = "good" | "attention" | "insufficient";
const STATUS_TEXT: Record<Status, string> = { good: "Good", attention: "Needs attention", insufficient: "Insufficient" };
const PLACEHOLDER = /\[[^\]]*\]/; // "[X] h", "[competitor]": left for the exhibitor to fill in

function sectionStatus(s: Section): Status {
  const filled = s.rows.filter((r) => r.a.trim());
  if (!s.title.trim() || filled.length === 0) return "insufficient";
  if (s.needsReview || filled.length < s.rows.length || PLACEHOLDER.test([s.title, ...s.rows.flatMap((r) => [r.a, r.b])].join(" "))) return "attention";
  return "good";
}

/** What to do about a topic's status, in plain words. */
function statusNote(s: Section): string {
  const filled = s.rows.filter((r) => r.a.trim());
  if (!s.title.trim() && filled.length === 0) return "Add a headline and at least one point.";
  if (!s.title.trim()) return "Add a headline.";
  if (filled.length === 0) return "Add at least one point.";
  if (s.needsReview && s.reviewNote) return s.reviewNote;
  if (s.needsReview) return "The AI flagged this topic: check it against your product doc.";
  if (filled.length < s.rows.length) return "A point is empty: fill it in or remove it.";
  if (PLACEHOLDER.test([s.title, ...s.rows.flatMap((r) => [r.a, r.b])].join(" "))) return "Replace the [brackets] with your product’s details.";
  return "Ready. Click any text on the kiosk to change it, or a page tab to switch.";
}

/** Each status has its own shape as well as its colour (✓ / ! / empty ring), so it never relies on colour alone. */
function StatusIcon({ status, label }: { status: Status; label?: string }) {
  const common = { className: styles.statusIcon, "data-status": status, width: 12, height: 12, viewBox: "0 0 12 12", role: label ? "img" : undefined, "aria-label": label, "aria-hidden": label ? undefined : true } as const;
  if (status === "good") return <svg {...common}><circle cx="6" cy="6" r="6" fill="currentColor" /><path d="M3.3 6.2l1.8 1.8 3.6-3.8" fill="none" stroke="#1b2036" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (status === "attention") return <svg {...common}><circle cx="6" cy="6" r="6" fill="currentColor" /><path d="M6 3v3.6" stroke="#1b2036" strokeWidth="1.6" strokeLinecap="round" /><circle cx="6" cy="8.8" r="0.95" fill="#1b2036" /></svg>;
  return <svg {...common}><circle cx="6" cy="6" r="5.1" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;
}

function StatusLabel({ status }: { status: Status }) {
  return <span className={styles.status} data-status={status}><StatusIcon status={status} />{STATUS_TEXT[status]}</span>;
}

// ---- Overflow: "Show all" opens the full text in a modal ------------------------------------
type MoreItem = { title: string; content: ReactNode };
const MoreContext = createContext<(item: MoreItem) => void>(() => {});

function Modal({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose: () => void; actions?: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHead}>
          <h2>{title}</h2>
          <button type="button" className={styles.modalClose} onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className={styles.modalBody}>{children}</div>
        {actions && <div className={styles.modalActions}>{actions}</div>}
      </div>
    </div>
  );
}

// Manual mode's section preview (as on main): the section's text in the kiosk's panel style.
/** Shows as much as fits; when the content is taller than the box it fades out and offers "Show all".
 *  With `scroll`, the box also scrolls, and the fade goes away once the end is in view. */
function Clamp({ title, children, full, className, scroll }: { title: string; children: ReactNode; full?: ReactNode; className?: string; scroll?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const openMore = useContext(MoreContext);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setOver(el.scrollHeight > el.clientHeight + 2);
      setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
    });
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  });
  const onScroll = () => {
    const el = ref.current;
    if (el) setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
  };
  return (
    <div className={`${styles.clamp} ${className ?? ""}`} data-over={over && !(scroll && atEnd) ? "" : undefined}>
      <div ref={ref} className={styles.clampInner} data-scroll={scroll ? "" : undefined} onScroll={scroll ? onScroll : undefined} tabIndex={scroll && over ? 0 : undefined}>{children}</div>
      {over && (
        <button type="button" className={styles.moreBtn} onClick={() => openMore({ title, content: full ?? children })}>
          Show all
        </button>
      )}
    </div>
  );
}


/** A section in full, for the modal. */
function SectionFull({ section }: { section: Section }) {
  return (
    <div className={styles.fullSection}>
      <p className={styles.fullTitle}>{section.title}</p>
      {section.rows.map((r, i) => (
        <div key={i} className={styles.fullRow}><b>{r.a || "—"}</b>{r.b && <span>{r.b}</span>}</div>
      ))}
      {section.needsReview && section.reviewNote && <p className={styles.fullNote}>Needs attention: {section.reviewNote}</p>}
    </div>
  );
}

// ---- Page --------------------------------------------------------------------------
export default function BusinessPage() {
  const [config, setConfig] = useState<BusinessConfig>(defaultConfig);
  const [mode, setMode] = useState<Mode>("auto");
  const [screen, setScreen] = useState<Screen>({ name: "a-upload" });
  const [partIndex, setPartIndex] = useState(0); // which part the interactions viewer shows
  const [inContext, setInContext] = useState(false); // show that part inside the whole earbud
  // Interactions: the gesture row being played on the whole product (n changes on Replay); null shows the parts slider.
  const [gestureDemo, setGestureDemo] = useState<{ demo: DemoGesture; n: number } | null>(null);
  const [editingPreview, setEditingPreview] = useState(false);
  const [notice, setNotice] = useState("");
  const [win, setWin] = useState({ w: STAGE_W, h: STAGE_H }); // the browser window
  const [model, setModel] = useState<LoadedModel | null>(null); // the uploaded 3D model, split into parts
  const [modelBusy, setModelBusy] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null); // the product doc, kept for the AI
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [more, setMore] = useState<MoreItem | null>(null); // "… More" modal
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [cellLayer, setCellLayer] = useState<HTMLDivElement | null>(null); // where open text cells are drawn
  const [sectionDocs, setSectionDocs] = useState<Record<string, File>>({}); // manual: the file attached to each section
  const [formatting, setFormatting] = useState<string | null>(null); // manual: section the AI is formatting
  // Live kiosk preview: the uploaded model's file for its 3D view.
  const [liveModelFile, setLiveModelFile] = useState<{ name: string; data: ArrayBuffer } | null>(null);
  const [focusBlock, setFocusBlock] = useState<string | null>(null); // a block just added: its text box takes the cursor
  // How far each page's text runs past its space on the kiosk (stage px), as measured on the preview.
  const [overflow, setOverflow] = useState<Record<string, number>>({});
  const [idleAt, setIdleAt] = useState(0); // Idle animation preview: which page of the loop is showing
  // Signed-in business (Supabase): the draft and uploaded files follow the account, not just this browser.
  const { user, ready } = useAccount();
  const userId = user?.id ?? null;
  const cloudTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // What the draft status in the sidebar says: kept in this browser only, saving to the account, saved, or failed.
  const [saveState, setSaveState] = useState<"local" | "saving" | "saved" | "error">("local");
  const cloudSave = (next: BusinessConfig) => {
    if (!userId) return;
    setSaveState("saving");
    clearTimeout(cloudTimer.current);
    cloudTimer.current = setTimeout(() => {
      supabase().from("demos").upsert({ business_id: userId, draft: next, updated_at: new Date().toISOString() }).then(({ error }) => {
        if (error) setNotice("Couldn't save to your account. Changes are kept in this browser.");
        setSaveState(error ? "error" : "saved");
      });
    }, 800);
  };
  const safeName = (n: string) => n.replace(/[^\w.-]+/g, "_");
  const uploadToAccount = async (kind: "doc" | "model", file: { name: string; type: string; data: ArrayBuffer }) => {
    if (!userId) return;
    const store = supabase().storage.from(UPLOADS);
    const { data: old } = await store.list(`${userId}/${kind}`);
    if (old?.length) await store.remove(old.map((o) => `${userId}/${kind}/${o.name}`));
    const { error } = await store.upload(`${userId}/${kind}/${safeName(file.name)}`, new Blob([file.data], { type: file.type || "application/octet-stream" }), { upsert: true });
    if (error) setNotice(`Couldn't save ${file.name} to your account: ${error.message}`);
  };

  // Uploaded files live in this browser (IndexedDB): bring them back after a refresh.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const doc = await loadFile("doc");
      if (doc && !cancelled) setDocFile(new File([doc.data], doc.name, { type: doc.type }));
      const docs: Record<string, File> = {};
      for (const t of TOPICS) {
        const f = await loadFile(`section-${t.id}`);
        if (f) docs[t.id] = new File([f.data], f.name, { type: f.type });
      }
      if (!cancelled) setSectionDocs(docs);
      const stored = await loadFile("model");
      if (!stored || cancelled) return;
      setModelBusy(true);
      try {
        const loaded = await buildModelParts(stored.name, stored.data);
        if (!cancelled) setModel(loaded);
      } catch {
        /* the stored model can't be read any more: upload it again */
      } finally {
        if (!cancelled) setModelBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<BusinessConfig>;
        if (saved && Array.isArray(saved.sections) && Array.isArray(saved.mappings)) {
          setConfig({ ...defaultConfig, ...saved, sections: saved.sections.map((s) => ({ ...s, rows: s.rows.slice(0, MAX_ROWS) })) });
        }
      }
    } catch { /* start fresh when storage is unavailable */ }
  }, []);

  // Signed in: the account's draft wins (a draft started before signing in is kept if the account has none), and its
  // uploaded files come back on any device. Signing out clears this browser so the next person starts clean.
  const lastUser = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!ready || lastUser.current === userId) return;
    const prev = lastUser.current;
    lastUser.current = userId;
    if (!userId) {
      if (prev) {
        try { localStorage.removeItem(STORAGE_KEY); } catch { /* nothing saved */ }
        Promise.all([deleteFile("model"), deleteFile("doc"), ...TOPICS.map((t) => deleteFile(`section-${t.id}`))]);
        setConfig(defaultConfig);
        setModel(null);
        setDocFile(null);
        setSectionDocs({});
        setScreen({ name: "a-upload" });
      }
      return;
    }
    let cancelled = false;
    (async () => {
      const sb = supabase();
      const { data } = await sb.from("demos").select("draft").eq("business_id", userId).maybeSingle();
      const draft = data?.draft as Partial<BusinessConfig> | null | undefined;
      let next: BusinessConfig | null = null;
      if (draft && Array.isArray(draft.sections)) {
        next = { ...defaultConfig, ...draft, sections: draft.sections.map((x) => ({ ...x, rows: x.rows.slice(0, MAX_ROWS) })) } as BusinessConfig;
        if (!cancelled) {
          setConfig(next);
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* fine */ }
        }
      } else {
        // A new account: keep what was filled in before signing in, saved to the account.
        setConfig((c) => { cloudSave(c); return c; });
      }
      // Bring the account's uploaded files into this browser if they aren't here yet.
      const store = sb.storage.from(UPLOADS);
      for (const kind of ["doc", "model"] as const) {
        const { data: files } = await store.list(`${userId}/${kind}`);
        const f = files?.[0];
        if (!f || cancelled) continue;
        const local = await loadFile(kind);
        if (local && safeName(local.name) === f.name) continue;
        const { data: blob } = await store.download(`${userId}/${kind}/${f.name}`);
        if (!blob || cancelled) continue;
        const name = (kind === "doc" ? next?.documentName : next?.modelName) || f.name;
        const stored = { name, type: blob.type, data: await blob.arrayBuffer() };
        await saveFile(kind, stored);
        if (kind === "doc") setDocFile(new File([stored.data], name, { type: stored.type }));
        else {
          setModelBusy(true);
          try { const loaded = await buildModelParts(name, stored.data); if (!cancelled) setModel(loaded); } catch { /* upload it again */ } finally { setModelBusy(false); }
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the signed-in account changes
  }, [ready, userId]);

  // The live preview's 3D view needs the model file itself (kept in this browser), not just its pictures.
  useEffect(() => {
    if (!model) return;
    let cancelled = false;
    loadFile("model")
      .then((f) => { if (!cancelled && f && f.name === model.fileName) setLiveModelFile({ name: f.name, data: f.data }); })
      .catch(() => { /* the preview shows the model's pictures instead */ });
    return () => { cancelled = true; };
  }, [model]);

  // Idle animation preview: turn to the next page of the loop every 5 s, as the kiosk does.
  const idlePreview = screen.name === "a-edit" && screen.id === "idle";
  useEffect(() => {
    if (!idlePreview) return;
    const t = setInterval(() => setIdleAt((i) => (i + 1) % STORY.length), 5000);
    return () => clearInterval(t);
  }, [idlePreview]);

  // Fit the artboard to any window: 1280×720, or on the Review workspace as wide as the window's shape allows.
  const wideStage = false; // every step uses the same 1280-wide artboard, so edges line up
  const stageW = wideStage ? Math.min(MAX_STAGE_W, Math.max(STAGE_W, Math.round((STAGE_H * win.w) / win.h))) : STAGE_W;
  const scale = Math.min(win.w / stageW, win.h / STAGE_H);
  useEffect(() => {
    const fit = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(id);
  }, [notice]);

  const save = (next: BusinessConfig) => {
    setConfig(next);
    cloudSave(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { setNotice("Storage unavailable. Changes last until you refresh."); }
  };
  /** Save from the latest state (several AI answers can arrive at once). */
  const saveWith = (fn: (c: BusinessConfig) => BusinessConfig) => {
    setConfig((prev) => {
      const next = fn(prev);
      cloudSave(next);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* noted on the next plain save */ }
      return next;
    });
  };
  const updateSection = (id: string, fn: (s: Section) => Section) => saveWith((c) => ({ ...c, sections: c.sections.map((s) => (s.id === id ? fn(s) : s)) }));

  const DOC = /\.(pdf|txt|md)$/i;
  const DOC_ACCEPT = ".pdf,.txt,.md";

  // Product doc: kept in the browser and sent to the AI when the exhibitor builds the demo.
  const onDocFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (/\.docx?$/i.test(file.name)) { setNotice("Word files: save as PDF first, then upload the PDF."); return; }
    if (!DOC.test(file.name)) { setNotice("Use a PDF, or a .txt / .md file."); return; }
    if (file.size > 4 * 1024 * 1024) { setNotice("That file is over 4 MB. Try a smaller PDF."); return; }
    setDocFile(file);
    setAiError("");
    save({ ...config, documentName: file.name });
    const stored = { name: file.name, type: file.type, data: await file.arrayBuffer() };
    try { await saveFile("doc", stored); } catch { /* kept until refresh */ }
    await uploadToAccount("doc", stored);
  };

  // 3D model: read in the browser, split into parts, and each gesture re-pointed at the new parts.
  const onModelFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (STEP_EXT.test(file.name)) { setNotice("STEP files can't be read in the browser yet: export as GLB or OBJ and upload that."); return; }
    if (!MODEL_EXT.test(file.name)) { setNotice("Use a GLB, GLTF, OBJ, FBX or STL file."); return; }
    setModelBusy(true);
    try {
      const data = await file.arrayBuffer();
      const loaded = await buildModelParts(file.name, data);
      setModel(loaded);
      setPartIndex(0);
      const names = loaded.parts.map((p) => p.name);
      let k = 0;
      const mappings = config.mappings.map((m) =>
        m.part === "Whole product" || m.part === "None" || names.includes(m.part) ? m : { ...m, part: names[k++ % names.length] },
      );
      save({ ...config, modelName: file.name, mappings });
      setNotice(`Found ${names.length} part${names.length === 1 ? "" : "s"} in ${file.name}${loaded.truncated ? " (showing the 24 largest)" : ""}.`);
      setLiveModelFile({ name: file.name, data });
      try { await saveFile("model", { name: file.name, type: file.type, data }); } catch { /* kept until refresh */ }
      await uploadToAccount("model", { name: file.name, type: file.type, data });
    } catch (e) {
      setNotice(e instanceof Error && e.message ? `Couldn't read that model: ${e.message}` : "Couldn't read that model.");
    } finally {
      setModelBusy(false);
    }
  };
  const removeModel = async () => {
    setModel(null);
    setPartIndex(0);
    save({ ...config, modelName: "" });
    await deleteFile("model");
    if (userId) {
      const store = supabase().storage.from(UPLOADS);
      const { data } = await store.list(`${userId}/model`);
      if (data?.length) await store.remove(data.map((o) => `${userId}/model/${o.name}`));
    }
  };

  // Start over: clear every section, gesture and uploaded file.
  const restart = async () => {
    setConfirmRestart(false);
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* nothing saved */ }
    await Promise.all([deleteFile("model"), deleteFile("doc"), ...TOPICS.map((t) => deleteFile(`section-${t.id}`))]);
    if (userId) {
      // Clear the account's draft and uploaded files too (what's published stays until the next publish).
      clearTimeout(cloudTimer.current);
      await supabase().from("demos").upsert({ business_id: userId, draft: null, updated_at: new Date().toISOString() });
      const store = supabase().storage.from(UPLOADS);
      for (const kind of ["doc", "model"]) {
        const { data } = await store.list(`${userId}/${kind}`);
        if (data?.length) await store.remove(data.map((o) => `${userId}/${kind}/${o.name}`));
      }
    }
    setSectionDocs({});
    setConfig(defaultConfig);
    setModel(null);
    setDocFile(null);
    setAiError("");
    setPartIndex(0);
    setInContext(false);
    setEditingPreview(false);
    setMode("auto");
    setScreen({ name: "a-upload" });
    setNotice("Cleared. Starting fresh.");
  };

  // Ask the AI (server route) to draft the sections and gestures from the product doc.
  const buildWithAI = async () => {
    if (!docFile) {
      setNotice(config.documentName ? `Upload ${config.documentName} again so the AI can read it.` : "Upload a product doc first.");
      return;
    }
    setAiBusy(true);
    setAiError("");
    const form = new FormData();
    form.append("document", docFile);
    form.append("productName", config.productName);
    form.append("parts", JSON.stringify(model?.parts.map((p) => p.name) ?? []));
    try {
      const res = await fetch("/api/build-demo", { method: "POST", body: form });
      const json = await res.json().catch(() => ({ error: `The AI request failed (${res.status}).` }));
      if (!res.ok) { setAiError(json.error ?? `The AI request failed (${res.status}).`); return; }
      const sections = config.sections.map((s) => {
        const ai = (json.sections as (Partial<Section> & { id: string })[]).find((x) => x.id === s.id);
        return ai ? { ...s, title: ai.title ?? s.title, rows: (ai.rows ?? s.rows).slice(0, MAX_ROWS), source: ai.source, quote: ai.quote, needsReview: ai.needsReview, reviewNote: ai.reviewNote } : s;
      });
      const partText = { ...config.partText };
      for (const t of (json.partText ?? []) as ({ part: string } & PartText)[]) {
        if (!t?.part) continue;
        const prev = partText[t.part] ?? EMPTY_PART_TEXT;
        partText[t.part] = { hover: prev.hover || t.hover || "", pinch: prev.pinch || t.pinch || "", specs: prev.specs || t.specs || "" };
      }
      // A whole new build: the Overview is built afresh from the new sections.
      save({ ...config, productName: json.productName || config.productName, sections, mappings: json.mappings?.length ? json.mappings : config.mappings, partText, aiBuilt: true, overview: undefined });
      setNotice(`Built from ${docFile.name}. Check anything marked “Needs attention”.`);
      go({ name: "a-edit", id: config.sections[0].id });
    } catch {
      setAiError("Couldn't reach the AI. Check the connection and try again.");
    } finally {
      setAiBusy(false);
    }
  };

  // Manual: a file attached to one section, kept in the browser so the AI can read it.
  const attachSectionFile = async (id: string, files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (/\.docx?$/i.test(file.name)) { setNotice("Word files: save as PDF first, then attach the PDF."); return; }
    if (!DOC.test(file.name)) { setNotice("Attach a PDF, or a .txt / .md file."); return; }
    if (file.size > 4 * 1024 * 1024) { setNotice("That file is over 4 MB. Try a smaller PDF."); return; }
    setSectionDocs((d) => ({ ...d, [id]: file }));
    save({ ...config, sectionFiles: { ...config.sectionFiles, [id]: file.name } });
    try { await saveFile(`section-${id}`, { name: file.name, type: file.type, data: await file.arrayBuffer() }); } catch { /* kept until refresh */ }
  };
  const removeSectionFile = async (id: string) => {
    setSectionDocs((d) => { const next = { ...d }; delete next[id]; return next; });
    const sectionFiles = { ...config.sectionFiles };
    delete sectionFiles[id];
    save({ ...config, sectionFiles });
    await deleteFile(`section-${id}`);
  };
  // The AI writes one section's kiosk copy from what the exhibitor gave it: typed / pasted notes and/or a file.
  // Manual: Submit sends that section's box. Auto: Regenerate sends the product doc again for just that section.
  const formatSection = async (id: string) => {
    const notes = (config.notes[id] ?? "").trim();
    const file = sectionDocs[id];
    if (!notes && !file) {
      setNotice(config.sectionFiles[id] ? `Attach ${config.sectionFiles[id]} again so the AI can read it.` : "Type, paste or attach something first.");
      return;
    }
    const page = MANUAL_PAGES.find((x) => x.id === id);
    if (!page || page.sections.length === 1) { await writeSection(page?.sections[0] ?? id, notes, file); return; }
    // Overview: one note, written into each of its parts (what it is, what's different, where it's used), and the
    // Overview's blocks rebuilt from them.
    setFormatting(id);
    setEditingPreview(false);
    try {
      await Promise.all(page.sections.map((sid) => writeSection(sid, notes, file, false)));
      saveWith((c) => ({ ...c, overview: undefined }));
    } finally {
      setFormatting(null);
    }
  };
  const regenerateFromDoc = async (id: string) => {
    if (!docFile) { setNotice(config.documentName ? `Upload ${config.documentName} again so the AI can read it.` : "Upload a product doc first."); return; }
    await writeSection(id, "", docFile);
  };
  const writeSection = async (id: string, notes: string, file: File | undefined, track = true) => {
    if (track) { setFormatting(id); setEditingPreview(false); }
    const form = new FormData();
    form.append("sectionId", id);
    form.append("notes", notes);
    if (file) form.append("document", file);
    form.append("productName", config.productName);
    form.append("parts", JSON.stringify(model?.parts.map((p) => p.name) ?? []));
    try {
      const res = await fetch("/api/build-section", { method: "POST", body: form });
      const json = await res.json().catch(() => ({ error: `The AI request failed (${res.status}).` }));
      if (!res.ok) { setNotice(json.error ?? `The AI request failed (${res.status}).`); return; }
      updateSection(id, (x) => ({
        ...x,
        title: json.title || x.title,
        rows: Array.isArray(json.rows) && json.rows.length ? (json.rows as Row[]).slice(0, MAX_ROWS) : x.rows,
        source: json.source, quote: json.quote, needsReview: json.needsReview, reviewNote: json.reviewNote,
      }));
      setNotice(json.needsReview ? "Formatted. Some facts are missing: look for the [brackets]." : "Formatted. Edit anything in the preview.");
    } catch {
      setNotice("Couldn't reach the AI. Check the connection and try again.");
    } finally {
      if (track) setFormatting(null);
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setEditingPreview(false);
    setScreen(m === "auto" ? { name: "a-upload" } : { name: "m-model" });
  };
  const go = (s: Screen) => { setEditingPreview(false); setScreen(s); };

  // ---- Live kiosk preview: the visitor kiosk's own topic screen, drawn from this draft as it is edited ----
  const liveFile = model && liveModelFile?.name === model.fileName ? liveModelFile : null;
  const liveDemo: PublishedDemo = {
    version: 1,
    preview: true,
    publishedAt: "",
    ...draftContent(config),
    model: model
      ? {
          fileName: model.fileName,
          whole: model.whole,
          parts: Object.fromEntries(model.parts.map((p) => [p.name, p.context])),
          partNames: model.parts.map((p) => p.name),
          file: liveFile ? { name: liveFile.name } : undefined,
        }
      : undefined,
  };
  // Clicking a topic on the preview opens that section in the editor.
  const editTopic = (id: string) => {
    if (screen.name === "m-section") {
      const i = MANUAL_PAGES.findIndex((x) => x.sections.includes(id));
      if (i >= 0) go({ name: "m-section", index: i });
    } else go({ name: "a-edit", id: id === "what" || id === "different" || id === "uses" ? "overview" : id });
  };
  const ACTION_SCREENS: Record<KioskAction, string> = { team: "Talk to our team", brochure: "Get digital brochure", contact: "Give us your contact" };
  // In the preview, Contact's "get the brochure" opens that page; elsewhere the follow-up buttons say what they do.
  const onPreviewAction = (a: KioskAction) =>
    screen.name === "a-edit" ? go({ name: "a-edit", id: a }) : setNotice(`On the kiosk this opens ${ACTION_SCREENS[a]}. Press Try it to go through it.`);
  const livePreview = (topicId: string, width: number, onPick: (id: string) => void, edit?: HubEdit, opts: { attract?: boolean; measure?: boolean; screen?: CanvasScreen; onBack?: () => void; footer?: ReactNode } = {}) => (
    <KioskCanvas
      demo={liveDemo}
      modelFile={liveFile}
      topicId={topicId}
      width={width}
      onPickTopic={onPick}
      onAction={onPreviewAction}
      edit={edit}
      attract={opts.attract}
      screen={opts.screen}
      onBack={opts.onBack}
      footer={opts.footer}
      onOverflow={opts.measure ? (px) => setOverflow((o) => (o[topicId] === px ? o : { ...o, [topicId]: px })) : undefined}
    />
  );
  // Publish: the kiosk shows these sections, gestures and model pictures from now on.
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<{ server: boolean; note?: string; at: string; booths?: boolean } | null>(null);
  // What the kiosk shows: exactly the sections, gestures and model filled in here.
  const buildDemo = async (preview: boolean): Promise<PublishedDemo> => {
    let pictures: PublishedDemo["model"];
    if (model) {
      // Pictures of every part (the kiosk lights up whichever part a visitor points at).
      const parts: Record<string, string> = {};
      for (const p of model.parts) parts[p.name] = await shrinkImage(p.context, 400);
      pictures = { fileName: model.fileName, whole: await shrinkImage(model.whole), parts, partNames: model.parts.map((p) => p.name) };
      const stored = await loadFile("model");
      if (stored) {
        pictures.file = preview
          ? { name: stored.name }
          : userId
            ? { name: stored.name, path: `sb:${userId}/model/${safeName(stored.name)}` } // already in the account's uploads
            : { name: stored.name, path: (await publishModelFile(stored)).path };
      }
    }
    return {
      version: 1,
      preview: preview || undefined,
      publishedAt: new Date().toISOString(),
      ...draftContent(config),
      model: pictures,
    };
  };
  const finish = async () => {
    if (PREVIEW_DEPLOYMENT) { setNotice("Publishing is off on preview links so the live kiosk can't change. Use Try it to test."); return; }
    // The Overview needs a headline; Parts and Key specs need their content; nothing may run past its space.
    const missing = [
      ...(overviewProblems(currentBlocks(config)).some((p) => p.level === "insufficient") ? ["the Overview’s headline"] : []),
      ...config.sections.filter((x) => (x.id === "how" || x.id === "specs") && sectionStatus(x) === "insufficient").map((x) => PAGE_LABEL[x.id] ?? x.label),
    ];
    if (missing.length) { setNotice(`Fill in ${missing.join(" and ")} before publishing.`); return; }
    const long = Object.entries(overflow).filter(([, px]) => px > 0).map(([id]) => (id === "what" ? "the Overview" : PAGE_LABEL[id] ?? id));
    if (long.length) { setNotice(`Text runs past the bottom of the kiosk on ${long.join(" and ")}. Shorten it before publishing.`); return; }
    setPublishing(true);
    try {
      const demo = await buildDemo(false);
      if (userId) {
        // Signed in: publish to every booth on the account.
        const res = await fetch("/api/publish", { method: "POST", headers: { "content-type": "application/json", ...(await authHeader()) }, body: JSON.stringify(demo) });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { setNotice(`Couldn't publish: ${json.error ?? `server error ${res.status}`}.`); return; }
        setPublished({ server: true, booths: true, at: demo.publishedAt });
        return;
      }
      const result = await publishDemo(demo);
      if (!result.local && !result.server) { setNotice("Couldn't publish: storage is blocked in this browser."); return; }
      setPublished({ server: result.server, note: result.serverNote, at: demo.publishedAt });
    } catch {
      setNotice("Couldn't publish. Try again.");
    } finally {
      setPublishing(false);
    }
  };
  // Open kiosk: the published kiosk. Signed in, that's the account's first booth (its kiosk shows only this business's
  // demo); with no booth yet, make one first. Without accounts, the open kiosk.
  const openKiosk = async () => {
    if (!userId) { window.open("/", "_blank", "noopener"); return; }
    const tab = window.open("about:blank", "_blank"); // opened first so the browser doesn't block it
    const { data } = await supabase().from("booths").select("id").order("created_at").limit(1);
    const booth = data?.[0]?.id;
    if (!booth) {
      tab?.close();
      setNotice("Make a booth first: each booth gets its own kiosk link.");
      go({ name: "account" });
      return;
    }
    if (tab) tab.location.href = `/?booth=${booth}`;
  };
  // Try it: open the kiosk on this draft (not the published demo), showing only what is filled in so far.
  const tryIt = async () => {
    window.open("/?preview=1", "playform-preview"); // opened first so the browser doesn't block it; it reloads when the draft is saved
    try {
      await savePreviewDemo(await buildDemo(true));
    } catch {
      setNotice("Couldn't open the preview: storage is blocked in this browser.");
    }
  };

  // Interactions are Good when the whole product and every part have their text, Insufficient when nothing is written.
  const interactionStatus = (): Status => {
    const pt = config.partText ?? {};
    const names = model?.parts.map((p) => p.name) ?? [];
    const needed = [pt["Whole product"]?.hover ?? "", ...names.flatMap((n) => [pt[n]?.hover ?? "", pt[n]?.pinch ?? ""])];
    const filled = needed.filter((t) => t.trim()).length;
    return filled === 0 ? "insufficient" : filled < needed.length ? "attention" : "good";
  };
  const setPartText = (label: string, patch: Partial<PartText>) =>
    save({ ...config, partText: { ...config.partText, [label]: { ...EMPTY_PART_TEXT, ...config.partText?.[label], ...patch } } });

  // Typing on the kiosk preview edits what it shows (Auto editor and Manual pages).
  const hubEditFor = (sectionId: string): HubEdit => {
    const blocks = currentBlocks(config);
    const setBlocks = (next: Block[]) => save({ ...config, overview: { blocks: next } });
    return {
      maxRows: MAX_ROWS,
      onTitle: (v) => updateSection(sectionId, (x) => ({ ...x, title: v })),
      onRow: (i, patch) => updateSection(sectionId, (x) => ({ ...x, rows: x.rows.map((y, j) => (j === i ? { ...y, ...patch } : y)) })),
      onAddRow: () => updateSection(sectionId, (x) => ({ ...x, rows: [...x.rows, { a: "", b: "" }].slice(0, MAX_ROWS) })),
      onRemoveRow: (i) => updateSection(sectionId, (x) => ({ ...x, rows: x.rows.filter((_, j) => j !== i) })),
      blocks: {
        onName: (v) => save({ ...config, productName: v }),
        onText: (id, v) => setBlocks(blocks.map((b) => (b.id === id ? { ...b, text: v } : b))),
        onDetail: (id, v) =>
          setBlocks(blocks.map((b) => {
            if (b.id !== id) return b;
            const next: Block = { ...b, detail: v };
            if (v === undefined) delete next.detail;
            return next;
          })),
        onAdd: (type: BlockType) => {
          const b: Block = { id: newBlockId(), type, text: "" };
          setFocusBlock(b.id);
          setBlocks([...blocks, b]);
        },
        onRemove: (id) => setBlocks(blocks.filter((b) => b.id !== id)),
        onMove: (id, by) => {
          const i = blocks.findIndex((b) => b.id === id);
          const j = i + by;
          if (i < 0 || j < 0 || j >= blocks.length) return;
          const next = [...blocks];
          [next[i], next[j]] = [next[j], next[i]];
          setBlocks(next);
        },
        focusId: focusBlock,
      },
    };
  };

  // Progress steps for the current flow.
  const autoStep = screen.name === "a-upload" ? 0 : screen.name === "a-edit" ? 1 : 2;
  const MANUAL_LAST = MANUAL_PAGES.length + 1;
  const manualStep = screen.name === "m-model" ? 0 : screen.name === "m-section" ? screen.index + 1 : MANUAL_LAST;
  const jumpAuto = (i: number) => go(i === 0 ? { name: "a-upload" } : i === 1 ? { name: "a-edit", id: config.sections[0].id } : { name: "i-list" });
  const jumpManual = (i: number) => go(i === 0 ? { name: "m-model" } : i === MANUAL_LAST ? { name: "i-list" } : { name: "m-section", index: i - 1 });
  const stepper = mode === "auto"
    ? <Progress steps={["Upload files", "Edit your demo", GESTURE_STEP]} current={autoStep} onJump={jumpAuto} />
    : <Progress steps={["3D model", ...MANUAL_PAGES.map((x) => x.label), GESTURE_STEP]} current={manualStep} onJump={jumpManual} />;
  const backFromGestures = () => go(mode === "auto" ? { name: "a-edit", id: config.sections[0].id } : { name: "m-section", index: MANUAL_PAGES.length - 1 });

  // ---- Screens ----------------------------------------------------------------
  let body: ReactNode = null;

  if (screen.name === "a-upload") {
    body = (
      <>
        <div className={styles.guide}><h1>QUICK SETUP</h1><p>Upload two files. AI builds every section, and you can edit any of it after.</p></div>
        <div className={styles.autoUploads}>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>1 · PRODUCT DOC</h2>
            {config.documentName ? (
              <div className={styles.dropDone}>
                <span className={styles.bigCheck}><Check size={26} /></span>
                <span className={styles.fileName}>{config.documentName}</span>
                {!docFile && <span className={styles.mutedSmall}>Upload it again to use it with the AI</span>}
                <FileButton accept={DOC_ACCEPT} className={styles.replace} onFile={onDocFile}>Replace</FileButton>
              </div>
            ) : (
              <FileButton accept={DOC_ACCEPT} className={styles.drop} onFile={onDocFile}>
                <UploadIcon w={56} h={70} sw={1.5} /><b>UPLOAD</b><span>pdf, txt or md</span>
              </FileButton>
            )}
            <p className={styles.cardFoot}>PRD, one-pager or spec sheet · pdf (up to 4 MB), txt, md</p>
          </div>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>2 · 3D MODEL</h2>
            {modelBusy ? (
              <div className={styles.dropDone}><span className={styles.spinner} /><span className={styles.mutedSmall}>Finding the parts…</span></div>
            ) : model ? (
              <div className={styles.dropDone}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.modelThumb} src={model.whole} alt="" />
                <span className={styles.fileName}>{model.fileName}</span>
                <span className={styles.mutedSmall}>{model.parts.length} part{model.parts.length === 1 ? "" : "s"} found</span>
                <span className={styles.replaceRow}>
                  <FileButton accept={MODEL_ACCEPT} className={styles.replace} onFile={onModelFile}>Replace</FileButton>
                  <button type="button" className={styles.textLink} onClick={removeModel}>Remove</button>
                </span>
              </div>
            ) : (
              <FileButton accept={MODEL_ACCEPT} className={styles.drop} onFile={onModelFile}>
                <UploadIcon w={56} h={70} sw={1.5} /><b>UPLOAD</b><span>glb, gltf, obj, fbx or stl</span>
              </FileButton>
            )}
            <p className={styles.cardFoot}>The model’s own pieces become the parts you map gestures to</p>
          </div>
        </div>
        {aiError ? (
          <p className={`${styles.manualHint} ${styles.aiError}`} role="alert">
            {aiError} <button type="button" className={styles.textLink} onClick={() => { setAiError(""); go({ name: "a-edit", id: config.sections[0].id }); }}>Fill in the sections yourself</button>
          </p>
        ) : (
          <p className={styles.manualHint}>Rather write it yourself? <button type="button" className={styles.textLink} onClick={() => switchMode("manual")}>Use manual setup</button></p>
        )}
        <button type="button" className={styles.primaryBtn} onClick={buildWithAI} disabled={aiBusy || modelBusy || !docFile} title={docFile ? undefined : "Upload a product doc first"}>BUILD MY DEMO <Arrow /></button>
        {aiBusy && (
          <div className={styles.busy} role="status">
            <span className={styles.spinner} />
            <b>Reading {docFile?.name}…</b>
            <span>The AI is writing your sections and matching gestures to {model ? `your ${model.parts.length} parts` : "the parts"}. This can take a minute.</span>
          </div>
        )}
      </>
    );
  }

  if (screen.name === "a-edit") {
    // The workspace: the business sidebar (what to edit, its status, preview and publish) beside the live kiosk.
    const view = screen.id === "what" || screen.id === "different" || screen.id === "uses" ? "overview" : screen.id;
    const FOLLOW_UP: Record<string, KioskAction> = { team: "team", brochure: "brochure", contact: "contact" };
    const followUp = FOLLOW_UP[view] as KioskAction | undefined; // a follow-up screen, shown as visitors see it
    const topicId = view === "idle" ? STORY[idleAt % STORY.length] : view === "how" || view === "specs" ? view : "what";
    const s = config.sections.find((x) => x.id === topicId) ?? config.sections[0];
    const busy = formatting === s.id;
    const gestureStatus: Status = interactionStatus();
    const blocks = currentBlocks(config);
    const over = overflow[topicId] ?? 0;
    const overNote = over > 0 ? `Text runs ${over} px past its space (the dashed line). Shorten it, or remove a ${view === "overview" ? "block or detail line" : "row"}.` : null;

    // What the shown page still needs.
    const aiNotes = view === "overview" ? config.sections.filter((x) => ["what", "different", "uses"].includes(x.id) && x.needsReview) : [];
    const problems: { level: Status; text: string }[] =
      view === "overview" ? overviewProblems(blocks) : view === "how" || view === "specs" ? (sectionStatus(s) === "good" ? [] : [{ level: sectionStatus(s), text: statusNote(s) }]) : [];
    const status: Status = problems.some((p) => p.level === "insufficient") ? "insufficient" : problems.length || overNote || aiNotes.length ? "attention" : "good";
    const statusFor = (v: string): Status => {
      if (v === "overview") {
        const p = overviewProblems(blocks);
        return p.some((x) => x.level === "insufficient") ? "insufficient" : p.length || (overflow.what ?? 0) > 0 ? "attention" : "good";
      }
      const worst = ["how", "specs"].map((id) => config.sections.find((x) => x.id === id)).filter(Boolean).map((x) => sectionStatus(x as Section));
      return worst.includes("insufficient") ? "insufficient" : worst.includes("attention") || (overflow.how ?? 0) > 0 || (overflow.specs ?? 0) > 0 ? "attention" : "good";
    };

    const edit = hubEditFor(s.id);
    // The sidebar, like a document outline: what visitors can see, then the follow-up screens.
    type NavItem = { id: string; label: string; status?: Status; sub?: boolean };
    const EXPERIENCE: NavItem[] = [
      { id: "overview", label: "Overview", status: statusFor("overview") },
      { id: "how", label: "Explore the parts", status: statusFor("explore") },
      { id: "how", label: "Parts", sub: true },
      { id: "specs", label: "Key specs", sub: true },
      { id: "gestures", label: "Gestures", sub: true, status: gestureStatus },
      { id: "idle", label: "Idle animation" },
    ];
    const FOLLOW_NAV: NavItem[] = [
      { id: "team", label: "Talk to our team" },
      { id: "brochure", label: "Digital brochure" },
      { id: "contact", label: "Contact form" },
    ];
    const reviewW = reviewWidth(stageW);
    // "Explore the parts" is lit for both of its pages; its sub-items only for their own.
    const navOn = (n: NavItem) => (n.sub ? view === n.id : n.id === "how" ? view === "how" || view === "specs" : view === n.id);
    const navButton = (n: NavItem, i: number) => (
      <button
        key={`${n.id}-${i}`}
        type="button"
        className={n.sub ? styles.railSub : styles.railItem}
        aria-current={navOn(n) ? "page" : undefined}
        title={n.status ? `${n.label}: ${STATUS_TEXT[n.status]}` : undefined}
        onClick={() => go(n.id === "gestures" ? { name: "i-list" } : { name: "a-edit", id: n.id })}
      >
        {n.label}
        {n.status && <StatusIcon status={n.status} label={`${n.label}: ${STATUS_TEXT[n.status]}`} />}
      </button>
    );
    const SAVE_TEXT = { local: "Draft saved in this browser", saving: "Saving draft…", saved: "Draft saved to your account", error: "Couldn’t save to your account: kept in this browser" };
    const notes = [...problems.map((p) => p.text), ...(overNote ? [overNote] : [])];
    const toCheck = notes.length + aiNotes.length;
    body = (
      <>
        {/* The business sidebar, like a document outline: the pages visitors can see, then (below the line) the
            follow-up screens; at the bottom, preview / publish. What the shown page still needs is under the preview. */}
        <div className={styles.guide}><h1>EDIT YOUR DEMO</h1><p>Click any text on the kiosk to change it. Pick a page on the left.</p></div>
        <aside className={styles.reviewRail} style={{ top: reviewTop(reviewW), width: reviewLeft(stageW, reviewW) - PAGE_X - 18, height: Math.round((reviewW * STAGE_H) / STAGE_W) }} aria-label="Edit your demo">
          <nav className={styles.railNav} aria-label="Pages">
            <span className={styles.railLabel}>EXPERIENCE</span>
            {EXPERIENCE.map(navButton)}
            <span className={styles.railDivider} />
            <span className={styles.railLabel}>VISITOR FOLLOW-UP</span>
            {FOLLOW_NAV.map(navButton)}
          </nav>

          <div className={styles.railBody}>
            {(view === "how" || view === "specs") && (
              <div className={styles.reviewTools}>
                <button type="button" className={styles.outlineSmall} disabled={!docFile || busy} title={docFile ? `Write ${PAGE_LABEL[s.id]} again from ${docFile.name}` : "Upload a product doc to regenerate with AI"} onClick={() => regenerateFromDoc(s.id)}>{busy ? "REGENERATING…" : "REGENERATE WITH AI"}</button>
                {s.quote && (
                  <button type="button" className={styles.outlineSmall} onClick={() => setMore({ title: `From your document${s.source ? ` · ${s.source}` : ""}`, content: <blockquote className={styles.quote}>“{s.quote}”</blockquote> })}>
                    SOURCE{s.source ? ` · ${s.source.replace("PRD ", "").toUpperCase()}` : ""}
                  </button>
                )}
                <button type="button" className={styles.gestureGlow} title={`Interactions: ${STATUS_TEXT[gestureStatus]}`} onClick={() => go({ name: "i-list" })}>
                  <StatusIcon status={gestureStatus} label={`Interactions: ${STATUS_TEXT[gestureStatus]}`} /> GESTURES <Arrow />
                </button>
              </div>
            )}
          </div>

          <div className={styles.railFoot}>
            <span className={styles.saveState} data-state={saveState}>{SAVE_TEXT[userId ? saveState : "local"]}</span>
            <div className={styles.railFootButtons}>
              <button type="button" className={styles.outlineSmall} onClick={tryIt} title="Open the full kiosk on this draft in a new tab: gestures, touch and the follow-up screens. Nothing is recorded.">PREVIEW ↗</button>
              <button type="button" className={styles.publishBtn} disabled={publishing} onClick={finish}>{publishing ? "PUBLISHING…" : "PUBLISH"}</button>
            </div>
          </div>
        </aside>

        {/* The visitor kiosk itself, drawn from this draft: click any text to edit it. Along the bottom, where visitors
            see the follow-up bar, what this page still needs. */}
        <div className={styles.reviewCanvas} style={{ top: reviewTop(reviewW), left: reviewLeft(stageW, reviewW) }}>
          {livePreview(topicId, reviewW, editTopic, view === "idle" || followUp ? undefined : edit, {
            attract: view === "idle",
            measure: view !== "idle" && !followUp,
            screen: followUp ?? "hub",
            onBack: () => go({ name: "a-edit", id: "overview" }),
            footer:
              view === "idle" ? (
                <p className={styles.footerNote}>What the kiosk plays when nobody is there: Overview, Parts and Key specs, 5 s each, from the same content you edit.</p>
              ) : followUp ? (
                <p className={styles.footerNote}>What visitors see after pressing {ACTION_SCREENS[followUp]}. Try it here: nothing is sent or saved. Its wording isn’t editable yet.</p>
              ) : (
                <>
                  <span className={styles.footerStatus}>
                    <StatusLabel status={status} />
                    {toCheck > 1 && <span className={styles.checksCount}>{toCheck}</span>}
                  </span>
                  <div className={styles.footerNotes}>
                    {notes.map((t) => <p key={t} className={styles.footerNote}>{t}</p>)}
                    {aiNotes.map((x) => (
                      <p key={x.id} className={styles.footerNote}>
                        <b>From the AI ({x.label}):</b> {x.reviewNote || "check this against your product doc."}{" "}
                        <button type="button" className={styles.textLink} onClick={() => updateSection(x.id, (y) => ({ ...y, needsReview: false }))}>Mark as checked</button>
                      </p>
                    ))}
                    {status === "good" && <p className={styles.footerNote}>{view === "overview" ? "Ready. Click any text to change it; hover a block for its tools; + Add content block adds more." : "Ready. Click any text to change it."}</p>}
                  </div>
                </>
              ),
          })}
          {busy && (
            <div className={styles.previewBusy} role="status">
              <span className={styles.spinner} />
              <b>Reading {docFile?.name}…</b>
              <span>The AI is writing {PAGE_LABEL[s.id]} again.</span>
            </div>
          )}
        </div>
        <Foot
          back={{ label: "BACK", onClick: () => go({ name: "a-upload" }) }}
          next={<button type="button" className={styles.outlineBtn} onClick={() => go({ name: "i-list" })} title="Next step: set what hover and pinch show on each part">NEXT: GESTURES <Arrow /></button>}
        />
      </>
    );
  }

  if (screen.name === "m-model") {
    body = (
      <>
        <div className={styles.guide}><h1>UPLOAD</h1><p>Upload a 3D rendering or model of your product</p></div>
        <FileButton accept={MODEL_ACCEPT} className={`${styles.drop} ${styles.manualLeft} ${styles.dropTall}`} onFile={onModelFile}>
          {modelBusy ? <span className={styles.spinner} /> : <UploadIcon w={104} h={132} sw={1.4} />}
          <b>{modelBusy ? "FINDING THE PARTS…" : model ? "REPLACE" : "UPLOAD"}</b>
          <span>{model?.fileName || "glb, gltf, obj, fbx or stl"}</span>
        </FileButton>
        <div className={`${styles.card} ${styles.manualRight} ${styles.partsCard}`}>
          <div className={styles.partsHead}>
            <span className={styles.kicker} style={{ color: "#c8d8ff" }}>PARTS</span>
            <span className={styles.partsFile}>
              {model && <span className={styles.oneLine}>{model.fileName}</span>}
              {model && <button type="button" className={styles.textLink} onClick={removeModel}>Remove</button>}
            </span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className={styles.partsPreview}>{model ? <img className={styles.slideImg} src={model.whole} alt={`${model.fileName} preview`} /> : <p className={styles.emptyNote}>No model yet. Upload one on the left and its parts show here.</p>}</div>
          <div className={`${styles.chips} ${styles.chipsScroll}`}>
            {model?.parts.map((p) => <span key={p.name} className={styles.chip}>{p.name}</span>)}
          </div>
        </div>
        <Foot next={<button type="button" className={styles.outlineBtn} onClick={() => go({ name: "m-section", index: 0 })}>NEXT <Arrow /></button>} />
      </>
    );
  }

  if (screen.name === "m-section") {
    // One kiosk page (Overview, Parts, Key specs): notes on the left; on the right, the page as visitors see it, live
    // and editable in place, like the Auto editor.
    const page = MANUAL_PAGES[Math.min(screen.index, MANUAL_PAGES.length - 1)];
    const file = config.sectionFiles[page.id];
    const busy = formatting === page.id || page.sections.includes(formatting ?? "");
    const hasInput = !!(config.notes[page.id] ?? "").trim() || !!file;
    const filled = page.id === "overview"
      ? currentBlocks(config).some((b) => b.text.trim())
      : page.sections.some((id) => { const x = config.sections.find((y) => y.id === id); return !!x && (!!x.title.trim() || x.rows.length > 0); });
    body = (
      <>
        <div className={styles.guide}><h1>{page.label.toUpperCase()}</h1><p>{page.prompt}</p></div>
        <div
          className={`${styles.card} ${styles.manualLeft} ${styles.inputCard}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); attachSectionFile(page.id, e.dataTransfer.files); }}
        >
          <label className={styles.cardTitle} htmlFor="paste">TYPE, PASTE, OR UPLOAD HERE</label>
          <div className={styles.inputBox}>
            {file && (
              <div className={styles.fileChip}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                <span className={styles.fileChipText}><b>{file}</b><span>{(file.split(".").pop() ?? "").toUpperCase()}</span></span>
                <button type="button" aria-label={`Remove ${file}`} onClick={() => removeSectionFile(page.id)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            )}
            <textarea id="paste" className={styles.inputText} placeholder={file ? "Add notes, or paste text here" : "Type here"} value={config.notes[page.id] ?? ""} onChange={(e) => save({ ...config, notes: { ...config.notes, [page.id]: e.target.value } })} />
            <FileButton accept={DOC_ACCEPT} className={styles.attachBtn} disabled={!!file} onFile={(f) => attachSectionFile(page.id, f)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
              ATTACH PDF
            </FileButton>
          </div>
          <div className={styles.inputFoot}>
            <p className={styles.cardFoot}>pdf (up to 4MB), txt, md</p>
            <button type="button" className={styles.submitBtn} disabled={!hasInput || busy} onClick={() => formatSection(page.id)}>
              {busy ? "FORMATTING…" : "SUBMIT"} <Arrow />
            </button>
          </div>
        </div>
        <div className={`${styles.card} ${styles.manualRight} ${styles.livePreviewCard}`}>
          <div className={styles.previewHead}>
            <span className={styles.previewTitle}>ON THE KIOSK · {page.label.toUpperCase()}</span>
            <span className={styles.previewBtns}>
              <button type="button" className={styles.smallPill} disabled={!hasInput || busy} title={hasInput ? "Ask the AI to write it again" : "Type, paste or attach something first"} onClick={() => formatSection(page.id)}>REGENERATE</button>
            </span>
          </div>
          <div className={styles.livePreviewBox}>
            {livePreview(page.topic, 610, editTopic, hubEditFor(page.sections[0]))}
          </div>
          <p className={styles.livePreviewHint}>{filled ? "Click any text on the kiosk to change it." : "Type, paste or attach on the left and press Submit, or click the kiosk to write it yourself."}</p>
          {busy && (
            <div className={styles.previewBusy} role="status">
              <span className={styles.spinner} />
              <b>Formatting {file ?? "your notes"}…</b>
              <span>The AI is writing the {page.label} page.</span>
            </div>
          )}
        </div>
        <Foot
          back={{ label: "BACK", onClick: () => go(screen.index === 0 ? { name: "m-model" } : { name: "m-section", index: screen.index - 1 }) }}
          next={<button type="button" className={styles.outlineBtn} onClick={() => go(screen.index >= MANUAL_PAGES.length - 1 ? { name: "i-list" } : { name: "m-section", index: screen.index + 1 })}>NEXT <Arrow /></button>}
        />
      </>
    );
  }

  if (screen.name === "i-list") {
    const slides: Slide[] = model
      ? [
          { label: "Whole product", part: <ModelImage src={model.whole} />, context: <ModelImage src={model.whole} /> },
          ...model.parts.map((p) => ({ label: p.name, part: <ModelImage src={p.image} />, context: <ModelImage src={p.context} /> })),
        ]
      : [];
    const idx = Math.max(0, Math.min(partIndex, slides.length - 1));
    const slide = slides[idx] as Slide | undefined;
    const whole = !slide || slide.label === "Whole product";
    const text = slide ? { ...EMPTY_PART_TEXT, ...config.partText?.[slide.label] } : EMPTY_PART_TEXT;
    const set = (patch: Partial<PartText>) => slide && setPartText(slide.label, patch);
    type GRow = { icon: "right" | "reset"; gesture: string; does: string; key?: keyof PartText; placeholder?: string; fixed?: string; label?: string; demo?: DemoGesture };
    const rows: GRow[] = whole
      ? [
          { icon: "right", gesture: "Hover", does: "Pauses the spin", key: "hover", placeholder: "Headline shown while paused", label: "Text shown while the spin is paused", demo: "hover" },
          { icon: "right", gesture: "Pinch", does: "—", fixed: "Not used on the whole product" },
          { icon: "reset", gesture: "Open palm", does: "Resets demo", fixed: "Always on", demo: "palm" },
        ]
      : [
          { icon: "right", gesture: "Hover", does: "Lights it up", key: "hover", placeholder: "Short label", label: `Label shown when ${slide?.label} lights up`, demo: "hover" },
          { icon: "right", gesture: "Pinch", does: "Zooms in", key: "pinch", placeholder: "One or two sentences", label: `Text shown when zoomed in on ${slide?.label}`, demo: "pinch" },
          { icon: "right", gesture: "Pinch", does: "Shows specs", key: "specs", placeholder: "Optional", label: `Specs shown when zoomed in on ${slide?.label}`, demo: "specs" },
          { icon: "reset", gesture: "Open palm", does: "Resets demo", fixed: "Always on", demo: "palm" },
        ];
    // The row being played, if it belongs to the part shown.
    // Sliding to another part plays the same gesture on it (or shows the plain slide where that gesture isn't used).
    const playIndex = gestureDemo ? rows.findIndex((r) => r.demo === gestureDemo.demo) : -1;
    const playing = gestureDemo && slide && playIndex >= 0 ? { ...gestureDemo, row: playIndex, part: slide.label } : null;
    const playRow = playing ? rows[playing.row] : undefined;
    const modelPart = slide && model ? model.parts.find((p) => p.name === slide.label) : undefined;
    const play = (i: number) => { const d = rows[i]?.demo; if (d) setGestureDemo((g) => ({ demo: d, n: (g?.n ?? 0) + 1 })); };
    const nextSwipe = GESTURES.find((g) => g !== "Point / hover" && !config.mappings.some((m) => m.gesture === g)) ?? GESTURES[0];
    body = (
      <>
        <div className={styles.guide}><h1>INTERACTIONS</h1><p>Scroll through {model ? `the parts of ${model.fileName}` : "the parts"} and map each gesture</p></div>
        <div className={styles.listTools}>
          <button type="button" className={styles.dashedBtn} disabled={!slide} title={slide ? `Add a swipe that shows ${slide.label}` : "Upload a 3D model first"} onClick={() => slide && save({ ...config, mappings: [...config.mappings, { gesture: nextSwipe, sectionId: config.sections[0].id, part: slide.label, mode: "Highlight" }] })}>+ ADD INTERACTION</button>
        </div>
        {slides.length === 0 ? (
          <div className={`${styles.card} ${styles.viewer} ${styles.viewerEmpty}`}>
            <p className={styles.emptyNote}>No 3D model yet. Upload one to scroll through its parts here.</p>
            <FileButton accept={MODEL_ACCEPT} className={styles.outlineSmall} onFile={onModelFile}>{modelBusy ? "FINDING THE PARTS…" : "UPLOAD A MODEL"}</FileButton>
          </div>
        ) : (
        <PartViewer
          key={model?.fileName ?? "none"}
          slides={slides}
          index={idx}
          onIndex={setPartIndex}
          inContext={inContext}
          onToggleContext={() => setInContext((v) => !v)}
          gestures={(label) => config.mappings.filter((m) => m.part === label).map((m) => m.gesture)}
          onRemoveGesture={(label, gesture) => save({ ...config, mappings: config.mappings.filter((m) => !(m.part === label && m.gesture === gesture)) })}
          overlay={playing && playRow?.demo && slide && model ? (
            <GestureDemo
              file={liveFile}
              part={slide.label}
              gesture={playRow.demo}
              does={playRow.does}
              says={playRow.key ? text[playRow.key] : ""}
              images={{ whole: model.whole, context: modelPart?.context, part: modelPart?.image }}
              accent="#c8d8ff"
              playKey={playing.n}
              onReplay={() => play(playing.row)}
              onClose={() => setGestureDemo(null)}
            />
          ) : null}
        />
        )}
        <div className={`${styles.card} ${styles.gestureCard}`}>
          <div className={styles.gestureHead}><span /><span>GESTURE</span><span>DOES</span><span>WHAT IT SAYS</span></div>
          <div className={styles.gestureRows}>
            {!slide && <p className={styles.emptyNote}>Upload a 3D model to write what each gesture shows on its parts.</p>}
            {slide && rows.map((r, i) => (
              <div
                key={`${slide.label}-${i}`}
                className={styles.gestureRow}
                data-match={playing ? (playing.row === i ? "" : undefined) : i === 0 ? "" : undefined}
                data-playable={r.demo ? "" : undefined}
                title={r.demo ? `Show ${r.gesture.toLowerCase()} on the whole product` : undefined}
                onClick={() => play(i)}
              >
                <span className={styles.gestureIcon} aria-hidden="true">{r.icon === "reset" ? <ResetIcon /> : <Arrow size={14} />}</span>
                <span className={styles.gestureCell}>{r.gesture}</span>
                <span className={`${styles.gestureCell} ${styles.gestureDoes}`}>{r.does}</span>
                {r.key ? (
                  <Cell label={r.label ?? r.gesture} placeholder={r.placeholder} value={text[r.key]} onChange={(v) => set({ [r.key!]: v })} />
                ) : (
                  <span className={`${styles.gestureCell} ${styles.gestureFixed}`}>{r.fixed}</span>
                )}
              </div>
            ))}
          </div>
          <p className={styles.gestureNote}>Pick a gesture to see it on the whole product, as visitors will. On Overview, hover just pauses the spin; on Explore the parts, it lights parts up and pinch zooms in</p>
        </div>
        <Foot back={{ label: "BACK", onClick: backFromGestures }} next={<>
          <button type="button" className={styles.outlineBtnDim} onClick={tryIt} title="Open the kiosk with what is filled in so far (not published)">TRY IT</button>
          <button type="button" className={styles.outlineBtn} onClick={finish} disabled={publishing}>{publishing ? "PUBLISHING…" : "PUBLISH TO KIOSK"} <Arrow /></button>
        </>} />
      </>
    );
  }

  if (screen.name === "account" && user) {
    body = <BoothsAndLeads user={user} onBack={() => go(mode === "auto" ? { name: "a-upload" } : { name: "m-model" })} onNotice={setNotice} />;
  }
  // Accounts are on: sign in first (nothing shows until we know who's here).
  const gate = supabaseEnabled && (!ready || !user);
  if (gate) body = ready ? <SignIn /> : null;

  return (
    <MoreContext.Provider value={setMore}>
    <CellLayer.Provider value={{ layer: cellLayer, scale }}>
    <main className={styles.viewport}>
      <div className={styles.stage} style={{ transform: `scale(${scale})`, width: stageW }}>
        <div aria-hidden="true" className={styles.frame} />
        <div className={styles.eyebrow}>{config.productName ? `${config.productName.toUpperCase()} / ` : ""}SET UP YOUR DEMO</div>
        {!gate && (user ? (
          <AccountMenu
            email={user.email ?? ""}
            current={screen.name === "account"}
            onKiosk={openKiosk}
            onBooths={() => go({ name: "account" })}
            onSignOut={() => supabase().auth.signOut()}
          />
        ) : (
          <button type="button" className={styles.accountBtn} onClick={openKiosk} title="Open the kiosk (shows what you published)">
            <KioskIcon /> OPEN KIOSK
          </button>
        ))}
        {!gate && (<>
        <button type="button" className={styles.restartBtn} onClick={() => setConfirmRestart(true)}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          RESTART
        </button>
        <div className={styles.modeSwitch} role="tablist" aria-label="Setup mode">
          <button type="button" role="tab" aria-selected={mode === "auto"} onClick={() => switchMode("auto")}>AUTO</button>
          <button type="button" role="tab" aria-selected={mode === "manual"} onClick={() => switchMode("manual")}>MANUAL</button>
        </div>
        </>)}
        {!gate && screen.name !== "account" && <div className={styles.progressAt}>{stepper}</div>}
        {body}
        <div ref={setCellLayer} className={styles.cellLayer} />
        {notice && <div role="status" className={styles.toast}>{notice}</div>}
        {more && <Modal title={more.title} onClose={() => setMore(null)}>{more.content}</Modal>}
        {published && (
          <Modal
            title="Published to the kiosk"
            onClose={() => setPublished(null)}
            actions={<>
              <button type="button" className={styles.outlineBtnDim} onClick={() => setPublished(null)}>KEEP EDITING</button>
              {published.booths
                ? <button type="button" className={styles.outlineBtn} onClick={() => { setPublished(null); go({ name: "account" }); }}>BOOTHS &amp; LEADS <Arrow /></button>
                : <a className={styles.outlineBtn} href="/" target="_blank" rel="noopener noreferrer">OPEN THE KIOSK <Arrow /></a>}
            </>}
          >
            <p className={styles.modalText}>
              {published.booths
                ? "Every kiosk opened with one of your booth links now shows your sections, gestures and model. Kiosks that are already open pick it up within a minute. Make booth links under Booths & leads."
                : published.server
                ? "The kiosk now shows your sections, gestures and model on any device that opens this site. Kiosks that are already open pick it up within a minute."
                : `Saved in this browser: a kiosk opened in this same browser shows it now. It isn’t online yet, so kiosks on other devices still show the previous demo. Reason: ${published.note}.`}
            </p>
          </Modal>
        )}
        {confirmRestart && (
          <Modal
            title="Start over?"
            onClose={() => setConfirmRestart(false)}
            actions={<>
              <button type="button" className={styles.outlineBtnDim} onClick={() => setConfirmRestart(false)}>CANCEL</button>
              <button type="button" className={styles.dangerBtn} onClick={restart}>CLEAR EVERYTHING</button>
            </>}
          >
            <p className={styles.modalText}>This clears every section, gesture and setting, and removes the uploaded product doc and 3D model from this browser. It can’t be undone. The kiosk keeps showing what you last published until you publish again.</p>
          </Modal>
        )}
      </div>
    </main>
    </CellLayer.Provider>
    </MoreContext.Provider>
  );
}

// What visitors will see for a section, in the kiosk's panel style.
function KioskPreview({ section, small, flat }: { section: Section; small?: boolean; flat?: boolean }) {
  return (
    <div className={`${styles.kioskPreview} ${small ? styles.kioskPreviewSmall : ""} ${flat ? styles.kioskPreviewFlat : ""}`}>
      <div className={styles.kioskKicker}>{section.label.toUpperCase()}</div>
      <div className={styles.kioskTitle} data-empty={section.title ? undefined : ""}>{section.title || "No headline yet"}</div>
      {section.rows.map((r, i) => (
        <div key={i} className={styles.kioskRow}><span>{r.a || "—"}</span>{r.b && <small>{r.b}</small>}</div>
      ))}
    </div>
  );
}

// ---- Interactions: a scrollable viewer with one part per slide -----------------------------
const WHEEL_STEP = 40; // accumulated wheel delta (px) for one part
const WHEEL_COOLDOWN_MS = 420; // trackpads keep sending momentum after a flick: one flick = one part
const TOUCH_STEP = 30; // finger travel (px) for one part
// Each slide fills the square and shows one part of the uploaded model, big and centred. It is a real scroll
// container (scroll-snap), so a trackpad, mouse wheel, touch swipe or the arrow keys move through the parts one at a
// time. "View in context" swaps the part on its own for the whole model with that part lit up.
type Slide = { label: string; part: ReactNode; context: ReactNode };

// eslint-disable-next-line @next/next/no-img-element
const ModelImage = ({ src }: { src: string }) => <img className={styles.slideImg} src={src} alt="" draggable={false} />;

function PartViewer({ slides, index, onIndex, inContext, onToggleContext, gestures, onRemoveGesture, overlay }: {
  slides: Slide[];
  index: number;
  onIndex: (i: number) => void;
  inContext: boolean;
  onToggleContext: () => void;
  gestures: (label: string) => string[];
  onRemoveGesture: (label: string, gesture: string) => void;
  overlay?: ReactNode; // a gesture playing on the whole product, over the slides
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const shown = useRef(index); // the slide the scroll position is on
  const target = useRef(index); // the slide we're scrolling to
  const count = useRef(slides.length);
  useEffect(() => {
    count.current = slides.length;
  });

  // Wheel, trackpad and touch each move exactly one part per flick / swipe. (Left to the browser, a single wheel notch
  // scrolls less than half a slide and snaps straight back.)
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const step = (dir: 1 | -1) => {
      const next = Math.min(Math.max(target.current + dir, 0), count.current - 1);
      if (next === target.current) return;
      target.current = next;
      el.scrollTo({ top: next * el.clientHeight, behavior: "smooth" });
    };
    let acc = 0;
    let quietUntil = 0;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now < quietUntil) {
        quietUntil = now + WHEEL_COOLDOWN_MS / 2; // still the same flick's momentum
        return;
      }
      acc += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (Math.abs(acc) >= WHEEL_STEP) {
        step(acc > 0 ? 1 : -1);
        acc = 0;
        quietUntil = now + WHEEL_COOLDOWN_MS;
      }
    };
    let startY: number | null = null;
    let moved = false;
    const touchStart = (e: TouchEvent) => { startY = e.touches[0].clientY; moved = false; };
    const touchMove = (e: TouchEvent) => {
      if (startY === null) return;
      e.preventDefault();
      const dy = startY - e.touches[0].clientY; // finger up → next part
      if (!moved && Math.abs(dy) >= TOUCH_STEP) {
        moved = true; // one part per swipe
        step(dy > 0 ? 1 : -1);
      }
    };
    const touchEnd = () => { startY = null; };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touchStart, { passive: true });
    el.addEventListener("touchmove", touchMove, { passive: false });
    el.addEventListener("touchend", touchEnd);
    el.addEventListener("touchcancel", touchEnd);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touchStart);
      el.removeEventListener("touchmove", touchMove);
      el.removeEventListener("touchend", touchEnd);
      el.removeEventListener("touchcancel", touchEnd);
    };
  }, []);

  // Scrolling picks the part.
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const i = Math.round(el.scrollTop / el.clientHeight);
    if (i !== shown.current) {
      shown.current = i;
      onIndex(i);
    }
  };
  // Picking a part elsewhere (a row in the table) scrolls to it.
  useEffect(() => {
    const el = scroller.current;
    if (!el || index === shown.current) return;
    shown.current = index;
    target.current = index;
    el.scrollTo({ top: index * el.clientHeight, behavior: "smooth" });
  }, [index]);

  const go = (i: number) => {
    const el = scroller.current;
    if (!el) return;
    target.current = Math.min(Math.max(i, 0), slides.length - 1);
    el.scrollTo({ top: target.current * el.clientHeight, behavior: "smooth" });
  };
  const slide = slides[index];
  const used = gestures(slide.label);

  return (
    <div className={`${styles.card} ${styles.viewer}`}>
      <div
        ref={scroller}
        className={styles.viewerScroll}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label={`Parts. ${slide.label}, ${index + 1} of ${slides.length}. Scroll or use the arrow keys for the next part.`}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); go(index + 1); }
          if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); go(index - 1); }
        }}
      >
        {slides.map((p, i) => (
          <div key={p.label} className={styles.slide} aria-hidden={i !== index}>
            {inContext ? p.context : p.part}
          </div>
        ))}
      </div>

      <div className={styles.viewerTop}>
        <span className={styles.stepCount}>{index + 1} / {slides.length}</span>
        <button type="button" className={styles.smallPill} aria-pressed={inContext} onClick={onToggleContext}>
          {inContext ? "VIEW PART" : "VIEW IN CONTEXT"}
        </button>
      </div>
      <div className={styles.viewerBottom}>
        <span className={styles.viewerName}>{slide.label}</span>
        <span className={styles.viewerUsed}>
          {used.length ? used.map((g) => (
            <span key={g} className={styles.usedChip}>
              <GestureIcon gesture={g} />{g}
              <button type="button" className={styles.usedChipRemove} aria-label={`Remove ${g} from ${slide.label}`} onClick={() => onRemoveGesture(slide.label, g)}>×</button>
            </span>
          )) : <span className={styles.mutedSmall}>{index === 0 ? "Hover pauses the spin" : "Lights up on hover · zooms in on pinch"}</span>}
        </span>
      </div>
      <div className={styles.stepRail}>
        {slides.map((p, i) => (
          <button key={p.label} type="button" aria-label={`Show ${p.label}`} data-on={i === index ? "" : undefined} onClick={() => go(i)} />
        ))}
      </div>
      {index < slides.length - 1 && <span className={styles.scrollCue} aria-hidden="true"><Arrow dir="down" size={14} /></span>}
      {overlay}
    </div>
  );
}
