// A business's own look for its kiosk: colours, font and corners, read from the design system they upload in the portal
// (Design system). The kiosk draws everything from a few variables (kiosk.module.css, .stage); a theme overrides them.
// Playform's own look is the default, so a demo without a theme looks exactly as before.

export type Corners = "round" | "soft" | "square";

export type KioskTheme = {
  accent: string; // buttons, highlights, the lit part
  background: string; // the screen behind everything
  surface: string; // cards, panels, the keyboard
  text: string;
  muted: string; // secondary text
  font?: string; // a font family name (loaded from Google Fonts when it isn't a system font)
  corners?: Corners;
  /** The grid behind the model (on unless turned off). */
  grid?: boolean;
  /** The file it was read from, to show in the portal. */
  source?: string;
};

export const DEFAULT_THEME: KioskTheme = {
  accent: "#bfd8ff",
  background: "#131826",
  surface: "#131826",
  text: "#eef1f8",
  muted: "#a9b0c3",
  corners: "round",
};

export const THEME_FIELDS: { key: "accent" | "background" | "surface" | "text" | "muted"; label: string; hint: string }[] = [
  { key: "accent", label: "Accent", hint: "Buttons, highlights and the lit part" },
  { key: "background", label: "Background", hint: "Behind everything" },
  { key: "surface", label: "Surface", hint: "Cards, forms and the keyboard" },
  { key: "text", label: "Text", hint: "Headlines and body text" },
  { key: "muted", label: "Secondary text", hint: "Descriptions and labels" },
];

// ---- Colours ----------------------------------------------------------------------------------------------------------

