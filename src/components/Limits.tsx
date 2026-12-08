import { useCallback, useEffect, useState } from 'react';
import { Card, InlineError } from './ui';
import {
  COMMENT_HOUR_RANGE,
  COMMENT_RANGE,
  INVITE_RANGE,
  REPLY_RANGE,
  ENGAGERS_RANGE,
  loadMemberLimits,
  loadMyLimits,
  resetText,
  saveCommentHourly,
  saveMemberLimits,
  saveReplyLimit,
  saveEngagersLimit,
  validLimit,
  type MemberLimit,
  type MyLimits,
} from '../lib/limits';
import type { FriendlyError } from '../lib/supabase';

// ---------------------------------------------------------------------------
// Team page: the admin / manager sets each member's daily limits
// ---------------------------------------------------------------------------
function LimitRow({ m, onSaved }: { m: MemberLimit; onSaved: (m: MemberLimit) => void }) {
  const [inv, setInv] = useState(String(m.invite_quota));
  const [com, setCom] = useState(String(m.comment_limit));
  const hasHourly = typeof m.comment_hourly_limit === 'number';
  const [hr, setHr] = useState(String(m.comment_hourly_limit ?? 10));
  const hasReply = typeof m.reply_limit === 'number';
  const [rep, setRep] = useState(String(m.reply_limit ?? 20));
  const hasEng = typeof m.engagers_limit === 'number';
  const [eng, setEng] = useState(String(m.engagers_limit ?? 400));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [saved, setSaved] = useState(false);
  const i = validLimit(inv, INVITE_RANGE);
  const c = validLimit(com, COMMENT_RANGE);
  const h = hasHourly ? validLimit(hr, COMMENT_HOUR_RANGE) : 10;
  const rp = hasReply ? validLimit(rep, REPLY_RANGE) : 20;
  const eg = hasEng ? validLimit(eng, ENGAGERS_RANGE) : 400;
  const hourDirty = hasHourly && hr !== String(m.comment_hourly_limit);
  const replyDirty = hasReply && rep !== String(m.reply_limit);
  const engDirty = hasEng && eng !== String(m.engagers_limit);
  const dayDirty = inv !== String(m.invite_quota) || com !== String(m.comment_limit);
  const dirty = dayDirty || hourDirty || replyDirty || engDirty;
  const who = m.email ?? m.user_id;

  const save = async () => {
    if (i === null || c === null || h === null || rp === null || eg === null) return;
    setBusy(true);
    setErr(null);
    setSaved(false);
    const e = dayDirty ? await saveMemberLimits(m.user_id, i, c) : null;
    const e2 = !e && hourDirty ? await saveCommentHourly(m.user_id, h) : null;
    const e3 = !e && !e2 && replyDirty ? await saveReplyLimit(m.user_id, rp) : null;
    const e4 = !e && !e2 && !e3 && engDirty ? await saveEngagersLimit(m.user_id, eg) : null;
    setBusy(false);
    if (e || e2 || e3 || e4) return setErr((e || e2 || e3 || e4)!);
    setSaved(true);
    onSaved({ ...m, invite_quota: i, comment_limit: c, ...(hasHourly ? { comment_hourly_limit: h } : {}), ...(hasReply ? { reply_limit: rp } : {}), ...(hasEng ? { engagers_limit: eg } : {}) });
  };

  return (
    <tr className="border-b border-slate-100 align-top last:border-0">
      <td className="px-4 py-3">
        <p className="font-semibold text-slate-900">{who}</p>
        <p className="text-xs text-slate-500">
          {m.invites_today} {m.invites_today === 1 ? 'invite' : 'invites'} since {resetText(m.tz)}
        </p>
        {err ? (
          <div className="mt-2">
            <InlineError error={err} title="Not saved" />
          </div>
        ) : null}
      </td>
      <td className="px-2 py-3">
        <input
          className="input w-20 py-1 text-right tabular-nums"
          inputMode="numeric"
          aria-label={`Invites a day for ${who}`}
          value={inv}
          onChange={(e) => {
            setInv(e.target.value);
            setSaved(false);
          }}
        />
        {i === null ? <p className="mt-1 text-[11px] text-red-700">1 to 100</p> : null}
      </td>
      <td className="px-2 py-3">
        <input
          className="input w-20 py-1 text-right tabular-nums"
          inputMode="numeric"
          aria-label={`Comments a day for ${who}`}
          value={com}
          onChange={(e) => {
            setCom(e.target.value);
            setSaved(false);
          }}
        />
        {c === null ? <p className="mt-1 text-[11px] text-red-700">1 to 50</p> : null}
        {typeof m.comments_today === 'number' ? <p className="mt-1 text-[11px] text-slate-500">{m.comments_today} today</p> : null}
      </td>
      {hasHourly ? (
        <td className="px-2 py-3">
          <input
            className="input w-20 py-1 text-right tabular-nums"
            inputMode="numeric"
            aria-label={`Comments an hour for ${who}`}
            value={hr}
            onChange={(e) => {
              setHr(e.target.value);
              setSaved(false);
            }}
          />
          {h === null ? <p className="mt-1 text-[11px] text-red-700">1 to 50</p> : null}
        </td>
      ) : null}
      {hasReply ? (
        <td className="px-2 py-3">
          <input
            className="input w-20 py-1 text-right tabular-nums"
            inputMode="numeric"
            aria-label={`Replies a day for ${who}`}
            value={rep}
            onChange={(e) => {
              setRep(e.target.value);
              setSaved(false);
            }}
          />
          {rp === null ? <p className="mt-1 text-[11px] text-red-700">1 to 50</p> : null}
          {typeof m.replies_today === 'number' ? <p className="mt-1 text-[11px] text-slate-500">{m.replies_today} today</p> : null}
        </td>
      ) : null}
      {hasEng ? (
        <td className="px-2 py-3">
          <input
            className="input w-20 py-1 text-right tabular-nums"
            inputMode="numeric"
            aria-label={`Engagers a day for ${who}`}
            value={eng}
            onChange={(e) => {
              setEng(e.target.value);
              setSaved(false);
            }}
          />
          {eg === null ? <p className="mt-1 text-[11px] text-red-700">1 to 1000</p> : null}
          {typeof m.engagers_today === 'number' ? <p className="mt-1 text-[11px] text-slate-500">{m.engagers_today} today</p> : null}
        </td>
      ) : null}
      <td className="px-4 py-3">
        <button
          type="button"
          className="btn-secondary py-1"
          aria-label={`Save limits for ${who}`}
          disabled={!dirty || busy || i === null || c === null || h === null || rp === null || eg === null}
          onClick={() => void save()}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        {saved && !dirty ? <span className="ml-2 text-xs text-emerald-700">Saved</span> : null}
      </td>
    </tr>
  );
}

