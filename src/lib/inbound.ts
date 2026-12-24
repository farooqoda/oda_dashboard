import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';

/**
 * Inbound: people who reached out first (a message from someone who is not a lead, or an invitation they sent).
 * The extension reads them during the inbox check; the n8n Inbox Sync saves them in gab_inbound.
 */
export interface InboundPerson {
  id: number;
  kind: 'message' | 'invitation';
  name: string | null;
  profile_url: string | null;
  headline: string | null;
  note: string | null;
  mutual: string | null;
  snippet: string | null;
  last_time: string | null;
  first_seen_at: string;
  last_seen_at: string;
  status: 'new' | 'added' | 'dismissed' | 'lead';
  /** set when the person is already one of your leads */
  lead_id?: number | null;
}

type Result<T> = { data: T; error: null } | { data: null; error: FriendlyError };
const notConfigured = <T,>(): Result<T> => ({ data: null, error: { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' } });

export async function loadInbound(open = true): Promise<Result<InboundPerson[]>> {
  if (!supabase) return notConfigured();
  const { data, error } = await supabase.rpc('gab_inbound_list', { p_open: open });
  if (error) return { data: null, error: toFriendlyError(error) };
  return { data: (data ?? []) as InboundPerson[], error: null };
}

export async function dismissInbound(ids: number[]): Promise<Result<number>> {
  if (!supabase) return notConfigured();
  const { data, error } = await supabase.rpc('gab_inbound_set', { p_ids: ids, p_status: 'dismissed' });
  if (error) return { data: null, error: toFriendlyError(error) };
  return { data: Number(data) || 0, error: null };
}

export interface ToPeopleResult {
  added?: number;
  already_leads?: number;
  already_in_people_search?: number;
  no_link: number;
}

/** People with a profile link go to People Search, picked for syncing; the extension then makes them full leads. */
export async function inboundToPeople(ids: number[]): Promise<Result<ToPeopleResult>> {
  if (!supabase) return notConfigured();
  const { data, error } = await supabase.rpc('gab_inbound_to_people', { p_ids: ids, p_queue: true });
  if (error) return { data: null, error: toFriendlyError(error) };
  return { data: (data ?? { no_link: 0 }) as ToPeopleResult, error: null };
}