/** Any CSS colour the files are likely to hold (hex, rgb(), hsl()) → #rrggbb, or null. */
export function toHex(value: string): string | null {
  const v = value.trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split("").map((c) => c + c).join("");
    return `#${h.slice(0, 6)}`;
  }
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (m) return `#${[m[1], m[2], m[3]].map((x) => Math.max(0, Math.min(255, Math.round(+x))).toString(16).padStart(2, "0")).join("")}`;
  m = v.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/);
  if (m) {
    const h = +m[1] / 360, s = +m[2] / 100, l = +m[3] / 100;
    const f = (n: number) => {
      const k = (n + h * 12) % 12;
      const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(c * 255).toString(16).padStart(2, "0");
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }
  return null;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Mix two #rrggbb colours: t = 0 → a, 1 → b. */
function mixHex(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** A theme that can be read: text and buttons stay legible whatever was uploaded. Returns the fixes it made. */
export function safeTheme(t: KioskTheme): { theme: KioskTheme; fixes: string[] } {
  const out = { ...DEFAULT_THEME, ...t };
  const fixes: string[] = [];
  const dark = luminance(out.background) < 0.4;
  if (contrast(out.text, out.background) < 4.5) {
    out.text = dark ? "#ffffff" : "#111111";
    fixes.push("Text was hard to read on the background, so it uses " + (dark ? "white" : "near-black") + ".");
  }
  if (contrast(out.muted, out.background) < 3) {
    out.muted = mixHex(out.text, out.background, 0.35);
    fixes.push("Secondary text was too faint, so it's a softer shade of the text colour.");
  }
  if (contrast(out.accent, out.background) < 2) {
    out.accent = mixHex(out.accent, out.text, 0.45);
    fixes.push("The accent blended into the background, so it's a little stronger.");
  }
  return { theme: out, fixes };
}

/** The variables the kiosk's stage reads (kiosk.module.css). */
export function themeVars(theme: KioskTheme | undefined): Record<string, string> {
  if (!theme) return {};
  const t = safeTheme(theme).theme;
  const dark = luminance(t.background) < 0.4;
  const vars: Record<string, string> = {
    "--k-bg": t.background,
    // The glow behind the model: a little lighter (dark themes) or darker (light themes) than the background.
    "--k-glow": mixHex(t.background, dark ? "#ffffff" : "#000000", dark ? 0.12 : 0.05),
    "--k-surface": t.surface,
    // The kiosk's other panel shades follow the surface: a little lighter for raised keys, darker for overlays.
    "--k-panel": t.surface,
    "--k-panel-2": t.surface,
    "--k-raised": mixHex(t.surface, t.text, 0.1),
    "--k-shade-1": mixHex(t.surface, "#000000", dark ? 0.2 : 0.04),
    "--k-shade-2": mixHex(t.surface, "#000000", dark ? 0.25 : 0.06),
    "--k-shade-3": mixHex(t.surface, "#000000", dark ? 0.45 : 0.3),
    "--k-text": t.text,
    "--k-muted": t.muted,
    "--k-accent": t.accent,
    "--k-on-accent": contrast("#ffffff", t.accent) >= contrast("#111111", t.accent) ? "#ffffff" : "#111827",
  };
  if (t.grid === false) vars["--k-grid"] = "0%";
  if (t.font) vars["--k-font"] = `"${t.font.replace(/"/g, "")}"`;
  if (t.corners === "soft") Object.assign(vars, { "--k-round": "0.5", "--k-pill": "12px" });
  if (t.corners === "square") Object.assign(vars, { "--k-round": "0.12", "--k-pill": "4px" });
  return vars;
}

const SYSTEM_FONTS = /^(system-ui|-apple-system|sans-serif|serif|monospace|arial|helvetica|helvetica neue|inter|georgia|times new roman|verdana|segoe ui|roboto)$/i;

/** Load the theme's font from Google Fonts when it isn't already on the device (no-op on the server). */
export function loadThemeFont(font: string | undefined) {
  if (!font || typeof document === "undefined" || SYSTEM_FONTS.test(font)) return;
  const id = `theme-font-${font.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  if (document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font).replace(/%20/g, "+")}:wght@400;500;600;700;800&display=swap`;
  document.head.appendChild(link);
}

// ---- Reading an uploaded design system ---------------------------------------------------------------------------------

type Token = { path: string; value: string };

/** Every name → value pair in a tokens file: W3C design tokens ($value), Tokens Studio / Style Dictionary (value) or a
 *  plain nested object of names and values. */
function flattenJson(node: unknown, path: string[] = [], out: Token[] = []): Token[] {
  if (node === null || node === undefined) return out;
  if (typeof node === "string" || typeof node === "number") {
    out.push({ path: path.join("."), value: String(node) });
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((x, i) => flattenJson(x, [...path, String(i)], out));
    return out;
  }
  if (typeof node === "object") {
    const o = node as Record<string, unknown>;
    if ("$value" in o || "value" in o) {
      const v = o.$value ?? o.value;
      if (typeof v === "string" || typeof v === "number") out.push({ path: path.join("."), value: String(v) });
      else if (v && typeof v === "object" && !Array.isArray(v) && "fontFamily" in (v as object)) out.push({ path: [...path, "fontFamily"].join("."), value: String((v as { fontFamily: unknown }).fontFamily) });
      else if (Array.isArray(v) && path.join(".").match(/font/i)) out.push({ path: path.join("."), value: String(v[0]) });
      return out;
    }
    for (const [k, v] of Object.entries(o)) if (!k.startsWith("$")) flattenJson(v, [...path, k], out);
  }
  return out;
}

/** CSS custom properties (--name: value) and the first font-family a stylesheet sets. */
function flattenCss(css: string): Token[] {
  const out: Token[] = [];
  for (const m of css.matchAll(/--([\w-]+)\s*:\s*([^;}]+)[;}]/g)) out.push({ path: m[1], value: m[2].trim() });
  const ff = css.match(/(?:^|[;{\s])font-family\s*:\s*([^;}]+)/);
  if (ff) out.push({ path: "font-family", value: ff[1].trim() });
  return out;
}

/** {color.blue.500} references resolved against the other tokens. */
function resolveRefs(tokens: Token[]): Token[] {
  const byPath = new Map(tokens.map((t) => [t.path.toLowerCase(), t.value]));
  const resolve = (v: string, depth = 0): string => {
    const ref = v.match(/^\{([^}]+)\}$/) ?? v.match(/^var\(--([\w-]+)\)$/);
    if (!ref || depth > 6) return v;
    const target = byPath.get(ref[1].toLowerCase());
    return target ? resolve(target, depth + 1) : v;
  };
  return tokens.map((t) => ({ path: t.path, value: resolve(t.value) }));
}

