"use client";

import { registerAnnouncer } from "./announce";

/** The site's one live region (see announce.ts). It keeps its last message, so VoiceOver can find it again. */
export default function Announcer() {
  return <div ref={registerAnnouncer} className="sr-only" role="status" aria-live="polite" aria-atomic="true" />;
}
