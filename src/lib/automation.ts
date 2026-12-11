import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';
import { isMissingColumn } from './engagers';

/**
 * Batch A (extension v4.24): per-member automation settings, stored in the
 * member's own gab_comment_settings row (Row Level Security: own row only).
 *  - working hours: runs that start by themselves (⚡) only start/continue inside them
 *  - warm-up: a new LinkedIn account sends fewer invites a day at first
 *  - safety pause: set by the extension when LinkedIn shows a warning
 *  - inbox check: when the extension last read the inbox and connections
 */
export interface AutomationSettings {
  schedule_on: boolean;
  work_days: number[]; // 1 = Monday … 7 = Sunday
  work_start: string; // "HH:MM"
  work_end: string;
  work_tz: string;
  warmup_on: boolean;
  warmup_started_on: string | null;
  safety_paused_until: string | null;
  last_warning_at: string | null;
  last_warning_text: string | null;
  inbox_checked_at: string | null;
  inbox_last_result: { replies?: number; accepted?: number; conversations?: number; connections?: number } | null;
  /** Batch B: 'approve' = follow-ups wait in Message Studio; 'auto' = sent without asking. */
  followup_mode: 'approve' | 'auto';
  /** Days to wait: [first follow-up after the first message, second after the first follow-up, …] */
  followup_days: number[];
  /** Batch C: the morning email ("today" list) and what the extension last reported. */
  digest_on: boolean;
  digest_hour: number;
  ext_auto: { ms?: boolean; bl?: boolean; eg?: boolean } | null;
  ext_seen_at: string | null;
  ext_version: string | null;
  /** false until the Batch C database step is run (then the ext_* fields mean something). */
  batch_c: boolean;
}

export const DEFAULT_AUTOMATION: AutomationSettings = {
  schedule_on: false,
  work_days: [1, 2, 3, 4, 5],
  work_start: '09:00',
  work_end: '18:00',
  work_tz: guessTimeZone(),
  warmup_on: false,
  warmup_started_on: null,
  safety_paused_until: null,
  last_warning_at: null,
  last_warning_text: null,
  inbox_checked_at: null,
  inbox_last_result: null,
  followup_mode: 'approve',
  followup_days: [4, 7],
  digest_on: true,
  digest_hour: 8,
  ext_auto: null,
  ext_seen_at: null,
  ext_version: null,
  batch_c: false,
};

export function guessTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Toronto';
  } catch {
    return 'America/Toronto';
  }
}

export const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const COLUMNS =
  'schedule_on, work_days, work_start, work_end, work_tz, warmup_on, warmup_started_on, safety_paused_until, last_warning_at, last_warning_text, inbox_checked_at, inbox_last_result, followup_mode, followup_days';
const COLUMNS_C = ', digest_on, digest_hour, ext_auto, ext_seen_at, ext_version';

type Result<T> = { data: T; error: null } | { data: null; error: FriendlyError };

