"use client";

// The digital brochure on a visitor's phone: the kiosk's "Open it on your phone" QR code lands here. It shows what the
// kiosk shows, as a page to read and keep: the product, its Overview points, its parts and its key specs. A booth's
// kiosk adds ?booth=… so the phone shows that business's published demo, like the kiosk. When the business connected
// its own brochure (portal: Digital brochure), the phone goes straight there instead.

import { useEffect, useState } from "react";
import { loadPublishedDemo, type PublishedDemo } from "@/lib/published";
import { overviewBlocks } from "@/lib/overview";
import { PAGE_LABEL } from "@/lib/product";
import styles from "./brochure.module.css";

export default function BrochurePage() {
  const [demo, setDemo] = useState<PublishedDemo | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadPublishedDemo().catch(() => null).then((d) => {
      if (!live) return;
      // The business connected its own brochure: open that instead.
      if (d?.brochure?.url && /^https?:\/\//i.test(d.brochure.url)) { window.location.replace(d.brochure.url); return; }
      setDemo(d);
    });
    return () => { live = false; };
  }, []);

  if (demo === undefined) return <main className={styles.page}><p className={styles.note}>Loading the brochure…</p></main>;
  if (!demo || !demo.productName) return <main className={styles.page}><p className={styles.note}>There’s no brochure to show yet.</p></main>;

  const blocks = overviewBlocks(demo);
  const headline = blocks.find((b) => b.type === "headline")?.text;
  const description = blocks.find((b) => b.type === "description")?.text;
  const points = blocks.filter((b) => b.type !== "headline" && b.type !== "description" && b.text.trim());
  const sections = demo.sections.filter((s) => (s.id === "how" || s.id === "specs") && s.rows.some((r) => r.a.trim() || r.b.trim()));

  return (
    <main className={styles.page}>
      <article className={styles.doc}>
        <span className={styles.kicker}>DIGITAL BROCHURE</span>
        <h1>{demo.productName}</h1>
        {demo.model?.whole && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.hero} src={demo.model.whole} alt={`${demo.productName}, the 3D model`} />
        )}
        {headline && <p className={styles.headline}>{headline}</p>}
        {description && <p className={styles.lead}>{description}</p>}
        {points.length > 0 && (
          <section>
            <h2>Overview</h2>
            <ul className={styles.rows}>
              {points.map((b) => (
                <li key={b.id}><b>{b.text}</b>{b.detail && <span>{b.detail}</span>}</li>
              ))}
            </ul>
          </section>
        )}
        {sections.map((s) => (
          <section key={s.id}>
            <h2>{PAGE_LABEL[s.id] ?? s.title}</h2>
            {s.title && <p className={styles.sectionTitle}>{s.title}</p>}
            <ul className={styles.rows}>
              {s.rows.filter((r) => r.a.trim() || r.b.trim()).map((r, i) => (
                <li key={i}><b>{r.a}</b>{r.b && <span>{r.b}</span>}</li>
              ))}
            </ul>
          </section>
        ))}
        <p className={styles.note}>Come back to the booth any time to see it in 3D.</p>
      </article>
    </main>
  );
}
