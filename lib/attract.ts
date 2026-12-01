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
import { demoSpec } from "./demoFill";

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

const MAX_PARTS = 8;

type Show = { title: string; sub?: string; row?: number; part: string };

/** "Cylinder 3", "cylinders", "Piston_2" → "cylinder", "piston": parts that are copies of one another. */
const family = (name: string) =>
  name.toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ").map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)).join(" ");
/** "Cylinder 3" → "Cylinder": the show stands one copy for them all. */
const plainName = (name: string) => name.replace(/[\s_\-#]*\d+$/, "").trim() || name;

/** The parts the show zooms into, in order (at most MAX_PARTS), one of each kind: three cylinders show once. An
 *  uploaded model: each Parts row whose name matches a part of the model, then the model's other parts the business
 *  wrote about; a part whose zoom was turned off is skipped. The built-in sample: its rows' parts. */
// Small hardware isn't worth a scene of its own.
const FASTENER = /\b(bolt|screw|nut|washer|pin|rivet|clip|spacer|standoff|grommet)s?\b/i;
// Words that don't say what a part is ("Parts Center", "Main body", "Left cover").
const FILLER = new Set(["part", "parts", "assembly", "main", "left", "right", "upper", "lower", "front", "back", "rear", "top", "bottom", "body", "center", "centre", "side", "inner", "outer", "each", "with", "that", "into", "from", "this", "your", "turn", "turns"]);
/** What a name or sentence is about: its longer words, singular ("Radial cylinders and pistons" → radial, cylinder,
 *  piston). */
const subjects = (text: string) =>
  new Set(text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !FILLER.has(w)).map((w) => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)));

/** A line for a part nobody wrote about yet, by what its name says it is (placeholder copy for the show). */
const STOCK: [RegExp, string][] = [
  [/piston/i, "Pushed by the air, one stroke at a time"],
  [/cylinder/i, "Holds and guides each piston"],
  [/crank/i, "Turns back-and-forth strokes into spin"],
  [/flywheel/i, "Stores momentum so the turn stays smooth"],
  [/gear|cog/i, "Passes the turn along at a new speed"],
  [/valve|inlet|intake/i, "Lets the air in at just the right moment"],
  [/cam\b|camshaft/i, "Times when each valve opens"],
  [/shaft|axle/i, "Carries the turn out to where it's used"],
  [/rod|link/i, "Connects the moving parts so they work as one"],
  [/bearing|bushing/i, "Lets everything turn with less friction"],
  [/spring/i, "Pushes back to reset the motion"],
  [/head|cap|cover|lid/i, "Seals the top and keeps the pressure in"],
  [/housing|case|frame|shell|base|stand|mount|bracket/i, "Holds every part in its place"],
  [/prop|fan|blade/i, "Turns the spin into moving air"],
  [/wheel/i, "Puts the motion to work"],
];
const stockLine = (name: string) => STOCK.find(([re]) => re.test(name))?.[1];

/** The parts the show zooms into, in order (at most MAX_PARTS), each about something different: once the pistons have
 *  been shown, no other scene about pistons (by name or in what it says), and copies (Cylinder 1, 2, 3) show once.
 *  An uploaded model: the Parts rows that match a part of the model, then the model's other parts, with what the
 *  business wrote for them or a stock line by what their name says. Small hardware (bolts, nuts) is left out.
 *  The built-in sample: its rows' parts. */
function showParts(demo: { model?: { parts: Record<string, string>; partNames?: string[] }; gestureText?: GestureText; sections: Sections }): Show[] {
  const rows = (demo.sections.find((s) => s.id === "how")?.rows ?? []).map((r, i) => ({ r, i })).filter(({ r }) => r.a.trim());
  if (!demo.model) {
    const out: Show[] = [];
    for (const { r, i } of rows) if (r.part) out.push({ title: r.a.trim(), sub: r.b.trim() || undefined, row: i, part: r.part });
    return out.slice(0, MAX_PARTS);
  }
  const names = demo.model.partNames ?? Object.keys(demo.model.parts);
  const text = demo.gestureText?.parts ?? {};
  const zooms = (n: string) => !text[n]?.off?.includes("pinch") && !FASTENER.test(n);
  const candidates: Show[] = [];
  for (const { r, i } of rows) {
    const p = matchPart(r.a, names);
    if (p && zooms(p)) candidates.push({ title: r.a.trim(), sub: r.b.trim() || undefined, row: i, part: p });
  }
  for (const n of names) {
    if (!zooms(n)) continue;
    const t = text[n];
    const about = t?.hover?.trim() || t?.pinch?.trim() || stockLine(n);
    if (about) candidates.push({ title: plainName(n), sub: about, part: n });
  }
  // Pick, skipping anything about what's already been shown. Strictly first; if that leaves too few, only copies and
  // repeated words are kept out.
  const pick = (strict: boolean, out: Show[]) => {
    const kinds = new Set(out.map((x) => family(x.part)));
    const seen = new Set<string>();
    const said = new Set<string>();
    for (const x of out) {
      for (const w of subjects(x.title)) seen.add(w);
      if (x.sub) said.add(x.sub.toLowerCase());
    }
    for (const x of candidates) {
      if (out.length >= MAX_PARTS) break;
      if (out.some((o) => o.part === x.part) || kinds.has(family(x.part)) || (x.sub && said.has(x.sub.toLowerCase()))) continue;
      const mine = subjects(x.title);
      if (strict && [...mine, ...subjects(x.sub ?? "")].some((w) => seen.has(w))) continue;
      out.push(x);
      kinds.add(family(x.part));
      for (const w of mine) seen.add(w);
      if (x.sub) said.add(x.sub.toLowerCase());
    }
    return out;
  };
  const out = pick(true, []);
  return out.length >= 4 ? out : pick(false, out);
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
  const specs = (filled("specs").length ? filled("specs") : specBlocks).slice(0, 5).map((x) => ({ a: x.a, b: demoSpec(x.a, x.b) }));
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
