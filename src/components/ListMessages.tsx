import { useState } from 'react';
import { formatDateTime } from '../lib/format';
import { loadPersonMessages, type PersonMessages } from '../lib/lists';
import type { FriendlyError } from '../lib/supabase';

function Bubble({ label, text, at, mine }: { label: string; text: string | null | undefined; at?: string | null; mine: boolean }) {
  if (!text) return null;
  return (
    <div className={`mt-2 rounded-xl px-3 py-2 ${mine ? 'bg-slate-50' : 'bg-emerald-50'}`}>
      <p className="text-[11px] font-medium text-slate-500">{label}{at ? ` · ${formatDateTime(at) ?? ''}` : ''}</p>
      <p className="whitespace-pre-wrap text-xs text-slate-800">{text}</p>
    </div>
  );
}

/** "💬 Messages": shows what the member sent to this person and the reply, under the row. */
export function MessagesToggle({ listId, itemId }: { listId: string; itemId: number }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PersonMessages | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !data) {
      const r = await loadPersonMessages(listId, itemId);
      if (r.error) setErr(r.error);
      else setData(r.data);
    }
  };
  return (
    <div className="mt-1">
      <button type="button" className="text-[11px] font-medium text-sky-700 hover:underline" onClick={() => void toggle()} aria-expanded={open}>
        💬 {open ? 'Hide messages' : 'Messages'}
      </button>
      {open ? (
        <div className="mt-1 w-72 max-w-full">
          {err ? <p className="text-[11px] text-critical">{err.message}</p>
            : !data ? <p className="text-[11px] text-slate-500">Loading…</p>
            : !data.found ? <p className="text-[11px] text-slate-500">Nothing sent yet.</p>
            : (
              <>
                {data.member ? <p className="text-[11px] text-slate-500">Sent by {data.member}</p> : null}
                <Bubble label="Invite note" text={data.invite} at={data.sent_at} mine />
                <Bubble label="Message" text={data.message} mine />
                <Bubble label={`Follow-up${data.followup_step ? ` ${data.followup_step}` : ''}`} text={data.followup_text} at={data.followup_sent_at} mine />
                <Bubble label="Their reply" text={data.their_reply} at={data.replied_at} mine={false} />
                <Bubble label={data.our_reply_sent_at ? 'Our answer' : 'Answer being prepared'} text={data.our_reply} at={data.our_reply_sent_at} mine />
              </>
            )}
        </div>
      ) : null}
    </div>
  );
}
