"use client";

import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { PAGE_LABEL, STORY, TOPICS } from "@/lib/product";
import { buildModelParts, MODEL_ACCEPT, MODEL_EXT, STEP_EXT, type LoadedModel } from "@/lib/modelParts";
import { deleteFile, loadFile, saveFile } from "@/lib/fileStore";
import { EMPTY_PART_TEXT, type PartText } from "@/lib/gestureText";
import { MAX_ROWS, uploadBrochurePdf, publishDemo, publishModelFile, savePreviewDemo, shrinkImage, type PublishedDemo } from "@/lib/published";
import { authHeader, supabase, supabaseEnabled, UPLOADS } from "@/lib/supabase";
import { AccountMenu, BoothsAndLeads, KioskIcon, SignIn, useAccount } from "./Account";
import KioskCanvas, { type CanvasScreen, type KioskAction } from "../kiosk/KioskCanvas";
import type { HubEdit } from "../kiosk/Screens";
import { blocksFromSections, newBlockId, overviewProblems, type Block, type BlockType } from "@/lib/overview";
import GestureDemo, { type DemoGesture } from "./GestureDemo";
import BrandPanel from "./BrandPanel";
import Insights from "./Insights";
import BrochureStudio from "./BrochureStudio";
import type { KioskTheme } from "@/lib/theme";
import type { ContactText } from "@/lib/contactText";
import styles from "./business.module.css";
import { announce } from "../a11y/announce";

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
  /** The business's own look, from the design system it uploaded (Design system): colours, font, corners. */
  theme?: KioskTheme;
  /** Its own brochure (a link, or a PDF uploaded here): what the kiosk's brochure QR code opens on visitors' phones. */
  brochure?: { url: string; name?: string };
  /** Its own wording for the kiosk's Contact form (lib/contactText.ts), edited in place on the Contact form page. */
  contactText?: Partial<ContactText>;
};
type Screen =
  | { name: "a-upload" }
  | { name: "a-edit"; id: string }
  | { name: "a-design" }
  | { name: "i-list" }
  | { name: "account" }
  /** Kiosk insights: what visitors did at the kiosk (top right, beside Open kiosk). */
  | { name: "insights"; from: Screen };

/** The last setup step: what each gesture does on the parts (Explore the parts: Parts and Key specs). */
const GESTURE_STEP = "Gestures for parts & specs";

/** The Overview as the AI writes it: a headline, a description and up to three points per column. */
type OverviewDraft = { headline?: string; description?: string; left?: { line: string; detail: string }[]; right?: { line: string; detail: string }[] };
/** The AI's Overview as content blocks: points on the left are selling points, on the right uses. */
function blocksFromDraft(o: OverviewDraft): Block[] {
  const point = (type: BlockType) => (p: { line: string; detail: string }): Block => ({ id: newBlockId(), type, text: p.line ?? "", ...(p.detail?.trim() ? { detail: p.detail } : {}) });
  return [
    { id: newBlockId(), type: "headline", text: o.headline ?? "" },
    { id: newBlockId(), type: "description", text: o.description ?? "" },
    ...(o.left ?? []).slice(0, 3).map(point("feature")),
    ...(o.right ?? []).slice(0, 3).map(point("use")),
  ];
}
const STAGE_W = 1280;
const STAGE_H = 720;
// Review: the kiosk preview sits beside the left sidebar, from just under the top bar. In a window wider than 16:9 the
// artboard widens (up to MAX_STAGE_W) so the preview, which keeps the kiosk's 16:9 shape, can reach the bottom.
const REVIEW_LEFT = 278; // 80 px page margin + the sidebar
const REVIEW_TOP = 76; // just under the progress bar and the top-right buttons, so the preview can span to the progress bar's right edge
const MAX_STAGE_W = 1640;
const PAGE_X = 80; // side margin on every setup step
const PAGE_BOTTOM = 24; // the footer buttons end here on every step
const REVIEW_BOTTOM = 76; // the preview ends above the Back / Next row, like every step's content
const reviewWidth = (stageW: number) => Math.min(stageW - REVIEW_LEFT - PAGE_X, Math.floor(((STAGE_H - REVIEW_TOP - REVIEW_BOTTOM) * 16) / 9));
/** The preview's top: level with every step's content, under the progress bar (it fits above the Back / Next row). */
const reviewTop = (w: number) => Math.min(REVIEW_TOP, STAGE_H - REVIEW_BOTTOM - Math.round((w * STAGE_H) / STAGE_W));
/** The preview's left edge: it lines up on the right with the progress bar; the sidebar takes the space beside it. */
const reviewLeft = (stageW: number, w: number) => stageW - PAGE_X - w;
const STORAGE_KEY = "playform.business.draft.v2"; // v2: starts empty (v1 drafts held sample content)

// Nothing is filled in until the exhibitor uploads, types or asks the AI: every section starts empty.
const emptySection = (id: string): Section => {
  const t = TOPICS.find((topic) => topic.id === id) ?? TOPICS[0];
  return { id: t.id, label: t.short, title: "", rows: [] };
};
const EMPTY_SECTIONS: Section[] = TOPICS.map((t) => emptySection(t.id));

// What each section asks for (the subtitle on the section editor).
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
/** The Overview always has exactly one headline and one description, at the top (they can be edited, not added or
 *  removed); everything after them is points: a line and its description. */
const currentBlocks = (config: BusinessConfig): Block[] => {
  const bs = config.overview?.blocks ?? blocksFromSections(config.sections);
  const head = bs.find((b) => b.type === "headline") ?? { id: "legacy-headline", type: "headline" as const, text: "" };
  const desc = bs.find((b) => b.type === "description") ?? { id: "legacy-description", type: "description" as const, text: "" };
  return [head, desc, ...bs.filter((b) => b.type !== "headline" && b.type !== "description")];
};

