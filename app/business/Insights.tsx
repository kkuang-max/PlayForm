"use client";

// The editor's Visitor insights page: what visitors did at the kiosk, so the business learns what people care about.
// How many came, how long they stayed, how many left their details or asked for the team; which pages held them
// longest; which parts they looked at most (pointing at a part, or zooming in on it); and every lead, tagged with what
// that visitor was most interested in. Real visits come from this browser's open kiosk (playform.space without a
// booth link) and, when signed in, from the account's booth kiosks. Until there are any, a clearly labelled sample
// shows what the page will look like, built from this demo's own parts.

import { useEffect, useMemo, useState } from "react";
import { supabase, supabaseEnabled } from "@/lib/supabase";
import { LEADS_KEY, VISITS_KEY, pageTimes, partInterest } from "@/lib/session";
import styles from "./Insights.module.css";

type Visit = { started_at: string; ended_at: string; topic_ms: Record<string, number>; zoomed_parts?: string[]; left_lead: boolean; asked_for_team?: boolean };
type Lead = { at: string; kind: string; name: string | null; email: string | null; phone: string | null; company: string | null; questions?: string | null; explored: string[] };

const PAGES = new Set(["Overview", "Parts", "Key specs"]);
const KIND: Record<string, string> = { brochure: "Brochure", team: "Talk to the team", contact: "Contact form" };

