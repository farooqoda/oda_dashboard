import { useEffect, useMemo, useState } from 'react';
import { Card, InlineError } from './ui';
import { loadApDaily, type ApDailyRow } from '../lib/team';
import type { FriendlyError } from '../lib/supabase';

const NUMS: { key: 'posts' | 'people' | 'leads' | 'synced'; label: string; title: string }[] = [
  { key: 'posts', label: 'Posts found', title: 'Posts Autopilot found for the signals' },
  { key: 'people', label: 'People', title: 'People collected from those posts (likes and comments)' },
  { key: 'leads', label: 'Leads added', title: 'People added to the lead list' },
  { key: 'synced', label: 'Synced', title: 'Leads whose LinkedIn profile was read' },
];
const fmtTime = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Team page: how long Autopilot ran for each member, and what it produced, per day. */
export function AutopilotDailyCard({
  from,
  to,
  client,
  tz,
  userIds,
}: {
  from: string;
  to: string;
  client: string | null;
  tz: string;
  userIds?: string[];
}) {
  const [rows, setRows] = useState<ApDailyRow[] | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [missing, setMissing] = useState(false);
  const [byDay, setByDay] = useState(false);
  useEffect(() => {
    if (!from || !to || to < from) return;
    let live = true;
    setRows(null);
    setError(null);
    void loadApDaily(from, to, client, tz).then((r) => {
      if (!live) return;
      if (r.missing) setMissing(true);
      else if (r.error) setError(r.error);
      else setRows(r.data);
    });
    return () => {
      live = false;
    };
  }, [from, to, client, tz]);

  const shown = useMemo(() => (rows ?? []).filter((r) => !userIds || userIds.includes(r.user_id)), [rows, userIds]);
  const perMember = useMemo(() => {
    const m = new Map<string, ApDailyRow & { days: number }>();
    for (const r of shown) {
      const k = r.client_id + '|' + r.user_id;
      const t = m.get(k) ?? { ...r, run_minutes: 0, runs: 0, posts: 0, people: 0, leads: 0, synced: 0, days: 0 };
      t.run_minutes += r.run_minutes;
      t.runs += r.runs;
      t.posts += r.posts;
      t.people += r.people;
      t.leads += r.leads;
      t.synced += r.synced;
      if (r.runs || r.posts || r.people || r.leads) t.days += 1;
      m.set(k, t);
    }
    return [...m.values()].sort((a, b) => b.leads - a.leads || b.run_minutes - a.run_minutes);
  }, [shown]);

  if (missing) return null;
  return (
    <Card
      title="Autopilot per member"
      description="How long Autopilot ran for each member and what it found, for the dates chosen above."
      className="mb-6"
    >
      {error ? (
        <InlineError error={error} title="Could not load Autopilot activity" />
      ) : rows === null ? (
        <span className="skeleton inline-block h-4 w-48" />
      ) : perMember.length === 0 ? (
        <p className="text-sm text-slate-500">Autopilot did not run for these members in this period.</p>
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm" aria-label="Autopilot per member">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-medium">Member</th>
                  <th className="px-2 py-2 text-right font-medium" title="Time Autopilot spent searching LinkedIn (recorded from 7 Dec 2026)">
                    Run time
                  </th>
                  <th className="px-2 py-2 text-right font-medium" title="Searches run (one per signal)">
                    Runs
                  </th>
                  {NUMS.map((n) => (
                    <th key={n.key} className="px-2 py-2 text-right font-medium" title={n.title}>
                      {n.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {perMember.map((m) => (
                  <tr key={m.client_id + m.user_id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2">
                      <p className="font-semibold text-slate-900">{m.email ?? m.user_id}</p>
                      <p className="text-xs text-slate-500">
                        {m.client_id} · active on {m.days} {m.days === 1 ? 'day' : 'days'}
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtTime(m.run_minutes)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.runs}</td>
                    {NUMS.map((n) => (
                      <td key={n.key} className="px-2 py-2 text-right tabular-nums">
                        {m[n.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn-ghost px-0 text-sm" onClick={() => setByDay((v) => !v)}>
            {byDay ? 'Hide day by day' : 'Show day by day'}
          </button>
          {byDay ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm" aria-label="Autopilot day by day">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="px-4 py-2 font-medium">Day</th>
                    <th className="px-2 py-2 font-medium">Member</th>
                    <th className="px-2 py-2 text-right font-medium">Run time</th>
                    <th className="px-2 py-2 text-right font-medium">Runs</th>
                    {NUMS.map((n) => (
                      <th key={n.key} className="px-2 py-2 text-right font-medium">
                        {n.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.day + r.client_id + r.user_id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2 tabular-nums">{r.day}</td>
                      <td className="px-2 py-2">{r.email ?? r.user_id}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{fmtTime(r.run_minutes)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{r.runs}</td>
                      {NUMS.map((n) => (
                        <td key={n.key} className="px-2 py-2 text-right tabular-nums">
                          {r[n.key]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="text-xs text-slate-500">
            Run time is recorded from 7 Dec 2026; earlier days show what Autopilot found, with 0 min. Days are counted in {tz}.
          </p>
        </div>
      )}
    </Card>
  );
}
