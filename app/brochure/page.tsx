"use client";

// The digital brochure on a visitor's phone: the kiosk's "Open it on your phone" QR code lands here. First the product
// itself, large and live in 3D, turning slowly: the visitor turns it any way round with a finger (top and bottom too),
// spreads two fingers to pull it apart into its pieces (pinching puts it back), and taps a part to see it on its own
// and learn what it does. Below it, everything the kiosk tells them, as a page to read and keep:
// the Overview, the parts and the key specs. A booth's kiosk adds ?booth=… so the phone shows that business's published
// demo, like the kiosk. When the business connected its own brochure (portal: Digital brochure), the phone goes
// straight there instead.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import LiveModel from "@/app/kiosk/LiveModel";
import { loadPublishedDemo, loadPublishedModelFile, matchPart, type PublishedDemo } from "@/lib/published";
import { overviewBlocks } from "@/lib/overview";
import { demoSpec } from "@/lib/demoFill";
import styles from "./brochure.module.css";

const ACCENT = "#C8D8FF"; // Playform accent (bg/accent)
const two = (n: number) => String(n + 1).padStart(2, "0");

export default function BrochurePage() {
  const [demo, setDemo] = useState<PublishedDemo | null | undefined>(undefined);
  const [file, setFile] = useState<{ name: string; data: ArrayBuffer } | null>(null);
  const [modelFailed, setModelFailed] = useState(false);
  const [apart, setApart] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const top = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    loadPublishedDemo().catch(() => null).then((d) => {
      if (!live) return;
      // The business connected its own brochure: open that instead.
      if (d?.brochure?.url && /^https?:\/\//i.test(d.brochure.url)) { window.location.replace(d.brochure.url); return; }
      setDemo(d);
      if (d?.model?.file) loadPublishedModelFile(d).catch(() => null).then((f) => { if (live) setFile(f); });
    });
    return () => { live = false; };
  }, []);

  // Each Parts row with the model part it's about (for its picture, and to pick it on the model).
  const parts = useMemo(() => {
    if (!demo) return [];
    const names = demo.model?.partNames ?? Object.keys(demo.model?.parts ?? {});
    const how = demo.sections.find((s) => s.id === "how");
    return (how?.rows ?? []).filter((r) => r.a.trim()).map((r) => ({ name: r.a.trim(), detail: r.b.trim(), part: names.length ? matchPart(r.a, names) : null }));
  }, [demo]);

  if (demo === undefined) return <main className={styles.page}><p className={styles.note}>Loading the brochure…</p></main>;
  if (!demo || !demo.productName) return <main className={styles.page}><p className={styles.note}>There’s no brochure to show yet.</p></main>;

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
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const live = file && !modelFailed;
  // The business's own colours from its design system, as on its kiosk; else Playform's.
  const theme = demo.theme;
  const accent = theme?.accent || ACCENT;
  const themed = theme
    ? ({ "--accent": theme.accent, "--bg": theme.background, "--panel": theme.surface, "--text": theme.text, "--soft": theme.muted, "--muted": theme.muted } as CSSProperties)
    : undefined;

  return (
    <main className={styles.page} style={themed}>
      {/* The product first: large, live and in the visitor's hands. */}
      <section ref={top} className={styles.hero}>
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
          {live && <span className={styles.hint} data-quiet={touched ? "" : undefined}>{apart ? "Pinch to put it back together" : "Drag to turn · Spread two fingers to pull apart"}</span>}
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
    </main>
  );
}
