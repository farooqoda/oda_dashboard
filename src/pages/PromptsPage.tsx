import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, ErrorState, InlineError, PageHeader, SkeletonCards } from '../components/ui';
import { useAuth } from '../data/AuthProvider';
import {
  INVITE_LIMIT_OPTIONS,
  createPromptSet,
  deletePromptSet,
  loadOutreachSettings,
  loadPromptSetVersions,
  loadPromptSets,
  restorePromptSetVersion,
  saveOutreachSettings,
  updatePromptSet,
  type PromptSet,
  type PromptSetDraft,
  type PromptSetVersion,
} from '../lib/prompts';
import { formatDateTime } from '../lib/format';
import { Link } from 'react-router-dom';
import type { FriendlyError } from '../lib/supabase';

const EMPTY: PromptSetDraft = { name: '', profiling_instructions: '', invite_instructions: '', sender_name: '', chat_prompt: '', comment_prompt: '' };

const PROFILING_HINT =
  'Example: You review LinkedIn profiles for our organization. Decide which of our programs fits this person, what they may need, and what relationship value they could offer. Separate facts from guesses.';
const INVITE_HINT =
  'Example: We are a registered Ontario not-for-profit helping small businesses and newcomers with AI and digital skills. Mention one specific thing from their profile. Warm, no selling, no links.';
const CHAT_HINT =
  'Example: Write like a peer, mention one specific thing from their profile, explain in one sentence how we help organizations like theirs, and ask if they are open to a short chat.';

function sameDraft(a: PromptSetDraft, b: PromptSetDraft) {
  return (
    a.name === b.name &&
    a.profiling_instructions === b.profiling_instructions &&
    a.invite_instructions === b.invite_instructions &&
    a.sender_name === b.sender_name &&
    a.chat_prompt === b.chat_prompt &&
    a.comment_prompt === b.comment_prompt
  );
}

function toDraft(p: PromptSet): PromptSetDraft {
  return {
    name: p.name,
    profiling_instructions: p.profiling_instructions ?? '',
    invite_instructions: p.invite_instructions ?? '',
    sender_name: p.sender_name ?? '',
    chat_prompt: p.chat_prompt ?? '',
    comment_prompt: p.comment_prompt ?? '',
  };
}

const COMMENT_HINT =
  'Example: I am a consultant helping small businesses automate their work with AI. I want to reach founders and operations managers. Comment like a practitioner: add one concrete point or a question about the post, friendly and short. Avoid selling and buzzwords.';

