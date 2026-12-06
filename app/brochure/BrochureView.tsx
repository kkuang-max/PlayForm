"use client";

// The digital brochure itself, as visitors see it (app/brochure/page.tsx loads it on a phone or a laptop; the business
// editor's Digital brochure page shows it in a phone and a laptop frame). First the product, large and live in 3D,
// turning slowly: the visitor turns it any way round (top and bottom too), spreads two fingers (or scrolls the wheel)
// to pull it apart into its pieces, and taps a part to see it on its own and learn what it does. Then everything the
// kiosk tells them, to read and keep: the Overview, the parts and the key specs.

import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import LiveModel from "@/app/kiosk/LiveModel";
import { matchPart, type PublishedDemo } from "@/lib/published";
import { overviewBlocks } from "@/lib/overview";
import { demoSpec } from "@/lib/demoFill";
import styles from "./brochure.module.css";

const ACCENT = "#C8D8FF"; // Playform accent (bg/accent)
const two = (n: number) => String(n + 1).padStart(2, "0");

/** The business editor: the brochure's text, editable in place (the same content as the kiosk's pages). */
export type BrochureEdit = {
  onName: (v: string) => void;
  onBlockText: (id: string, v: string) => void;
  onBlockDetail: (id: string, v: string) => void;
  onPart: (row: number, patch: { a?: string; b?: string }) => void;
  onSpec: (row: number, patch: { a?: string; b?: string }) => void;
};

/** A line of brochure text as an editable box that looks like the text it replaces and grows with it. */
function Edit({ value, onChange, className, placeholder, label }: { value: string; onChange: (v: string) => void; className?: string; placeholder: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={`${styles.edit} ${className ?? ""}`}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
    />
  );
}

/** The brochure as visitors see it, from a demo and its model file. `layout`: "phone" (one column, the model first) or
 *  "wide" (a laptop: the model large on the left, held in place, the reading scrolling on the right). `embedded`: drawn
 *  inside the business editor's preview frames, filling its box rather than the window. */
