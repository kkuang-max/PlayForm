// The kiosk's idle show: what plays when nobody is at the booth, like a short product demo video. The page's own
// text and buttons step aside; the product and a column of words on the right tell the story:
//   1. Hero: the product large on the left; the company and product name on the right, then the headline.
//   2. Specs: the product stays; the words change to the key specs, one line at a time.
//   3. Inside: the product pulls back to its place on the left and comes apart.
//   4. Parts: the kiosk zooms in on each part in turn, the rest fading back, its name and what it does on the right.
// Then it goes back to the hero and loops. All along the bottom it invites people to step up and raise a hand.
// Every scene is built from what the business already wrote (the Overview, the Parts and the Key specs).

import { overviewBlocks, type Block } from "./overview";
import type { GestureText } from "./gestureText";
import { matchPart } from "./published";

export type AttractKind = "hero" | "specs" | "inside" | "part";

export type AttractScene = {
  /** Stable for this scene's place in the show: a new id replays its entrance. */
  id: string;
  kind: AttractKind;
  /** The page behind it (what: the product whole; how: the product pulled apart). */
  topic: "what" | "how";
  /** Part scenes: the Parts row it's about (lit up), if any. */
  row?: number;
  /** Part scenes: the model part zoomed in on. */
  part?: string;
  kicker?: string;
  title: string;
  sub?: string;
  /** Specs: name and value, one line at a time. */
  items?: { a: string; b: string }[];
  /** How long it stays, in ms. */
  ms: number;
};

type Sections = { id: string; title: string; rows: { a: string; b: string; part?: string }[] }[];

type Show = { title: string; sub?: string; row?: number; part: string };

/** The parts the show zooms into, in order (at most 6). An uploaded model: each Parts row whose name matches a part of
 *  the model, then the model's other parts the business wrote about; a part whose zoom was turned off is skipped. The
 *  built-in sample: its rows' parts. */
function showParts(demo: { model?: { parts: Record<string, string>; partNames?: string[] }; gestureText?: GestureText; sections: Sections }): Show[] {
  const rows = (demo.sections.find((s) => s.id === "how")?.rows ?? []).map((r, i) => ({ r, i })).filter(({ r }) => r.a.trim());
  const out: Show[] = [];
  if (!demo.model) {
    for (const { r, i } of rows) if (r.part) out.push({ title: r.a.trim(), sub: r.b.trim() || undefined, row: i, part: r.part });
    return out.slice(0, 6);
  }
  const names = demo.model.partNames ?? Object.keys(demo.model.parts);
  const text = demo.gestureText?.parts ?? {};
  const zooms = (n: string) => !text[n]?.off?.includes("pinch");
  const used = new Set<string>();
  for (const { r, i } of rows) {
    const p = matchPart(r.a, names);
    if (p && zooms(p) && !used.has(p)) {
      used.add(p);
      out.push({ title: r.a.trim(), sub: r.b.trim() || undefined, row: i, part: p });
    }
  }
  for (const n of names) {
    const t = text[n];
    const about = t?.hover?.trim() || t?.pinch?.trim();
    if (!used.has(n) && zooms(n) && about) {
      used.add(n);
      out.push({ title: n, sub: about, part: n });
    }
  }
  return out.slice(0, 6);
}

export function attractScenes(demo: {
  productName?: string;
  brand?: string;
  overview?: { blocks: Block[] };
  sections: Sections;
  model?: { parts: Record<string, string>; partNames?: string[] };
  gestureText?: GestureText;
}): AttractScene[] {
  const blocks = overviewBlocks(demo);
  const headline = blocks.find((b) => b.type === "headline")?.text.trim() ?? "";
  const filled = (id: string) => (demo.sections.find((s) => s.id === id)?.rows ?? []).filter((r) => r.a.trim());
  const how = demo.sections.find((s) => s.id === "how");
  const parts = showParts(demo);
  // Key specs: the Key specs page; without one, the Overview's spec blocks.
  const specBlocks = blocks.filter((b) => b.type === "spec" && b.text.trim()).map((b) => ({ a: b.text.trim(), b: (b.detail ?? "").trim() }));
  const specs = (filled("specs").length ? filled("specs") : specBlocks).slice(0, 5);
  const name = (demo.productName ?? "").trim();
  const brand = (demo.brand ?? "").trim();

  const scenes: AttractScene[] = [
    { id: "hero", kind: "hero", topic: "what", kicker: brand.toUpperCase() || undefined, title: name || headline || "Come and take a look", sub: name ? headline || undefined : undefined, ms: 6500 },
  ];
  if (specs.length) scenes.push({ id: "specs", kind: "specs", topic: "what", kicker: name.toUpperCase() || undefined, title: "Key specs", items: specs, ms: 2400 + 1000 * specs.length });
  if (parts.length) {
    scenes.push({ id: "inside", kind: "inside", topic: "how", kicker: "LOOK INSIDE", title: how?.title.trim() || "What's inside", sub: `${parts.length} parts, one at a time`, ms: 3200 });
    parts.forEach((x, n) =>
      scenes.push({ id: `part-${n}`, kind: "part", topic: "how", row: x.row, part: x.part, kicker: `PART ${n + 1} OF ${parts.length}`, title: x.title, sub: x.sub, ms: 4500 }),
    );
  }
  return scenes;
}