// What each kiosk colour is usually called in a design system, best match first.
const ROLES: Record<"accent" | "background" | "surface" | "text" | "muted", RegExp[]> = {
  accent: [/(^|[.\-_])(primary|brand|accent)([.\-_](500|600|default|base|main|DEFAULT))?$/i, /(primary|brand|accent|action|interactive|highlight)/i],
  background: [/(^|[.\-_])(background|bg|canvas|page)([.\-_](default|base|primary|main))?$/i, /(background|bg|canvas|page)(?!.*(hover|active|accent|primary|brand))/i],
  surface: [/(^|[.\-_])(surface|card|panel|container|elevated|layer)([.\-_](default|base|1|primary|main))?$/i, /(surface|card|panel|container|elevated)/i],
  text: [/(^|[.\-_])(text|foreground|fg|on[.\-_]?background|content)([.\-_](default|base|primary|main))?$/i, /(text|foreground|fg)(?!.*(secondary|muted|subtle|tertiary|disabled|placeholder|inverse|accent|link))/i],
  muted: [/(text|foreground|fg|content)[.\-_]?(secondary|muted|subtle|tertiary)/i, /(muted|secondary|subtle)(?!.*(bg|background|surface))/i],
};

export type ParsedTheme = { theme: Partial<KioskTheme>; found: string[]; colours: number };

/** Read an uploaded design system (JSON tokens or CSS variables): the colours, font and corners the kiosk uses. */
export function parseDesignSystem(name: string, text: string): ParsedTheme {
  let tokens: Token[] = [];
  const trimmed = text.trim();
  if (/\.json$/i.test(name) || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      tokens = flattenJson(JSON.parse(trimmed));
    } catch {
      tokens = flattenCss(text);
    }
  } else tokens = flattenCss(text);
  tokens = resolveRefs(tokens);

  const colours = tokens.map((t) => ({ ...t, hex: toHex(t.value) })).filter((t): t is Token & { hex: string } => !!t.hex);
  const theme: Partial<KioskTheme> = {};
  const found: string[] = [];
  const used = new Set<string>();
  for (const role of Object.keys(ROLES) as (keyof typeof ROLES)[]) {
    for (const re of ROLES[role]) {
      const hit = colours.find((c) => re.test(c.path) && !used.has(c.path) && !/(hover|active|pressed|disabled|focus|border|shadow|overlay)/i.test(c.path));
      if (hit) {
        theme[role] = hit.hex;
        used.add(hit.path);
        found.push(`${THEME_FIELDS.find((f) => f.key === role)?.label}: ${hit.path}`);
        break;
      }
    }
  }
  // A surface wasn't named: a step off the background.
  if (theme.background && !theme.surface) theme.surface = mixHex(theme.background, luminance(theme.background) < 0.4 ? "#ffffff" : "#000000", 0.04);

  const font = tokens.find((t) => /font[.\-_]?(family|families|face)|typeface|(^|[.\-_])font[.\-_]?(sans|body|base|primary|heading)$/i.test(t.path) && !/\d+px|^\d/.test(t.value));
  if (font) {
    const family = font.value.split(",")[0].replace(/["']/g, "").trim();
    if (family && !/^var\(/.test(family)) { theme.font = family; found.push(`Font: ${family}`); }
  }
  const radii = tokens.filter((t) => /radius|rounded|corner/i.test(t.path)).map((t) => (/full|pill|9999|999/i.test(t.value) ? 999 : parseFloat(t.value))).filter((n) => !Number.isNaN(n));
  if (radii.length) {
    const max = Math.max(...radii);
    theme.corners = max >= 999 || max >= 20 ? "round" : max >= 6 ? "soft" : "square";
    found.push(`Corners: ${theme.corners}`);
  }
  return { theme, found, colours: colours.length };
}
