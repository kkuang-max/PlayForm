// The kiosk's idle tour: what plays when nobody is at the booth. The kiosk walks through its own pages as a visitor
// would: the Overview, then Explore the parts (the model comes apart and each part lights up in turn), then the Key
// specs, and loops. Nothing is drawn over the pages: it is the real kiosk, so whatever the business wrote is what
// plays. An invitation to step up and raise a hand stays along the bottom the whole time.

export type AttractScene = {
  /** Stable for this scene's place in the tour. */
  id: string;
  /** The page shown: the Overview, Parts or Key specs. */
  topic: "what" | "how" | "specs";
  /** Parts: the row whose part lights up. */
  row?: number;
  /** How long it stays, in ms. */
  ms: number;
};

type Sections = { id: string; title: string; rows: { a: string; b: string }[] }[];

export function attractScenes(demo: { productName?: string; sections: Sections }): AttractScene[] {
  const rowsOf = (id: string) =>
    (demo.sections.find((s) => s.id === id)?.rows ?? []).map((r, i) => ({ r, i })).filter(({ r }) => r.a.trim());
  // Parts keep their row number on the Parts page, so the right part lights up.
  const parts = rowsOf("how").slice(0, 6);
  const specs = rowsOf("specs");
  const scenes: AttractScene[] = [{ id: "overview", topic: "what", ms: 8000 }];
  if (parts.length) {
    // A moment for the model to come apart, then each part in turn.
    scenes.push({ id: "parts", topic: "how", ms: 2500 });
    parts.forEach(({ i }) => scenes.push({ id: `part-${i}`, topic: "how", row: i, ms: 3000 }));
  }
  if (specs.length) scenes.push({ id: "specs", topic: "specs", ms: 6000 });
  return scenes;
}
