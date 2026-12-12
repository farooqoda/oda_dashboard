import { useCallback, useEffect, useState } from 'react';
import { Card, InlineError } from './ui';
import { assignList, loadListMembers, type ListMember } from '../lib/lists';
import type { FriendlyError } from '../lib/supabase';

/**
 * Team lead / agency admin: hand the list's people to members and follow each member's progress.
 * A person is given to one member only in the whole workspace; people who are already someone's lead stay with them.
 */
export function ListTeam({ listId, unassigned, onChanged, members, setMembers, tick, givenOpen = 0, onTakeBackAll }: {
  listId: string;
  tick: number;
  /** people of this list given to a member and not synced or contacted yet */
  givenOpen?: number;
  onTakeBackAll?: () => Promise<void>;
  unassigned: number;
  onChanged: () => void;
  members: ListMember[] | null;
  setMembers: (m: ListMember[]) => void;
}) {
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const r = await loadListMembers(listId);
    if (r.error) return setErr(r.error);
    setErr(null);
    setMembers(r.data ?? []);
    setPicked((p) => (p.size ? p : new Set((r.data ?? []).filter((m) => !m.pending).map((m) => m.member_id))));
  }, [listId, setMembers]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  const share = async () => {
    const who = (members ?? []).filter((m) => picked.has(m.member_id)).map((m) => m.email ?? 'member').join(', ');
    if (!window.confirm(`Give ${unassigned} ${unassigned === 1 ? 'person' : 'people'} of this list to ${who}?\n\nThey land in each member\u2019s People Search${queue ? ', picked for syncing' : ''}, and the members get an email. You can take back the ones not synced yet.`)) return;
    setBusy(true);
    setErr(null);
    const r = await assignList(listId, { members: [...picked], queue });
    setBusy(false);
    if (r.error) return setErr(r.error);
    const per = Object.entries(r.data.per_member)
      .map(([id, n]) => `${members?.find((m) => m.member_id === id)?.email ?? 'member'}: ${n}`)
      .join(', ');
    setNote(`${r.data.assigned} handed out${per ? ` (${per})` : ''}.${r.data.skipped ? ` ${r.data.skipped} skipped — already with a member or already a lead.` : ''}`);
    onChanged();
    void load();
  };

  const totalQuota = (members ?? []).filter((m) => picked.has(m.member_id)).reduce((a, m) => a + m.daily_quota, 0);
  return (
    <Card title="👥 Team" description="Hand this list to your members. Each person goes to one member only, in the whole workspace; it lands in that member’s People Search, and their extension syncs and contacts it within their own LinkedIn limits. Members get an email within about 15 minutes.">
      {err ? <div className="mb-3"><InlineError error={err} title="Something went wrong" /></div> : null}
      {note ? <p className="mb-3 text-sm text-emerald-700">{note}</p> : null}
      {!members ? (
        <p className="text-sm text-slate-500">Loading members…</p>
      ) : members.length === 0 ? (
        <p className="text-sm text-slate-500">This workspace has no members yet. Add them on the Team page, or move this list to your team’s workspace (Move, at the top).</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="w-10 px-3 py-2"><span className="sr-only">Share with</span></th>
                  <th className="px-2 py-2 font-medium">Member</th>
                  <th className="px-2 py-2 text-right font-medium" title="Invites and messages per day (their limit)">Daily limit</th>
                  <th className="px-2 py-2 text-right font-medium">Sent today</th>
                  <th className="px-2 py-2 text-right font-medium" title="Given to them in any list and not contacted yet">Waiting with them</th>
                  <th className="px-2 py-2 text-right font-medium">From this list</th>
                  <th className="px-2 py-2 text-right font-medium">Synced</th>
                  <th className="px-2 py-2 text-right font-medium">Contacted</th>
                  <th className="px-2 py-2 text-right font-medium">Accepted</th>
                  <th className="px-3 py-2 text-right font-medium">Replied</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => m.pending ? (
                  <tr key={'pending-' + m.email} className="border-b border-slate-100 text-slate-400 last:border-0">
                    <td className="px-3 py-2" />
                    <td className="px-2 py-2" colSpan={9}>
                      {m.email} <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">invited, not signed up yet</span>
                      <span className="ml-2 text-[11px]">Leads can be given once they create their account with this email.</span>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.member_id} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">
                      <input type="checkbox" aria-label={`Share with ${m.email ?? m.member_id}`} checked={picked.has(m.member_id)}
                        onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(m.member_id)) n.delete(m.member_id); else n.add(m.member_id); return n; })} />
                    </td>
                    <td className="px-2 py-2 font-medium text-slate-900">
                      {m.email ?? m.member_id}
                      {m.assigned === 0 && m.open_assigned === 0 ? <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-900">free</span> : null}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.daily_quota}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.invites_today}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.open_assigned}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{m.assigned}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.synced}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.contacted}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{m.accepted}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.replied}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <button type="button" className="btn-primary" disabled={busy || !unassigned || picked.size === 0} onClick={() => void share()}>
              {busy ? 'Handing out…' : `Share the ${unassigned} not given out yet among ${picked.size} ${picked.size === 1 ? 'member' : 'members'}`}
            </button>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={queue} onChange={(e) => setQueue(e.target.checked)} />
              Pick them for syncing right away
            </label>
            {onTakeBackAll && givenOpen > 0 ? (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
                if (!window.confirm(`Take back all ${givenOpen} ${givenOpen === 1 ? 'person' : 'people'} of this list that members have not synced or contacted yet?`)) return;
                setBusy(true);
                void onTakeBackAll().then(() => { setBusy(false); void load(); });
              }}>
                Take back all not synced yet ({givenOpen})
              </button>
            ) : null}
            <span className="text-xs text-slate-500">
              Shared by each member’s daily limit{totalQuota ? ` (${totalQuota} a day together)` : ''}; commenters go first. To give certain people to one member, tick them in the list below.
            </span>
          </div>
        </>
      )}
    </Card>
  );
}
