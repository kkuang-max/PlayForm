"use client";

// Design system: the business uploads its own design system and the kiosk takes on its colours, font and corners, in
// the preview beside this panel, in Try it and on the published kiosk. Clean JSON tokens and CSS variables are read
// right here; anything else (a PDF brand guide, a screenshot, other token formats), or a file that doesn't name its
// colours clearly, is read by the AI (/api/read-design-system). What was read can be changed by hand; Reset goes back
// to Playform's look.

import { useState } from "react";
import { DEFAULT_THEME, parseDesignSystem, safeTheme, THEME_FIELDS, toHex, type Corners, type KioskTheme } from "@/lib/theme";
import styles from "./business.module.css";

const ACCEPT = ".json,.css,.scss,.less,.tokens,.txt,.md,.svg,.html,.pdf,.png,.jpg,.jpeg,.webp,application/json,text/css,application/pdf,image/*";
const TEXT_FILE = /\.(json|css|scss|less|tokens|txt|md|svg|html?)$/i;
const FONTS = ["Inter", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "Source Sans 3", "IBM Plex Sans", "Work Sans", "DM Sans", "Manrope", "Nunito Sans", "Space Grotesk", "Plus Jakarta Sans", "Raleway", "Rubik", "Outfit", "Barlow"];
const CORNERS: { id: Corners; label: string }[] = [
  { id: "round", label: "Round" },
  { id: "soft", label: "Soft" },
  { id: "square", label: "Square" },
];

export default function BrandPanel(props: { theme: KioskTheme | undefined; onChange: (theme: KioskTheme | undefined) => void; onBack?: () => void; footer?: React.ReactNode; onReading?: (file: string) => void }) {
  const theme = { ...DEFAULT_THEME, ...props.theme };
  const [read, setRead] = useState<{ file: string; text: string; detail: string } | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState("");
  const fixes = props.theme ? safeTheme(props.theme).fixes : [];
  const set = (patch: Partial<KioskTheme>) => props.onChange({ ...theme, ...patch });

  const onFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f || reading) return;
    setError("");
    setRead(null);
    if (f.size > 4_000_000) { setError("That file is over 4 MB. Upload the tokens file, a smaller PDF or one image."); return; }
    // Clean tokens / variables: read here, instantly (accent, background and text all named clearly).
    if (TEXT_FILE.test(f.name)) {
      const parsed = parseDesignSystem(f.name, await f.text());
      const t = parsed.theme;
      if (t.accent && t.background && t.text) {
        setRead({ file: f.name, text: `${parsed.found.length} settings found`, detail: parsed.found.join("\n") });
        props.onChange({ ...DEFAULT_THEME, ...t, source: f.name });
        return;
      }
    }
    // Anything else: the AI reads it.
    setReading(f.name);
    props.onReading?.(f.name);
    try {
      const form = new FormData();
      form.append("file", f);
      const res = await fetch("/api/read-design-system", { method: "POST", body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Couldn't read that file. Try again, or pick the colours below.");
        return;
      }
      setRead({ file: f.name, text: "read by AI", detail: json.notes ?? "" });
      props.onChange({ ...DEFAULT_THEME, ...json.theme, source: f.name });
    } catch {
      setError("Couldn't reach the AI. Check the connection and try again, or pick the colours below.");
    } finally {
      setReading("");
      props.onReading?.("");
    }
  };

  return (
    <aside className={styles.brandPanel} aria-label="Design system">
      <div className={styles.brandScroll}>
      <div className={styles.reviewTools}>
        <button type="button" className={styles.outlineSmall} disabled={!props.theme} title="Back to Playform’s own colours, font and corners" onClick={() => { setRead(null); setError(""); props.onChange(undefined); }}>
          RESET TO DEFAULT
        </button>
      </div>

      <h2 className={styles.railLabel}>DESIGN SYSTEM</h2>
      <label className={styles.brandUpload} data-busy={reading ? "" : undefined}>
        {reading && <span className={styles.brandSpinner} aria-hidden="true" />}
        <span>{reading ? `Reading ${reading}…` : props.theme?.source ? "Replace file" : "Upload"}</span>
        <small>{reading ? "The AI is picking out your colours, font and corners." : props.theme?.source ?? "Tokens, CSS, a PDF brand guide or a screenshot"}</small>
        {reading && <span className={styles.brandProgress} aria-hidden="true" />}
        <input type="file" accept={ACCEPT} disabled={!!reading} className={styles.hiddenInput} aria-label="Upload your design system" onChange={(e) => { onFile(e.target.files); e.target.value = ""; }} />
      </label>
      {error && <p className={styles.brandError} role="alert">{error}</p>}
      {read && (
        <p className={styles.brandRead} role="status" title={read.detail}>
          Read {read.text === "read by AI" ? "by AI" : `${read.text}`}. Change anything below.
        </p>
      )}

      <span className={styles.railDivider} />
      <h2 className={styles.railLabel}>COLOURS</h2>
      <div className={styles.brandRows} data-busy={reading ? "" : undefined}>
        {THEME_FIELDS.map((f) => (
          <label key={f.key} className={styles.brandRow} title={f.hint}>
            <input type="color" value={theme[f.key]} onChange={(e) => set({ [f.key]: e.target.value })} aria-label={`${f.label} colour (${f.hint.toLowerCase()})`} />
            <span className={styles.brandRowText}>{f.label}</span>
            <input
              className={styles.brandHex}
              defaultValue={theme[f.key]}
              key={theme[f.key]}
              aria-label={`${f.label} colour, as a hex code`}
              onBlur={(e) => { const h = toHex(e.target.value); if (h) set({ [f.key]: h }); else e.target.value = theme[f.key]; }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            />
          </label>
        ))}
      </div>

      <span className={styles.railDivider} />
      <label className={styles.brandField}>
        <span className={styles.railLabel}>FONT</span>
        <input list="brand-fonts" defaultValue={theme.font ?? ""} key={theme.font ?? ""} placeholder="Playform’s own (Inter)" onBlur={(e) => set({ font: e.target.value.trim() || undefined })} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        <datalist id="brand-fonts">{FONTS.map((f) => <option key={f} value={f} />)}</datalist>
      </label>

      <div className={styles.brandField} role="group" aria-label="Corners">
        <span className={styles.railLabel}>CORNERS</span>
        <div className={styles.brandCorners}>
          {CORNERS.map((c) => (
            <button key={c.id} type="button" aria-pressed={(theme.corners ?? "round") === c.id} onClick={() => set({ corners: c.id })} data-corner={c.id}>{c.label}</button>
          ))}
        </div>
      </div>

      <div className={styles.brandField} role="group" aria-label="Background grid">
        <span className={styles.railLabel}>BACKGROUND GRID</span>
        <div className={styles.brandCorners}>
          <button type="button" aria-pressed={theme.grid !== false} onClick={() => set({ grid: true })}>On</button>
          <button type="button" aria-pressed={theme.grid === false} onClick={() => set({ grid: false })}>Off</button>
        </div>
      </div>

      {fixes.length > 0 && <p className={styles.brandRead}>So everything stays readable: {fixes.join(" ")}</p>}

      </div>
      {/* Preview and Publish stay in view: only the settings above them scroll. */}
      {props.footer}
    </aside>
  );
}
