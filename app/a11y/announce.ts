// One polite live region for the whole site (mounted once, empty, by <Announcer/> in the root layout). Anything that
// should be spoken without moving focus goes through announce(): VoiceOver hears it, nobody sees it.
let region: HTMLElement | null = null;
let last = { text: "", at: 0 };
let timer: ReturnType<typeof setTimeout> | undefined;

export function registerAnnouncer(el: HTMLElement | null) {
  region = el;
}

/** Speak a short message once, politely. The same text within 2 s is dropped unless `force` (e.g. a key echo). */
export function announce(text: string, opts: { force?: boolean } = {}) {
  const t = text.trim();
  if (!region || !t) return;
  const now = Date.now();
  if (!opts.force && t === last.text && now - last.at < 2000) return;
  last = { text: t, at: now };
  clearTimeout(timer);
  region.textContent = ""; // clear first so the same text is spoken again
  timer = setTimeout(() => { if (region) region.textContent = t; }, 60);
}
