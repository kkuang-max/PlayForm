// POST /api/read-design-system — Design system in the portal: the business uploads its design system in whatever form
// it has (JSON tokens, a CSS / SCSS file, a PDF brand guide, a screenshot of a style sheet) and Claude picks out what
// the kiosk uses: an accent, background, surface, text and secondary text colour, a font family and a corner style.
// Runs on the server so the API key never reaches the browser. (Plain JSON tokens and CSS variables are also read in
// the browser without this; lib/theme.ts.)

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { aiErrorResponse, aiNotSetUp } from "@/lib/aiServer";

export const maxDuration = 120;

const MAX_BYTES = 4 * 1024 * 1024; // Vercel caps request bodies at 4.5 MB
const MAX_TEXT = 150_000; // characters of a text file sent to the AI

const SYSTEM = `You set up the look of a touch-free product kiosk (a 1280 × 720 screen at an expo booth) from a company's
design system, brand guide or style sheet. The kiosk needs exactly these, chosen from what the material defines:

- accent: the brand's main action / primary colour (buttons, highlights)
- background: the page background the brand uses for screens (prefer its default theme; if it defines both light and
  dark, pick the one it presents as primary)
- surface: cards and panels on that background (a step lighter or darker than the background)
- text: the main text colour on that background
- muted: secondary text (descriptions, labels) on that background
- font: the primary UI / body font family name as installed, e.g. "Poppins" (empty if none is given)
- corners: "round" for pill buttons or large radii (≥ 16 px), "soft" for small radii (about 4–14 px), "square" for
  0–3 px; "round" if the material doesn't say

Every colour is a 6-digit hex like #1a2b3c. Use only colours the material actually defines or clearly shows; where it
doesn't give one, derive it sensibly from the ones it does (e.g. a surface a few percent off the background) and say so
in notes. The text and muted colours must be readable on the background. notes: one or two short plain sentences on
where each value came from and anything you had to derive.`;

const Result = z.object({
  accent: z.string(),
  background: z.string(),
  surface: z.string(),
  text: z.string(),
  muted: z.string(),
  font: z.string(),
  corners: z.enum(["round", "soft", "square"]),
  notes: z.string(),
});

const HEX = /^#[0-9a-f]{6}$/i;
const IMAGE: Record<string, "image/png" | "image/jpeg" | "image/webp" | "image/gif"> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export async function POST(request: Request) {
  const notSetUp = aiNotSetUp();
  if (notSetUp) return notSetUp;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Send the design system as form data." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Attach your design system file." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "That file is over 4 MB. Upload the tokens file, a smaller PDF or one image." }, { status: 413 });

  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (ext === "pdf" || file.type === "application/pdf") {
    content.push({ type: "document", title: file.name, source: { type: "base64", media_type: "application/pdf", data: Buffer.from(await file.arrayBuffer()).toString("base64") } });
  } else if (IMAGE[ext] || /^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    const media = IMAGE[ext] ?? (file.type as "image/png");
    content.push({ type: "image", source: { type: "base64", media_type: media, data: Buffer.from(await file.arrayBuffer()).toString("base64") } });
  } else {
    // Tokens, CSS / SCSS / LESS, SVG, HTML, Markdown, plain text: read as text.
    const text = (await file.text()).slice(0, MAX_TEXT);
    if (!text.trim()) return Response.json({ error: "That file is empty." }, { status: 400 });
    content.push({ type: "document", title: file.name, source: { type: "text", media_type: "text/plain", data: text } });
  }
  content.push({ type: "text", text: `This is the company's design system (${file.name}). Pick the kiosk's colours, font and corners from it.` });

  try {
    const client = new Anthropic();
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(Result) },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") return Response.json({ error: "The AI declined to read this file." }, { status: 422 });
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return Response.json({ error: "The AI's answer came back incomplete. Try again." }, { status: 502 });
    }
    const out = response.parsed_output;
    const colours = (["accent", "background", "surface", "text", "muted"] as const).filter((k) => HEX.test(out[k]));
    if (colours.length < 3) return Response.json({ error: "Couldn't find the brand's colours in that file. Try the tokens file or a page of the brand guide that shows them." }, { status: 422 });
    return Response.json({
      theme: {
        ...Object.fromEntries(colours.map((k) => [k, out[k].toLowerCase()])),
        ...(out.font.trim() ? { font: out.font.trim().replace(/["']/g, "").split(",")[0] } : {}),
        corners: out.corners,
      },
      notes: out.notes,
    });
  } catch (error) {
    return aiErrorResponse(error);
  }
}
