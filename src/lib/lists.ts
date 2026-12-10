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
  assigned_to: string | null;
  assigned_email: string | null;
  lead_owner_email: string | null;
  sync_status: string | null;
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
export const createList = (name: string, description?: string, client?: string | null) =>
  call<string>('gab_list_create', { p_name: name, p_description: description ?? null, p_client: client || null });

/** Workspaces a list can live in: your own, and the ones you manage as team lead / agency admin. */
export interface Workspace {
  client_id: string;
  client_name: string;
  mine: boolean;
  members: number;
}
export const loadWorkspaces = () => call<Workspace[]>('gab_list_workspaces');
export const setListWorkspace = (list: string, client: string) => call<null>('gab_list_set_workspace', { p_list: list, p_client: client });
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
  { header: 'With member', get: (i) => withWhom(i) },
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

// ---------------------------------------------------------------------------
// Rules: people are added to a list by themselves when they come in
// ---------------------------------------------------------------------------
export type RuleSource = 'engagers' | 'search' | 'leads';

export interface ListRule {
  id: number;
  source: RuleSource;
  scope: 'mine' | 'workspace';
  kinds: string[] | null;
  signal_id: number | null;
  signal_label: string | null;
  post_author: string | null;
  post_keywords: string | null;
  search_label: string | null;
  headline_include: string | null;
  headline_exclude: string | null;
  enabled: boolean;
  created_at: string;
  added: number;
}

export interface RuleDraft {
  source: RuleSource;
  scope: 'mine' | 'workspace';
  kinds: string[];
  signal_id: string;
  post_author: string;
  post_keywords: string;
  search_label: string;
  headline_include: string;
  headline_exclude: string;
}

export interface RuleChoices {
  manager: boolean;
  signals: { id: number; label: string }[];
  labels: string[];
}

export const loadRules = (list: string) => call<ListRule[]>('gab_list_rules_of', { p_list: list });
export const loadRuleChoices = (list: string) => call<RuleChoices>('gab_list_rule_choices', { p_list: list });
export const saveRule = (list: string, id: number | null, rule: RuleDraft) => call<number>('gab_list_rule_save', { p_list: list, p_id: id, p_rule: rule });
export const setRule = (list: string, id: number, change: { enabled?: boolean; remove?: boolean }) =>
  call<null>('gab_list_rule_set', { p_list: list, p_id: id, p_enabled: change.enabled ?? null, p_remove: change.remove ?? false });
export const applyRule = (list: string, id: number) => call<number>('gab_list_rule_apply', { p_list: list, p_id: id });

/** One line that says what the rule does. */
export function describeRule(r: ListRule): string {
  const parts: string[] = [];
  if (r.source === 'engagers') {
    const k = r.kinds?.length ? r.kinds.map((x) => (x === 'comment' ? 'commenters' : x === 'reaction' ? 'likers' : 'reposters')).join(' and ') : 'everyone who engages';
    parts.push(`Post engagers: ${k}`);
    if (r.signal_label) parts.push(`posts found by the Autopilot signal “${r.signal_label}”`);
    if (r.post_author) parts.push(`posts by someone named “${r.post_author}”`);
    if (r.post_keywords) parts.push(`posts that mention ${r.post_keywords}`);
  } else if (r.source === 'search') {
    parts.push(r.search_label ? `People Search: the search “${r.search_label}”` : 'People Search: every search');
  } else {
    parts.push('Find People: every profile synced');
  }
  if (r.headline_include) parts.push(`headline has ${r.headline_include}`);
  if (r.headline_exclude) parts.push(`not ${r.headline_exclude}`);
  parts.push(r.scope === 'workspace' ? 'from the whole workspace' : 'from my own work');
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Team: hand list people to members (team lead / agency admin)
// ---------------------------------------------------------------------------
export interface ListMember {
  member_id: string;
  email: string | null;
  daily_quota: number;
  sync_limit: number;
  invites_today: number;
  open_assigned: number;
  assigned: number;
  synced: number;
  contacted: number;
  accepted: number;
  replied: number;
  /** invited to the team but not signed up yet: cannot be given leads */
  pending: boolean;
}

export interface AssignResult {
  assigned: number;
  skipped: number;
  per_member: Record<string, number>;
}

export const isListManager = (list: string) => call<boolean>('gab_list_manager', { p_list: list });
export const loadListMembers = (list: string) => call<ListMember[]>('gab_list_members', { p_list: list });
/** member set: all to that member; otherwise shared among `members` (or everyone) by daily invite limit. items null = everyone not given out yet. */
export const assignList = (list: string, opts: { items?: number[] | null; member?: string | null; members?: string[] | null; queue?: boolean }) =>
  call<AssignResult>('gab_list_assign', {
    p_list: list,
    p_items: opts.items ?? null,
    p_member: opts.member ?? null,
    p_members: opts.members ?? null,
    p_queue: opts.queue ?? true,
  });
export const unassignList = (list: string, items: number[]) => call<number>('gab_list_unassign', { p_list: list, p_items: items });

/** Who works on this person: the member it was given to, or the member who already has them as a lead. */
export function withWhom(i: ListItem): string | null {
  return i.assigned_email ?? i.lead_owner_email ?? null;
}

// ---------------------------------------------------------------------------
// Messages: what was sent to a person and their reply (own leads, or team lead with "Admin sees message text")
// ---------------------------------------------------------------------------
export interface PersonMessages {
  found: boolean;
  member?: string | null;
  invite?: string | null;
  message?: string | null;
  sent_at?: string | null;
  followup_step?: number | null;
  followup_text?: string | null;
  followup_sent_at?: string | null;
  their_reply?: string | null;
  replied_at?: string | null;
  our_reply?: string | null;
  our_reply_sent_at?: string | null;
}

export const canReadListMessages = (list: string) => call<boolean>('gab_list_messages_allowed', { p_list: list });
export const loadPersonMessages = (list: string, item: number) => call<PersonMessages>('gab_list_messages', { p_list: list, p_item: item });
