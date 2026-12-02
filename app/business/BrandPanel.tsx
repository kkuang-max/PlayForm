"use client";

// Design system: the business uploads its own design system (JSON design tokens or a CSS file of variables) and the
// kiosk takes on its colours, font and corners, in the preview beside this panel, in Try it and on the published kiosk.
// What was read can be changed here by hand; Reset goes back to Playform's look.

import { useState } from "react";
import { DEFAULT_THEME, parseDesignSystem, safeTheme, THEME_FIELDS, toHex, type Corners, type KioskTheme } from "@/lib/theme";
import styles from "./business.module.css";

const ACCEPT = ".json,.css,.tokens,.txt,application/json,text/css";
const FONTS = ["Inter", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "Source Sans 3", "IBM Plex Sans", "Work Sans", "DM Sans", "Manrope", "Nunito Sans", "Space Grotesk", "Plus Jakarta Sans", "Raleway", "Rubik", "Outfit", "Barlow"];
const CORNERS: { id: Corners; label: string }[] = [
  { id: "round", label: "Round" },
  { id: "soft", label: "Soft" },
  { id: "square", label: "Square" },
];

export default function BrandPanel(props: { theme: KioskTheme | undefined; onChange: (theme: KioskTheme | undefined) => void; onBack: () => void; footer?: React.ReactNode }) {
  const theme = { ...DEFAULT_THEME, ...props.theme };
  const [read, setRead] = useState<{ file: string; found: string[]; colours: number } | null>(null);
  const [error, setError] = useState("");
  const fixes = props.theme ? safeTheme(props.theme).fixes : [];
  const set = (patch: Partial<KioskTheme>) => props.onChange({ ...theme, ...patch });

  const onFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setError("");
    if (f.size > 2_000_000) { setError("That file is over 2 MB. Upload the tokens or variables file itself."); return; }
    const text = await f.text();
    const parsed = parseDesignSystem(f.name, text);
    if (!parsed.found.length) {
      setRead(null);
      setError(parsed.colours ? `Found ${parsed.colours} colours in ${f.name}, but none named like primary, background, surface or text. Pick them below.` : `Couldn't find any colours in ${f.name}. Upload JSON design tokens or a CSS file with variables (--primary: #…).`);
      return;
    }
    setRead({ file: f.name, found: parsed.found, colours: parsed.colours });
    props.onChange({ ...DEFAULT_THEME, ...parsed.theme, source: f.name });
  };

  return (
    <aside className={styles.brandPanel} aria-label="Design system">
      <div className={styles.brandScroll}>
      <button type="button" className={styles.brandBack} onClick={props.onBack}>← Back to pages</button>
      <h2 className={styles.brandTitle}>Design system</h2>

      <label className={styles.brandUpload}>
        <span>{props.theme?.source ? `Replace ${props.theme.source}` : "Upload design system"}</span>
        <small>JSON design tokens or CSS variables</small>
        <input type="file" accept={ACCEPT} className={styles.hiddenInput} onChange={(e) => { onFile(e.target.files); e.target.value = ""; }} />
      </label>
      {error && <p className={styles.brandError} role="alert">{error}</p>}
      {read && (
        <p className={styles.brandRead} role="status" title={read.found.join("\n")}>
          Read {read.file}: {read.found.length} setting{read.found.length === 1 ? "" : "s"} found. Change any of them below.
        </p>
      )}

      <div className={styles.brandRows}>
        {THEME_FIELDS.map((f) => (
          <label key={f.key} className={styles.brandRow} title={f.hint}>
            <input type="color" value={theme[f.key]} onChange={(e) => set({ [f.key]: e.target.value })} aria-label={`${f.label} colour`} />
            <span className={styles.brandRowText}>
              <b>{f.label}</b>
              <span>{f.hint}</span>
            </span>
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

      <label className={styles.brandField}>
        <b>Font</b>
        <input list="brand-fonts" defaultValue={theme.font ?? ""} key={theme.font ?? ""} placeholder="Playform’s own (Inter)" onBlur={(e) => set({ font: e.target.value.trim() || undefined })} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        <datalist id="brand-fonts">{FONTS.map((f) => <option key={f} value={f} />)}</datalist>
      </label>

      <div className={styles.brandField} role="group" aria-label="Corners">
        <b>Corners</b>
        <div className={styles.brandCorners}>
          {CORNERS.map((c) => (
            <button key={c.id} type="button" aria-pressed={(theme.corners ?? "round") === c.id} onClick={() => set({ corners: c.id })} data-corner={c.id}>{c.label}</button>
          ))}
        </div>
      </div>

      {fixes.length > 0 && <p className={styles.brandRead}>So everything stays readable: {fixes.join(" ")}</p>}

      <button type="button" className={styles.textLink} disabled={!props.theme} onClick={() => { setRead(null); setError(""); props.onChange(undefined); }}>
        Reset to Playform’s look
      </button>
      </div>
      {/* Preview and Publish stay in view: only the settings above them scroll. */}
      {props.footer && <div className={styles.brandFoot}>{props.footer}</div>}
    </aside>
  );
}