/** null data + missing=true: the Batch A database step has not been run yet. */
export async function loadAutomation(userId: string): Promise<Result<AutomationSettings> & { missing?: boolean }> {
  if (!supabase) return { data: null, error: { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' } };
  // Batch C columns are optional: before that database step, load without them.
  let batchC = true;
  let { data, error } = await supabase.from('gab_comment_settings').select(COLUMNS + COLUMNS_C).eq('user_id', userId).maybeSingle();
  if (error && isMissingColumn(error)) {
    batchC = false;
    ({ data, error } = await supabase.from('gab_comment_settings').select(COLUMNS).eq('user_id', userId).maybeSingle());
  }
  if (error) {
    if (isMissingColumn(error)) return { data: null, error: toFriendlyError(error), missing: true };
    return { data: null, error: toFriendlyError(error) };
  }
  if (!data) return { data: { ...DEFAULT_AUTOMATION, batch_c: batchC }, error: null };
  const row = data as unknown as Record<string, unknown>;
  const hhmm = (v: unknown, d: string) => (typeof v === 'string' && /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : d);
  return {
    data: {
      ...DEFAULT_AUTOMATION,
      ...(row as Partial<AutomationSettings>),
      work_days: Array.isArray(row.work_days) ? (row.work_days as unknown[]).map(Number) : DEFAULT_AUTOMATION.work_days,
      work_start: hhmm(row.work_start, '09:00'),
      work_end: hhmm(row.work_end, '18:00'),
      work_tz: typeof row.work_tz === 'string' && row.work_tz ? row.work_tz : DEFAULT_AUTOMATION.work_tz,
      followup_mode: row.followup_mode === 'auto' ? 'auto' : 'approve',
      followup_days: Array.isArray(row.followup_days) ? (row.followup_days as unknown[]).map(Number).filter((n) => n > 0) : [4, 7],
      digest_on: row.digest_on !== false,
      digest_hour: Number.isInteger(row.digest_hour) ? Number(row.digest_hour) : 8,
      batch_c: batchC,
    },
    error: null,
  };
}

export type AutomationPatch = Partial<
  Pick<
    AutomationSettings,
    'schedule_on' | 'work_days' | 'work_start' | 'work_end' | 'work_tz' | 'warmup_on' | 'safety_paused_until' | 'followup_mode' | 'followup_days' | 'digest_on' | 'digest_hour'
  >
>;

export async function saveAutomation(userId: string, clientId: string | null, patch: AutomationPatch): Promise<FriendlyError | null> {
  if (!supabase) return { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' };
  const { data: existing, error: readError } = await supabase
    .from('gab_comment_settings')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (readError) return toFriendlyError(readError);
  const row = { ...patch, updated_at: new Date().toISOString() };
  const { error } = existing
    ? await supabase.from('gab_comment_settings').update(row).eq('user_id', userId)
    : await supabase.from('gab_comment_settings').insert({ user_id: userId, client_id: clientId, ...row });
  return error ? toFriendlyError(error) : null;
}

export function isPaused(s: AutomationSettings | null): boolean {
  return !!(s && s.safety_paused_until && new Date(s.safety_paused_until).getTime() > Date.now());
}

/** The member's warm-up limit today (same steps as the server): 8 → 12 → 16 → normal. */
export function warmupLimit(startedOn: string | null, normal: number): number {
  if (!startedOn) return Math.min(8, normal);
  const days = Math.floor((Date.now() - new Date(startedOn + 'T00:00:00').getTime()) / 86400000);
  const step = days < 7 ? 8 : days < 14 ? 12 : days < 21 ? 16 : normal;
  return Math.min(step, normal);
}

/** All IANA time zones the browser knows (fallback: a short list). */
/** Well-known time zones, named by country and city, shown first in every time zone list. */
const COMMON_ZONES: Array<[string, string]> = [
  ['Asia/Karachi', 'Pakistan — Karachi, Lahore, Islamabad'],
  ['Asia/Kolkata', 'India — Delhi, Mumbai'],
  ['Asia/Dubai', 'United Arab Emirates — Dubai'],
  ['Asia/Riyadh', 'Saudi Arabia — Riyadh'],
  ['Asia/Qatar', 'Qatar — Doha'],
  ['Asia/Dhaka', 'Bangladesh — Dhaka'],
  ['Asia/Kabul', 'Afghanistan — Kabul'],
  ['Asia/Tehran', 'Iran — Tehran'],
  ['Asia/Kathmandu', 'Nepal — Kathmandu'],
  ['Asia/Colombo', 'Sri Lanka — Colombo'],
  ['Europe/Istanbul', 'Turkey — Istanbul'],
  ['Europe/London', 'United Kingdom — London'],
  ['Europe/Dublin', 'Ireland — Dublin'],
  ['Europe/Berlin', 'Germany — Berlin'],
  ['Europe/Paris', 'France — Paris'],
  ['Europe/Amsterdam', 'Netherlands — Amsterdam'],
  ['Europe/Madrid', 'Spain — Madrid'],
  ['Europe/Rome', 'Italy — Rome'],
  ['Europe/Warsaw', 'Poland — Warsaw'],
  ['Africa/Cairo', 'Egypt — Cairo'],
  ['Africa/Lagos', 'Nigeria — Lagos'],
  ['Africa/Nairobi', 'Kenya — Nairobi'],
  ['Africa/Johannesburg', 'South Africa — Johannesburg'],
  ['Africa/Casablanca', 'Morocco — Casablanca'],
  ['America/Toronto', 'Canada (Eastern) — Toronto, Ottawa'],
  ['America/Vancouver', 'Canada (Pacific) — Vancouver'],
  ['America/Halifax', 'Canada (Atlantic) — Halifax'],
  ['America/New_York', 'USA (Eastern) — New York'],
  ['America/Chicago', 'USA (Central) — Chicago'],
  ['America/Denver', 'USA (Mountain) — Denver'],
  ['America/Phoenix', 'USA (Arizona) — Phoenix'],
  ['America/Los_Angeles', 'USA (Pacific) — Los Angeles'],
  ['America/Anchorage', 'USA (Alaska) — Anchorage'],
  ['Pacific/Honolulu', 'USA (Hawaii) — Honolulu'],
  ['America/Mexico_City', 'Mexico — Mexico City'],
  ['America/Bogota', 'Colombia — Bogotá'],
  ['America/Sao_Paulo', 'Brazil — São Paulo'],
  ['America/Argentina/Buenos_Aires', 'Argentina — Buenos Aires'],
  ['Asia/Singapore', 'Singapore'],
  ['Asia/Kuala_Lumpur', 'Malaysia — Kuala Lumpur'],
  ['Asia/Jakarta', 'Indonesia — Jakarta'],
  ['Asia/Manila', 'Philippines — Manila'],
  ['Asia/Shanghai', 'China — Beijing, Shanghai'],
  ['Asia/Hong_Kong', 'Hong Kong'],
  ['Asia/Tokyo', 'Japan — Tokyo'],
  ['Asia/Seoul', 'South Korea — Seoul'],
  ['Australia/Perth', 'Australia (West) — Perth'],
  ['Australia/Brisbane', 'Australia (Queensland) — Brisbane'],
  ['Australia/Sydney', 'Australia (East) — Sydney, Melbourne'],
  ['Pacific/Auckland', 'New Zealand — Auckland'],
  ['UTC', 'UTC (no time zone)'],
];
const COMMON_NAME = new Map(COMMON_ZONES);

/** Minutes ahead of UTC right now, e.g. 300 for Pakistan (worked out once per zone and page load). */
const OFFSETS = new Map<string, number>();
function zoneOffset(z: string): number {
  const known = OFFSETS.get(z);
  if (known !== undefined) return known;
  const v = readOffset(z);
  OFFSETS.set(z, v);
  return v;
}
function readOffset(z: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date());
    const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
    if (!m) return 0;
    const v = Number(m[2]) * 60 + Number(m[3] ?? 0);
    return m[1] === '-' ? -v : v;
  } catch {
    return 0;
  }
}

/** "(UTC+05:00) Pakistan — Karachi, Lahore, Islamabad", or "(UTC+05:00) Asia / Tashkent" for the others. */
export function timeZoneLabel(z: string): string {
  const off = zoneOffset(z);
  const a = Math.abs(off);
  const utc = `(UTC${off < 0 ? '−' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')})`;
  const name = COMMON_NAME.get(z) ?? z.replace(/_/g, ' ').split('/').join(' / ');
  return `${utc} ${name}`;
}

/**
 * Every time zone the browser knows, the well-known ones (named by country) first, each group sorted by UTC offset.
 * Pakistan and the other common zones are always included, even if the browser's own list leaves them out.
 */
let ZONE_LIST: string[] | null = null;
export function timeZones(): string[] {
  if (ZONE_LIST) return ZONE_LIST;
  let all: string[] = [];
  try {
    const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    if (fn) all = fn('timeZone');
  } catch {
    /* older browser */
  }
  const byOffset = (a: string, b: string) => zoneOffset(a) - zoneOffset(b) || a.localeCompare(b);
  const common = COMMON_ZONES.map(([z]) => z).filter((z) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: z });
      return true;
    } catch {
      return false;
    }
  }).sort(byOffset);
  const rest = all.filter((z) => !COMMON_NAME.has(z)).sort(byOffset);
  ZONE_LIST = [...common, ...rest];
  return ZONE_LIST;
}
