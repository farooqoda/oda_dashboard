import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from './ui';
import { formatDateTime } from '../lib/format';
import {
  CTL_MIN_VERSION,
  CTL_TASKS,
  autoOn,
  isMissingTaskControl,
  loadTaskControl,
  runningTask,
  setTaskAuto,
  startTaskNow,
  stopAllTasks,
  versionAtLeast,
  type CtlStatus,
  type CtlTask,
} from '../lib/taskControl';

const ago = (iso: string | null) => {
  if (!iso) return null;
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

const REASONS: Record<string, string> = {
  paused: 'Paused for 24 hours after a LinkedIn warning. Resume it in Settings first.',
  signed_out: 'Your session ran out. Reload the page and sign in.',
};

/** Start, start by itself, Stop all for the LinkedIn tasks (extension 4.37+). Hidden until the SQL exists. */
export function TaskControlCard({ version, className = '' }: { version?: string | null; className?: string }) {
  const [s, setS] = useState<CtlStatus | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);

  const reload = useCallback(async () => {
    const r = await loadTaskControl();
    if (r.error) {
      if (isMissingTaskControl(r.error)) setHidden(true);
      return;
    }
    setS(r.data);
  }, []);
  useEffect(() => {
    void reload();
    const t = window.setInterval(() => void reload(), 20000);
    return () => window.clearInterval(t);
  }, [reload]);
  useEffect(() => {
    if (!confirmStop) return;
    const t = window.setTimeout(() => setConfirmStop(false), 6000);
    return () => window.clearTimeout(t);
  }, [confirmStop]);

  if (hidden || !s) return null;

  const extVersion = version || s.report?.v || s.ext_version;
  const tooOld = !!extVersion && !versionAtLeast(extVersion, CTL_MIN_VERSION);
  const seenRecently = !!s.ext_seen_at && Date.now() - new Date(s.ext_seen_at).getTime() < 60 * 60 * 1000;
  const running = runningTask(s);
  const paused = s.paused_until || s.report?.paused_until || null;
  const startPending =
    s.start && Date.now() - new Date(s.start.at).getTime() < 30 * 60 * 1000 &&
    !(s.report?.once_result && s.report.once_result.task === s.start.task && s.report.once_result.at >= new Date(s.start.at).getTime() - 120000)
      ? s.start.task
      : null;
  const lastResult =
    s.start && s.report?.once_result && s.report.once_result.task === s.start.task && s.report.once_result.at >= new Date(s.start.at).getTime() - 120000
      ? s.report.once_result
      : null;

  const act = async (key: string, fn: () => Promise<{ ok: boolean; reason?: string }>, okText: string) => {
    setBusy(key);
    setMsg(null);
    const r = await fn();
    setBusy(null);
    setMsg(r.ok ? okText : REASONS[r.reason ?? ''] ?? `That did not work (${r.reason ?? 'error'}).`);
    void reload();
  };
  const pickUp = 'LinkedIn picks it up within 5 minutes (at once if LinkedIn is open in this Chrome).';

  return (
    <Card
      className={className}
      title="LinkedIn tasks"
      description="Start a task from here, or let it start by itself when work is waiting. One task runs at a time on LinkedIn; your daily limits, pace and working hours still apply."
      actions={
        <button
          type="button"
          id="ctl-stop-all"
          className={`btn-secondary whitespace-nowrap px-3 py-1.5 text-xs ${confirmStop ? 'border-red-300 bg-red-50 text-red-800' : ''}`}
          disabled={busy === 'stop'}
          onClick={() => {
            if (!confirmStop) {
              setConfirmStop(true);
              return;
            }
            setConfirmStop(false);
            void act('stop', stopAllTasks, `Stop all sent: the running task stops and nothing starts by itself. ${pickUp}`);
          }}
        >
          {busy === 'stop' ? 'Stopping…' : confirmStop ? 'Press again to stop all' : 'Stop all'}
        </button>
      }
    >
      <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
        <span>
          LinkedIn browser:{' '}
          <b className={seenRecently ? 'text-emerald-700' : 'text-amber-700'}>{s.ext_seen_at ? `seen ${ago(s.ext_seen_at)}` : 'not seen yet'}</b>
        </span>
        {extVersion ? <span>Extension {extVersion}</span> : null}
        {s.report?.copy === 'extension' && s.report?.in_hours === false ? <span className="text-amber-700">Outside your working hours (Start now still works)</span> : null}
      </div>
      {tooOld ? (
        <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Your extension is {extVersion}. These controls need version 4.37 or newer; until it updates, use the Start buttons on LinkedIn.
        </p>
      ) : null}
      {paused ? (
        <p role="status" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          Paused until {formatDateTime(paused)} after a LinkedIn warning. Nothing starts until then.
        </p>
      ) : null}
      <ul className="divide-y divide-slate-100">
        {CTL_TASKS.map((t) => {
          const n = s.queued[t.key as CtlTask] ?? 0;
          const on = autoOn(s, t.key);
          const isRunning = running === t.key;
          // the panel's own link back to the dashboard means nothing here
          const last = (s.report?.last?.[t.key] ?? '').replace(/\s*·?\s*Open [^·]* on (the )?dashboard\s*→?\s*$/i, '').trim();
          let state: { text: string; cls: string };
          if (isRunning) state = { text: 'Running now', cls: 'border-sky-200 bg-sky-50 text-sky-800' };
          else if (startPending === t.key) state = { text: 'Start sent, waiting for LinkedIn', cls: 'border-amber-200 bg-amber-50 text-amber-800' };
          else if (lastResult && lastResult.task === t.key && lastResult.result === 'empty') state = { text: 'Nothing was queued', cls: 'border-slate-200 bg-slate-50 text-slate-600' };
          else state = { text: 'Idle', cls: 'border-slate-200 bg-slate-50 text-slate-600' };
          return (
            <li key={t.key} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{t.name}</span>
                  <span className={`pill text-[11px] ${state.cls}`}>{state.text}</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t.what} ·{' '}
                  <Link to={t.link} className="font-medium underline underline-offset-2">
                    {n} waiting
                  </Link>
                  {t.key === 'cp' && s.queued.cp_replies
                    ? ` (${s.queued.cp_comments} ${s.queued.cp_comments === 1 ? 'comment' : 'comments'}, ${s.queued.cp_replies} ${s.queued.cp_replies === 1 ? 'reply' : 'replies'})`
                    : ''}
                </p>
                {last ? <p className="mt-0.5 line-clamp-1 text-xs text-slate-400" title={last}>Last: {last}</p> : null}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  id={`ctl-auto-${t.key}`}
                  checked={on}
                  disabled={busy === 'auto-' + t.key}
                  onChange={(e) => {
                    const v = e.target.checked;
                    setS((x) => (x ? { ...x, auto: { ...x.auto, [t.key]: v } } : x));
                    void act('auto-' + t.key, () => setTaskAuto(t.key, v),
                      v ? `${t.name} now starts by itself when work is waiting. ${pickUp}` : `${t.name} no longer starts by itself.`);
                  }}
                />
                Start by itself
              </label>
              <button
                type="button"
                id={`ctl-start-${t.key}`}
                className="btn-primary whitespace-nowrap px-3 py-1.5 text-xs"
                disabled={busy === 'start-' + t.key || n === 0 || isRunning || !!paused || startPending === t.key}
                title={n === 0 ? 'Nothing is waiting' : undefined}
                onClick={() => void act('start-' + t.key, () => startTaskNow(t.key), `Start sent for ${t.name}. ${pickUp}`)}
              >
                {busy === 'start-' + t.key ? 'Sending…' : 'Start now'}
              </button>
            </li>
          );
        })}
      </ul>
      {msg ? <p role="status" className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{msg}</p> : null}
      {s.report_at ? <p className="mt-3 text-[11px] text-slate-400">Last report from LinkedIn {ago(s.report_at)}.</p> : null}
    </Card>
  );
}
