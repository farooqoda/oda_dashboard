import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { InlineError } from './ui';
import { dismissInbound, inboundToPeople, loadInbound, type InboundPerson } from '../lib/inbound';
import type { FriendlyError } from '../lib/supabase';

/** "Reached out to you": invitations people sent you and messages from people who are not your leads yet. Hidden when empty. */
export function InboundCard({ className = '' }: { className?: string }) {
  const [rows, setRows] = useState<InboundPerson[] | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const r = await loadInbound(true);
    if (r.error) setErr(r.error);
    else setRows(r.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <div className={className}><InlineError error={err} title="Could not load who reached out" /></div>;
  if (!rows || rows.length === 0) return null;

  const add = async (p: InboundPerson) => {
    setBusy(p.id);
    setNote('');
    const r = await inboundToPeople([p.id]);
    setBusy(null);
    if (r.error) return setErr(r.error);
    setNote(
      r.data.added
        ? `${p.name ?? 'They'} went to People Search, picked for syncing. On LinkedIn press “Sync picked profiles” and they become a full lead.`
        : r.data.already_leads
          ? `${p.name ?? 'They'} is already one of your leads.`
          : `${p.name ?? 'They'} is already in your People Search.`,
    );
    await load();
  };
  const dismiss = async (p: InboundPerson) => {
    setBusy(p.id);
    const r = await dismissInbound([p.id]);
    setBusy(null);
    if (r.error) return setErr(r.error);
    await load();
  };

  const invitations = rows.filter((r) => r.kind === 'invitation').length;
  const messages = rows.length - invitations;
  return (
    <section className={`card ${className}`} aria-label="Reached out to you">
      <header className="border-b border-slate-200/80 px-6 py-4">
        <h2 className="text-base font-bold text-ink">
          Reached out to you <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{rows.length}</span>
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          {[invitations ? `${invitations} invitation${invitations === 1 ? '' : 's'} you have not answered` : '', messages ? `${messages} message${messages === 1 ? '' : 's'} from people who are not your leads yet` : '']
            .filter(Boolean)
            .join(' · ')}
          . Found by the extension’s inbox check (every 3 hours).
        </p>
      </header>
      <ul className="divide-y divide-slate-100">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 px-6 py-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`pill text-[11px] ${p.kind === 'invitation' ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                  {p.kind === 'invitation' ? 'Invitation' : 'Message'}
                </span>
                {p.profile_url ? (
                  <a href={p.profile_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink hover:underline">{p.name ?? 'Unknown'}</a>
                ) : (
                  <span className="font-semibold text-ink">{p.name ?? 'Unknown'}</span>
                )}
                {p.lead_id ? <span className="pill border-violet-200 bg-violet-50 text-[11px] text-violet-800">Already your lead</span> : null}
                {p.last_time ? <span className="text-xs text-slate-400">{p.last_time}</span> : null}
              </div>
              {p.headline ? <p className="mt-0.5 line-clamp-1 text-xs text-slate-600">{p.headline}</p> : null}
              {p.kind === 'message' && p.snippet ? <p className="mt-1 line-clamp-2 text-sm text-slate-700">“{p.snippet}”</p> : null}
              {p.note ? <p className="mt-1 line-clamp-2 text-sm text-slate-700">Note: “{p.note}”</p> : null}
              {p.mutual ? <p className="mt-0.5 text-xs text-slate-500">{p.mutual}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                className="btn-secondary px-3 py-1.5 text-xs"
                href={p.kind === 'invitation' ? 'https://www.linkedin.com/mynetwork/invitation-manager/received/' : 'https://www.linkedin.com/messaging/'}
                target="_blank"
                rel="noopener noreferrer"
              >
                {p.kind === 'invitation' ? 'Answer on LinkedIn' : 'Reply on LinkedIn'}
              </a>
              {p.profile_url && !p.lead_id ? (
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={busy === p.id} onClick={() => void add(p)}>
                  Make a lead
                </button>
              ) : null}
              <button type="button" className="btn-ghost px-2 py-1.5 text-xs" disabled={busy === p.id} onClick={() => void dismiss(p)}>
                Dismiss
              </button>
            </div>
          </li>
        ))}
      </ul>
      {note ? (
        <p role="status" className="border-t border-slate-100 px-6 py-2 text-xs text-emerald-800">
          {note} <Link to="/bulk-leads" className="underline">People Search →</Link>
        </p>
      ) : null}
    </section>
  );
}