export default function BrochureView({ demo, file, layout, embedded = false, edit }: { demo: PublishedDemo; file: { name: string; data: ArrayBuffer } | null; layout: "phone" | "wide"; embedded?: boolean; edit?: BrochureEdit }) {
  const [modelFailed, setModelFailed] = useState(false);
  const [apart, setApart] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const page = useRef<HTMLElement>(null);

  // Each Parts row with the model part it's about (for its picture, and to pick it on the model).
  const parts = useMemo(() => {
    const names = demo.model?.partNames ?? Object.keys(demo.model?.parts ?? {});
    const how = demo.sections.find((s) => s.id === "how");
    // (Editing: every row, so empty ones can be filled in; row = its place on the Parts page.)
    return (how?.rows ?? []).map((r, row) => ({ row, name: r.a.trim(), detail: r.b.trim(), part: names.length ? matchPart(r.a, names) : null })).filter((p) => edit || p.name);
  }, [demo, edit]);

  const blocks = overviewBlocks(demo);
  const headBlock = blocks.find((b) => b.type === "headline");
  const descBlock = blocks.find((b) => b.type === "description");
  const headline = headBlock?.text;
  const description = descBlock?.text;
  const points = blocks.filter((b) => b.type !== "headline" && b.type !== "description" && b.text.trim());
  const specs = (demo.sections.find((s) => s.id === "specs")?.rows ?? []).map((r, row) => ({ ...r, row })).filter((r) => edit || r.a.trim());

  // What the picked part is: the business's own words for it (kiosk hover / pinch), else its Parts row.
  const pickedText = picked ? demo.gestureText?.parts?.[picked] : undefined;
  const pickedRow = picked ? parts.find((p) => p.part === picked) : undefined;
  const pickedTitle = pickedRow?.name ?? picked?.replace(/[\s_\-#]*\d+$/, "");
  const pickedAbout = pickedText?.pinch?.trim() || pickedText?.hover?.trim() || pickedRow?.detail || "";
  const pickedSpec = pickedText?.specs?.trim() ? demoSpec(picked ?? "", pickedText.specs) : "";

  const pick = (part: string | null) => {
    setTouched(true);
    setPicked((was) => (part && part !== was ? part : null));
  };
  const showPart = (part: string) => {
    setPicked(part);
    setTouched(true);
    // Phone: back up to the model (the page scrolls inside its own box, so nothing around it moves). Wide: the model
    // stays in view beside the reading already.
    if (layout === "phone") page.current?.scrollTo({ top: 0, behavior: "smooth" });
  };
  const live = file && !modelFailed;
  // The business's own colours from its design system, as on its kiosk; else Playform's.
  const theme = demo.theme;
  const accent = theme?.accent || ACCENT;
  const themed = theme
    ? ({ "--accent": theme.accent, "--bg": theme.background, "--panel": theme.surface, "--text": theme.text, "--soft": theme.muted, "--muted": theme.muted } as CSSProperties)
    : undefined;

  return (
    <main ref={page} className={styles.page} style={themed} data-layout={layout} data-embedded={embedded ? "" : undefined}>
      <div className={styles.frame}>
      {/* The product first: large, live and in the visitor's hands. */}
      <section className={styles.hero}>
        <header className={styles.heroHead}>
          <span className={styles.kicker}>DIGITAL BROCHURE</span>
          {edit ? <h1><Edit value={demo.productName} placeholder="Product name" label="Product name" onChange={edit.onName} /></h1> : <h1>{demo.productName}</h1>}
        </header>
        <div className={styles.viewer} data-apart={apart ? "" : undefined}>
          {live ? (
            <LiveModel
              name={file.name}
              data={file.data}
              part={picked}
              mode="Slow turn"
              accent={accent}
              onFail={() => setModelFailed(true)}
              touch
              onPick={pick}
              onApart={setApart}
              size={600}
              className={styles.model}
            />
          ) : demo.model?.whole ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.still} src={demo.model.whole} alt={`${demo.productName}, the 3D model`} />
          ) : null}
          {live && <span className={styles.hint} data-quiet={touched ? "" : undefined}>{apart ? "Pinch to put it back" : layout === "wide" ? "Drag to turn · Scroll to pull apart" : "Drag to turn · Spread to pull apart"}</span>}
        </div>
        {live && picked && (
          <div className={styles.controls}>
            <button type="button" className={styles.secondary} onClick={() => setPicked(null)}>Show the whole thing</button>
          </div>
        )}
        {live && (
          <div className={styles.partCard} aria-live="polite">
            {picked ? (
              <>
                <span className={styles.tag}>SELECTED PART</span>
                <h2>{pickedTitle}</h2>
                {pickedAbout && <p>{pickedAbout}</p>}
                {pickedSpec && <p className={styles.partSpec}>{pickedSpec}</p>}
              </>
            ) : (
              <p className={styles.partEmpty}>Tap any part of the model to see it on its own and what it does.</p>
            )}
          </div>
        )}
      </section>

      {/* Then everything the kiosk tells them, to read and keep. */}
      <article className={styles.doc}>
        {edit ? (
          <section className={styles.intro}>
            {headBlock && <h2 className={styles.bigTitle}><Edit value={headBlock.text} placeholder="Headline" label="Headline" onChange={(v) => edit.onBlockText(headBlock.id, v)} /></h2>}
            {descBlock && <Edit className={styles.lead} value={descBlock.text} placeholder="A sentence about the product" label="Description" onChange={(v) => edit.onBlockText(descBlock.id, v)} />}
          </section>
        ) : (headline || description) && (
          <section className={styles.intro}>
            {headline && <h2 className={styles.bigTitle}>{headline}</h2>}
            {description && <p className={styles.lead}>{description}</p>}
          </section>
        )}

        {points.length > 0 && (
          <section>
            <h3 className={styles.sectionHead}>Overview</h3>
            <ol className={styles.points}>
              {points.map((b, i) => (
                <li key={b.id}>
                  <span className={styles.num}>{two(i)}</span>
                  {edit ? (
                    <div>
                      <b><Edit value={b.text} placeholder="Selling point" label={`Point ${i + 1}`} onChange={(v) => edit.onBlockText(b.id, v)} /></b>
                      <span><Edit value={b.detail ?? ""} placeholder="Detail (optional)" label={`Point ${i + 1} detail`} onChange={(v) => edit.onBlockDetail(b.id, v)} /></span>
                    </div>
                  ) : <div><b>{b.text}</b>{b.detail && <span>{b.detail}</span>}</div>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {parts.length > 0 && (
          <section>
            <h3 className={styles.sectionHead}>Explore the parts</h3>
            <div className={styles.partGrid}>
              {parts.map((p, i) => {
                const pic = p.part ? demo.model?.parts?.[p.part] : undefined;
                const card = (
                  <>
                    {pic && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pic} alt="" />
                    )}
                    {/* Every card's number in the top-left corner: over the picture's corner when there is one (set here, not in
                        the stylesheet, which the kiosk shares), on its own line above the name when there isn't. */}
                    <span className={styles.badge} style={pic ? { left: 16, right: "auto" } : undefined}>{two(i)}</span>
                    {edit ? (
                      <>
                        <b><Edit value={p.name} placeholder="Part" label={`Part ${i + 1}`} onChange={(v) => edit.onPart(p.row, { a: v })} /></b>
                        <span><Edit value={p.detail} placeholder="What it does" label={`Part ${i + 1} detail`} onChange={(v) => edit.onPart(p.row, { b: v })} /></span>
                      </>
                    ) : (
                      <>
                        <b>{p.name}</b>
                        {p.detail && <span>{p.detail}</span>}
                      </>
                    )}
                  </>
                );
                return live && p.part && !edit ? (
                  <button type="button" key={i} className={styles.partTile} data-picked={picked === p.part ? "" : undefined} onClick={() => showPart(p.part!)}>
                    {card}
                    <em>See it on the model ↑</em>
                  </button>
                ) : (
                  <div key={i} className={styles.partTile}>{card}</div>
                );
              })}
            </div>
          </section>
        )}

        {specs.length > 0 && (
          <section>
            <h3 className={styles.sectionHead}>Key specs</h3>
            <dl className={styles.specs}>
              {specs.map((r, i) => (
                <div key={i}>
                  {edit ? (
                    <>
                      <dt><Edit value={r.a} placeholder="Spec" label={`Spec ${i + 1}`} onChange={(v) => edit.onSpec(r.row, { a: v })} /></dt>
                      <dd><Edit value={r.b} placeholder={r.b ? "" : demoSpec(r.a, "TBD")} label={`Spec ${i + 1} value`} onChange={(v) => edit.onSpec(r.row, { b: v })} /></dd>
                    </>
                  ) : (
                    <>
                      <dt>{r.a}</dt>
                      {r.b && <dd>{demoSpec(r.a, r.b)}</dd>}
                    </>
                  )}
                </div>
              ))}
            </dl>
          </section>
        )}

        <footer className={styles.footer}>
          <b>Want to know more?</b>
          <span>Come back to the booth any time to talk to the team or explore it on the big screen.</span>
        </footer>
      </article>
      </div>
    </main>
  );
}
