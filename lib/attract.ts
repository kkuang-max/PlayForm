// The kiosk's idle show: what plays when nobody is at the booth. It works like a short product demo video that
// catches people walking past and invites them over:
//   1. Hero: the product large and turning on the left, its name and headline beside it, word by word, with the
//      selling points flashing in one after another.
//   2. Specs (a wipe in): the key specs, one line at a time.
//   3. Inside (a wipe in): the product moves to the centre, grows, and comes apart.
//   4. Parts: each part lights up in turn, with its name and what it does.
// Then it wipes back to the hero and loops. All along the bottom it invites people to step up and raise a hand.
// Every scene is built from what the business already wrote (the Overview, the Parts and the Key specs), so nothing
// is typed twice.

import { overviewBlocks, type Block } from "./overview";

export type AttractKind = "hero" | "specs" | "inside" | "part";

export type AttractScene = {
  /** Stable for this scene's place in the show: a new id replays its entrance. */
  id: string;
  kind: AttractKind;
  /** The page shown behind it (what: the model assembled; how: the model pulled apart). */
  topic: "what" | "how";
  /** Part scenes: the row whose part lights up. */
  row?: number;
  kicker?: string;
  title: string;
  sub?: string;
  /** Hero: the selling points, flashing in one after another under the headline. */
  flash?: string[];
  /** Specs: name and value, one line at a time. */
  items?: { a: string; b: string }[];
  /** Part scenes: which part of how many ("PART 2 OF 5"). */
  step?: { n: number; of: number };
  /** How long it stays, in ms. */
  ms: number;
};

/** How long each flashing selling point stays in the hero. */
export const FLASH_MS = 1700;

type Sections = { id: string; title: string; rows: { a: string; b: string }[] }[];

const words = (s?: string) => (s ?? "").trim().split(/\s+/).filter(Boolean).length;

export function attractScenes(demo: { productName?: string; overview?: { blocks: Block[] }; sections: Sections }): AttractScene[] {
  const blocks = overviewBlocks(demo);
  const text = (b?: Block) => b?.text.trim() ?? "";
  const headline = text(blocks.find((b) => b.type === "headline"));
  const description = text(blocks.find((b) => b.type === "description"));
  const features = blocks.filter((b) => b.type === "feature" && b.text.trim()).slice(0, 4).map((b) => b.text.trim());
  const filled = (id: string) => (demo.sections.find((s) => s.id === id)?.rows ?? []).filter((r) => r.a.trim());
  const how = demo.sections.find((s) => s.id === "how");
  // Parts keep their row number on the Parts page, so the right part lights up.
  const parts = (how?.rows ?? []).map((r, i) => ({ r, i })).filter(({ r }) => r.a.trim()).slice(0, 6);
  // Key specs: the Key specs page; without one, the Overview's spec blocks; without those, the selling points' details.
  const specRows = filled("specs").slice(0, 5);
  const specBlocks = blocks.filter((b) => b.type === "spec" && b.text.trim()).map((b) => ({ a: b.text.trim(), b: (b.detail ?? "").trim() }));
  const featureRows = blocks.filter((b) => b.type === "feature" && b.text.trim() && b.detail?.trim()).map((b) => ({ a: b.text.trim(), b: (b.detail ?? "").trim() }));
  const specs = (specRows.length ? specRows : specBlocks.length ? specBlocks : featureRows).slice(0, 5);
  const name = (demo.productName ?? "").trim();

  const scenes: AttractScene[] = [];
  scenes.push({
    id: "hero",
    kind: "hero",
    topic: "what",
    kicker: name.toUpperCase() || undefined,
    title: headline || name || "Come and take a look",
    sub: description || undefined,
    flash: features,
    // The headline arrives word by word, then each selling point gets its moment.
    ms: Math.max(6500, 2200 + 140 * words(headline) + FLASH_MS * features.length + 600),
  });
  if (specs.length)
    scenes.push({ id: "specs", kind: "specs", topic: "what", kicker: "KEY SPECS", title: name || "At a glance", items: specs, ms: 2600 + 1100 * specs.length });
  if (parts.length) {
    scenes.push({ id: "inside", kind: "inside", topic: "how", kicker: "LOOK INSIDE", title: how?.title.trim() || "See how it works", ms: 3600 });
    parts.forEach(({ r, i }, n) =>
      scenes.push({ id: `part-${i}`, kind: "part", topic: "how", row: i, kicker: `PART ${n + 1} OF ${parts.length}`, title: r.a.trim(), sub: r.b.trim() || undefined, step: { n: n + 1, of: parts.length }, ms: Math.min(4200, 2400 + 120 * words(`${r.a} ${r.b}`)) }),
    );
  }
  return scenes;
}