export function MemberLimitsCard({ client, userIds }: { client: string; userIds?: string[] }) {
  const [rows, setRows] = useState<MemberLimit[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<FriendlyError | null>(null);
  const load = useCallback(async () => {
    const r = await loadMemberLimits();
    if (r.missing) setMissing(true);
    else if (r.error) setError(r.error);
    else setRows(r.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (missing) return null;
  const shown = (rows ?? []).filter((r) => (!client || r.client_id === client) && (!userIds || userIds.includes(r.user_id)));
  const hourly = shown.some((r) => typeof r.comment_hourly_limit === 'number');
  const replies = shown.some((r) => typeof r.reply_limit === 'number');
  const engagers = shown.some((r) => typeof r.engagers_limit === 'number');
  const byClient = new Map<string, MemberLimit[]>();
  for (const r of shown) byClient.set(r.client_id, [...(byClient.get(r.client_id) ?? []), r]);

  return (
    <Card
      title="Daily limits"
      description="How many connection requests, comments and replies each member may send, and how many post engagers they may collect, a day. Members cannot change these themselves."
      className="mb-6"
    >
      {error ? (
        <InlineError error={error} title="Could not load the limits" />
      ) : rows === null ? (
        <span className="skeleton inline-block h-4 w-48" />
      ) : shown.length === 0 ? (
        <p className="text-sm text-slate-500">No members yet.</p>
      ) : (
        <div className="space-y-5">
          {[...byClient.entries()].map(([cid, members]) => (
            <div key={cid} className="overflow-x-auto">
              {byClient.size > 1 || !client ? <h3 className="mb-1 text-sm font-semibold text-slate-900">{cid}</h3> : null}
              <table className="w-full min-w-[640px] table-fixed text-sm" aria-label={`${cid} limits`}>
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="w-1/2 px-4 py-2 font-medium">Member</th>
                    <th className="px-2 py-2 font-medium" title="Connection requests, counted from midnight in the member's own time zone">
                      Invites a day
                    </th>
                    <th className="px-2 py-2 font-medium" title={hourly ? 'Comments, counted from midnight in the member’s own time zone' : 'Comments, counted over the last 24 hours'}>
                      Comments a day
                    </th>
                    {hourly ? (
                      <th className="px-2 py-2 font-medium" title="At most this many comments in any 60 minutes">
                        Comments an hour
                      </th>
                    ) : null}
                    {replies ? (
                      <th className="px-2 py-2 font-medium" title="Replies to comments, counted separately from comments">
                        Replies a day
                      </th>
                    ) : null}
                    {engagers ? (
                      <th className="px-2 py-2 font-medium" title="People collected from posts (likes and comments), counted from midnight UTC">
                        Engagers a day
                      </th>
                    ) : null}
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <LimitRow
                      key={m.user_id}
                      m={m}
                      onSaved={(n) => setRows((all) => (all ?? []).map((x) => (x.user_id === n.user_id ? { ...x, ...n } : x)))}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p className="text-xs text-slate-500">
            LinkedIn does not publish official limits. A safe start is 15–25 invites and 10–20 comments a day; new or quiet accounts
            should stay lower (warm-up in the member’s Settings raises invites slowly). Invites start again at midnight in each
            member’s own time zone (their Settings);{' '}
            {hourly
              ? 'so do comments. “Comments an hour” is the same as the daily number unless you lower it; a lower number spreads comments out (a run waits by itself when it reaches it).'
              : 'comments count over the last 24 hours.'}
          </p>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Settings: the member sees their own limits (read-only)
// ---------------------------------------------------------------------------
export function MyLimitsCard() {
  const [me, setMe] = useState<MyLimits | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const load = () =>
      void loadMyLimits().then((r) => {
        if (r.missing) setMissing(true);
        else if (r.data) setMe(r.data);
      });
    load();
    // the time zone in "Working hours" changes when the day starts
    window.addEventListener('gab-automation-changed', load);
    return () => window.removeEventListener('gab-automation-changed', load);
  }, []);
  if (missing || !me) return null;
  const left = Math.max(0, me.invite_limit_today - me.invites_today);
  const warm = me.invite_limit_today < me.invite_quota;
  return (
    <Card title="Your daily limits" description="Set by your administrator or team manager.">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs text-slate-500">Connection requests today</p>
          <p className="text-2xl font-semibold tabular-nums text-slate-900">
            {me.invites_today} <span className="text-base font-normal text-slate-500">of {me.invite_limit_today}</span>
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {left > 0 ? `${left} left today.` : 'Done for today.'} Starts again at {resetText(me.tz)}
            {warm ? ` · warm-up: ${me.invite_limit_today} today, up to ${me.invite_quota}` : ''}.
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Comments</p>
          <p className="text-2xl font-semibold tabular-nums text-slate-900">
            {typeof me.comments_today === 'number' ? (
              <>
                {me.comments_today} <span className="text-base font-normal text-slate-500">of {me.comment_limit} today</span>
              </>
            ) : (
              <>
                {me.comment_limit} <span className="text-base font-normal text-slate-500">a day</span>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {typeof me.comment_hourly_limit === 'number'
              ? `Starts again at ${resetText(me.tz)}${me.comment_hourly_limit < me.comment_limit ? ` · at most ${me.comment_hourly_limit} an hour` : ''}.`
              : 'Counted over the last 24 hours.'}
          </p>
        </div>
        {typeof me.reply_limit === 'number' ? (
          <div>
            <p className="text-xs text-slate-500">Comment replies</p>
            <p className="text-2xl font-semibold tabular-nums text-slate-900">
              {typeof me.replies_today === 'number' ? (
                <>
                  {me.replies_today} <span className="text-base font-normal text-slate-500">of {me.reply_limit} today</span>
                </>
              ) : (
                <>
                  {me.reply_limit} <span className="text-base font-normal text-slate-500">a day</span>
                </>
              )}
            </p>
            <p className="mt-1 text-xs text-slate-600">Counted separately from comments. Starts again at {resetText(me.tz)}.</p>
          </div>
        ) : null}
        {typeof me.engagers_limit === 'number' ? (
          <div>
            <p className="text-xs text-slate-500">Post engagers collected</p>
            <p className="text-2xl font-semibold tabular-nums text-slate-900">
              {me.engagers_today ?? 0} <span className="text-base font-normal text-slate-500">of {me.engagers_limit} today</span>
            </p>
            <p className="mt-1 text-xs text-slate-600">People read from posts (likes and comments). Starts again at midnight UTC.</p>
          </div>
        ) : null}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Your day follows “Your time zone” below. Need a different limit? Ask your manager.
      </p>
    </Card>
  );
}
