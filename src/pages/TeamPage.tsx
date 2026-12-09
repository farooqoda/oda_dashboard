import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChartCard, ColumnChart } from '../components/charts';
import { MemberLimitsCard } from '../components/Limits';
import { AutopilotDailyCard } from '../components/AutopilotDaily';
import { EmptyState, ErrorState, PageHeader, SkeletonCards } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { guessTimeZone } from '../lib/automation';
import {
  amPlatformAdmin,
  loadActivity,
  loadDaily,
  loadReportClients,
  loadTeam,
  minutesSaved,
  useIsManager,
  type ActivityRow,
  type DailyRow,
  type ReportClient,
  type TeamMember,
} from '../lib/team';
import type { FriendlyError } from '../lib/supabase';
import { loadMyAgencies } from '../lib/agency';

import { DAY, NUM, PRESETS, bucket, hours, pct, preset, sum } from '../lib/teamStats';


// 7 Dec 2026: flag members on an older extension than the newest one seen in the team
function verParts(v: string | null | undefined) {
  return String(v ?? '').split('.').map((x) => parseInt(x, 10) || 0);
}
export function cmpVersion(a: string | null | undefined, b: string | null | undefined) {
  const x = verParts(a), y = verParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
export function latestVersion(rows: { ext_version?: string | null }[]): string | null {
  let best: string | null = null;
  for (const r of rows) if (r.ext_version && (!best || cmpVersion(r.ext_version, best) > 0)) best = r.ext_version;
  return best;
}

function health(m: { ext_version?: string | null; safety_paused_until: string | null; license_status: string | null; expiry_date: string | null; ext_seen_at: string | null; ext_auto: { ms?: boolean } | null; queued: number; failed: number; to_approve: number }, latest?: string | null) {
  const out: { text: string; tone: string }[] = [];
  const now = Date.now();
  if (m.safety_paused_until && new Date(m.safety_paused_until).getTime() > now) out.push({ text: '🛑 Paused (LinkedIn warning)', tone: 'bg-red-100 text-red-900' });
  if (m.license_status && m.license_status !== 'active') out.push({ text: `Licence ${m.license_status}`, tone: 'bg-red-100 text-red-900' });
  else if (m.expiry_date && new Date(m.expiry_date + 'T23:59:59').getTime() < now + 7 * DAY) out.push({ text: `Licence ends ${m.expiry_date}`, tone: 'bg-amber-100 text-amber-900' });
  const seen = m.ext_seen_at ? new Date(m.ext_seen_at).getTime() : 0;
  if (!seen) out.push({ text: 'Extension not seen yet', tone: 'bg-slate-100 text-slate-700' });
  else if (now - seen > 2 * DAY) out.push({ text: `Extension last seen ${Math.floor((now - seen) / DAY)} days ago`, tone: 'bg-amber-100 text-amber-900' });
  if (latest && m.ext_version && cmpVersion(m.ext_version, latest) < 0) {
    out.push({ text: `Old extension v${m.ext_version} (newest v${latest})`, tone: 'bg-amber-100 text-amber-900' });
  }
  if (m.queued && seen && m.ext_auto?.ms !== true) out.push({ text: '⚡ auto-start off', tone: 'bg-amber-100 text-amber-900' });
  if (m.failed) out.push({ text: `${m.failed} failed`, tone: 'bg-red-50 text-red-800' });
  if (m.to_approve) out.push({ text: `${m.to_approve} to approve`, tone: 'bg-sky-100 text-sky-900' });
  if (!out.length) out.push({ text: '✓ OK', tone: 'bg-emerald-100 text-emerald-900' });
  return out;
}

function Pills({ items }: { items: { text: string; tone: string }[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((h) => (
        <span key={h.text} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${h.tone}`}>
          {h.text}
        </span>
      ))}
    </span>
  );
}

function MemberTable({ rows, latest }: { rows: ActivityRow[]; latest?: string | null }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1100px] text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="px-4 py-3 font-medium">Member</th>
            {NUM.map((n) => (
              <th key={n.key} className="px-2 py-3 text-right font-medium" title={n.title}>
                {n.label}
              </th>
            ))}
            <th className="px-2 py-3 text-right font-medium" title="Estimated time it would take by hand">
              Saved
            </th>
            <th className="px-4 py-3 font-medium">Status now</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.client_id + m.user_id} className="border-b border-slate-100 align-top last:border-0">
              <td className="px-4 py-3">
                <p className="font-semibold text-slate-900">{m.email ?? m.user_id}</p>
                <p className="text-xs text-slate-500">
                  {m.last_activity_at ? `Last send ${formatDateTime(m.last_activity_at)}` : 'Nothing sent yet'}
                  {m.ext_version ? ` · v${m.ext_version}` : ''}
                </p>
              </td>
              {NUM.map((n) => (
                <td key={n.key} className="px-2 py-3 text-right tabular-nums">
                  {Number(m[n.key]) || 0}
                </td>
              ))}
              <td className="px-2 py-3 text-right tabular-nums">{hours(minutesSaved(m))}</td>
              <td className="px-4 py-3">
                <Pills items={health(m, latest)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Details for the members chosen in the list (all of them, a few, or one)
// ---------------------------------------------------------------------------
function TeamDetails({
  rows,
  daily,
  admin,
  client,
  showChart,
  showLimits,
  limitUsers,
  latest,
  from,
  to,
  tz,
}: {
  latest?: string | null;
  from: string;
  to: string;
  tz: string;
  rows: ActivityRow[];
  daily: DailyRow[];
  admin: boolean;
  client: string;
  showChart: boolean;
  showLimits: boolean;
  limitUsers?: string[];
}) {
  const total = sum(rows);
  const byClient = new Map<string, ActivityRow[]>();
  for (const r of rows) byClient.set(r.client_id, [...(byClient.get(r.client_id) ?? []), r]);
  const chart = bucket(daily);
  return (
    <>
          <section aria-label="Totals" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="card col-span-2 bg-ink p-4 text-white sm:col-span-1">
              <p className="text-xs text-white/70">Time saved (estimate)</p>
              <p className="text-3xl font-semibold tabular-nums">{hours(minutesSaved(total))}</p>
              <p className="mt-1 text-[11px] text-white/60">{rows.length} {rows.length === 1 ? 'member' : 'members'}{admin && !client && byClient.size > 1 ? ` · ${byClient.size} clients` : ''}</p>
            </div>
            {NUM.map((n) => (
              <div key={n.key} className="card p-3" title={n.title}>
                <p className="text-xs text-slate-500">{n.label}</p>
                <p className="text-2xl font-semibold tabular-nums text-slate-900">{total[n.key] ?? 0}</p>
              </div>
            ))}
          </section>
          <section aria-label="Rates" className="mb-6 grid gap-3 sm:grid-cols-3">
            <div className="card p-3">
              <p className="text-xs text-slate-500">Acceptance rate</p>
              <p className="text-xl font-semibold tabular-nums">{pct(total.accepted, total.invites)}</p>
              <p className="text-[11px] text-slate-500">accepted ÷ invites in this period</p>
            </div>
            <div className="card p-3">
              <p className="text-xs text-slate-500">Reply rate</p>
              <p className="text-xl font-semibold tabular-nums">{pct(total.replies, total.messages + total.accepted)}</p>
              <p className="text-[11px] text-slate-500">replies ÷ (messages + accepted invites)</p>
            </div>
            <div className="card p-3">
              <p className="text-xs text-slate-500">Needs attention now</p>
              <p className="text-xl font-semibold tabular-nums">{(total.failed ?? 0) + (total.to_approve ?? 0)}</p>
              <p className="text-[11px] text-slate-500">
                {total.failed ?? 0} failed · {total.to_approve ?? 0} to approve · {total.queued ?? 0} queued
              </p>
            </div>
          </section>

          {showChart ? (
          <div className="mb-6">
            <ChartCard
              title="Work done per day"
              description="Profiles saved, invites, messages, follow-ups and comments (by day, week or month, depending on the range)"
              columns={['Day', 'Actions']}
              rows={chart}
              emptyMessage="Nothing was done in this period."
            >
              {(w) => <ColumnChart data={chart} width={w} unit="actions" />}
            </ChartCard>
          </div>
          ) : null}

          {[...byClient.entries()].map(([cid, members]) => {
            const t = sum(members);
            return (
              <section key={cid} className="card mb-6" aria-label={`${cid} team`}>
                <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
                  <h2 className="text-base font-semibold text-slate-900">
                    {cid} <span className="text-sm font-normal text-slate-500">· {members.length} {members.length === 1 ? 'member' : 'members'}</span>
                  </h2>
                  <p className="text-xs text-slate-600">
                    {t.invites} invites · {t.messages} messages · {t.followups} follow-ups · {t.replies} replies · <b>{hours(minutesSaved(t))} saved</b>
                  </p>
                </header>
                <MemberTable rows={members} latest={latest} />
              </section>
            );
          })}
          <AutopilotDailyCard from={from} to={to} client={client || null} tz={tz} userIds={limitUsers} />
          {showLimits ? <div id="daily-limits"><MemberLimitsCard client={client} userIds={limitUsers} /></div> : null}
          <p className="text-xs text-slate-500">
            Counts are people, not messages (someone who got two follow-ups counts once). “Status now”, failed, queued and “to approve”
            are right now; everything else is for the dates chosen. Time saved assumes by hand: 3 min a profile, 2 an invite, 3 a
            message or follow-up, 4 a comment or reply, 1 a search result or post, 30 s an engager.
          </p>
    </>
  );
}

const memberKey = (m: ActivityRow) => m.client_id + '|' + m.user_id;

// ---------------------------------------------------------------------------
// The list shown first: one line per member
// ---------------------------------------------------------------------------
function MembersList({
  rows,
  admin,
  onOpen,
  onCombine,
}: {
  rows: ActivityRow[];
  admin: boolean;
  onOpen: (key: string) => void;
  onCombine: (keys: string[] | null) => void;
}) {
  const latest = latestVersion(rows);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const shown = rows.filter((m) => {
    const q = filter.trim().toLowerCase();
    return !q || (m.email ?? m.user_id).toLowerCase().includes(q) || m.client_id.toLowerCase().includes(q);
  });
  const toggle = (k: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const allShownPicked = shown.length > 0 && shown.every((m) => picked.has(memberKey(m)));
  return (
    <section className="card mb-6" aria-label="Team members">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Team members <span className="text-sm font-normal text-slate-500">· {rows.length}</span>
          </h2>
          <p className="text-xs text-slate-500">Open one person, or tick a few and see them together.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="team-filter"
            className="input w-48 py-1.5 text-sm"
            placeholder="Find a member"
            aria-label="Find a member"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button type="button" className="btn-secondary" disabled={picked.size === 0} onClick={() => onCombine([...picked])}>
            See selected together{picked.size ? ` (${picked.size})` : ''}
          </button>
          <button type="button" className="btn-primary" onClick={() => onCombine(null)}>
            See everyone together
          </button>
        </div>
      </header>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label="Select everyone shown"
                  checked={allShownPicked}
                  onChange={() =>
                    setPicked((p) => {
                      const n = new Set(p);
                      for (const m of shown) {
                        if (allShownPicked) n.delete(memberKey(m));
                        else n.add(memberKey(m));
                      }
                      return n;
                    })
                  }
                />
              </th>
              <th className="px-2 py-3 font-medium">Member</th>
              {admin ? <th className="px-2 py-3 font-medium">Client</th> : null}
              <th className="px-2 py-3 text-right font-medium">Invites</th>
              <th className="px-2 py-3 text-right font-medium">Replies</th>
              <th className="px-2 py-3 text-right font-medium">Saved</th>
              <th className="px-2 py-3 font-medium">Status now</th>
              <th className="px-4 py-3">
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => {
              const k = memberKey(m);
              return (
                <tr key={k} className="border-b border-slate-100 align-top last:border-0">
                  <td className="px-4 py-3">
                    <input type="checkbox" aria-label={`Select ${m.email ?? m.user_id}`} checked={picked.has(k)} onChange={() => toggle(k)} />
                  </td>
                  <td className="px-2 py-3">
                    <button type="button" className="text-left font-semibold text-slate-900 underline-offset-2 hover:underline" onClick={() => onOpen(k)}>
                      {m.email ?? m.user_id}
                    </button>
                    <p className="text-xs text-slate-500">
                      {m.last_activity_at ? `Last send ${formatDateTime(m.last_activity_at)}` : 'Nothing sent yet'}
                      {m.ext_version ? ` · v${m.ext_version}` : ''}
                    </p>
                  </td>
                  {admin ? <td className="px-2 py-3 text-xs text-slate-600">{m.client_id}</td> : null}
                  <td className="px-2 py-3 text-right tabular-nums">{Number(m.invites) || 0}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{Number(m.replies) || 0}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{hours(minutesSaved(m))}</td>
                  <td className="px-2 py-3">
                    <Pills items={health(m, latest)} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" className="btn-secondary px-3 py-1 text-xs" onClick={() => onOpen(k)}>
                      Details
                    </button>
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 ? (
              <tr>
                <td colSpan={admin ? 8 : 7} className="px-4 py-6 text-center text-sm text-slate-500">
                  Nobody matches “{filter}”.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export function TeamPage() {
  const manager = useIsManager();
  const tz = useMemo(() => guessTimeZone(), []);
  const [[from, to], setRange] = useState<[string, string]>(() => preset('7'));
  const [presetKey, setPresetKey] = useState('7');
  const [params] = useSearchParams();
  const [client, setClient] = useState<string>(() => params.get('client') ?? '');
  const [clients, setClients] = useState<ReportClient[] | null>(null);
  const [admin, setAdmin] = useState(false);
  const [agencyOn, setAgencyOn] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [error, setError] = useState<FriendlyError | null>(null);
  // v-next: the page opens on the list of members; details for one, a few, or everyone
  const [view, setView] = useState<{ mode: 'list' | 'all' | 'some' | 'one'; keys: string[] }>({ mode: 'list', keys: [] });

  useEffect(() => {
    void loadReportClients().then((r) => {
      if (r.missing) setLegacy(true);
      else if (r.error) setError(r.error);
      else setClients(r.data);
    });
    void amPlatformAdmin().then(setAdmin);
    void loadMyAgencies().then((r) => setAgencyOn(!!r.data?.length));
  }, []);

  const load = useCallback(async () => {
    if (legacy || clients === null || !from || !to || to < from) return;
    setError(null);
    const [a, d] = await Promise.all([loadActivity(from, to, client || null, tz), loadDaily(from, to, client || null, tz)]);
    if (a.error) return setError(a.error);
    setRows(a.data);
    setDaily(d.data ?? []);
  }, [from, to, client, tz, legacy, clients]);
  useEffect(() => {
    void load();
  }, [load]);

  if (legacy) return <LegacyTeamPage />;

  const keys = new Set(view.keys);
  const shownRows = (rows ?? []).filter((m) => view.mode === 'all' || keys.has(memberKey(m)));
  const badRange = !from || !to || to < from;

  return (
    <>
      <PageHeader
        title="Team"
        actions={
          admin ? (
            <div className="flex flex-wrap gap-2">
              <Link to="/agency" className="btn-secondary">
                Agencies
              </Link>
              <Link to="/team/senders" className="btn-secondary">
                Senders health
              </Link>
              <Link to="/team/customers" className="btn-secondary">
                Customers
              </Link>
              <Link to="/team/website-chat" className="btn-secondary">
                Website chat
              </Link>
              <Link to="/team/features" className="btn-secondary">
                Features
              </Link>
              <Link to="/team/manage" className="btn-primary">
                Manage teams
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Link to="/team/senders" className="btn-secondary">
                Senders health
              </Link>
              {agencyOn ? (
                <Link to="/agency" className="btn-primary">
                  Agency workspace
                </Link>
              ) : null}
            </div>
          )
        }
        description={
          admin
            ? 'Admin view: every client and every member. Pick a date range to see how much work Impact Connect did.'
            : 'What each member of your team did on LinkedIn, and anything that needs attention.'
        }
      />

      <div className="card mb-6 flex flex-wrap items-end gap-3 p-4 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">Period</span>
          <select
            className="input py-1.5"
            value={presetKey}
            onChange={(e) => {
              setPresetKey(e.target.value);
              if (e.target.value !== 'custom') setRange(preset(e.target.value));
            }}
          >
            {PRESETS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
            <option value="custom">Custom dates</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">From</span>
          <input
            type="date"
            className="input py-1.5"
            value={from}
            max={to}
            onChange={(e) => {
              setPresetKey('custom');
              setRange([e.target.value, to]);
            }}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">To</span>
          <input
            type="date"
            className="input py-1.5"
            value={to}
            min={from}
            onChange={(e) => {
              setPresetKey('custom');
              setRange([from, e.target.value]);
            }}
          />
        </label>
        {clients && clients.length > 1 ? (
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">Client</span>
            <select className="input py-1.5" value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="">All clients ({clients.length})</option>
              {clients.map((c) => (
                <option key={c.client_id} value={c.client_id}>
                  {c.client_id} · {c.members} {c.members === 1 ? 'member' : 'members'}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="button" className="btn-secondary" onClick={() => void load()} disabled={badRange}>
          Refresh
        </button>
        <span className="text-xs text-slate-500">Days counted in {tz}.</span>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : rows === null ? (
        <SkeletonCards count={3} />
      ) : rows.length === 0 ? (
        <EmptyState title={manager ? 'No team members yet' : 'This page is for managers'}>
          {manager ? 'Members appear here once they join.' : 'Ask your administrator to make you a manager to see your team’s activity.'}
        </EmptyState>
      ) : (
        view.mode === 'list' ? (
          <>
            <MembersList
              rows={rows}
              admin={admin}
              onOpen={(k) => setView({ mode: 'one', keys: [k] })}
              onCombine={(keys) => setView(keys ? { mode: 'some', keys } : { mode: 'all', keys: [] })}
            />
            <p className="mb-6 text-xs text-slate-500">Numbers are for the dates chosen above; “Status now” is right now.</p>
            <AutopilotDailyCard from={from} to={to} client={client || null} tz={tz} />
            <div id="daily-limits">
              <MemberLimitsCard client={client} />
            </div>
          </>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <button type="button" className="btn-secondary" onClick={() => setView({ mode: 'list', keys: [] })}>
                ← Back to the list
              </button>
              <p className="text-sm font-semibold text-slate-900">
                {view.mode === 'all'
                  ? 'Everyone together'
                  : view.mode === 'one'
                    ? (shownRows[0]?.email ?? shownRows[0]?.user_id ?? 'Member')
                    : `${shownRows.length} selected members together`}
              </p>
            </div>
            {view.mode !== 'all' ? (
              <p className="mb-4 text-xs text-slate-500">The day-by-day chart is on the “Everyone together” view.</p>
            ) : null}
            <TeamDetails
              latest={latestVersion(rows)}
              from={from}
              to={to}
              tz={tz}
              rows={shownRows}
              daily={daily}
              admin={admin}
              client={client}
              showChart={view.mode === 'all'}
              showLimits
              limitUsers={view.mode === 'all' ? undefined : shownRows.map((m) => m.user_id)}
            />
          </>
        )
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Before the Batch C2 database step: the 7-day manager view
// ---------------------------------------------------------------------------
function LegacyTeamPage() {
  const manager = useIsManager();
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const load = useCallback(async () => {
    setError(null);
    const r = await loadTeam(days);
    if (r.error) setError(r.error);
    else setRows(r.data);
  }, [days]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <>
      <PageHeader
        title="Team"
        description="What each member of your team did on LinkedIn, and anything that needs attention."
        actions={
          <select className="input py-1" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            <option value={1}>Today</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        }
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : rows === null ? (
        <SkeletonCards count={3} />
      ) : rows.length === 0 ? (
        <EmptyState title={manager ? 'No team members yet' : 'This page is for managers'}>
          {manager ? 'Members appear here once they join.' : 'Ask your administrator to make you a manager to see your team’s activity.'}
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">Member</th>
                {(['invites', 'messages', 'followups', 'accepted', 'replies', 'replies_sent', 'queued'] as const).map((k) => (
                  <th key={k} className="px-2 py-3 text-right font-medium">
                    {k.replace('_', ' ')}
                  </th>
                ))}
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.user_id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="px-4 py-3 font-semibold text-slate-900">{m.email ?? m.user_id}</td>
                  {(['invites', 'messages', 'followups', 'accepted', 'replies', 'replies_sent', 'queued'] as const).map((k) => (
                    <td key={k} className="px-2 py-3 text-right tabular-nums">
                      {Number(m[k]) || 0}
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <Pills items={health(m)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
