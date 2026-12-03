"use client";

// The digital brochure itself, as visitors see it (app/brochure/page.tsx loads it on a phone or a laptop; the business
// editor's Digital brochure page shows it in a phone and a laptop frame). First the product, large and live in 3D,
// turning slowly: the visitor turns it any way round (top and bottom too), spreads two fingers (or scrolls the wheel)
// to pull it apart into its pieces, and taps a part to see it on its own and learn what it does. Then everything the
// kiosk tells them, to read and keep: the Overview, the parts and the key specs.

import { useMemo, useRef, useState, type CSSProperties } from "react";
import LiveModel from "@/app/kiosk/LiveModel";
import { matchPart, type PublishedDemo } from "@/lib/published";
import { overviewBlocks } from "@/lib/overview";
import { demoSpec } from "@/lib/demoFill";
import styles from "./brochure.module.css";

const ACCENT = "#C8D8FF"; // Playform accent (bg/accent)
const two = (n: number) => String(n + 1).padStart(2, "0");

/** The brochure as visitors see it, from a demo and its model file. `layout`: "phone" (one column, the model first) or
 *  "wide" (a laptop: the model large on the left, held in place, the reading scrolling on the right). `embedded`: drawn
 *  inside the business editor's preview frames, filling its box rather than the window. */
export default function BrochureView({ demo, file, layout, embedded = false }: { demo: PublishedDemo; file: { name: string; data: ArrayBuffer } | null; layout: "phone" | "wide"; embedded?: boolean }) {
  const [modelFailed, setModelFailed] = useState(false);
  const [apart, setApart] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const page = useRef<HTMLElement>(null);

  // Each Parts row with the model part it's about (for its picture, and to pick it on the model).
  const parts = useMemo(() => {
    const names = demo.model?.partNames ?? Object.keys(demo.model?.parts ?? {});
    const how = demo.sections.find((s) => s.id === "how");
    return (how?.rows ?? []).filter((r) => r.a.trim()).map((r) => ({ name: r.a.trim(), detail: r.b.trim(), part: names.length ? matchPart(r.a, names) : null }));
  }, [demo]);

  const blocks = overviewBlocks(demo);
  const headline = blocks.find((b) => b.type === "headline")?.text;
  const description = blocks.find((b) => b.type === "description")?.text;
  const points = blocks.filter((b) => b.type !== "headline" && b.type !== "description" && b.text.trim());
  const specs = (demo.sections.find((s) => s.id === "specs")?.rows ?? []).filter((r) => r.a.trim());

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
          <h1>{demo.productName}</h1>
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
        {(headline || description) && (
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
                  <div><b>{b.text}</b>{b.detail && <span>{b.detail}</span>}</div>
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
                    <span className={styles.badge}>{two(i)}</span>
                    <b>{p.name}</b>
                    {p.detail && <span>{p.detail}</span>}
                  </>
                );
                return live && p.part ? (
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
                  <dt>{r.a}</dt>
                  {r.b && <dd>{demoSpec(r.a, r.b)}</dd>}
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
