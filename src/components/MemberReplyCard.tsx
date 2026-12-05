import { useCallback, useEffect, useState } from 'react';
import { Card, InlineError } from './ui';
import { loadMemberLimits, type MemberLimit } from '../lib/limits';
import { loadMemberReplySettings, setMemberReplySetting, type MemberReplySettings, type ReplyField } from '../lib/replyAdmin';
import type { FriendlyError } from '../lib/supabase';

/** One member's row of reply switches. */
function ReplyRow({ m }: { m: MemberLimit }) {
  const [s, setS] = useState<MemberReplySettings | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [busy, setBusy] = useState<ReplyField | null>(null);
  const who = m.email ?? m.user_id;

  useEffect(() => {
    let off = false;
    void loadMemberReplySettings(m.user_id).then((r) => {
      if (off) return;
      if (r.error) setErr(r.error);
      else if (r.data) setS(r.data);
    });
    return () => {
      off = true;
    };
  }, [m.user_id]);

  const toggle = async (field: ReplyField, value: boolean) => {
    if (!s) return;
    setBusy(field);
    setErr(null);
    setS({ ...s, [field]: value });   // optimistic
    const e = await setMemberReplySetting(m.user_id, field, value);
    setBusy(null);
    if (e) {
      setErr(e);
      setS({ ...s, [field]: !value }); // undo
    }
  };

  const Box = ({ field, disabled }: { field: ReplyField; disabled?: boolean }) => (
    <td className="px-3 py-3 text-center">
      <input
        type="checkbox"
        className="h-4 w-4"
        aria-label={`${field} for ${who}`}
        checked={!!s?.[field]}
        disabled={!s || busy === field || disabled}
        onChange={(e) => void toggle(field, e.target.checked)}
      />
    </td>
  );

  return (
    <tr className="border-b border-slate-100 align-top last:border-0">
      <td className="px-4 py-3">
        <p className="font-semibold text-slate-900">{who}</p>
        {err ? (
          <div className="mt-2">
            <InlineError error={err} title="Not saved" />
          </div>
        ) : null}
      </td>
      <Box field="rp_on" />
      <Box field="rp_my_comments" disabled={!s?.rp_on} />
      <Box field="rp_own_posts" disabled={!s?.rp_on} />
      <Box field="rp_auto_send" disabled={!s?.rp_on} />
    </tr>
  );
}

/** Team page: the admin / manager sets what each member's reply assistant answers. */
export function MemberReplyCard({ client, userIds }: { client: string; userIds?: string[] }) {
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
  const byClient = new Map<string, MemberLimit[]>();
  for (const r of shown) byClient.set(r.client_id, [...(byClient.get(r.client_id) ?? []), r]);

  return (
    <Card
      title="Comment replies — what each member answers"
      description="Choose what each member's reply assistant answers. Members can also set this themselves on their Comments page."
      className="mb-6"
    >
      {error ? (
        <InlineError error={error} title="Could not load" />
      ) : rows === null ? (
        <span className="skeleton inline-block h-4 w-48" />
      ) : shown.length === 0 ? (
        <p className="text-sm text-slate-500">No members yet.</p>
      ) : (
        <div className="space-y-5">
          {[...byClient.entries()].map(([cid, members]) => (
            <div key={cid} className="overflow-x-auto">
              {byClient.size > 1 || !client ? <h3 className="mb-1 text-sm font-semibold text-slate-900">{cid}</h3> : null}
              <table className="w-full min-w-[640px] text-sm" aria-label={`${cid} reply settings`}>
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="px-4 py-2 font-medium">Member</th>
                    <th className="px-3 py-2 text-center font-medium" title="The reply assistant is on">On</th>
                    <th className="px-3 py-2 text-center font-medium" title="Answer people who replied to a comment this member left on another post">
                      Replies to my comments
                    </th>
                    <th className="px-3 py-2 text-center font-medium" title="Answer people who commented on posts this member published">
                      Comments on my posts
                    </th>
                    <th className="px-3 py-2 text-center font-medium" title="Post replies without the member approving each one">
                      Auto-send
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <ReplyRow key={m.user_id} m={m} />
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p className="text-xs text-slate-500">
            “Replies to my comments” answers people who replied to a comment the member left elsewhere (from their notifications).
            “Comments on my posts” answers everyone who comments on the member’s own posts — turn it off if they only want their own
            comment threads answered. With “Auto-send” off, the member approves each reply first (safest).
          </p>
        </div>
      )}
    </Card>
  );
}