const local = <T,>(key: string): T[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** A believable sample, from this demo's own part names, for before any real visits. */
function sample(parts: string[]): { visits: Visit[]; leads: Lead[] } {
  const names = parts.length ? parts.slice(0, 6) : ["Housing", "Main gear", "Crankshaft", "Piston", "Air inlet"];
  const weight = [1, 0.75, 0.55, 0.4, 0.3, 0.2];
  const visits: Visit[] = Array.from({ length: 42 }, (_, i) => {
    const r = (n: number) => ((i * 9301 + n * 49297) % 233280) / 233280; // steady pseudo-random
    const topic_ms: Record<string, number> = { what: 20000 + r(1) * 40000, how: 25000 + r(2) * 70000, specs: 8000 + r(3) * 30000 };
    names.forEach((p, k) => { if (r(k + 4) < weight[k]) topic_ms[`part:${p}`] = 2000 + r(k + 10) * 14000 * weight[k]; });
    const start = Date.now() - (i + 1) * 47 * 60000;
    const total = Object.entries(topic_ms).filter(([k]) => !k.startsWith("part:")).reduce((a, [, v]) => a + v, 0);
    return { started_at: new Date(start).toISOString(), ended_at: new Date(start + total + 15000).toISOString(), topic_ms, zoomed_parts: r(20) < 0.45 ? [names[Math.floor(r(21) * Math.min(3, names.length))]] : [], left_lead: r(22) < 0.28, asked_for_team: r(23) < 0.12 };
  });
  const at = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
  const leads: Lead[] = [
    { at: at(1), kind: "contact", name: "Sam Patel", email: "sam.patel@northwind.io", phone: null, company: "Northwind", explored: ["Parts", "Key specs", names[0], names[2] ?? names[0]] },
    { at: at(3), kind: "brochure", name: "Ana Ruiz", email: "ana@fieldlab.co", phone: null, company: "Field Lab", explored: ["Parts", names[1] ?? names[0]] },
    { at: at(5), kind: "team", name: "Jordan Lee", email: null, phone: "(412) 555-0199", company: null, explored: ["Overview", "Key specs"] },
    { at: at(26), kind: "contact", name: null, email: "m.chen@acme.com", phone: null, company: "Acme", explored: ["Parts", names[0], names[3] ?? names[1] ?? names[0]] },
  ];
  return { visits, leads };
}

const mins = (ms: number) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60000).toFixed(1)} min`);
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const nice = (part: string) => part.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default function Insights({ width, height, userId, partNames }: { width: number; height: number; userId: string | null; partNames: string[] }) {
  const [real, setReal] = useState<{ visits: Visit[]; leads: Lead[] } | null>(null);

  useEffect(() => {
    let live = true;
    let account: { visits: Visit[]; leads: Lead[] } = { visits: [], leads: [] };
    // This browser's kiosk (the open demo) plus the account's booths, newest leads first.
    const show = () => {
      const visits: Visit[] = [...local<Visit>(VISITS_KEY), ...account.visits];
      const leads: Lead[] = [...local<Lead>(LEADS_KEY).map((l) => ({ ...l, explored: l.explored ?? [] })), ...account.leads];
      if (live) setReal({ visits, leads: leads.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) });
    };
    // Live: a kiosk open in another tab of this browser updates it as the visitor goes (and every few seconds anyway).
    window.addEventListener("storage", show);
    const tick = setInterval(show, 4000);
    (async () => {
      const visits: Visit[] = [];
      const leads: Lead[] = [];
      if (userId && supabaseEnabled) {
        const sb = supabase();
        const [v, l] = await Promise.all([
          sb.from("visits").select("started_at, ended_at, topic_ms, zoomed_parts, left_lead, asked_for_team").order("ended_at", { ascending: false }).limit(1000),
          sb.from("leads").select("created_at, kind, name, email, phone, company, questions, explored").order("created_at", { ascending: false }).limit(200),
        ]);
        visits.push(...((v.data ?? []) as Visit[]));
        leads.push(...((l.data ?? []) as (Omit<Lead, "at"> & { created_at: string })[]).map((x) => ({ ...x, at: x.created_at, explored: x.explored ?? [] })));
      }
      account = { visits, leads };
      show();
    })().catch(show);
    show();
    return () => {
      live = false;
      window.removeEventListener("storage", show);
      clearInterval(tick);
    };
  }, [userId]);

  const isSample = !!real && real.visits.length === 0 && real.leads.length === 0;
  const data = useMemo(() => (real ? (isSample ? sample(partNames) : real) : null), [real, isSample, partNames]);

  const stats = useMemo(() => {
    if (!data) return null;
    const { visits, leads } = data;
    const n = visits.length;
    const durations = visits.map((v) => Math.max(Date.parse(v.ended_at) - Date.parse(v.started_at), 0)).filter((d) => d > 0 && d < 3600000);
    const pages: Record<string, number> = {};
    const partMs: Record<string, number> = {};
    const zoomed: string[] = [];
    for (const v of visits) {
      for (const [p, ms] of pageTimes(v.topic_ms)) pages[p] = (pages[p] ?? 0) + ms;
      for (const [k, ms] of Object.entries(v.topic_ms)) if (k.startsWith("part:")) partMs[k.slice(5)] = (partMs[k.slice(5)] ?? 0) + ms;
      zoomed.push(...(v.zoomed_parts ?? []));
    }
    const pageList = Object.entries(pages).sort((a, b) => b[1] - a[1]);
    const partList = partInterest(partMs, zoomed).slice(0, 6);
    return {
      n,
      avg: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
      leadRate: n ? visits.filter((v) => v.left_lead).length / n : 0,
      team: visits.filter((v) => v.asked_for_team).length,
      leads: leads.length,
      pageList,
      pageTop: pageList[0]?.[1] ?? 1,
      pageAvg: (ms: number) => (n ? ms / n : 0),
      partList,
      partTop: partList[0]?.[1] ?? 1,
      zoomCount: (p: string) => zoomed.filter((z) => z === p).length,
    };
  }, [data]);

  return (
    <div className={styles.insights} style={{ width, height }}>
      <header className={styles.head}>
        <h2>Visitor insights</h2>
        {data && (
          <span className={styles.source} data-sample={isSample ? "" : undefined}>
            {isSample ? "Sample data · real visits replace it as people use your kiosk" : `${userId ? "Your booths and this browser's kiosk" : "This browser's kiosk"} · ${stats?.n ?? 0} visits`}
          </span>
        )}
      </header>

      {!data || !stats ? (
        <p className={styles.loading}>Loading insights…</p>
      ) : (
        <div className={styles.body}>
          <div className={styles.kpis}>
            <div><b>{stats.n}</b><span>Visitors</span></div>
            <div><b>{stats.avg ? mins(stats.avg) : "—"}</b><span>Average time at the kiosk</span></div>
            <div><b>{Math.round(stats.leadRate * 100)}%</b><span>Left their details</span></div>
            <div><b>{stats.team}</b><span>Asked for the team</span></div>
          </div>

          <div className={styles.cols}>
            <section className={styles.card}>
              <h3>Time on each page</h3>
              <p className={styles.hint}>Average per visitor</p>
              {stats.pageList.length ? stats.pageList.map(([p, ms]) => (
                <div key={p} className={styles.bar}>
                  <span className={styles.barLabel}>{p}</span>
                  <span className={styles.track}><span style={{ width: `${(ms / stats.pageTop) * 100}%` }} /></span>
                  <span className={styles.barValue}>{mins(stats.pageAvg(ms))}</span>
                </div>
              )) : <p className={styles.empty}>No pages visited yet.</p>}
            </section>

            <section className={styles.card}>
              <h3>Most explored parts</h3>
              <p className={styles.hint}>Time pointing at each part, plus zooming in</p>
              {stats.partList.length ? stats.partList.map(([p, ms], i) => (
                <div key={p} className={styles.bar}>
                  <span className={styles.barLabel}><i>{i + 1}</i>{nice(p)}</span>
                  <span className={styles.track}><span style={{ width: `${(ms / stats.partTop) * 100}%` }} /></span>
                  <span className={styles.barValue}>{stats.zoomCount(p) ? `${stats.zoomCount(p)} zoom${stats.zoomCount(p) > 1 ? "s" : ""}` : mins(ms)}</span>
                </div>
              )) : <p className={styles.empty}>No parts explored yet.</p>}
            </section>
          </div>

          <section className={styles.card}>
            <h3>Leads <span className={styles.count}>{stats.leads}</span></h3>
            <p className={styles.hint}>Each visitor who left their details, with what they were most interested in</p>
            {data.leads.length ? (
              <div className={styles.leads}>
                <div className={styles.leadHead} aria-hidden="true"><span>Who</span><span>Wants</span><span>Interested in</span><span>When</span></div>
                {data.leads.slice(0, 50).map((l, i) => (
                  <div key={i} className={styles.lead} title={l.questions ?? undefined}>
                    <span className={styles.who}>
                      <b>{l.name || "Anonymous visitor"}</b>
                      <span>{[l.email || l.phone, l.company].filter(Boolean).join(" · ") || "No contact details"}</span>
                    </span>
                    <span className={styles.kind}>{KIND[l.kind] ?? l.kind}</span>
                    <span className={styles.tags}>
                      {l.explored.length ? l.explored.map((t) => <em key={t} data-page={PAGES.has(t) ? "" : undefined}>{PAGES.has(t) ? t : nice(t)}</em>) : <span className={styles.empty}>—</span>}
                    </span>
                    <span className={styles.when}>{ago(l.at)}</span>
                  </div>
                ))}
              </div>
            ) : <p className={styles.empty}>No leads yet. When a visitor leaves their details, they show here with what they explored.</p>}
          </section>
        </div>
      )}
    </div>
  );
}
