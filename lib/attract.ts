// The kiosk's idle show: what plays when nobody is at the booth. It works like a short product video that catches
// people walking past and invites them over: the product and its headline, each selling point, a look inside with the
// parts lighting up one by one, where it's used, then "Raise a hand to explore". Every scene is built from what the
// business already wrote (the Overview's blocks and the Parts list), so nothing is typed twice, and it loops.

import { overviewBlocks, type Block } from "./overview";

export type AttractScene = {
  /** Stable for this scene's place in the show: a new id replays the caption's entrance. */
  id: string;
  /** The page shown behind the caption (what: assembled model; how: the model pulled apart). */
  topic: "what" | "how";
  /** In the Parts scenes: the row whose part lights up. */
  row?: number;
  kicker?: string;
  title: string;
  sub?: string;
  /** The closing invitation: larger, centred, with a waving hand. */
  cta?: boolean;
  /** How long it stays, in ms. */
  ms: number;
};

type Sections = { id: string; title: string; rows: { a: string; b: string }[] }[];

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
/** Long enough to read: a base, plus a little per word (capped so the show keeps moving). */
const readMs = (base: number, ...text: (string | undefined)[]) => Math.min(base + 2600, base + 190 * words(text.filter(Boolean).join(" ")));

export function attractScenes(demo: { productName?: string; overview?: { blocks: Block[] }; sections: Sections }): AttractScene[] {
  const blocks = overviewBlocks(demo);
  const text = (b?: Block) => b?.text.trim() ?? "";
  const headline = text(blocks.find((b) => b.type === "headline"));
  const description = text(blocks.find((b) => b.type === "description"));
  const features = blocks.filter((b) => b.type === "feature" && b.text.trim()).slice(0, 3);
  const uses = blocks.filter((b) => b.type === "use" && b.text.trim()).slice(0, 4);
  const how = demo.sections.find((s) => s.id === "how");
  const parts = (how?.rows ?? []).map((r, i) => ({ r, i })).filter(({ r }) => r.a.trim()).slice(0, 3);
  const name = (demo.productName ?? "").trim();

  const scenes: AttractScene[] = [];
  if (headline || name)
    scenes.push({ id: "intro", topic: "what", kicker: name.toUpperCase() || undefined, title: headline || name, sub: description || undefined, ms: readMs(3600, headline, description) });
  features.forEach((b, i) =>
    scenes.push({ id: `feature-${b.id}`, topic: "what", kicker: `0${i + 1}`, title: b.text.trim(), sub: b.detail?.trim() || undefined, ms: readMs(2600, b.text, b.detail) }),
  );
  if (parts.length) {
    scenes.push({ id: "inside", topic: "how", kicker: "LOOK INSIDE", title: how?.title.trim() || "See how it works", ms: readMs(2800, how?.title) });
    parts.forEach(({ r, i }) =>
      scenes.push({ id: `part-${i}`, topic: "how", row: i, kicker: "PARTS", title: r.a.trim(), sub: r.b.trim() || undefined, ms: readMs(2400, r.a, r.b) }),
    );
  }
  if (uses.length)
    scenes.push({ id: "uses", topic: "what", kicker: "WHERE IT’S USED", title: uses.map((b) => b.text.trim()).join(" · "), ms: readMs(2800, ...uses.map((b) => b.text)) });
  scenes.push({ id: "cta", topic: "what", cta: true, title: "Raise a hand to explore", sub: "Point at any part to light it up · pinch to look closer", ms: 5200 });
  return scenes;
}
