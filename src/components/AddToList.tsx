import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFeatures } from '../lib/features';
import { addEngagersToList, addPeopleToList, createList, loadLists, type LeadList } from '../lib/lists';
import type { FriendlyError } from '../lib/supabase';

/**
 * "Add to list" for the places where people come in: a post's engagers, Find People and People Search.
 * Picks an existing list or makes a new one, then adds the selected people. Hidden when the
 * account does not have the "lead_lists" feature.
 */
export function AddToList({ source, ids, onDone, up = false }: { source: 'engager' | 'lead' | 'search'; ids: number[]; onDone?: () => void; up?: boolean }) {
  const { has } = useFeatures();
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<LeadList[] | null>(null);
  const [choice, setChoice] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [done, setDone] = useState<{ n: number; id: string; name: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setDone(null);
    setErr(null);
    void loadLists(false).then((r) => {
      if (r.error) return setErr(r.error);
      const mine = (r.data ?? []).filter((l) => l.mine);
      setLists(mine);
      setChoice((c) => c || (mine[0]?.id ?? 'new'));
    });
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!has('lead_lists')) return null;

  const add = async () => {
    setBusy(true);
    setErr(null);
    let listId = choice;
    let name = lists?.find((l) => l.id === choice)?.name ?? '';
    if (choice === 'new') {
      const c = await createList(newName.trim());
      if (c.error) {
        setBusy(false);
        return setErr(c.error);
      }
      listId = c.data;
      name = newName.trim();
    }
    const r = source === 'engager' ? await addEngagersToList(listId, ids) : await addPeopleToList(listId, source, ids);
    setBusy(false);
    if (r.error) return setErr(r.error);
    setDone({ n: r.data ?? 0, id: listId, name });
    setNewName('');
    onDone?.();
  };

  return (
    <div className="relative inline-block" ref={ref}>
      <button type="button" className="btn-secondary" disabled={!ids.length} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        ＋ Add to list{ids.length ? ` (${ids.length})` : ''}
      </button>
      {open ? (
        <div className={`absolute right-0 z-50 w-72 ${up ? 'bottom-full mb-2' : 'top-full mt-2'} rounded-2xl border border-slate-200 bg-white p-3 text-left text-sm shadow-[0_20px_50px_rgba(0,0,0,0.15)]`} role="dialog" aria-label="Add to list">
          {done ? (
            <div>
              <p className="text-slate-800">
                {done.n ? `${done.n} ${done.n === 1 ? 'person' : 'people'} added to` : 'Nobody new for'} <b>{done.name}</b>
                {done.n < ids.length ? <span className="block text-xs text-slate-500">The others were already in it.</span> : null}
              </p>
              <div className="mt-3 flex gap-2">
                <Link to={`/lists/${done.id}`} className="btn-primary px-3 py-1 text-xs">Open list</Link>
                <button type="button" className="btn-secondary px-3 py-1 text-xs" onClick={() => setOpen(false)}>Close</button>
              </div>
            </div>
          ) : !lists && !err ? (
            <p className="text-slate-500">Loading lists…</p>
          ) : (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">Add {ids.length} {ids.length === 1 ? 'person' : 'people'} to</span>
                <select className="input py-1.5" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="List">
                  {(lists ?? []).map((l) => (
                    <option key={l.id} value={l.id}>{l.name} ({l.total})</option>
                  ))}
                  <option value="new">＋ New list…</option>
                </select>
              </label>
              {choice === 'new' ? (
                <input className="input mt-2 py-1.5" value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} placeholder="Name of the new list" aria-label="Name of the new list" />
              ) : null}
              {err ? <p className="mt-2 text-xs text-critical">{err.message}</p> : null}
              <button type="button" className="btn-primary mt-3 w-full" disabled={busy || !ids.length || (choice === 'new' && !newName.trim())} onClick={() => void add()}>
                {busy ? 'Adding…' : 'Add'}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
