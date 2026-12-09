import { useEffect, useState } from 'react';
import { useAuth } from '../data/AuthProvider';
import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';

/**
 * Feature switches (Dec 2026). What each account may use comes from its plan
 * (starter < growth < team < agency), and the platform admin can switch single
 * features on or off per account. Accounts that existed before this keep every
 * feature until the admin changes them. Source of truth: gab_my_features() in Supabase.
 */
export type FeatureKey =
  | 'find_people' | 'people_search' | 'message_studio' | 'conversations' | 'engagers' | 'autopilot'
  | 'comments' | 'publish' | 'prompts' | 'analytics' | 'team' | 'lead_lists' | 'team_message_text' | 'agency';

export const FEATURES: { key: FeatureKey; label: string; hint: string }[] = [
  { key: 'find_people', label: 'Find People', hint: 'Lead capture and AI notes' },
  { key: 'people_search', label: 'People Search', hint: 'Bulk sync from LinkedIn search' },
  { key: 'message_studio', label: 'Message Studio', hint: 'Invites, messages and follow-ups' },
  { key: 'conversations', label: 'Conversations', hint: 'Post scraping' },
  { key: 'engagers', label: 'Post engagers', hint: 'Likers and commenters of posts' },
  { key: 'autopilot', label: 'Autopilot', hint: 'Signals → posts → engagers → outreach' },
  { key: 'comments', label: 'Comments', hint: 'AI comment poster' },
  { key: 'publish', label: 'Publish', hint: 'Content plan and posting' },
  { key: 'prompts', label: 'Prompts', hint: 'Own AI prompts' },
  { key: 'analytics', label: 'Analytics', hint: 'Charts and reports' },
  { key: 'team', label: 'Team', hint: 'Team page for managers' },
  { key: 'lead_lists', label: 'Lead lists', hint: 'Lists, assignment and progress (agency)' },
  { key: 'team_message_text', label: 'Admin sees message text', hint: 'Team admin can read members’ messages and replies' },
  { key: 'agency', label: 'Agency', hint: 'Client workspaces and reports' },
];

/** Which feature a page needs. Pages not listed are open to everyone. */
export const ROUTE_FEATURE: Record<string, FeatureKey> = {
  '/leads': 'find_people',
  '/bulk-leads': 'people_search',
  '/outreach': 'message_studio',
  '/posts': 'conversations',
  '/autopilot': 'autopilot',
  '/comments': 'comments',
  '/publish': 'publish',
  '/prompts': 'prompts',
  '/analytics': 'analytics',
  '/team': 'team',
  '/agency': 'agency',
  '/lists': 'lead_lists',
};

export type FeatureMap = Partial<Record<FeatureKey, boolean>>;

let cache: { uid: string; map: FeatureMap | null } | null = null;
let inflight: { uid: string; p: Promise<FeatureMap | null> } | null = null;

function fetchMine(uid: string): Promise<FeatureMap | null> {
  if (cache && cache.uid === uid) return Promise.resolve(cache.map);
  if (inflight && inflight.uid === uid) return inflight.p;
  const p = (async () => {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('gab_my_features');
    // database step not run yet (or any error): hide nothing
    const map = !error && data && typeof data === 'object' ? (data as FeatureMap) : null;
    cache = { uid, map };
    return map;
  })();
  inflight = { uid, p };
  void p.finally(() => { if (inflight && inflight.p === p) inflight = null; });
  return p;
}

/** Forget the cached switches (after the admin changes them). */
export function resetFeatureCache() {
  cache = null;
}

export function useFeatures(): { ready: boolean; has: (k: FeatureKey) => boolean } {
  const { user } = useAuth();
  const uid = user?.id ?? '';
  const [map, setMap] = useState<FeatureMap | null>(cache && cache.uid === uid ? cache.map : null);
  const [ready, setReady] = useState(!!(cache && cache.uid === uid));
  useEffect(() => {
    let cancelled = false;
    if (!uid) return;
    void fetchMine(uid).then((m) => {
      if (!cancelled) { setMap(m); setReady(true); }
    });
    return () => { cancelled = true; };
  }, [uid]);
  // unknown (loading, or switches not set up) = allowed, so nothing flickers away or breaks
  return { ready, has: (k) => !map || map[k] !== false };
}

// --------------------------------------------------------------------------------------
// Platform admin
// --------------------------------------------------------------------------------------
type Result<T> = { data: T; error: null } | { data: null; error: FriendlyError };
const notConfigured = { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' };

export interface AccountFeatures {
  user_id: string;
  email: string | null;
  client_id: string | null;
  plan: string;
  legacy: boolean;
  features: FeatureMap;
  overrides: FeatureMap;
}

export async function loadAccountFeatures(): Promise<Result<AccountFeatures[]>> {
  if (!supabase) return { data: null, error: notConfigured };
  const { data, error } = await supabase.rpc('gab_admin_features');
  if (error) return { data: null, error: toFriendlyError(error) };
  return { data: (data as AccountFeatures[]) ?? [], error: null };
}

/** enabled: true/false = override; null = back to the plan default. Returns the account's new switches. */
export async function setAccountFeature(userId: string, key: FeatureKey, enabled: boolean | null): Promise<Result<FeatureMap>> {
  if (!supabase) return { data: null, error: notConfigured };
  const { data, error } = await supabase.rpc('gab_admin_set_feature', { p_user: userId, p_feature: key, p_enabled: enabled });
  if (error) return { data: null, error: toFriendlyError(error) };
  resetFeatureCache();
  return { data: (data as FeatureMap) ?? {}, error: null };
}

/** Old accounts keep every feature (legacy) until this is turned off; then the plan decides. */
export async function setAccountLegacy(userId: string, legacy: boolean): Promise<Result<FeatureMap>> {
  if (!supabase) return { data: null, error: notConfigured };
  const { data, error } = await supabase.rpc('gab_admin_set_legacy', { p_user: userId, p_legacy: legacy });
  if (error) return { data: null, error: toFriendlyError(error) };
  resetFeatureCache();
  return { data: (data as FeatureMap) ?? {}, error: null };
}
