import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';

/**
 * Admin / team-manager control over a member's Comment-Replies choices (6 Dec 2026).
 * Members already set these on their own Comments page; this lets the admin set them for any
 * member they manage, like the daily limits. Only the three choices that decide WHAT gets
 * answered, plus auto-send — not the prompt or schedule.
 */
export type ReplyField = 'rp_on' | 'rp_own_posts' | 'rp_my_comments' | 'rp_auto_send';
export interface MemberReplySettings {
  rp_on: boolean;
  rp_own_posts: boolean;
  rp_my_comments: boolean;
  rp_auto_send: boolean;
}

type Result<T> = { data: T; error: null; missing?: false } | { data: null; error: FriendlyError | null; missing?: boolean };
const isMissing = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|gab_member_reply_settings/i.test(e.message ?? '');

export async function loadMemberReplySettings(userId: string): Promise<Result<MemberReplySettings>> {
  if (!supabase) return { data: null, error: { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' } };
  const { data, error } = await supabase.rpc('gab_member_reply_settings', { p_user: userId });
  if (error) return isMissing(error) ? { data: null, error: null, missing: true } : { data: null, error: toFriendlyError(error) };
  const d = (data ?? {}) as Partial<MemberReplySettings>;
  return {
    data: {
      rp_on: !!d.rp_on,
      rp_own_posts: !!d.rp_own_posts,
      rp_my_comments: d.rp_my_comments ?? true,
      rp_auto_send: !!d.rp_auto_send,
    },
    error: null,
  };
}

export async function setMemberReplySetting(userId: string, field: ReplyField, value: boolean): Promise<FriendlyError | null> {
  if (!supabase) return { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' };
  const { error } = await supabase.rpc('gab_set_member_reply_setting', { p_user: userId, p_field: field, p_value: value });
  return error ? toFriendlyError(error) : null;
}
