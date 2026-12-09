import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, InlineError, PageHeader, SkeletonTable } from '../components/ui';
import { amPlatformAdmin } from '../lib/team';
import { FEATURES, loadAccountFeatures, setAccountFeature, setAccountLegacy, type AccountFeatures, type FeatureKey } from '../lib/features';
import type { FriendlyError } from '../lib/supabase';

/** One switch: on / off; a dot marks an override of the plan default (click "plan" to go back to it). */
function Switch({ on, overridden, busy, onChange, label }: { on: boolean; overridden: boolean; busy: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!on)}
      title={overridden ? 'Set by you (not the plan default)' : 'Plan default'}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-ink' : 'bg-slate-300'} ${overridden ? 'ring-2 ring-sun-500 ring-offset-1' : ''}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  );
}

function AccountRow({ acc, onChanged }: { acc: AccountFeatures; onChanged: (a: AccountFeatures) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const change = async (key: FeatureKey, value: boolean | null) => {
    setBusy(true);
    setErr(null);
    const r = await setAccountFeature(acc.user_id, key, value);
    setBusy(false);
    if (r.error) return setErr(r.error);
    const overrides = { ...acc.overrides };
    if (value === null) delete overrides[key];
    else overrides[key] = value;
    onChanged({ ...acc, features: r.data, overrides });
  };
  const legacy = async () => {
    setBusy(true);
    setErr(null);
    const r = await setAccountLegacy(acc.user_id, !acc.legacy);
    setBusy(false);
    if (r.error) return setErr(r.error);
    onChanged({ ...acc, legacy: !acc.legacy, features: r.data });
  };
  return (
    <tr className="border-t border-slate-100 align-top">
      <td className="sticky left-0 bg-white px-3 py-2">
        <p className="max-w-[220px] truncate text-sm font-medium text-slate-900" title={acc.email ?? acc.user_id}>{acc.email ?? acc.user_id}</p>
        <p className="text-xs text-slate-500">
          {acc.client_id ?? '—'} · plan <b>{acc.plan}</b>
        </p>
        <button type="button" disabled={busy} onClick={() => void legacy()} className="mt-1 text-xs text-sky-700 underline disabled:opacity-50"
          title="Accounts from before feature switches keep every feature until you turn this off; then the plan decides.">
          {acc.legacy ? 'Keeps all features (old account) — use plan' : 'Uses plan — give all features'}
        </button>
        {err ? <div className="mt-1"><InlineError error={err} title="Not saved" /></div> : null}
      </td>
      {FEATURES.map((f) => {
        const overridden = Object.prototype.hasOwnProperty.call(acc.overrides, f.key);
        return (
          <td key={f.key} className="px-2 py-2 text-center">
            <Switch on={acc.features[f.key] === true} overridden={overridden} busy={busy} label={`${f.label} for ${acc.email ?? acc.user_id}`} onChange={(v) => void change(f.key, v)} />
            {overridden ? (
              <button type="button" disabled={busy} onClick={() => void change(f.key, null)} className="mt-1 block w-full text-[10px] text-slate-500 underline">
                plan
              </button>
            ) : null}
          </td>
        );
      })}
    </tr>
  );
}

export function FeaturesAdminPage() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [rows, setRows] = useState<AccountFeatures[] | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    const r = await loadAccountFeatures();
    if (r.error) setError(r.error);
    else {
      setError(null);
      setRows(r.data);
    }
  }, []);
  useEffect(() => {
    void amPlatformAdmin().then((a) => {
      setAdmin(a);
      if (a) void load();
    });
  }, [load]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || (r.email ?? '').toLowerCase().includes(q) || (r.client_id ?? '').toLowerCase().includes(q));
  }, [rows, filter]);

  if (admin === false) {
    return (
      <>
        <PageHeader title="Features" />
        <EmptyState title="Only the platform admin can change features">Ask your administrator.</EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Features"
        description="What each account can use. The plan decides by default (Starter, Growth, Team, Agency); switch single features on or off per account. A ringed switch is set by you — “plan” puts it back. Accounts from before this page keep every feature until you choose “use plan”."
        actions={<Link to="/team/manage" className="btn-secondary">← Manage teams</Link>}
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : !rows ? (
        <SkeletonTable rows={6} />
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Accounts ({shown.length})</h2>
            <input className="input w-64 py-1 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find an email or team" aria-label="Find an email or team" />
          </div>
          <div className="card overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="sticky left-0 bg-white px-3 py-2 font-medium">Account</th>
                  {FEATURES.map((f) => (
                    <th key={f.key} className="px-2 py-2 text-center font-medium" title={f.hint}>
                      <span className="inline-block max-w-[80px] leading-tight">{f.label}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((acc) => (
                  <AccountRow key={acc.user_id} acc={acc} onChanged={(a) => setRows((rs) => (rs ?? []).map((r) => (r.user_id === a.user_id ? a : r)))} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
