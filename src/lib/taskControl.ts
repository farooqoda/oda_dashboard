import { kickAutopilot } from './extensionBridge';
import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';

/**
 * Task control from the dashboard (2 Dec 2026, extension 4.37+). The LinkedIn tasks that send or sync
 * (Message Studio, Comment Assistant, profile sync) can be started, set to start by themselves, or all
 * stopped from here. Needed for server mode, where nobody sits at the LinkedIn browser; works for
 * everyone else too. The extension picks the change up within 5 minutes, or at once when LinkedIn is
 * open in this same Chrome.
 */
export type CtlTask = 'ms' | 'cp' | 'bl';
export const CTL_TASKS: { key: CtlTask; name: string; what: string; link: string }[] = [
  { key: 'ms', name: 'Message Studio', what: 'Sends the invites and messages you queued', link: '/outreach' },
  { key: 'cp', name: 'Comment Assistant', what: 'Posts the comments and replies you approved', link: '/comments' },
  { key: 'bl', name: 'Profile sync', what: 'Syncs the people you picked in People Search', link: '/bulk-leads' },
];
/** The extension that understands task control. */
export const CTL_MIN_VERSION = [4, 37, 0];

export interface CtlReport {
  v?: string;
  copy?: string;
  mode?: string;
  auto?: Partial<Record<CtlTask, boolean>>;
  busy?: string;
  last?: Partial<Record<CtlTask, string>>;
  once?: CtlTask | null;
  once_result?: { task: CtlTask; result: 'started' | 'empty'; at: number } | null;
  paused_until?: string | null;
  in_hours?: boolean;
  front?: boolean;
}
export interface CtlStatus {
  auto: Partial<Record<CtlTask, boolean>>;
  auto_at: string | null;
  ext_auto: Record<string, boolean> | null;
  start: { task: CtlTask; at: string } | null;
  stop_at: string | null;
  report: CtlReport | null;
  report_at: string | null;
  ext_seen_at: string | null;
  ext_version: string | null;
  paused_until: string | null;
  queued: { ms: number; cp: number; bl: number; cp_comments: number; cp_replies: number };
}

type Result<T> = { data: T; error: null } | { data: null; error: FriendlyError };
const notConfigured = (): FriendlyError => ({ message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' });

/** False until the task-control SQL exists (the card then hides). */
export function isMissingTaskControl(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  return err.code === 'PGRST202' || err.code === '42883' || /gab_ctl_/i.test(err.message ?? '');
}

export async function loadTaskControl(): Promise<Result<CtlStatus>> {
  if (!supabase) return { data: null, error: notConfigured() };
  const { data, error } = await supabase.rpc('gab_ctl_status_me');
  if (error) return { data: null, error: toFriendlyError(error) };
  const d = (data ?? {}) as Partial<CtlStatus> & { ok?: boolean; reason?: string };
  if (d.ok === false) return { data: null, error: { message: 'Could not read your tasks.', hint: d.reason ?? null, code: 'CTL' } };
  return {
    data: {
      auto: d.auto ?? {},
      auto_at: d.auto_at ?? null,
      ext_auto: d.ext_auto ?? null,
      start: d.start ?? null,
      stop_at: d.stop_at ?? null,
      report: d.report ?? null,
      report_at: d.report_at ?? null,
      ext_seen_at: d.ext_seen_at ?? null,
      ext_version: d.ext_version ?? null,
      paused_until: d.paused_until ?? null,
      queued: { ms: 0, cp: 0, bl: 0, cp_comments: 0, cp_replies: 0, ...(d.queued ?? {}) },
    },
    error: null,
  };
}

async function call(fn: string, args?: Record<string, unknown>): Promise<{ ok: boolean; reason?: string; until?: string }> {
  if (!supabase) return { ok: false, reason: 'not_configured' };
  const { data, error } = await supabase.rpc(fn, args ?? {});
  if (error) return { ok: false, reason: error.message };
  const r = (data ?? { ok: false }) as { ok: boolean; reason?: string; until?: string };
  if (r.ok) kickAutopilot();   // LinkedIn in this Chrome picks it up at once
  return r;
}
export const setTaskAuto = (task: CtlTask, on: boolean) => call('gab_ctl_set_auto', { p_task: task, p_on: on });
export const startTaskNow = (task: CtlTask) => call('gab_ctl_start', { p_task: task });
export const stopAllTasks = () => call('gab_ctl_stop_all');

export function versionAtLeast(version: string | null | undefined, min: number[]): boolean {
  if (!version) return false;
  const v = version.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < min.length; i++) {
    if ((v[i] ?? 0) !== min[i]) return (v[i] ?? 0) > min[i];
  }
  return true;
}

/** Whether "start by itself" is on for a task: the dashboard's choice, else what the browser said. */
export function autoOn(s: CtlStatus, task: CtlTask): boolean {
  if (typeof s.auto[task] === 'boolean') return s.auto[task] as boolean;
  if (s.report?.auto && typeof s.report.auto[task] === 'boolean') return s.report.auto[task] as boolean;
  return false;
}

/** The task the browser is working on now, from its last report (fresh = within 10 minutes). */
const BUSY_TASK: Record<string, CtlTask> = { messages: 'ms', comments: 'cp', profile_sync: 'bl', people_search: 'bl' };
export function runningTask(s: CtlStatus): CtlTask | null {
  if (!s.report || !s.report_at || Date.now() - new Date(s.report_at).getTime() > 10 * 60 * 1000) return null;
  return BUSY_TASK[s.report.busy ?? ''] ?? null;
}
