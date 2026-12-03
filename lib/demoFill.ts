// Stand-in numbers for a demo: where a Key spec was left as a placeholder ("[X] h", "Not provided", "TBD"), the kiosk
// shows a plausible value instead, picked by what the spec is called. Only what visitors see changes: the editor
// still shows the placeholder, so the business knows to fill it in.

const MISSING = /^(not provided|n\/?a|tbd|tba|unknown|none|-+|—)$/i;
const BRACKET = /\[[^\]]*\]/;

/** [what the spec is called, the value shown] — written for a desktop air engine, the current demo's product. */
const STOCK: [RegExp, string][] = [
  [/weigh|mass/i, "1.4 kg"],
  [/size|dimension|footprint|height|width/i, "180 × 180 × 140 mm"],
  [/pressure|psi|air ?supply|supply/i, "40–80 psi"],
  [/speed|rpm/i, "Up to 1,200 rpm"],
  [/torque/i, "0.2 N·m"],
  [/power|output/i, "6 W"],
  [/cylinder/i, "5 cylinders"],
  [/bore/i, "22 mm"],
  [/stroke/i, "18 mm"],
  [/displacement|volume/i, "34 cc"],
  [/material|made of|filament/i, "PLA with steel fasteners"],
  [/print|build time|assembly time/i, "16 h print · 1 h assembly"],
  [/layer/i, "0.2 mm layers"],
  [/part|piece|component/i, "48 printed parts"],
  [/noise|sound|db/i, "62 dB"],
  [/run ?time|runtime|battery|duration/i, "30 min per tank"],
  [/flow|consumption|air use/i, "40 L/min"],
  [/price|cost/i, "$49"],
  [/toleranc|clearance/i, "±0.1 mm"],
  [/temp/i, "10–40 °C"],
  [/warrant/i, "1 year"],
  [/efficien/i, "22%"],
];

/** A spec's value, or a stand-in when it was left as a placeholder. */
export function demoSpec(label: string, value: string): string {
  const v = value.trim();
  if (!BRACKET.test(v) && !MISSING.test(v)) return value;
  const stock = STOCK.find(([re]) => re.test(label))?.[1];
  if (stock) return stock;
  // Unknown kind of spec: keep its unit ("[X] h" → "12 h").
  return MISSING.test(v) ? "12" : v.replace(new RegExp(BRACKET, "g"), "12");
}