/** What the kiosk shows from a draft. Shared by the live preview, Try it and Publish, so they always match. */
const draftContent = (config: BusinessConfig) => ({
  productName: config.productName,
  overview: { blocks: currentBlocks(config) },
  sections: config.sections.map(({ id, title, rows }) => ({ id, title, rows: rows.slice(0, MAX_ROWS) })),
  mappings: config.mappings,
  gestureText: {
    parts: Object.fromEntries(Object.entries(config.partText ?? {}).filter(([k]) => k !== "Whole product")),
  },
  theme: config.theme,
  brochure: config.brochure,
  contactText: config.contactText,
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
// ---- Small building blocks ---------------------------------------------------------
/** Setup progress, top left: a breadcrumb of every step in small caps, level with the top-right buttons. The current
 *  step is white and bold, in full; the others use short names: earlier ones in grey, later ones dimmer. Any step that
 *  can be reached is a link to it (later ones stay locked until a 3D model is uploaded). */
const CRUMB: Record<string, string> = { "Upload files": "Upload", "Edit your demo": "Edit", "Design system": "Design", "Gestures for parts & specs": "Gestures" };
function Progress({ steps, current, onJump, reachable = steps.length - 1, lockedNote }: { steps: string[]; current: number; onJump: (i: number) => void; reachable?: number; lockedNote?: string }) {
  return (
    <>
    {/* Screen readers: the page's heading (the breadcrumb shows the step on screen). */}
    <h1 className="sr-only">Set up your demo: {steps[current]}</h1>
    <nav className={styles.crumbs} aria-label="Setup steps">
      {steps.map((label, i) => (
        <Fragment key={label}>
          {i > 0 && <span className={styles.crumbSep} aria-hidden="true">/</span>}
          {i === current ? (
            <span className={styles.crumbCurrent} aria-current="step">{label}<span className="sr-only">, step {i + 1} of {steps.length}</span></span>
          ) : (
            <button
              type="button"
              className={styles.crumbLink}
              data-later={i > current ? "" : undefined}
              disabled={i > reachable}
              onClick={() => onJump(i)}
              title={i > reachable && lockedNote ? lockedNote : `Step ${i + 1}: ${label}`}
            >
              {CRUMB[label] ?? label}
              {/* Screen readers: the step's number, full name, and why it's locked (title isn't read reliably). */}
              <span className="sr-only">, step {i + 1} of {steps.length}: {label}{i > reachable && lockedNote ? `. ${lockedNote}` : ""}</span>
            </button>
          )}
        </Fragment>
      ))}
    </nav>
    </>
  );
}

function FileButton({ accept, onFile, children, className, disabled, name }: { accept: string; onFile: (files: FileList | null) => void; children: ReactNode; className: string; disabled?: boolean; name?: string }) {
  return (
    <label className={className} data-disabled={disabled ? "" : undefined}>
      {children}
      {/* name: what screen readers call it when the visible words alone are ambiguous ("Replace" what?). */}
      <input type="file" accept={accept} disabled={disabled} className={styles.hiddenInput} aria-label={name} onChange={(e) => { onFile(e.target.files); e.target.value = ""; }} />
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
        <button ref={text} type="button" data-cell="" className={styles.cellText} data-bold={bold ? "" : undefined} data-empty={value ? undefined : ""} aria-label={`${value || placeholder || "Empty"}, ${label}`} title={over ? value : undefined} onClick={open}>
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
  // Keyboard and screen readers: focus goes into the dialog (its title, which draws no ring), Tab stays inside it,
  // and closing puts focus back where it was. Nothing is drawn differently.
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = box.current;
    const prev = document.activeElement as HTMLElement | null;
    if (!el?.contains(prev)) el?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    return () => {
      // Only if focus is still in the dialog (or was dropped with it), and was somewhere before it opened.
      const now = document.activeElement;
      const inside = !now || now === document.body || !now.isConnected || el?.contains(now);
      if (inside && prev && prev !== document.body && prev.isConnected) prev.focus({ preventScroll: true });
    };
  }, []);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !box.current) return;
    const f = Array.from(box.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])'));
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === box.current.querySelector("h2"))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div ref={box} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={trap} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHead}>
          <h2 id={titleId} tabIndex={-1}>{title}</h2>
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
  const [formatting, setFormatting] = useState<string | null>(null); // manual: section the AI is formatting
  // Live kiosk preview: the uploaded model's file for its 3D view.
  const [liveModelFile, setLiveModelFile] = useState<{ name: string; data: ArrayBuffer } | null>(null);
  const [focusBlock, setFocusBlock] = useState<string | null>(null); // a block just added: its text box takes the cursor
  // How far each page's text runs past its space on the kiosk (stage px), as measured on the preview.
  const [overflow, setOverflow] = useState<Record<string, number>>({});
  // The status banner shows one note at a time when there are several; Next / Back step through them.
  const [noteAt, setNoteAt] = useState(0);
  const [idleAt, setIdleAt] = useState(0); // Idle animation preview: which page of the loop is showing
  // Signed-in business (Supabase): the draft and uploaded files follow the account, not just this browser.
  const { user, ready } = useAccount();
  const userId = user?.id ?? null;
  const cloudTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // What the draft status in the sidebar says: kept in this browser only, saving to the account, saved, or failed.
  const [saveState, setSaveState] = useState<"local" | "saving" | "saved" | "error">("local");
  const [savedTick, setSavedTick] = useState(0); // each save to the account: "Draft saved" shows again for a moment
  const cloudSave = (next: BusinessConfig) => {
    if (!userId) return;
    setSaveState("saving");
    clearTimeout(cloudTimer.current);
    cloudTimer.current = setTimeout(() => {
      supabase().from("demos").upsert({ business_id: userId, draft: next, updated_at: new Date().toISOString() }).then(({ error }) => {
        if (error) setNotice("Couldn't save to your account. Changes are kept in this browser.");
        setSaveState(error ? "error" : "saved");
        if (!error) setSavedTick((n) => n + 1);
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
    announce(notice); // screen readers: through the page's one live region (the toast goes after 3.5 s)
    const id = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(id);
  }, [notice]);
  // Screen readers: say when the model and the AI start (and the model finishes) working; the spinners are silent.
  useEffect(() => {
    if (modelBusy) announce("Finding the parts…");
  }, [modelBusy]);
  useEffect(() => {
    if (aiBusy) announce(`Reading ${docFile?.name ?? "your document"}. This can take a minute.`);
  }, [aiBusy]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const onDocFile = async (files: FileList | null): Promise<File | undefined> => {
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
    return file;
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
    setConfig(defaultConfig);
    setModel(null);
    setDocFile(null);
    setAiError("");
    setPartIndex(0);
    setInContext(false);
    setEditingPreview(false);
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
      // A whole new build: the Overview as the AI wrote it (one screen of points that each stand alone), or, from an
      // older answer without one, built from the new sections.
      save({ ...config, productName: json.productName || config.productName, sections, mappings: json.mappings?.length ? json.mappings : config.mappings, partText, aiBuilt: true, overview: json.overview ? { blocks: blocksFromDraft(json.overview) } : undefined });
      setNotice(`Built from ${docFile.name}. Check anything marked “Needs attention”.`);
      go({ name: "a-edit", id: config.sections[0].id });
    } catch {
      setAiError("Couldn't reach the AI. Check the connection and try again.");
    } finally {
      setAiBusy(false);
    }
  };

  // Regenerate with AI: the product doc again, for one page. The Overview is written as one screen (a headline, a
  // description and points that each make sense on their own), not from the topic sections.
  const regenerateFromDoc = async (id: string, file: File | null = docFile) => {
    if (!file) { setNotice(config.documentName ? `Upload ${config.documentName} again so the AI can read it.` : "Upload a product doc first."); return; }
    if (id !== "what") { await writeSection(id, "", file); return; }
    setFormatting(id);
    setEditingPreview(false);
    try {
      await writeOverview(file);
    } finally {
      setFormatting(null);
    }
  };
  const writeOverview = async (file: File) => {
    const form = new FormData();
    form.append("sectionId", "overview");
    form.append("document", file);
    form.append("productName", config.productName);
    try {
      const res = await fetch("/api/build-section", { method: "POST", body: form });
      const json = await res.json().catch(() => ({ error: `The AI request failed (${res.status}).` }));
      if (!res.ok) { setNotice(json.error ?? `The AI request failed (${res.status}).`); return; }
      // What the AI flagged goes on the Overview's own section (What it is), so the banner shows it.
      saveWith((c) => ({
        ...c,
        overview: { blocks: blocksFromDraft(json) },
        sections: c.sections.map((x) =>
          x.id === "what" ? { ...x, source: json.source, quote: json.quote, needsReview: json.needsReview, reviewNote: json.reviewNote }
          : x.id === "different" || x.id === "uses" ? { ...x, needsReview: false } : x),
      }));
      setNotice(json.needsReview ? "Written. Some facts are missing: look for the [brackets]." : "Written. Edit anything in the preview.");
    } catch {
      setNotice("Couldn't reach the AI. Check the connection and try again.");
    }
  };
  // No doc yet: upload one, then the AI writes the page from it.
  const generateWithDoc = async (id: string, files: FileList | null) => {
    const file = await onDocFile(files);
    if (file) await regenerateFromDoc(id, file);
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

  const [brandReading, setBrandReading] = useState(""); // Design system: the file the AI is reading
  // Digital brochure: the business's own brochure for the kiosk's QR code (a link, or a PDF uploaded here).
  const [brochureBusy, setBrochureBusy] = useState(false);
  // Digital brochure page: the kiosk's own brochure screen (the QR code) instead of the brochure visitors open.
  const [brochureKiosk, setBrochureKiosk] = useState(false);
  const connectBrochureLink = (url: string) => {
    save({ ...config, brochure: { url } });
    setNotice("Brochure linked. The QR code opens it once you publish.");
  };
  const uploadBrochure = async (f: File) => {
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { setNotice("Upload your brochure as a PDF, or paste a link to it."); return; }
    if (f.size > 30 * 1024 * 1024) { setNotice("That PDF is over 30 MB. Compress it, or paste a link to it instead."); return; }
    setBrochureBusy(true);
    const url = await uploadBrochurePdf(f);
    setBrochureBusy(false);
    if (!url) { setNotice("Couldn't upload the PDF here. Paste a link to your brochure instead."); return; }
    save({ ...config, brochure: { url, name: f.name } });
    setNotice(`${f.name} connected. The QR code opens it once you publish.`);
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
    go({ name: "a-edit", id: id === "what" || id === "different" || id === "uses" ? "overview" : id });
  };
  const ACTION_SCREENS: Record<KioskAction, string> = { team: "Talk to our team", brochure: "Get digital brochure", contact: "Give us your contact" };
  // In the preview, Contact's "get the brochure" opens that page; elsewhere the follow-up buttons say what they do.
  const onPreviewAction = (a: KioskAction) =>
    screen.name === "a-edit" ? go({ name: "a-edit", id: a }) : setNotice(`On the kiosk this opens ${ACTION_SCREENS[a]}. Press Try it to go through it.`);
  const livePreview = (topicId: string, width: number, onPick: (id: string) => void, edit?: HubEdit, opts: { attract?: boolean; measure?: boolean; screen?: CanvasScreen; onBack?: () => void; footer?: ReactNode; footerSummary?: ReactNode; footerKey?: string; bigEdit?: boolean } = {}) => (
    <KioskCanvas
      brochureEdit={{ url: config.brochure?.url, name: config.brochure?.name, busy: brochureBusy, onConnect: connectBrochureLink, onUpload: uploadBrochure }}
      contactEdit={opts.screen === "contact" && screen.name === "a-edit" ? (key, value) => save({ ...config, contactText: { ...config.contactText, [key]: value } }) : undefined}
      bigEdit={opts.bigEdit}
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
      footerSummary={opts.footerSummary}
      footerKey={opts.footerKey}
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

  // Interactions are Good when every part has its text, Insufficient when nothing is written.
  const interactionStatus = (): Status => {
    const pt = config.partText ?? {};
    const names = model?.parts.map((p) => p.name) ?? [];
    const needed = [...names.flatMap((n) => [pt[n]?.off?.includes("hover") ? "off" : pt[n]?.hover ?? "", pt[n]?.off?.includes("pinch") ? "off" : pt[n]?.pinch ?? ""])];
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
          const b: Block = { id: newBlockId(), type, text: "", detail: "" }; // a point and its description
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
  const autoStep = screen.name === "a-upload" ? 0 : screen.name === "a-edit" ? 1 : screen.name === "a-design" ? 2 : 3;
  const jumpAuto = (i: number) => go(i === 0 ? { name: "a-upload" } : i === 1 ? { name: "a-edit", id: config.sections[0].id } : i === 2 ? { name: "a-design" } : { name: "i-list" });
  // Nothing past the upload step until there is a 3D model: the parts, gestures and kiosk all come from it.
  const stepper = <Progress steps={["Upload files", "Edit your demo", "Design system", GESTURE_STEP]} current={autoStep} onJump={jumpAuto} reachable={model ? 3 : 0} lockedNote="Upload a 3D model first" />;
  const backFromGestures = () => go({ name: "a-design" });

  // ---- Screens ----------------------------------------------------------------
  let body: ReactNode = null;

  if (screen.name === "a-upload") {
    body = (
      <>
        <div className={styles.autoUploads}>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>1 · PRODUCT DOC</h2>
            {config.documentName ? (
              <div className={styles.dropDone}>
                <span className={styles.bigCheck}><Check size={26} /></span>
                <span className={styles.fileName}>{config.documentName}</span>
                {!docFile && <span className={styles.mutedSmall}>Upload it again to use it with the AI</span>}
                <FileButton accept={DOC_ACCEPT} className={styles.replace} onFile={onDocFile} name="Replace product doc">Replace</FileButton>
              </div>
            ) : (
              <FileButton accept={DOC_ACCEPT} className={styles.drop} onFile={onDocFile}>
                <UploadIcon w={56} h={70} sw={1.5} /><b>UPLOAD</b><span>pdf, txt or md</span>
              </FileButton>
            )}
            <p className={styles.cardFoot}>PRD, one-pager or spec sheet · pdf (up to 4 MB), txt, md</p>
          </div>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>2 · 3D MODEL <span className={styles.required} title="Required" aria-hidden="true">*</span><span className="sr-only"> (required)</span></h2>
            {modelBusy ? (
              <div className={styles.dropDone}><span className={styles.spinner} /><span className={styles.mutedSmall}>Finding the parts…</span></div>
            ) : model ? (
              <div className={styles.dropDone}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.modelThumb} src={model.whole} alt="" />
                <span className={styles.fileName}>{model.fileName}</span>
                <span className={styles.mutedSmall}>{model.parts.length} part{model.parts.length === 1 ? "" : "s"} found</span>
                <span className={styles.replaceRow}>
                  <FileButton accept={MODEL_ACCEPT} className={styles.replace} onFile={onModelFile} name="Replace 3D model">Replace</FileButton>
                  <button type="button" className={styles.textLink} onClick={removeModel} aria-label="Remove 3D model">Remove</button>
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
          <p className={styles.manualHint}>
            {docFile && !model
              ? "Now add the 3D model: its parts are what visitors explore."
              : docFile
              ? "The AI writes every page from your doc. You can change anything after."
              : model
                ? "No product doc? Continue and write it yourself. You can generate it with AI from a doc at any time."
                : "Upload a 3D model to start. Add a product doc and the AI writes the demo for you."}
          </p>
        )}
        {docFile || !model ? (
          <button type="button" className={styles.primaryBtn} onClick={buildWithAI} disabled={aiBusy || modelBusy || !docFile || !model} title={!model ? "Upload a 3D model first" : undefined}>BUILD MY DEMO <Arrow /></button>
        ) : (
          <button type="button" className={styles.primaryBtn} onClick={() => go({ name: "a-edit", id: config.sections[0].id })} disabled={modelBusy}>CONTINUE WITHOUT A DOC <Arrow /></button>
        )}
        {aiBusy && (
          <div className={styles.busy}>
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
    const blocks = currentBlocks(config);
    // Boxes have length limits and a set number of points, so text can't run past its space: no "too long" note.
    const overNote: string | null = null;

    // What the shown page still needs.
    const aiNotes = view === "overview" ? config.sections.filter((x) => ["what", "different", "uses"].includes(x.id) && x.needsReview) : [];
    const problems: { level: Status; text: string }[] =
      view === "overview" ? overviewProblems(blocks) : view === "how" || view === "specs" ? (sectionStatus(s) === "good" ? [] : [{ level: sectionStatus(s), text: statusNote(s) }]) : [];
    const status: Status = problems.some((p) => p.level === "insufficient") ? "insufficient" : problems.length || overNote || aiNotes.length ? "attention" : "good";
    const statusFor = (v: string): Status => {
      if (v === "overview") {
        const p = overviewProblems(blocks);
        return p.some((x) => x.level === "insufficient") ? "insufficient" : p.length ? "attention" : "good";
      }
      const worst = ["how", "specs"].map((id) => config.sections.find((x) => x.id === id)).filter(Boolean).map((x) => sectionStatus(x as Section));
      return worst.includes("insufficient") ? "insufficient" : worst.includes("attention") ? "attention" : "good";
    };

    const edit = hubEditFor(s.id);
    // The sidebar, like a document outline: what visitors can see, then the follow-up screens.
    type NavItem = { id: string; label: string; status?: Status; sub?: boolean };
    const EXPERIENCE: NavItem[] = [
      { id: "overview", label: "Overview", status: statusFor("overview") },
      { id: "how", label: "Explore the parts", status: statusFor("explore") },
      { id: "how", label: "Parts", sub: true },
      { id: "specs", label: "Key specs", sub: true },
      { id: "idle", label: "Idle animation" },
    ];
    const FOLLOW_NAV: NavItem[] = [
      { id: "team", label: "Talk to our team" },
      // The PlayForm brochure (built from the demo) is ready without anything linked.
      { id: "brochure", label: "Digital brochure", status: undefined },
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
        // The page itself is "page"; "Explore the parts" around its two pages is only part of where you are.
        aria-current={!navOn(n) ? undefined : !n.sub && n.id === "how" ? "true" : "page"}
        title={n.status ? `${n.label}: ${STATUS_TEXT[n.status]}` : undefined}
        onClick={() => go(n.id === "gestures" ? { name: "i-list" } : { name: "a-edit", id: n.id })}
      >
        {n.label}
        {n.status && <StatusIcon status={n.status} label={STATUS_TEXT[n.status]} />}
      </button>
    );
    const SAVE_TEXT = { local: "Draft saved in this browser", saving: "Saving draft…", saved: "Draft saved to your account", error: "Couldn’t save to your account: kept in this browser" };
    const notes = [...problems.map((p) => p.text), ...(overNote ? [overNote] : [])];
    const toCheck = notes.length + aiNotes.length;
    body = (
      <>
        {/* The business sidebar, like a document outline: the pages visitors can see, then (below the line) the
            follow-up screens; at the bottom, preview / publish. What the shown page still needs is under the preview. */}
        <aside className={styles.reviewRail} style={{ top: reviewTop(reviewW), width: reviewLeft(stageW, reviewW) - PAGE_X - 18, height: Math.round((reviewW * STAGE_H) / STAGE_W) }} aria-label="Edit your demo">
          <nav className={styles.railNav} aria-label="Pages">
            <h2 className={styles.railLabel}>EXPERIENCE</h2>
            {EXPERIENCE.map(navButton)}
            <span className={styles.railDivider} />
            <h2 className={styles.railLabel}>VISITOR FOLLOW-UP</h2>
            {FOLLOW_NAV.map(navButton)}
          </nav>

          <div className={styles.railBody}>
            {(view === "overview" || view === "how" || view === "specs") && (
              <div className={styles.reviewTools}>
                {docFile ? (
                  <button type="button" className={styles.outlineSmall} disabled={busy} title={`Write ${view === "overview" ? "the Overview" : PAGE_LABEL[s.id]} again from ${docFile.name}`} onClick={() => regenerateFromDoc(s.id)}>{busy ? "REGENERATING…" : "REGENERATE WITH AI"}</button>
                ) : (
                  <FileButton accept={DOC_ACCEPT} className={styles.outlineSmall} disabled={busy} onFile={(f) => generateWithDoc(s.id, f)}>{busy ? "WRITING…" : config.documentName ? "REGENERATE WITH AI" : "GENERATE WITH AI"}</FileButton>
                )}
                {s.quote && view !== "overview" && (
                  <button type="button" className={styles.outlineSmall} onClick={() => setMore({ title: `From your document${s.source ? ` · ${s.source}` : ""}`, content: <blockquote className={styles.quote}>“{s.quote}”</blockquote> })}>
                    SOURCE{s.source ? ` · ${s.source.replace("PRD ", "").toUpperCase()}` : ""}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className={styles.railFoot}>
            <span key={savedTick} className={styles.saveState} data-state={userId ? saveState : "local"}>{SAVE_TEXT[userId ? saveState : "local"]}</span>
            <div className={styles.railFootButtons}>
              <button type="button" className={styles.outlineSmall} onClick={tryIt} title="Open the full kiosk on this draft in a new tab: gestures, touch and the follow-up screens. Nothing is recorded." aria-label="Preview">PREVIEW ↗</button>
              <button type="button" className={styles.publishBtn} disabled={publishing} onClick={finish}>{publishing ? "PUBLISHING…" : "PUBLISH"}</button>
            </div>
          </div>
        </aside>

        {/* The visitor kiosk itself, drawn from this draft: click any text to edit it. Along the bottom, where visitors
            see the follow-up bar, what this page still needs. */}
        {followUp === "brochure" && !brochureKiosk ? (
          // Digital brochure: what the QR code opens, and the PlayForm brochure on a laptop and a phone, live.
          <div className={styles.reviewCanvas} style={{ top: reviewTop(reviewW), left: reviewLeft(stageW, reviewW), borderRadius: 12 }}>
            <BrochureStudio
              width={reviewW}
              height={Math.round((reviewW * STAGE_H) / STAGE_W)}
              demo={liveDemo}
              file={liveFile}
              own={config.brochure}
              busy={brochureBusy}
              onLink={connectBrochureLink}
              onUpload={uploadBrochure}
              onRemove={() => { save({ ...config, brochure: undefined }); setNotice("The QR code opens the PlayForm brochure once you publish."); }}
              onKioskScreen={() => setBrochureKiosk(true)}
              // The brochure's text is the kiosk's own content: editing it here changes both.
              edit={(() => {
                const overview = hubEditFor("what").blocks;
                return {
                  onName: (v: string) => overview?.onName(v),
                  onBlockText: (id: string, v: string) => overview?.onText(id, v),
                  onBlockDetail: (id: string, v: string) => overview?.onDetail(id, v),
                  onPart: hubEditFor("how").onRow,
                  onSpec: hubEditFor("specs").onRow,
                };
              })()}
            />
          </div>
        ) : (
        <div className={styles.reviewCanvas} style={{ top: reviewTop(reviewW), left: reviewLeft(stageW, reviewW) }}>
          {livePreview(topicId, reviewW, editTopic, view === "idle" || followUp ? undefined : edit, {
            attract: view === "idle",
            measure: false,
            bigEdit: true,
            screen: followUp ?? "hub",
            onBack: () => go({ name: "a-edit", id: "overview" }),
            // Folds into this after a few seconds (open again with a click), so it doesn't cover the boxes.
            footerSummary: view === "idle" || followUp ? <span className={styles.footerNote}>About this screen</span> : (
              <span className={styles.footerStatus}>
                <StatusLabel status={status} />
                {toCheck > 1 && <span className={styles.checksCount}>{toCheck}<span className="sr-only"> notes to check</span></span>}
              </span>
            ),
            // What the notes say: when it changes, the folded pill flags it (NEW) until it's opened.
            footerKey: followUp ? `${followUp}|${config.brochure ? "linked" : "unlinked"}` : status === "good" ? "good" : [status, ...notes, ...aiNotes.map((x) => x.id)].join("|"),
            footer:
              view === "idle" ? (
                <p className={styles.footerNote}>What the kiosk plays when nobody is there: Overview, Parts and Key specs, 5 s each, from the same content you edit.</p>
              ) : followUp === "brochure" ? (
                config.brochure ? (
                  <p className={styles.footerNote}>
                    The QR code opens <a className={styles.textLink} href={config.brochure.url} target="_blank" rel="noopener noreferrer">{config.brochure.name ?? config.brochure.url.replace(/^https?:\/\//, "")}</a>. Click it to change the link.{" "}
                    <button type="button" className={styles.textLink} onClick={() => save({ ...config, brochure: undefined })}>Remove</button>{" "}
                    <button type="button" className={styles.textLink} onClick={() => setBrochureKiosk(false)}>Back to the brochure</button>
                  </p>
                ) : (
                  <p className={styles.footerNote}>The kiosk screen visitors scan. The code opens the PlayForm brochure built from your demo.{" "}
                    <button type="button" className={styles.textLink} onClick={() => setBrochureKiosk(false)}>See the brochure on a laptop and a phone</button>
                  </p>
                )
              ) : followUp === "contact" ? (
                <p className={styles.footerNote}>What visitors see after pressing {ACTION_SCREENS[followUp]}. Click any title or label to change its wording. To see what visitors were interested in, open Kiosk insights (top right).</p>
              ) : followUp ? (
                <p className={styles.footerNote}>What visitors see after pressing {ACTION_SCREENS[followUp]}. Try it here: nothing is sent or saved. Its wording isn’t editable yet.</p>
              ) : (
                <>
                  <span className={styles.footerStatus}>
                    <StatusLabel status={status} />
                    {toCheck > 1 && <span className={styles.checksCount}>{toCheck}<span className="sr-only"> notes to check</span></span>}
                  </span>
                  <div className={styles.footerNotes}>
                    {(() => {
                      // Every note, then one at a time: Next shows the next one without checking this one off.
                      const items: ReactNode[] = [
                        ...notes.map((t) => <p key={t} className={styles.footerNote}>{t}</p>),
                        ...aiNotes.map((x) => (
                          <p key={x.id} className={styles.footerNote}>
                            <b>From the AI ({x.label}):</b> {x.reviewNote || "check this against your product doc."}{" "}
                            <button type="button" className={styles.textLink} onClick={() => updateSection(x.id, (y) => ({ ...y, needsReview: false }))}>Mark as checked</button>
                          </p>
                        )),
                      ];
                      if (items.length <= 1) return items;
                      const at = ((noteAt % items.length) + items.length) % items.length;
                      return (
                        <>
                          {items[at]}
                          <div className={styles.notePager}>
                            <button type="button" className={styles.notePagerBtn} onClick={() => setNoteAt(at - 1)} aria-label="Previous note">‹</button>
                            <span className={styles.notePagerCount}>{at + 1} of {items.length}</span>
                            <button type="button" className={styles.notePagerBtn} onClick={() => setNoteAt(at + 1)} aria-label="Next note">›</button>
                          </div>
                        </>
                      );
                    })()}
                    {status === "good" && <p className={styles.footerNote}>{view === "overview" ? "Ready. Click any text to change it; hover a point for its tools; + Add a point adds another." : "Ready. Click any text to change it."}</p>}
                  </div>
                </>
              ),
          })}
          {busy && (
            <div className={styles.previewBusy}>
              <span className={styles.spinner} />
              <b>Reading {docFile?.name}…</b>
              <span>The AI is writing {view === "overview" ? "the Overview" : PAGE_LABEL[s.id]}.</span>
            </div>
          )}
        </div>
        )}
        <Foot
          back={{ label: "BACK", onClick: () => go({ name: "a-upload" }) }}
          next={<button type="button" className={styles.outlineBtn} onClick={() => go({ name: "a-design" })} title="Next step: your colours, font and corners">NEXT: DESIGN SYSTEM <Arrow /></button>}
        />
      </>
    );
  }

  if (screen.name === "a-design") {
    // Design system: the business's colours, font and corners. The same layout as Edit your demo: the settings in the
    // sidebar, the kiosk beside it, drawn in the new look.
    const reviewW = reviewWidth(stageW);
    const SAVE_TEXT = { local: "Draft saved in this browser", saving: "Saving draft…", saved: "Draft saved to your account", error: "Couldn’t save to your account: kept in this browser" };
    body = (
      <>
        <aside className={styles.reviewRail} style={{ top: reviewTop(reviewW), width: reviewLeft(stageW, reviewW) - PAGE_X - 18, height: Math.round((reviewW * STAGE_H) / STAGE_W) }} aria-label="Design system">
          <BrandPanel
            theme={config.theme}
            onChange={(theme) => save({ ...config, theme })}
            onReading={setBrandReading}
            footer={
              <div className={styles.railFoot}>
                <span key={savedTick} className={styles.saveState} data-state={userId ? saveState : "local"}>{SAVE_TEXT[userId ? saveState : "local"]}</span>
                <div className={styles.railFootButtons}>
                  <button type="button" className={styles.outlineSmall} onClick={tryIt} title="Open the full kiosk on this draft in a new tab" aria-label="Preview">PREVIEW ↗</button>
                  <button type="button" className={styles.publishBtn} disabled={publishing} onClick={finish}>{publishing ? "PUBLISHING…" : "PUBLISH"}</button>
                </div>
              </div>
            }
          />
        </aside>
        <div className={styles.reviewCanvas} style={{ top: reviewTop(reviewW), left: reviewLeft(stageW, reviewW) }}>
          {livePreview("what", reviewW, () => go({ name: "a-edit", id: "overview" }), undefined, { measure: false })}
          {brandReading && (
            <div className={styles.previewBusy} role="status">
              <span className={styles.spinner} />
              <b>Reading {brandReading}…</b>
              <span>The AI is picking out your colours, font and corners. The kiosk changes to your look as soon as it’s done.</span>
            </div>
          )}
        </div>
        <Foot
          back={{ label: "BACK", onClick: () => go({ name: "a-edit", id: config.sections[0].id }) }}
          next={<button type="button" className={styles.outlineBtn} onClick={() => go({ name: "i-list" })} title="Next step: set what hover and pinch show on each part">NEXT: GESTURES <Arrow /></button>}
        />
      </>
    );
  }

  if (screen.name === "i-list") {
    const slides: Slide[] = model
      ? [
          { label: "Whole product", part: <ModelImage src={model.whole} alt="Whole product" />, context: <ModelImage src={model.whole} alt="Whole product" /> },
          ...model.parts.map((p) => ({ label: p.name, part: <ModelImage src={p.image} alt={p.name} />, context: <ModelImage src={p.context} alt={`${p.name}, in the whole product`} /> })),
        ]
      : [];
    const idx = Math.max(0, Math.min(partIndex, slides.length - 1));
    const slide = slides[idx] as Slide | undefined;
    const whole = !slide || slide.label === "Whole product";
    const text = slide ? { ...EMPTY_PART_TEXT, ...config.partText?.[slide.label] } : EMPTY_PART_TEXT;
    const set = (patch: Partial<PartText>) => slide && setPartText(slide.label, patch);
    type GRow = { icon: "right"; gesture: string; does: string; pages: string[]; key?: "hover" | "pinch" | "specs"; placeholder?: string; fixed?: string; label?: string; demo?: DemoGesture; removable?: boolean };
    const rows: GRow[] = whole
      ? [
          // The whole product has no gestures of its own (on the Overview it just turns).
        ]
      : [
          { icon: "right", gesture: "Hover", does: "Lights it up", pages: ["Parts", "Key specs"], removable: true, key: "hover", placeholder: "Short label", label: `Label shown when ${slide?.label} lights up`, demo: "hover" },
          { icon: "right", gesture: "Pinch", does: "Zooms in", pages: ["Parts"], removable: true, key: "pinch", placeholder: "One or two sentences", label: `Text shown when zoomed in on ${slide?.label}`, demo: "pinch" },
          { icon: "right", gesture: "Pinch", does: "Shows specs", pages: ["Key specs"], removable: true, key: "specs", placeholder: "Optional", label: `Specs shown when zoomed in on ${slide?.label}`, demo: "specs" },
        ];
    // Gestures removed for this part (pinch off takes the specs with it).
    const off = new Set(text.off ?? []);
    const isOff = (r: GRow) => !!r.key && !whole && (off.has(r.key) || (r.key === "specs" && off.has("pinch")));
    const setOff = (k: "hover" | "pinch" | "specs", on: boolean) => { const n = new Set(off); if (on) n.add(k); else n.delete(k); set({ off: [...n] }); if (on) setGestureDemo(null); };
    // The row being played, if it belongs to the part shown.
    // Sliding to another part plays the same gesture on it (or shows the plain slide where that gesture isn't used).
    const playIndex = gestureDemo ? rows.findIndex((r) => r.demo === gestureDemo.demo) : -1;
    const playing = gestureDemo && slide && playIndex >= 0 ? { ...gestureDemo, row: playIndex, part: slide.label } : null;
    const playRow = playing ? rows[playing.row] : undefined;
    const modelPart = slide && model ? model.parts.find((p) => p.name === slide.label) : undefined;
    const play = (i: number) => { const r = rows[i]; if (r?.demo && !isOff(r)) setGestureDemo((g) => ({ demo: r.demo!, n: (g?.n ?? 0) + 1 })); };
    body = (
      <>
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
          {/* Whose gestures these are: the piece shown on the left. */}
          <div className={styles.gestureFor}>
            <Arrow dir="left" size={13} />
            <span className="sr-only">Gestures for </span>
            <b className={styles.gestureForName}>{slide?.label ?? "—"}</b>
          </div>
          {/* Screen readers get each column's name in its cells instead (below), so the header row is hidden from them. */}
          <div className={styles.gestureHead} aria-hidden="true"><span /><span>GESTURE</span><span>DOES</span><span>PAGE</span><span>WHAT IT SAYS</span><span /></div>
          <div className={styles.gestureRows}>
            {!slide && <p className={styles.emptyNote}>Upload a 3D model to write what each gesture shows on its parts.</p>}
            {slide && rows.length === 0 && <p className={styles.emptyNote}>The whole product has no gestures of its own: on the Overview it just turns. Pick a part to set what hover and pinch show.</p>}
            {slide && rows.map((r, i) => (
              <div
                key={`${slide.label}-${i}`}
                className={styles.gestureRow}
                data-match={playing ? (playing.row === i ? "" : undefined) : i === 0 ? "" : undefined}
                data-playable={r.demo && !isOff(r) ? "" : undefined}
                data-off={isOff(r) ? "" : undefined}
                title={r.demo && !isOff(r) ? `Show ${r.gesture.toLowerCase()} on the whole product` : undefined}
                onClick={() => play(i)}
              >
                {r.demo && !isOff(r) ? (
                  // Keyboard and screen readers: the icon is the row's play button (a click anywhere on the row plays
                  // it, as before: this passes its press on to the row).
                  <span
                    className={styles.gestureIcon}
                    role="button"
                    tabIndex={0}
                    aria-label={`Play ${r.gesture.toLowerCase()} on the whole product`}
                    aria-current={playing?.row === i ? "true" : undefined}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }}
                  >
                    <Arrow size={14} />
                  </span>
                ) : (
                  <span className={styles.gestureIcon} aria-hidden="true"><Arrow size={14} /></span>
                )}
                <span className={styles.gestureCell}>{r.gesture}</span>
                <span className={`${styles.gestureCell} ${styles.gestureDoes}`}><span className="sr-only">Does: </span>{r.does}</span>
                <span className={styles.gesturePages}><span className="sr-only">Pages: </span>{r.pages.length ? r.pages.map((pg) => <span key={pg} className={styles.pageTag}>{pg}</span>) : <span className={styles.pageNone}>—</span>}</span>
                {isOff(r) ? (
                  r.key === "specs" && off.has("pinch") && !off.has("specs") ? (
                    <span className={`${styles.gestureCell} ${styles.gestureFixed}`}>Off with pinch</span>
                  ) : (
                    // Two rectangles side by side: what happened, and the way to undo it.
                    <span className={styles.removedPair}>
                      <span className={`${styles.gestureCell} ${styles.gestureRemoved}`}>Removed</span>
                      <button type="button" className={styles.addBack} onClick={(e) => { e.stopPropagation(); setOff(r.key!, false); }} aria-label={`Add ${r.gesture.toLowerCase()} (${r.does.toLowerCase()}) back for ${slide.label}`}>+ ADD BACK</button>
                    </span>
                  )
                ) : r.key ? (
                  <Cell label={r.label ?? r.gesture} placeholder={r.placeholder} value={text[r.key]} onChange={(v) => set({ [r.key!]: v })} />
                ) : (
                  <span className={`${styles.gestureCell} ${styles.gestureFixed}`}>{r.fixed}</span>
                )}
                {r.removable && r.key ? (
                  r.key === "specs" && off.has("pinch") ? <span /> :
                  isOff(r) ? <span /> : (
                    <button type="button" className={styles.gestureRemove} onClick={(e) => { e.stopPropagation(); setOff(r.key!, true); }} aria-label={`Remove ${r.gesture.toLowerCase()} (${r.does.toLowerCase()}) for ${slide.label}`} title={`Remove for ${slide.label}`}>×</button>
                  )
                ) : <span />}
              </div>
            ))}
          </div>
          <p className={styles.gestureBanner}>
            <Arrow size={14} />
            <span>Pick a gesture to see it as visitors will. On the Overview the product just turns; on Explore the parts, hover lights parts up and pinch zooms in.</span>
          </p>
        </div>
        <Foot back={{ label: "BACK", onClick: backFromGestures }} next={<>
          <button type="button" className={styles.outlineBtnDim} onClick={tryIt} title="Open the full kiosk on this draft in a new tab (not published)" aria-label="Preview">PREVIEW ↗</button>
          <button type="button" className={styles.outlineBtn} onClick={finish} disabled={publishing}>{publishing ? "PUBLISHING…" : "PUBLISH TO KIOSK"} <Arrow /></button>
        </>} />
      </>
    );
  }

  if (screen.name === "insights") {
    // Kiosk insights: a page of its own (not a step of setting up the demo), with a way back to where they were.
    body = (
      <>
        <div className={styles.insightsPage} style={{ left: PAGE_X, top: 76 }}>
          <Insights
            width={stageW - PAGE_X * 2}
            height={STAGE_H - 76 - 84}
            userId={userId}
            partNames={(config.sections.find((x) => x.id === "how")?.rows ?? []).map((r) => r.a.trim()).filter(Boolean)}
          />
        </div>
        <Foot back={{ label: "BACK TO YOUR DEMO", onClick: () => go(screen.from) }} />
      </>
    );
  }

  if (screen.name === "account" && user) {
    body = <BoothsAndLeads user={user} onBack={() => go({ name: "a-upload" })} onNotice={setNotice} />;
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
        {/* Top left: the setup steps (no page title; Accounts, with no steps, keeps a plain title). */}
        {(gate || screen.name === "account") && <div className={styles.eyebrow}>SET UP YOUR DEMO</div>}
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
        {/* Top bar, left of Account: Restart, then Kiosk insights next to Account. */}
        <div className={styles.topActions}>
        <button type="button" className={styles.restartBtn} onClick={() => setConfirmRestart(true)}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          RESTART
        </button>
        <button
          type="button"
          className={styles.insightsBtn}
          aria-current={screen.name === "insights" ? "page" : undefined}
          title="What visitors did at your kiosk: pages, parts and leads"
          onClick={() => (screen.name === "insights" ? go(screen.from) : go({ name: "insights", from: screen }))}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></svg>
          KIOSK INSIGHTS
        </button>
        </div>
        </>)}
        {!gate && screen.name !== "account" && screen.name !== "insights" && <div className={styles.progressAt}>{stepper}</div>}
        {screen.name === "insights" && <div className={styles.eyebrow}>KIOSK INSIGHTS</div>}
        {body}
        <div ref={setCellLayer} className={styles.cellLayer} />
        {notice && <div className={styles.toast}>{notice}</div>}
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
const ModelImage = ({ src, alt = "" }: { src: string; alt?: string }) => <img className={styles.slideImg} src={src} alt={alt} draggable={false} />;

function PartViewer({ slides, index, onIndex, inContext, onToggleContext, overlay }: {
  slides: Slide[];
  index: number;
  onIndex: (i: number) => void;
  inContext: boolean;
  onToggleContext: () => void;
  overlay?: ReactNode; // a gesture playing on the whole product, over the slides
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null); // the whole card takes the wheel, so hovering is enough to scroll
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
    // Any scroll with the pointer over the card moves the parts: caught on the window, first (capture), so it doesn't
    // matter which element inside the card (the 3D model, a playing gesture) the browser sends it to, or which element
    // a trackpad gesture latched onto when it began. No click or pointer move needed first.
    const overCard = (e: WheelEvent) => {
      const r = card.current?.getBoundingClientRect();
      return !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    };
    const onWheel = (e: WheelEvent) => { if (!e.ctrlKey && overCard(e)) wheel(e); };
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    el.addEventListener("touchstart", touchStart, { passive: true });
    el.addEventListener("touchmove", touchMove, { passive: false });
    el.addEventListener("touchend", touchEnd);
    el.addEventListener("touchcancel", touchEnd);
    return () => {
      window.removeEventListener("wheel", onWheel, { capture: true });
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

  return (
    <div
      ref={card}
      className={`${styles.card} ${styles.viewer}`}
      onMouseEnter={() => {
        // A keyboard or screen reader user working elsewhere (focus shown on a button or cell) keeps their place.
        const a = document.activeElement;
        if (a && a !== document.body && a.matches(":focus-visible:not(input, textarea, select)")) return;
        scroller.current?.focus({ preventScroll: true });
      }}
    >
      <div
        ref={scroller}
        className={styles.viewerScroll}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-roledescription="carousel"
        aria-label="Parts"
        aria-describedby="viewer-help"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); go(index + 1); }
          if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); go(index - 1); }
        }}
      >
        {slides.map((p, i) => (
          <div key={p.label} className={styles.slide} aria-hidden={i !== index} role="group" aria-roledescription="slide" aria-label={`${p.label}, ${i + 1} of ${slides.length}`}>
            {inContext ? p.context : p.part}
          </div>
        ))}
      </div>

      <span id="viewer-help" className="sr-only">Up and down arrows move between parts.</span>
      <div className={styles.viewerTop}>
        <span className={styles.stepCount}>{index + 1} / {slides.length}</span>
        <button type="button" className={styles.smallPill} aria-pressed={inContext} onClick={onToggleContext}>
          {inContext ? "VIEW PART" : "VIEW IN CONTEXT"}
        </button>
      </div>
      <div className={styles.viewerBottom}>
        <span className={styles.viewerName}>{slide.label}</span>
      </div>
      <div className={styles.stepRail}>
        {slides.map((p, i) => (
          <button key={p.label} type="button" aria-label={`Show ${p.label}`} aria-current={i === index ? "true" : undefined} data-on={i === index ? "" : undefined} onClick={() => go(i)} />
        ))}
      </div>
      {index < slides.length - 1 && <span className={styles.scrollCue} aria-hidden="true"><Arrow dir="down" size={14} /></span>}
      {overlay}
    </div>
  );
}
