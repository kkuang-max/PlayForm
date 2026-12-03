// The kiosk's Overview: one composition of content blocks beside the assembled model (product name, headline,
// description, selling points, use cases, specs, any text). The business adds, edits, reorders and removes blocks in
// place on the kiosk preview; the visitor kiosk and the idle loop show the same blocks, so nothing is typed twice.
//
// Older drafts and published demos have no blocks, only the five topic sections (what, how, different, uses, specs).
// `overviewBlocks` builds a short Overview from them; the sections themselves are kept as they are (nothing deleted),
// so the old kiosk still works and nothing is lost.

export type BlockType = "headline" | "description" | "feature" | "use" | "spec" | "text";

/** A block's id is stable (reordering and editing keep it), so other things can refer to it. `detail` is the optional
 *  supporting line: undefined until the business adds one (a spec's detail is its value, always shown). */
export type Block = { id: string; type: BlockType; text: string; detail?: string };

export type BlockKind = {
  type: BlockType;
  /** In the "+ Add content block" menu. */
  label: string;
  placeholder: string;
  /** Can take a supporting line ("+ detail"). */
  detail: boolean;
  /** Shown once above a run of these blocks on the kiosk. */
  runLabel?: string;
};

export const BLOCK_KINDS: BlockKind[] = [
  { type: "headline", label: "Headline", placeholder: "Write a headline", detail: false },
  { type: "description", label: "Description", placeholder: "What it is and what it's for, in a sentence or two", detail: false },
  { type: "feature", label: "Selling point", placeholder: "A selling point", detail: true },
  { type: "use", label: "Use case", placeholder: "Where or how it's used", detail: true, runLabel: "WHERE IT’S USED" },
  { type: "spec", label: "Specification", placeholder: "Spec name", detail: true, runLabel: "KEY SPECS" },
  { type: "text", label: "Custom text", placeholder: "Any text", detail: true },
];
export const kindOf = (type: BlockType): BlockKind => BLOCK_KINDS.find((k) => k.type === type) ?? BLOCK_KINDS[BLOCK_KINDS.length - 1];

export const newBlockId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

type LegacySection = { id: string; title: string; rows: { a: string; b: string }[] };

/** A short Overview from the old topic sections: the What it is headline, its first point as the description, up to
 *  three selling points (What's different, then What it is) and up to three use cases. Ids are derived from where each
 *  block came from, so they stay the same each time this runs on the same sections. */
export function blocksFromSections(sections: LegacySection[]): Block[] {
  const sec = (id: string) => sections.find((s) => s.id === id);
  const what = sec("what");
  const diff = sec("different");
  const uses = sec("uses");
  const filled = (rows: { a: string; b: string }[] = []) => rows.filter((r) => r.a.trim() || r.b.trim());
  const sentence = (a: string, b: string) => {
    a = a.trim();
    b = b.trim();
    if (!b) return a;
    if (!a) return b;
    return /[.!?:]$/.test(a) ? `${a} ${b}` : `${a}. ${b}`;
  };
  const blocks: Block[] = [];
  blocks.push({ id: "legacy-headline", type: "headline", text: what?.title ?? "" });
  const whatRows = filled(what?.rows);
  if (whatRows[0]) blocks.push({ id: "legacy-description", type: "description", text: sentence(whatRows[0].a, whatRows[0].b) });
  const points = [
    ...filled(diff?.rows).map((r, i) => ({ r, id: `legacy-different-${i}` })),
    ...whatRows.slice(1).map((r, i) => ({ r, id: `legacy-what-${i + 1}` })),
  ].slice(0, 3);
  for (const { r, id } of points) blocks.push({ id, type: "feature", text: r.a, ...(r.b.trim() ? { detail: r.b } : {}) });
  filled(uses?.rows)
    .slice(0, 3)
    // Keep the detail line ("Education" alone doesn't say much; "Education · Pneumatic mechanism training" does).
    .forEach((r, i) => blocks.push({ id: `legacy-uses-${i}`, type: "use", text: r.a || r.b, ...(r.a.trim() && r.b.trim() ? { detail: r.b } : {}) }));
  return blocks;
}

/** The Overview's blocks: the demo's own, or (older demos) a short Overview built from its sections. */
export function overviewBlocks(demo: { overview?: { blocks: Block[] }; sections: LegacySection[] }): Block[] {
  return demo.overview?.blocks ?? blocksFromSections(demo.sections);
}

/** [brackets] the AI leaves where it didn't know a detail. */
const PLACEHOLDER = /\[[^\]]+\]/;

/** What the Overview still needs, worst first, in plain words. Empty: nothing. */
export function overviewProblems(blocks: Block[]): { level: "insufficient" | "attention"; text: string }[] {
  const out: { level: "insufficient" | "attention"; text: string }[] = [];
  if (!blocks.some((b) => b.type === "headline" && b.text.trim())) out.push({ level: "insufficient", text: "Add a headline." });
  if (!blocks.some((b) => b.type === "description" && b.text.trim())) out.push({ level: "attention", text: "Add a description under the headline." });
  // Points: a line and its description.
  const points = blocks.filter((b) => b.type !== "headline" && b.type !== "description");
  const noLine = points.filter((b) => !b.text.trim());
  if (noLine.length) out.push({ level: "attention", text: noLine.length === 1 ? "A point has no line: write one or remove the point." : `${noLine.length} points have no line: write one or remove them.` });
  const noDesc = points.filter((b) => b.type !== "spec" && b.text.trim() && !(b.detail ?? "").trim());
  if (noDesc.length) out.push({ level: "attention", text: noDesc.length === 1 ? "A point has no description: write one under it." : `${noDesc.length} points have no description: write one under each.` });
  const specNoValue = blocks.filter((b) => b.type === "spec" && b.text.trim() && !(b.detail ?? "").trim());
  if (specNoValue.length) out.push({ level: "attention", text: "A specification has no value." });
  if (blocks.some((b) => PLACEHOLDER.test(`${b.text} ${b.detail ?? ""}`))) out.push({ level: "attention", text: "Replace the [brackets] with your product’s details." });
  return out;
}
