// What one visitor did at the kiosk. Shared with staff when they ask for a team member, and
// included with the brochure when they leave their details. Cleared when they walk away.

import { PAGE_LABEL, TOPICS } from "./product";

export type LeadMethod = "phone" | "email";
/** Why the visitor left their details: the brochure, a team member now, or a follow-up later. */
export type LeadKind = "brochure" | "team" | "contact";

export type Session = {
  start: number; // ms timestamp when the visitor started interacting
  time: Record<string, number>; // ms spent on each topic
  picked: string[]; // topics opened, in order
  pricing: boolean; // wants a pricing follow-up
  name: string;
  email: string;
  company: string;
  questions: string; // anything they want the team to know (contact form)
  sent: LeadMethod | null; // brochure requested via
  contacted: boolean; // left their details for a follow-up
  staffAsked: number | null; // when they asked for a team member
  staff: number; // which team member is coming (index into STAFF)
  staffAccepted: boolean;
  zoomed: string[]; // parts the visitor zoomed in on
  partMs: Record<string, number>; // ms spent pointing at (or zoomed in on) each part of the model
};

export const newSession = (): Session => ({
  start: 0,
  time: {},
  picked: [],
  pricing: true,
  name: "",
  email: "",
  company: "",
  questions: "",
  sent: null,
  contacted: false,
  staffAsked: null,
  staff: 0,
  staffAccepted: false,
  zoomed: [],
  partMs: {},
});

// ---- Insights: what a visitor was most interested in -----------------------------------------------------------
const PART_MIN_MS = 1500; // pointing at a part this long counts as looking at it
const ZOOM_BONUS_MS = 8000; // zooming in on a part counts as this much extra looking

/** Time per kiosk page (Overview, Parts, Key specs), most first. */
export const pageTimes = (topicMs: Record<string, number>) => {
  const by: Record<string, number> = {};
  for (const [id, ms] of Object.entries(topicMs)) {
    if (id.startsWith("part:")) continue;
    const page = PAGE_LABEL[id] ?? id;
    by[page] = (by[page] ?? 0) + ms;
  }
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
};

/** How much a visitor looked at each part (pointing time, plus a bonus for zooming in), most first. */
export const partInterest = (partMs: Record<string, number>, zoomed: string[]) => {
  const by: Record<string, number> = { ...partMs };
  for (const p of zoomed) by[p] = (by[p] ?? 0) + ZOOM_BONUS_MS;
  return Object.entries(by).filter(([, ms]) => ms >= PART_MIN_MS).sort((a, b) => b[1] - a[1]);
};

/** The tags on a lead: the pages the visitor spent longest on (up to 2) and the parts they looked at most (up to 3). */
export const interestTags = (s: Pick<Session, "time" | "partMs" | "zoomed">) => [
  ...pageTimes(s.time).filter(([, ms]) => ms >= READ_MS).slice(0, 2).map(([p]) => p),
  ...partInterest(s.partMs, s.zoomed).slice(0, 3).map(([p]) => p),
];

// A topic counts as explored once it was opened on purpose or read for a few seconds.
const READ_MS = 3000;
export const exploredTopics = (s: Session) =>
  TOPICS.filter((t) => s.picked.includes(t.id) || (s.time[t.id] ?? 0) >= READ_MS).sort(
    (a, b) => order(s, a.id) - order(s, b.id),
  );
const order = (s: Session, id: string) => {
  const i = s.picked.indexOf(id);
  return i < 0 ? 99 : i;
};

export const longestTopic = (s: Session) => {
  let best: (typeof TOPICS)[number] | null = null;
  for (const t of TOPICS) if ((s.time[t.id] ?? 0) >= READ_MS && (!best || s.time[t.id] > s.time[best.id])) best = t;
  return best;
};

export const minutesAt = (s: Session, now: number) => {
  if (!s.start) return "—";
  const m = Math.round((now - s.start) / 60000);
  return m < 1 ? "Under 1 min" : `${m} min`;
};

// Leads: a booth's kiosk sends them to the business's account (deleted after the business's retention period). A kiosk
// with no booth (the open demo) keeps them in this browser only.
export const LEADS_KEY = "playform.leads";
export const VISITS_KEY = "playform.visits";
export function saveLead(s: Session, method: LeadMethod, kind: LeadKind = "brochure", booth: string | null = null) {
  const contact = method === "email" ? s.email.trim() : "";
  const lead = {
    at: new Date().toISOString(),
    kind,
    method,
    name: method === "email" ? s.name || null : null,
    // The contact field takes an email address or (on "Leave contact info") a phone number.
    email: contact.includes("@") ? contact : null,
    phone: contact && !contact.includes("@") ? contact : null,
    questions: s.questions || null,
    company: s.company || null,
    // What they were most interested in: their longest pages and the parts they looked at most (Insights shows these
    // as tags on the lead). Without any, the topics they opened.
    explored: interestTags(s).length ? interestTags(s) : exploredTopics(s).map((t) => t.short),
  };
  if (booth) {
    fetch("/api/leads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...lead, booth }), keepalive: true }).catch(() => {});
    return;
  }
  try {
    const leads = JSON.parse(localStorage.getItem(LEADS_KEY) ?? "[]");
    leads.push({ ...lead, pricing: s.pricing });
    localStorage.setItem(LEADS_KEY, JSON.stringify(leads));
  } catch {
    // Storage blocked: the confirmation still shows; nothing to recover for a prototype.
  }
}

/** A booth's kiosk records what each visitor did (no names or contact details) when they leave. */
export function saveVisit(s: Session, booth: string | null) {
  if (!s.start) return;
  // Time on each part goes in with the pages' times, as "part:<name>" (no new database column needed).
  const topicMs: Record<string, number> = { ...s.time };
  for (const [p, ms] of Object.entries(s.partMs)) if (ms >= PART_MIN_MS) topicMs[`part:${p}`.slice(0, 40)] = ms;
  if (!booth) {
    // The open demo (no booth): kept in this browser, so the editor's Insights here can show it.
    try {
      // One entry per visit, updated while it goes on (the kiosk saves it every few seconds, so Insights is live).
      const started = new Date(s.start).toISOString();
      const visits = (JSON.parse(localStorage.getItem(VISITS_KEY) ?? "[]") as Record<string, unknown>[]).filter((v) => v.started_at !== started);
      visits.push({ started_at: started, ended_at: new Date().toISOString(), topic_ms: topicMs, zoomed_parts: s.zoomed, left_lead: s.contacted || !!s.sent, asked_for_team: !!s.staffAsked });
      localStorage.setItem(VISITS_KEY, JSON.stringify(visits.slice(-500)));
    } catch {
      /* storage blocked */
    }
    return;
  }
  const body = JSON.stringify({
    booth,
    startedAt: s.start,
    topicMs,
    topics: s.picked,
    zoomedParts: s.zoomed,
    leftLead: s.contacted || !!s.sent,
    askedForTeam: !!s.staffAsked,
  });
  if (!navigator.sendBeacon?.("/api/visits", body)) fetch("/api/visits", { method: "POST", body, keepalive: true }).catch(() => {});
}
