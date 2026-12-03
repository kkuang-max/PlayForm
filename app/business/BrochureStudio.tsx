"use client";

// The editor's Digital brochure page: what the kiosk's brochure QR code opens, and what visitors will see there.
// Along the top, the choice: the PlayForm brochure (built from this demo: the live 3D model, then the Overview, parts
// and key specs) or the business's own (a link or a PDF). Below, the PlayForm brochure as visitors see it, live and
// on a laptop or a phone (a toggle; one at a time, large enough to read), drawn from this draft: its text is editable
// in place (the same content as the kiosk's pages); or, with their own brochure, where the code sends visitors.

import { useRef, useState } from "react";
import BrochureView, { type BrochureEdit } from "@/app/brochure/BrochureView";
import type { PublishedDemo } from "@/lib/published";
import styles from "./BrochureStudio.module.css";

const HEAD = 64; // the choice along the top
const PAD = 18; // around the device
const LAPTOP = { w: 1280, h: 800 };
const PHONE = { w: 390, h: 780 };

export default function BrochureStudio(props: {
  width: number;
  height: number;
  demo: PublishedDemo;
  file: { name: string; data: ArrayBuffer } | null;
  /** The business's own brochure, when linked. */
  own?: { url: string; name?: string };
  busy: boolean;
  onLink: (url: string) => void;
  onUpload: (file: File) => void;
  onRemove: () => void;
  /** Show the kiosk's own brochure screen (the QR code visitors scan) instead. */
  onKioskScreen: () => void;
  /** The brochure's text, editable in place. */
  edit?: BrochureEdit;
}) {
  const [device, setDevice] = useState<"laptop" | "phone">("laptop");
  const [wantOwn, setWantOwn] = useState(false);
  const [link, setLink] = useState("");
  const pdf = useRef<HTMLInputElement>(null);
  const usingOwn = !!props.own || wantOwn;

  // The chosen device, as large as fits under the choice.
  const roomW = props.width - PAD * 2;
  const roomH = props.height - HEAD - PAD * 2;
  const size = device === "laptop" ? LAPTOP : PHONE;
  const scale = Math.min(roomW / size.w, roomH / size.h);

  const submit = () => {
    const url = link.trim();
    if (!url) return;
    props.onLink(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    setLink("");
  };

  return (
    <div className={styles.studio} style={{ width: props.width, height: props.height }}>
      <header className={styles.head} style={{ height: HEAD }}>
        <span className={styles.caps}>The QR code opens</span>
        <div className={styles.choice} role="radiogroup" aria-label="What the brochure QR code opens">
          <button type="button" role="radio" aria-checked={!usingOwn} className={styles.option} onClick={() => { setWantOwn(false); if (props.own) props.onRemove(); }}>
            PlayForm brochure <span>built from your demo</span>
          </button>
          <button type="button" role="radio" aria-checked={usingOwn} className={styles.option} onClick={() => setWantOwn(true)}>
            Your own <span>a link or a PDF</span>
          </button>
        </div>
        {!usingOwn && (
          <div className={styles.devices} role="radiogroup" aria-label="Preview on">
            <button type="button" role="radio" aria-checked={device === "laptop"} onClick={() => setDevice("laptop")}>Laptop</button>
            <button type="button" role="radio" aria-checked={device === "phone"} onClick={() => setDevice("phone")}>Phone</button>
          </div>
        )}
        <button type="button" className={styles.ghost} onClick={props.onKioskScreen}>Kiosk screen</button>
      </header>

      {usingOwn ? (
        <div className={styles.own}>
          {props.own && (
            <p className={styles.ownNow}>
              Visitors who scan the code go to{" "}
              <a href={props.own.url} target="_blank" rel="noopener noreferrer">{props.own.name ?? props.own.url.replace(/^https?:\/\//, "")}</a>.
            </p>
          )}
          <span className={styles.caps}>{props.own ? "Change it" : "Link your brochure"}</span>
          <div className={styles.linkRow}>
            <input className={styles.field} value={link} placeholder="acme.com/brochure" aria-label="Brochure link" onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
            <button type="button" className={styles.primary} disabled={!link.trim()} onClick={submit}>Link</button>
          </div>
          <button type="button" className={styles.textBtn} disabled={props.busy} onClick={() => pdf.current?.click()}>{props.busy ? "Uploading…" : "or upload a PDF"}</button>
          <input ref={pdf} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onUpload(f); e.target.value = ""; }} />
          <p className={styles.note}>It opens on visitors’ phones once you publish. Choose PlayForm brochure to go back to the one built from your demo.</p>
        </div>
      ) : (
        <div className={styles.frames} style={{ padding: PAD }}>
          <div className={styles.device} data-kind={device} style={{ width: size.w * scale, height: size.h * scale }}>
            <div className={styles.screen} style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}>
              <BrochureView key={device} demo={props.demo} file={props.file} layout={device === "laptop" ? "wide" : "phone"} embedded edit={props.edit} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
