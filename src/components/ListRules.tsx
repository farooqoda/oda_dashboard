import { useCallback, useEffect, useState } from 'react';
import { Card, InlineError } from './ui';
import {
  applyRule,
  describeRule,
  loadRuleChoices,
  loadRules,
  saveRule,
  setRule,
  type ListRule,
  type RuleChoices,
  type RuleDraft,
} from '../lib/lists';
import type { FriendlyError } from '../lib/supabase';

const EMPTY: RuleDraft = {
  source: 'engagers',
  scope: 'mine',
  kinds: ['comment', 'reaction', 'repost'],
  signal_id: '',
  post_author: '',
  post_keywords: '',
  search_label: '',
  headline_include: '',
  headline_exclude: '',
};

/** Rules of one list: who is added to it by itself, as people come in. */
export function ListRules({ listId, onAdded }: { listId: string; onAdded: (n: number) => void }) {
  const [rules, setRules] = useState<ListRule[] | null>(null);
  const [choices, setChoices] = useState<RuleChoices | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [form, setForm] = useState<RuleDraft | null>(null);
  const [backfill, setBackfill] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([loadRules(listId), loadRuleChoices(listId)]);
    if (r.error) return setErr(r.error);
    setErr(null);
    setRules(r.data ?? []);
    if (!c.error) setChoices(c.data);
  }, [listId]);
  useEffect(() => {
    void load();
  }, [load]);

  const set = (patch: Partial<RuleDraft>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const save = async () => {
    if (!form) return;
    setBusy('save');
    setErr(null);
    const r = await saveRule(listId, null, form);
    if (r.error) {
      setBusy(null);
      return setErr(r.error);
    }
    let msg = 'Rule saved. New people who match are added by themselves.';
    if (backfill && r.data) {
      const a = await applyRule(listId, r.data);
      if (a.error) setErr(a.error);
      else {
        msg = `Rule saved, and ${a.data ?? 0} ${a.data === 1 ? 'person' : 'people'} already collected were added. New ones are added by themselves.`;
        onAdded(a.data ?? 0);
      }
    }
    setBusy(null);
    setNote(msg);
    setForm(null);
    void load();
  };
  const toggle = async (r: ListRule) => {
    setBusy('t' + r.id);
    const x = await setRule(listId, r.id, { enabled: !r.enabled });
    setBusy(null);
    if (x.error) return setErr(x.error);
    void load();
  };
  const remove = async (r: ListRule) => {
    if (!window.confirm('Remove this rule? People it already added stay in the list.')) return;
    setBusy('r' + r.id);
    const x = await setRule(listId, r.id, { remove: true });
    setBusy(null);
    if (x.error) return setErr(x.error);
    void load();
  };
  const runNow = async (r: ListRule) => {
    setBusy('a' + r.id);
    const x = await applyRule(listId, r.id);
    setBusy(null);
    if (x.error) return setErr(x.error);
    setNote(`${x.data ?? 0} ${x.data === 1 ? 'person' : 'people'} already collected were added.`);
    onAdded(x.data ?? 0);
    void load();
  };

  return (
    <Card
      title="⚡ Add people by themselves"
      description="Rules put new people into this list as they come in: from collected post engagers, a People Search, or profiles synced to Find People."
    >
      {err ? <div className="mb-3"><InlineError error={err} title="Something went wrong" /></div> : null}
      {note ? <p className="mb-3 text-sm text-emerald-700">{note}</p> : null}
      {rules === null ? (
        <p className="text-sm text-slate-500">Loading rules…</p>
      ) : rules.length === 0 && !form ? (
        <p className="mb-3 text-sm text-slate-500">No rules yet. People are only added by hand.</p>
      ) : (
        <ul className="mb-3 divide-y divide-slate-100 rounded-md border border-slate-200">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${r.enabled ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'}`}>
                {r.enabled ? 'On' : 'Off'}
              </span>
              <span className="min-w-[240px] flex-1 text-slate-800">{describeRule(r)}</span>
              <span className="text-xs text-slate-500">{r.added} added</span>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={busy !== null} onClick={() => void runNow(r)}>
                {busy === 'a' + r.id ? 'Running…' : 'Run on people already collected'}
              </button>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={busy !== null} onClick={() => void toggle(r)}>
                {r.enabled ? 'Switch off' : 'Switch on'}
              </button>
              <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={busy !== null} onClick={() => void remove(r)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {!form ? (
        <button type="button" className="btn-secondary" onClick={() => { setForm({ ...EMPTY }); setNote(''); }}>
          ＋ New rule
        </button>
      ) : (
        <div className="rounded-md border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="label">People come from</span>
              <select className="input py-1.5" value={form.source} onChange={(e) => set({ source: e.target.value as RuleDraft['source'] })} aria-label="People come from">
                <option value="engagers">Post engagers</option>
                <option value="search">People Search</option>
                <option value="leads">Find People (synced profiles)</option>
              </select>
            </label>
            {choices?.manager ? (
              <label className="flex flex-col gap-1">
                <span className="label">Whose work</span>
                <select className="input py-1.5" value={form.scope} onChange={(e) => set({ scope: e.target.value as RuleDraft['scope'] })} aria-label="Whose work">
                  <option value="mine">Only mine</option>
                  <option value="workspace">Everyone in the workspace</option>
                </select>
              </label>
            ) : null}
          </div>

          {form.source === 'engagers' ? (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="flex items-center gap-3">
                {(['comment', 'reaction', 'repost'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={form.kinds.includes(k)}
                      onChange={(e) => set({ kinds: e.target.checked ? [...form.kinds, k] : form.kinds.filter((x) => x !== k) })} />
                    {k === 'comment' ? 'Commenters' : k === 'reaction' ? 'Likers' : 'Reposters'}
                  </label>
                ))}
              </div>
              <label className="flex flex-col gap-1">
                <span className="label">Only posts of the Autopilot signal</span>
                <select className="input py-1.5" value={form.signal_id} onChange={(e) => set({ signal_id: e.target.value })} aria-label="Autopilot signal">
                  <option value="">Any post</option>
                  {(choices?.signals ?? []).map((s) => <option key={s.id} value={String(s.id)}>{s.label}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">Post author contains</span>
                <input className="input w-44 py-1.5" value={form.post_author} onChange={(e) => set({ post_author: e.target.value })} placeholder="optional" aria-label="Post author contains" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">Post mentions any of</span>
                <input className="input w-56 py-1.5" value={form.post_keywords} onChange={(e) => set({ post_keywords: e.target.value })} placeholder="AI, automation" aria-label="Post mentions any of" />
              </label>
            </div>
          ) : form.source === 'search' ? (
            <div className="mt-3">
              <label className="flex flex-col gap-1">
                <span className="label">Which search</span>
                <select className="input w-72 py-1.5" value={form.search_label} onChange={(e) => set({ search_label: e.target.value })} aria-label="Which search">
                  <option value="">Every search</option>
                  {(choices?.labels ?? []).map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </label>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="label">{form.source === 'leads' ? 'Title or company has any of' : 'Headline has any of'}</span>
              <input className="input w-56 py-1.5" value={form.headline_include} onChange={(e) => set({ headline_include: e.target.value })} placeholder="founder, CEO, owner" aria-label="Headline has any of" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label">But none of</span>
              <input className="input w-56 py-1.5" value={form.headline_exclude} onChange={(e) => set({ headline_exclude: e.target.value })} placeholder="student, intern" aria-label="But none of" />
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={backfill} onChange={(e) => setBackfill(e.target.checked)} />
            Also add the people already collected who match
          </label>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-primary" disabled={busy !== null || (form.source === 'engagers' && form.kinds.length === 0)} onClick={() => void save()}>
              {busy === 'save' ? 'Saving…' : 'Save rule'}
            </button>
            <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => setForm(null)}>Cancel</button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Separate several words with commas. A rule only adds people; it never removes anyone.</p>
        </div>
      )}
    </Card>
  );
}
