"use client";

// The editor's Digital brochure page: what the kiosk's brochure QR code opens, and what visitors will see there.
// The PlayForm brochure (built from this demo: the live 3D model, then the Overview, parts and key specs) as visitors
// see it, live and
// on a laptop or a phone (a toggle; one at a time, large enough to read), drawn from this draft: its text is editable
// in place (the same content as the kiosk's pages). A business that would rather send visitors to its own brochure
// links it from the kiosk screen's QR code (Kiosk screen, top right).

import { useState } from "react";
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
  const [device, setDevice] = useState<"laptop" | "phone">("phone"); // most visitors open it on their phone

  // The chosen device, as large as fits under the header.
  const roomW = props.width - PAD * 2;
  const roomH = props.height - HEAD - PAD * 2;
  const size = device === "laptop" ? LAPTOP : PHONE;
  const scale = Math.min(roomW / size.w, roomH / size.h);

  return (
    <div className={styles.studio} style={{ width: props.width, height: props.height }}>
      <header className={styles.head} style={{ height: HEAD }}>
        <span className={styles.caps}>Digital brochure</span>
        {props.own && (
          // Linked earlier (from the kiosk screen's QR code): say so, with the way back to the PlayForm brochure.
          <span className={styles.ownNote}>
            The QR code opens your own brochure.{" "}
            <button type="button" className={styles.textBtn} onClick={props.onRemove}>Use this one instead</button>
          </span>
        )}
        <div className={styles.devices} role="radiogroup" aria-label="Preview on">
          <button type="button" role="radio" aria-checked={device === "laptop"} onClick={() => setDevice("laptop")}>Laptop</button>
          <button type="button" role="radio" aria-checked={device === "phone"} onClick={() => setDevice("phone")}>Phone</button>
        </div>
        <button type="button" className={styles.ghost} onClick={props.onKioskScreen}>Kiosk screen</button>
      </header>

      <div className={styles.frames} style={{ padding: PAD }}>
        <div className={styles.device} data-kind={device} style={{ width: size.w * scale, height: size.h * scale }}>
          <div className={styles.screen} style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}>
            <BrochureView key={device} demo={props.demo} file={props.file} layout={device === "laptop" ? "wide" : "phone"} embedded edit={props.edit} />
          </div>
        </div>
      </div>
    </div>
  );
}