/** Earlier texts of one prompt set, with Restore. */
function SetHistory({ setId, onRestored }: { setId: string; onRestored: () => void }) {
  const [rows, setRows] = useState<PromptSetVersion[] | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadPromptSetVersions(setId).then((r) => (r.error ? setErr(r.error) : setRows(r.data)));
  }, [setId]);
  const restore = async (v: PromptSetVersion) => {
    if (!window.confirm(`Put back the text saved on ${formatDateTime(v.saved_at) ?? v.saved_at}? The current text is kept in the history.`)) return;
    setBusy(true);
    const r = await restorePromptSetVersion(v.id);
    setBusy(false);
    if (r.error) return setErr(r.error);
    onRestored();
  };
  const part = (label: string, text: string | null) =>
    text ? (
      <div className="mt-2">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs text-slate-700">{text}</p>
      </div>
    ) : null;
  return (
    <div className="rounded-md border border-slate-200 p-3" aria-label="History of this prompt set">
      <p className="text-sm font-medium text-slate-800">History</p>
      {err ? <div className="mt-2"><InlineError error={err} /></div> : null}
      {!rows ? (
        <p className="mt-1 text-xs text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">No earlier versions yet. Each time you save, the text before it is kept here.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {rows.map((v) => (
            <li key={v.id} className="py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-700">{formatDateTime(v.saved_at) ?? v.saved_at}</span>
                {v.name ? <span className="text-xs text-slate-500">“{v.name}”</span> : null}
                <span className="ml-auto flex gap-1">
                  <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setOpenRow(openRow === v.id ? null : v.id)}>
                    {openRow === v.id ? 'Hide' : 'Show'}
                  </button>
                  <button type="button" className="btn-secondary px-2 py-0.5 text-xs" disabled={busy} onClick={() => void restore(v)}>
                    Restore
                  </button>
                </span>
              </div>
              {openRow === v.id ? (
                <div>
                  {part('Profiling instructions', v.profiling_instructions)}
                  {part('Connection note instructions', v.invite_instructions)}
                  {part('Chat message prompt', v.chat_prompt)}
                  {part('Comment prompt', v.comment_prompt)}
                  {part('Your name', v.sender_name)}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lead Scraper prompt sets
// ---------------------------------------------------------------------------
function LeadPromptSets({ userId, clientId, inviteLimit }: { userId: string; clientId: string | null; inviteLimit: number }) {
  const [sets, setSets] = useState<PromptSet[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | 'new' | null>(null);
  const [draft, setDraft] = useState<PromptSetDraft>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<FriendlyError | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const load = useCallback(async () => {
    const [s, o] = await Promise.all([loadPromptSets(), loadOutreachSettings(userId)]);
    if (s.error) setLoadError(s.error);
    else if (o.error) setLoadError(o.error);
    else {
      setLoadError(null);
      setSets(s.data);
      setActiveId(o.data.active_prompt_set_id);
      return { sets: s.data, active: o.data.active_prompt_set_id };
    }
    return null;
  }, [userId]);

  useEffect(() => {
    void load().then((res) => {
      setLoaded(true);
      if (res && res.sets.length) {
        const first = res.sets.find((x) => x.id === res.active) ?? res.sets[0];
        setOpenId(first.id);
        setDraft(toDraft(first));
      }
    });
  }, [load]);

  const openSet = useMemo(() => (openId && openId !== 'new' ? sets.find((x) => x.id === openId) ?? null : null), [openId, sets]);
  const baseline = openSet ? toDraft(openSet) : EMPTY;
  const dirty = openId !== null && !sameDraft(draft, baseline);

  const confirmLeave = () => !dirty || window.confirm('You have unsaved changes in this prompt set. Discard them?');

  const choose = (id: string | 'new') => {
    if (id === openId || !confirmLeave()) return;
    setError(null);
    setNotice(null);
    setShowHistory(false);
    setOpenId(id);
    if (id === 'new') {
      // a new set starts with the chat and comment prompts in use today
      const cur = sets.find((x) => x.id === activeId);
      setDraft({ ...EMPTY, name: sets.length ? '' : 'My prompt', chat_prompt: cur?.chat_prompt ?? '', comment_prompt: cur?.comment_prompt ?? '' });
    }
    else setDraft(toDraft(sets.find((x) => x.id === id)!));
  };

  const save = async () => {
    if (!draft.name.trim()) {
      setError({ message: 'Give this prompt set a name.', hint: null, code: 'NAME' });
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = openId === 'new' ? await createPromptSet(userId, clientId, draft) : await updatePromptSet(openId as string, draft);
    if (res.error) setError(res.error);
    else {
      // The very first set is put to use straight away.
      if (openId === 'new' && !activeId) {
        const act = await saveOutreachSettings(userId, clientId, { active_prompt_set_id: res.data.id });
        if (act.error) setError(act.error);
      }
      await load();
      setOpenId(res.data.id);
      setDraft(toDraft(res.data));
      setHistoryKey((k) => k + 1);
      setNotice('Saved. The text before it is kept in History.');
    }
    setBusy(false);
  };

  const use = async (id: string) => {
    setBusy(true);
    setError(null);
    const res = await saveOutreachSettings(userId, clientId, { active_prompt_set_id: id });
    if (res.error) setError(res.error);
    else {
      setActiveId(id);
      setNotice('In use. Its profiling, connection note, chat and comment prompts are used from now on.');
    }
    setBusy(false);
  };

  const restored = async () => {
    const next = await load();
    const s = next?.sets.find((x) => x.id === openId);
    if (s) setDraft(toDraft(s));
    setHistoryKey((k) => k + 1);
    setNotice('Restored. The text it replaced is kept in History.');
  };

  const duplicate = () => {
    if (!confirmLeave()) return;
    setOpenId('new');
    setDraft({ ...draft, name: `${draft.name || 'Prompt'} (copy)`.slice(0, 80) });
    setNotice(null);
  };

  const remove = async () => {
    if (!openSet || !window.confirm(`Delete "${openSet.name}"? This cannot be undone.`)) return;
    setBusy(true);
    const res = await deletePromptSet(openSet.id);
    if (res.error) setError(res.error);
    else {
      const next = await load();
      const first = next?.sets[0] ?? null;
      setOpenId(first ? first.id : null);
      setDraft(first ? toDraft(first) : EMPTY);
      setNotice(null);
    }
    setBusy(false);
  };

  const field = (key: keyof PromptSetDraft) => ({
    value: draft[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft((d) => ({ ...d, [key]: e.target.value }));
      setNotice(null);
    },
  });

  if (!loaded) return <SkeletonCards count={1} />;
  if (loadError) return <ErrorState error={loadError} onRetry={() => void load()} />;

  return (
    <Card
      title="Prompt sets"
      description="A prompt set holds all your prompts: profiling and connection note (Find People), chat message (Message Studio) and comment. Keep as many as you like and choose the one in use; switching sets switches all of them. Every save keeps the earlier text in History."
      className="mb-6"
    >
      <div className="flex flex-col gap-5 lg:flex-row">
        {/* The list */}
        <div className="lg:w-64 lg:shrink-0">
          <ul className="space-y-1.5" aria-label="Prompt sets">
            {sets.map((set) => (
              <li key={set.id}>
                <button
                  type="button"
                  onClick={() => choose(set.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                    openId === set.id ? 'border-brand-500 bg-brand-50 text-brand-900' : 'border-line bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                  aria-current={openId === set.id ? 'true' : undefined}
                >
                  <span className="truncate font-medium">{set.name}</span>
                  {activeId === set.id ? (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      In use
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-secondary mt-3 w-full" onClick={() => choose('new')} disabled={busy}>
            + New prompt set
          </button>
          {!sets.length ? (
            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              No prompt sets yet. Until you save one, Find People uses your team's prompt set, or a built-in
              default if nobody has one. Copy your old Google Sheet prompt here to keep using it.
            </p>
          ) : !activeId ? (
            <p className="mt-3 text-xs leading-relaxed text-amber-800">
              None is in use yet. Open one and press "Use this prompt set".
            </p>
          ) : null}
        </div>

        {/* The editor */}
        {openId ? (
          <form
            className="min-w-0 flex-1 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="ps-name" className="block text-sm font-medium text-slate-800">
                  Name
                </label>
                <input id="ps-name" className="input mt-1" maxLength={80} placeholder="e.g. Nonprofit leaders" {...field('name')} />
              </div>
              <div>
                <label htmlFor="ps-sender" className="block text-sm font-medium text-slate-800">
                  Your name, for signing messages
                </label>
                <input id="ps-sender" className="input mt-1" placeholder="e.g. Bashir" {...field('sender_name')} />
              </div>
            </div>

            <div>
              <label htmlFor="ps-profiling" className="block text-sm font-medium text-slate-800">
                Profiling instructions
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                How the AI should read a profile and what it should work out. Any length. The fit score, bucket and
                personality fields are always added.
              </p>
              <textarea id="ps-profiling" className="input mt-2 min-h-[260px] leading-relaxed" placeholder={PROFILING_HINT} {...field('profiling_instructions')} />
              <p className="mt-1 text-right text-[11px] tabular-nums text-slate-400">
                {draft.profiling_instructions.length.toLocaleString()} characters
              </p>
            </div>

            <div>
              <label htmlFor="ps-invite" className="block text-sm font-medium text-slate-800">
                Connection note instructions
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                Who you are and what the note should say. The note is always kept under {inviteLimit} characters, your
                LinkedIn limit below.
              </p>
              <textarea id="ps-invite" className="input mt-2 min-h-[140px] leading-relaxed" placeholder={INVITE_HINT} {...field('invite_instructions')} />
              <p className="mt-1 text-right text-[11px] tabular-nums text-slate-400" data-testid="invite-instr-count">
                {draft.invite_instructions.length.toLocaleString()} characters
              </p>
            </div>

            <div>
              <label htmlFor="ps-chat" className="block text-sm font-medium text-slate-800">
                Chat message prompt
              </label>
              <p className="mt-0.5 text-xs text-slate-500">For leads you are already connected to: the longer message Message Studio sends in their chat.</p>
              <textarea id="ps-chat" className="input mt-2 min-h-[140px] leading-relaxed" placeholder={CHAT_HINT} {...field('chat_prompt')} />
              <p className="mt-1 text-right text-[11px] tabular-nums text-slate-400" data-testid="chat-prompt-count">
                {draft.chat_prompt.length.toLocaleString()} characters
              </p>
            </div>

            <div>
              <label htmlFor="ps-comment" className="block text-sm font-medium text-slate-800">
                Comment prompt
              </label>
              <p className="mt-0.5 text-xs text-slate-500">
                Instructions for the AI that writes your comments on posts: who you are, what you offer, who you want to reach,
                your tone, what to avoid. Any length. The AI always reacts to the specific post, never adds hashtags or links,
                and skips posts that aren’t worth a comment. Comment language and the daily limit are on the{' '}
                <Link to="/comments" className="underline underline-offset-2">Comments page</Link>.
              </p>
              <textarea id="ps-comment" className="input mt-2 min-h-[140px] leading-relaxed" placeholder={COMMENT_HINT} {...field('comment_prompt')} />
              <p className="mt-1 text-right text-[11px] tabular-nums text-slate-400">
                {draft.comment_prompt.length.toLocaleString()} characters
              </p>
            </div>

            {error ? <InlineError error={error} /> : null}

            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="btn-primary" disabled={busy || (!dirty && openId !== 'new')}>
                {busy ? 'Saving…' : openId === 'new' ? 'Create prompt set' : 'Save changes'}
              </button>
              {openSet && activeId !== openSet.id ? (
                <button type="button" className="btn-secondary" disabled={busy || dirty} onClick={() => void use(openSet.id)}
                  title={dirty ? 'Save your changes first' : undefined}>
                  Use this prompt set
                </button>
              ) : null}
              {openSet ? (
                <>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => setShowHistory((h) => !h)} aria-expanded={showHistory}>
                    {showHistory ? 'Hide history' : 'History'}
                  </button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={duplicate}>
                    Duplicate
                  </button>
                  <button type="button" className="btn-ghost text-red-700 hover:bg-red-50" disabled={busy} onClick={() => void remove()}>
                    Delete
                  </button>
                </>
              ) : (
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => {
                  const first = sets.find((x) => x.id === activeId) ?? sets[0];
                  setOpenId(first ? first.id : null);
                  setDraft(first ? toDraft(first) : EMPTY);
                  setError(null);
                }}>
                  Cancel
                </button>
              )}
              {notice ? <span className="text-xs font-medium text-emerald-700">{notice}</span> : null}
              {dirty && !notice ? <span className="text-xs text-amber-800">Unsaved changes</span> : null}
            </div>
            {showHistory && openSet ? <SetHistory key={openSet.id + ':' + historyKey} setId={openSet.id} onRestored={() => void restored()} /> : null}
          </form>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-line p-8 text-sm text-slate-600">
            Press "New prompt set" to write your first one.
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// LinkedIn account: invite note length
// ---------------------------------------------------------------------------
function InviteLength({
  userId,
  clientId,
  value,
  onChange,
}: {
  userId: string;
  clientId: string | null;
  value: 200 | 300;
  onChange: (v: 200 | 300) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [saved, setSaved] = useState(false);

  const pick = async (v: 200 | 300) => {
    if (v === value) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    const res = await saveOutreachSettings(userId, clientId, { invite_char_limit: v });
    if (res.error) setError(res.error);
    else {
      onChange(v);
      setSaved(true);
    }
    setBusy(false);
  };

  return (
    <Card
      title="Your LinkedIn account"
      description="LinkedIn limits how long a connection note can be. New notes are written to fit, and Message Studio checks every note against it."
      className="mb-6"
    >
      <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
        <legend className="sr-only">LinkedIn account type</legend>
        {INVITE_LIMIT_OPTIONS.map((o) => (
          <label
            key={o.value}
            className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 ${
              value === o.value ? 'border-brand-500 bg-brand-50' : 'border-line bg-white hover:bg-slate-50'
            }`}
          >
            <input
              type="radio"
              name="invite-limit"
              className="mt-0.5 h-4 w-4 text-brand-600"
              checked={value === o.value}
              onChange={() => void pick(o.value)}
            />
            <span>
              <span className="block text-sm font-semibold text-slate-900">{o.label}</span>
              <span className="block text-xs text-slate-600">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {error ? <div className="mt-3"><InlineError error={error} /></div> : null}
      {saved ? <p className="mt-3 text-xs font-medium text-emerald-700">Saved.</p> : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export function PromptsPage() {
  const { user, clientId } = useAuth();
  const userId = user?.id ?? null;
  const [inviteLimit, setInviteLimit] = useState<200 | 300 | null>(null);

  useEffect(() => {
    if (!userId) return;
    void loadOutreachSettings(userId).then((res) => setInviteLimit(res.data ? res.data.invite_char_limit : 200));
  }, [userId]);

  if (!userId) return null;

  return (
    <>
      <PageHeader
        title="Prompts"
        description="Everything the AI writes for you follows these instructions. Changes apply to the next lead, comment or message."
      />
      {inviteLimit === null ? (
        <SkeletonCards count={2} />
      ) : (
        <>
          <LeadPromptSets userId={userId} clientId={clientId} inviteLimit={inviteLimit} />
          <InviteLength userId={userId} clientId={clientId} value={inviteLimit} onChange={setInviteLimit} />
        </>
      )}
    </>
  );
}
