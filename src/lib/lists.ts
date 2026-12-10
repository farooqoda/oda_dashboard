import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';

/**
 * Lead lists (agency plan, phase 1 — Dec 2026). Named lists of people from post engagers and
 * synced leads, with their outreach status in the workspace. Everything goes through the
 * gab_list* functions in Supabase, which also check the "lead_lists" feature and who may see a list
 * (its owner, or a team lead / agency admin / platform admin of its workspace).
 */
type Result<T> = { data: T; error: null } | { data: null; error: FriendlyError };
const notConfigured = { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' };

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  if (!supabase) return { data: null, error: notConfigured };
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: toFriendlyError(error) };
  return { data: data as T, error: null };
}

export interface LeadList {
  id: string;
  name: string;
  description: string | null;
  client_id: string;
  owner_id: string;
  owner_email: string | null;
  mine: boolean;
  created_at: string;
  archived_at: string | null;
  total: number;
  commenters: number;
  likers: number;
  in_leads: number;
  contacted: number;
  accepted: number;
  replied: number;
}

export interface ListItem {
  id: number;
  linkedin_url: string;
  full_name: string | null;
  headline: string | null;
  source: 'engager' | 'lead' | 'search';
  engagement_kind: string | null;
  comment_text: string | null;
  post_id: string | null;
  post_author: string | null;
  post_url: string | null;
  added_at: string;
  lead_id: number | null;
  stage: string | null;
  connection_status: string | null;
  sent_at: string | null;
  accepted_at: string | null;
  replied_at: string | null;
  in_lists: number;
}

export interface PostChoice {
  id: string;
  author_name: string | null;
  post_text: string | null;
  engagers: number;
  commenters: number;
  likers: number;
  scraped_at: string | null;
  in_list: number;
}

export interface PersonChoice {
  id: number;
  full_name: string | null;
  headline: string | null;
  linkedin_url: string;
  label: string | null;
  created_at: string;
  in_list: boolean;
}

export const loadLists = (archived = false) => call<LeadList[]>('gab_lists', { p_archived: archived });
export const createList = (name: string, description?: string) => call<string>('gab_list_create', { p_name: name, p_description: description ?? null });
export const updateList = (id: string, patch: { name?: string; description?: string; archived?: boolean }) =>
  call<null>('gab_list_update', { p_list: id, p_name: patch.name ?? null, p_description: patch.description ?? null, p_archived: patch.archived ?? null });
export const loadListItems = (id: string) => call<ListItem[]>('gab_list_items', { p_list: id });
export const removeListItems = (id: string, items: number[]) => call<number>('gab_list_remove', { p_list: id, p_items: items });
export const loadPostChoices = (id: string, search: string) => call<PostChoice[]>('gab_list_post_choices', { p_list: id, p_search: search || null });
export const loadPeopleChoices = (id: string, source: 'lead' | 'search', search: string) =>
  call<PersonChoice[]>('gab_list_people_choices', { p_list: id, p_source: source, p_search: search || null });
export const addPostsToList = (id: string, posts: string[], kinds: string[]) =>
  call<number>('gab_list_add_posts', { p_list: id, p_posts: posts, p_kinds: kinds });
export const addPeopleToList = (id: string, source: 'lead' | 'search', ids: number[]) =>
  call<number>('gab_list_add_people', { p_list: id, p_source: source, p_ids: ids });

/** What happened with this person so far, in one word. */
export function outreachStatus(i: ListItem): 'replied' | 'accepted' | 'contacted' | 'in leads' | 'new' {
  if (i.replied_at) return 'replied';
  if (i.accepted_at || i.connection_status === 'connected') return 'accepted';
  if (i.sent_at) return 'contacted';
  if (i.lead_id) return 'in leads';
  return 'new';
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const COLUMNS: Array<{ header: string; get: (i: ListItem) => unknown }> = [
  { header: 'Name', get: (i) => i.full_name },
  { header: 'Profile URL', get: (i) => i.linkedin_url },
  { header: 'Headline', get: (i) => i.headline },
  { header: 'Engagement', get: (i) => (i.engagement_kind === 'reaction' ? 'like' : i.engagement_kind) },
  { header: 'Comment', get: (i) => i.comment_text },
  { header: 'Post author', get: (i) => i.post_author },
  { header: 'Post URL', get: (i) => i.post_url },
  { header: 'Came from', get: (i) => (i.source === 'engager' ? 'post engagers' : i.source === 'lead' ? 'Find People' : 'People Search') },
  { header: 'Status', get: (i) => outreachStatus(i) },
  { header: 'Invite / message sent', get: (i) => i.sent_at },
  { header: 'Accepted', get: (i) => i.accepted_at },
  { header: 'Replied', get: (i) => i.replied_at },
  { header: 'Added to list', get: (i) => i.added_at },
];

export function listItemsToCsv(items: ListItem[]): string {
  return [COLUMNS.map((c) => c.header).join(','), ...items.map((i) => COLUMNS.map((c) => cell(c.get(i))).join(','))].join('\r\n');
}

export const addEngagersToList = (id: string, engagerIds: number[]) =>
  call<number>('gab_list_add_engagers', { p_list: id, p_ids: engagerIds });
