"use client";

// The digital brochure on a visitor's phone or laptop: the kiosk's "Open it on your phone" QR code lands here. It shows
// the published demo as BrochureView (the live 3D model, then the Overview, parts and key specs): one column on a
// phone, side by side on a wider screen. A booth's kiosk adds ?booth=… so the page shows that business's published
// demo, like the kiosk. When the business linked its own brochure (portal: Digital brochure), it goes straight there.

import { useEffect, useState } from "react";
import { loadPublishedDemo, loadPublishedModelFile, type PublishedDemo } from "@/lib/published";
import BrochureView from "./BrochureView";
import styles from "./brochure.module.css";

const WIDE_FROM = 900; // px: from this window width, the laptop layout

export default function BrochurePage() {
  const [demo, setDemo] = useState<PublishedDemo | null | undefined>(undefined);
  const [file, setFile] = useState<{ name: string; data: ArrayBuffer } | null>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    let live = true;
    loadPublishedDemo().catch(() => null).then((d) => {
      if (!live) return;
      // The business linked its own brochure: open that instead.
      if (d?.brochure?.url && /^https?:\/\//i.test(d.brochure.url)) { window.location.replace(d.brochure.url); return; }
      setDemo(d);
      if (d?.model?.file) loadPublishedModelFile(d).catch(() => null).then((f) => { if (live) setFile(f); });
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const fit = () => setWide(window.innerWidth >= WIDE_FROM);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  if (demo === undefined) return <main className={styles.page}><p className={styles.note}>Loading the brochure…</p></main>;
  if (!demo || !demo.productName) return <main className={styles.page}><p className={styles.note}>There’s no brochure to show yet.</p></main>;
  return <BrochureView demo={demo} file={file} layout={wide ? "wide" : "phone"} />;
}
