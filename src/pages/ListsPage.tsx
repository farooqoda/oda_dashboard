import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Card, EmptyState, ErrorState, InlineError, PageHeader, SkeletonTable } from '../components/ui';
import { ListRules } from '../components/ListRules';
import { ListTeam } from '../components/ListTeam';
import { MessagesToggle } from '../components/ListMessages';
import { useAuth } from '../data/AuthProvider';
import { downloadCsv } from '../lib/csv';
import { formatDate } from '../lib/format';
import {
  addPeopleToList,
  addPostsToList,
  assignList,
  canReadListMessages,
  isListManager,
  loadListMembers,
  loadWorkspaces,
  setListWorkspace,
  type Workspace,
  unassignList,
  withWhom,
  type ListMember,
  createList,
  listItemsToCsv,
  loadListItems,
  loadLists,
  loadPeopleChoices,
  loadPostChoices,
  outreachStatus,
  removeListItems,
  updateList,
  type LeadList,
  type ListItem,
  type PersonChoice,
  type PostChoice,
} from '../lib/lists';
import type { FriendlyError } from '../lib/supabase';

const STATUS_TONE: Record<string, string> = {
  replied: 'bg-emerald-100 text-emerald-900',
  accepted: 'bg-sky-100 text-sky-900',
  contacted: 'bg-amber-100 text-amber-900',
  'in leads': 'bg-slate-100 text-slate-700',
  new: 'bg-white text-slate-500 border border-slate-200',
};

function Num({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="card p-3" title={hint}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// All lists
// ---------------------------------------------------------------------------
function ListsIndex() {
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const [lists, setLists] = useState<LeadList[] | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [createErr, setCreateErr] = useState<FriendlyError | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [ws, setWs] = useState('');
  useEffect(() => {
    void loadWorkspaces().then((r) => {
      const list = r.data ?? [];
      setWorkspaces(list);
      setWs((cur) => cur || (list.find((w) => w.mine) ?? list[0])?.client_id || '');
    });
  }, []);

  const load = useCallback(async () => {
    setLists(null);
    const r = await loadLists(archived);
    if (r.error) setError(r.error);
    else {
      setError(null);
      setLists(r.data ?? []);
    }
  }, [archived]);
  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setCreateErr(null);
    const r = await createList(name.trim(), desc.trim(), ws || null);
    setBusy(false);
    if (r.error) return setCreateErr(r.error);
    navigate(`/lists/${r.data}`);
  };

  const showOwner = (lists ?? []).some((l) => !l.mine);
  return (
    <>
      <PageHeader
        title="Lead lists"
        description="Put the people from your posts and your synced leads into named lists, see how far outreach has got with each list, and download them. A person can be in several lists."
      />
      <Card title="New list" className="mb-6">
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="label">Name</span>
            <input className="input w-64" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="AI founders – Dec" />
          </label>
          <label className="flex min-w-[240px] flex-1 flex-col gap-1">
            <span className="label">What is it for (optional)</span>
            <input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Engagers of AI automation posts" />
          </label>
          {workspaces.length > 1 ? (
            <label className="flex flex-col gap-1">
              <span className="label">Workspace</span>
              <select className="input max-w-[240px]" value={ws} onChange={(e) => setWs(e.target.value)} aria-label="Workspace">
                {workspaces.map((w) => (
                  <option key={w.client_id} value={w.client_id}>{w.client_name}{w.mine ? ' (yours)' : ''} · {w.members} {w.members === 1 ? 'member' : 'members'}</option>
                ))}
              </select>
            </label>
          ) : null}
          <button type="button" className="btn-primary" disabled={busy || !name.trim()} onClick={() => void create()}>
            {busy ? 'Creating…' : 'Create list'}
          </button>
        </div>
        {createErr ? <div className="mt-3"><InlineError error={createErr} title="Not created" /></div> : null}
      </Card>

      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900">{archived ? 'Archived lists' : 'Lists'}{lists ? ` (${lists.length})` : ''}</h2>
        <button type="button" className="btn-secondary px-3 py-1 text-xs" onClick={() => setArchived((a) => !a)}>
          {archived ? '← Back to lists' : 'Show archived'}
        </button>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : !lists ? (
        <SkeletonTable rows={4} />
      ) : lists.length === 0 ? (
        <EmptyState title={archived ? 'No archived lists' : 'No lists yet'}>
          {archived ? 'Lists you archive appear here.' : 'Create your first list above, then add the engagers of your posts or your synced leads to it.'}
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="px-4 py-3 font-medium">List</th>
                {showOwner ? <th className="px-2 py-3 font-medium">Owner</th> : null}
                <th className="px-2 py-3 text-right font-medium">People</th>
                <th className="px-2 py-3 text-right font-medium">Commenters</th>
                <th className="px-2 py-3 text-right font-medium">Likers</th>
                <th className="px-2 py-3 text-right font-medium" title="Invite or message sent">Contacted</th>
                <th className="px-2 py-3 text-right font-medium">Accepted</th>
                <th className="px-2 py-3 text-right font-medium">Replied</th>
                <th className="px-4 py-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {lists.map((l) => (
                <tr key={l.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="px-4 py-3">
                    <Link to={`/lists/${l.id}`} className="font-semibold text-slate-900 underline-offset-2 hover:underline">
                      {l.name}
                    </Link>
                    {l.description ? <p className="text-xs text-slate-500">{l.description}</p> : null}
                  </td>
                  {showOwner ? <td className="px-2 py-3 text-xs text-slate-600">{l.mine ? 'You' : (l.owner_email ?? '—')}<br />{l.client_id}</td> : null}
                  <td className="px-2 py-3 text-right font-semibold tabular-nums">{l.total}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{l.commenters}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{l.likers}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{l.contacted}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{l.accepted}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{l.replied}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDate(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Adding people
// ---------------------------------------------------------------------------
function AddFromPosts({ listId, onAdded }: { listId: string; onAdded: (n: number) => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<PostChoice[] | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [kinds, setKinds] = useState({ comment: true, reaction: true, repost: true });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await loadPostChoices(listId, q.trim());
    if (r.error) setErr(r.error);
    else {
      setErr(null);
      setRows(r.data ?? []);
    }
  }, [listId, q]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);
  const add = async () => {
    setBusy(true);
    setErr(null);
    const ks = Object.entries(kinds).filter(([, v]) => v).map(([k]) => k);
    const r = await addPostsToList(listId, [...picked], ks);
    setBusy(false);
    if (r.error) return setErr(r.error);
    setPicked(new Set());
    onAdded(r.data ?? 0);
    void load();
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Card title="Add the engagers of posts" description="Posts of this workspace whose engagers were collected. People already in the list are not added twice.">
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <input className="input w-64 py-1.5" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by author or text" aria-label="Find a post" />
        {(['comment', 'reaction', 'repost'] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={kinds[k]} onChange={(e) => setKinds((s) => ({ ...s, [k]: e.target.checked }))} />
            {k === 'comment' ? 'Commenters' : k === 'reaction' ? 'Likers' : 'Reposters'}
          </label>
        ))}
        <button type="button" className="btn-primary" disabled={busy || picked.size === 0 || !Object.values(kinds).some(Boolean)} onClick={() => void add()}>
          {busy ? 'Adding…' : `Add engagers of ${picked.size} ${picked.size === 1 ? 'post' : 'posts'}`}
        </button>
      </div>
      {err ? <div className="mb-3"><InlineError error={err} title="Something went wrong" /></div> : null}
      {!rows ? (
        <SkeletonTable rows={3} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No posts with collected engagers{q ? ' match' : ' yet'}.</p>
      ) : (
        <div className="max-h-80 overflow-y-auto rounded-md border border-slate-200">
          <table className="w-full text-sm">
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="w-8 px-3 py-2"><input type="checkbox" aria-label={`Pick the post by ${p.author_name ?? 'someone'}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} /></td>
                  <td className="px-2 py-2">
                    <p className="font-medium text-slate-900">{p.author_name ?? '—'}</p>
                    <p className="line-clamp-2 text-xs text-slate-500">{p.post_text}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-xs text-slate-600">
                    {p.commenters} comments · {p.likers} likes
                    {p.in_list ? <><br /><span className="text-emerald-700">{p.in_list} already in list</span></> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function AddFromPeople({ listId, onAdded }: { listId: string; onAdded: (n: number) => void }) {
  const [source, setSource] = useState<'lead' | 'search'>('lead');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<PersonChoice[] | null>(null);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setRows(null);
    const r = await loadPeopleChoices(listId, source, q.trim());
    if (r.error) setErr(r.error);
    else {
      setErr(null);
      setRows(r.data ?? []);
    }
  }, [listId, source, q]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => setPicked(new Set()), [source]);
  const free = (rows ?? []).filter((r) => !r.in_list);
  const allPicked = free.length > 0 && free.every((r) => picked.has(r.id));
  const add = async () => {
    setBusy(true);
    setErr(null);
    const r = await addPeopleToList(listId, source, [...picked]);
    setBusy(false);
    if (r.error) return setErr(r.error);
    setPicked(new Set());
    onAdded(r.data ?? 0);
    void load();
  };
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Card title="Add people you already synced" description="Sort your saved leads into this list. Up to 500 are shown; narrow them with the search box.">
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <select className="input py-1.5" value={source} onChange={(e) => setSource(e.target.value as 'lead' | 'search')} aria-label="Where from">
          <option value="lead">Find People (leads)</option>
          <option value="search">People Search</option>
        </select>
        <input className="input w-64 py-1.5" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name, title, company, label" aria-label="Find people" />
        <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={!free.length}
          onClick={() => setPicked(allPicked ? new Set() : new Set(free.map((r) => r.id)))}>
          {allPicked ? 'Unselect all' : `Select all shown (${free.length})`}
        </button>
        <button type="button" className="btn-primary" disabled={busy || picked.size === 0} onClick={() => void add()}>
          {busy ? 'Adding…' : `Add ${picked.size} ${picked.size === 1 ? 'person' : 'people'}`}
        </button>
      </div>
      {err ? <div className="mb-3"><InlineError error={err} title="Something went wrong" /></div> : null}
      {!rows ? (
        <SkeletonTable rows={3} />
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">Nobody found{q ? ' for this search' : ''}.</p>
      ) : (
        <div className="max-h-80 overflow-y-auto rounded-md border border-slate-200">
          <table className="w-full text-sm">
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="w-8 px-3 py-2">
                    <input type="checkbox" disabled={p.in_list} aria-label={`Pick ${p.full_name ?? p.linkedin_url}`} checked={p.in_list || picked.has(p.id)} onChange={() => toggle(p.id)} />
                  </td>
                  <td className="px-2 py-2">
                    <p className="font-medium text-slate-900">{p.full_name ?? p.linkedin_url}</p>
                    <p className="line-clamp-1 text-xs text-slate-500">{p.headline}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-xs text-slate-500">
                    {p.in_list ? <span className="text-emerald-700">In list</span> : (p.label ?? '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// One list
// ---------------------------------------------------------------------------
function ListDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const [list, setList] = useState<LeadList | null | undefined>(undefined);
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [error, setError] = useState<FriendlyError | null>(null);
  const [panel, setPanel] = useState<'none' | 'posts' | 'people' | 'rules' | 'team'>('none');
  const [manager, setManager] = useState(false);
  const [members, setMembers] = useState<ListMember[] | null>(null);
  const [teamTick, setTeamTick] = useState(0);
  const [giveTo, setGiveTo] = useState('');
  const [who, setWho] = useState('all');
  const [note, setNote] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('all');
  const [post, setPost] = useState('all');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState<FriendlyError | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [canRead, setCanRead] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveWs, setMoveWs] = useState('');
  const [moveChoices, setMoveChoices] = useState<Workspace[]>([]);
  const { user } = useAuth();
  const myEmail = (user?.email ?? '').toLowerCase();

  const load = useCallback(async () => {
    const [ls, arch, it] = await Promise.all([loadLists(false), loadLists(true), loadListItems(id)]);
    if (it.error) return setError(it.error);
    setError(null);
    setList([...(ls.data ?? []), ...(arch.data ?? [])].find((l) => l.id === id) ?? null);
    setItems(it.data ?? []);
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void isListManager(id).then((r) => setManager(r.data === true));
    void canReadListMessages(id).then((r) => setCanRead(r.data === true));
  }, [id]);
  useEffect(() => {
    if (manager) void loadListMembers(id).then((r) => { if (r.data) setMembers(r.data); });
  }, [manager, id, teamTick]);

  const posts = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of items ?? []) if (i.post_id) m.set(i.post_id, i.post_author ?? 'Post');
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items ?? []).filter((i) =>
      (kind === 'all' || (kind === 'other' ? !i.engagement_kind : i.engagement_kind === kind)) &&
      (status === 'all' || outreachStatus(i) === status) &&
      (post === 'all' || i.post_id === post) &&
      (who === 'all' || (who === 'none' ? !withWhom(i) : i.assigned_to === who)) &&
      (!s || [i.full_name, i.headline, i.comment_text, i.post_author].some((v) => (v ?? '').toLowerCase().includes(s))));
  }, [items, kind, status, post, q, who]);
  const counts = useMemo(() => {
    const c = { total: 0, commenters: 0, likers: 0, contacted: 0, accepted: 0, replied: 0, fresh: 0 };
    for (const i of items ?? []) {
      c.total++;
      if (i.engagement_kind === 'comment') c.commenters++;
      if (i.engagement_kind === 'reaction') c.likers++;
      const st = outreachStatus(i);
      if (st === 'contacted' || st === 'accepted' || st === 'replied') c.contacted++;
      if (st === 'accepted' || st === 'replied') c.accepted++;
      if (st === 'replied') c.replied++;
      if (st === 'new' || st === 'in leads') c.fresh++;
    }
    return c;
  }, [items]);

  if (error) return <><PageHeader title="Lead list" /><ErrorState error={error} onRetry={() => void load()} /></>;
  if (list === undefined || items === null) return <><PageHeader title="Lead list" /><SkeletonTable rows={6} /></>;
  if (list === null) return <><PageHeader title="Lead list" /><EmptyState title="List not found">It may belong to someone else. <Link to="/lists" className="underline">Back to your lists</Link></EmptyState></>;

  const added = (n: number) => {
    setNote(n ? `${n} ${n === 1 ? 'person' : 'people'} added.` : 'Nobody new — they were already in the list.');
    void load();
  };
  const remove = async () => {
    setBusy(true);
    setActErr(null);
    const r = await removeListItems(id, [...picked]);
    setBusy(false);
    if (r.error) return setActErr(r.error);
    setPicked(new Set());
    setNote(`${r.data ?? 0} removed from the list.`);
    void load();
  };
  const archive = async () => {
    setBusy(true);
    const r = await updateList(id, { archived: !list.archived_at });
    setBusy(false);
    if (r.error) return setActErr(r.error);
    if (!list.archived_at) navigate('/lists');
    else void load();
  };
  const rename = async () => {
    setBusy(true);
    setActErr(null);
    const r = await updateList(id, { name: newName.trim() });
    setBusy(false);
    if (r.error) return setActErr(r.error);
    setRenaming(false);
    void load();
  };
  const startMove = async () => {
    setMoving((m) => !m);
    const r = await loadWorkspaces();
    setMoveChoices(r.data ?? []);
    setMoveWs(list.client_id);
  };
  const move = async () => {
    setBusy(true);
    setActErr(null);
    const r = await setListWorkspace(id, moveWs);
    setBusy(false);
    if (r.error) return setActErr(r.error);
    setMoving(false);
    setNote(`Moved to ${moveChoices.find((w) => w.client_id === moveWs)?.client_name ?? moveWs}.`);
    setTeamTick((t) => t + 1);
    void isListManager(id).then((x) => setManager(x.data === true));
    void load();
  };
  const download = () => {
    const safe = list.name.replace(/[^\w-]+/g, '_').slice(0, 60) || 'list';
    downloadCsv(`${safe}-${new Date().toISOString().slice(0, 10)}.csv`, listItemsToCsv(shown));
  };
  const give = async () => {
    if (!giveTo) return;
    const to = members?.find((m) => m.member_id === giveTo)?.email ?? 'this member';
    if (!window.confirm(`Give ${picked.size} ${picked.size === 1 ? 'person' : 'people'} to ${to}? They get an email and the people land in their People Search.`)) return;
    setBusy(true);
    setActErr(null);
    const r = await assignList(id, { items: [...picked], member: giveTo });
    setBusy(false);
    if (r.error) return setActErr(r.error);
    setPicked(new Set());
    setNote(`${r.data.assigned} given to ${members?.find((m) => m.member_id === giveTo)?.email ?? 'the member'}.${r.data.skipped ? ` ${r.data.skipped} skipped — already with a member or already a lead.` : ''}`);
    setTeamTick((t) => t + 1);
    void load();
  };
  const takeBack = async () => {
    setBusy(true);
    setActErr(null);
    const r = await unassignList(id, [...picked]);
    setBusy(false);
    if (r.error) return setActErr(r.error);
    setPicked(new Set());
    setNote(`${r.data ?? 0} taken back. People already synced or contacted stay with their member.`);
    setTeamTick((t) => t + 1);
    void load();
  };
  const unassigned = (items ?? []).filter((i) => !withWhom(i)).length;
  const givenOpen = (items ?? []).filter((i) => i.assigned_to && !i.lead_id && !i.sent_at).map((i) => i.id);
  const takeBackAll = async () => {
    setActErr(null);
    const r = await unassignList(id, givenOpen);
    if (r.error) return setActErr(r.error);
    setNote(`${r.data ?? 0} taken back from members.`);
    setTeamTick((t) => t + 1);
    await load();
  };
  const allPicked = shown.length > 0 && shown.every((i) => picked.has(i.id));
  const toggle = (k: number) => setPicked((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <>
      <PageHeader
        title={list.name}
        description={[list.description, list.mine ? null : `Owner: ${list.owner_email ?? '—'} (${list.client_id})`, list.archived_at ? 'Archived' : null].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Link to="/lists" className="btn-secondary">← All lists</Link>
            <button type="button" className="btn-secondary" onClick={() => { setRenaming((r) => !r); setNewName(list.name); }}>Rename</button>
            {list.mine ? <button type="button" className="btn-secondary" onClick={() => void startMove()}>Move</button> : null}
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void archive()}>{list.archived_at ? 'Bring back' : 'Archive'}</button>
            <button type="button" className="btn-primary" disabled={!shown.length} onClick={download}>
              Download {shown.length === items.length ? 'list' : `${shown.length} shown`} (CSV)
            </button>
          </>
        }
      />
      {renaming ? (
        <div className="card mb-4 flex flex-wrap items-center gap-2 p-3 text-sm">
          <input className="input w-72 py-1.5" value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} aria-label="New name" />
          <button type="button" className="btn-primary" disabled={busy || !newName.trim()} onClick={() => void rename()}>Save name</button>
        </div>
      ) : null}
      {moving ? (
        <div className="card mb-4 flex flex-wrap items-center gap-2 p-3 text-sm">
          <span className="text-slate-600">Workspace of this list:</span>
          <select className="input max-w-[280px] py-1.5" value={moveWs} onChange={(e) => setMoveWs(e.target.value)} aria-label="Move to workspace">
            {moveChoices.map((w) => (
              <option key={w.client_id} value={w.client_id}>{w.client_name}{w.mine ? ' (yours)' : ''} · {w.members} {w.members === 1 ? 'member' : 'members'}</option>
            ))}
          </select>
          <button type="button" className="btn-primary" disabled={busy || !moveWs || moveWs === list.client_id} onClick={() => void move()}>Move list</button>
          <span className="text-xs text-slate-500">Team members are those of the list’s workspace. A list can no longer move once people from it were given to members.</span>
        </div>
      ) : null}
      {actErr ? <div className="mb-4"><InlineError error={actErr} title="Not done" /></div> : null}

      <section aria-label="Totals" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <Num label="People" value={counts.total} />
        <Num label="Commenters" value={counts.commenters} />
        <Num label="Likers" value={counts.likers} />
        <Num label="Not contacted yet" value={counts.fresh} />
        <Num label="Contacted" value={counts.contacted} hint="Invite or message sent (by anyone in the workspace)" />
        <Num label="Accepted" value={counts.accepted} />
        <Num label="Replied" value={counts.replied} />
      </section>

      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" className={panel === 'posts' ? 'btn-primary' : 'btn-secondary'} onClick={() => setPanel((p) => (p === 'posts' ? 'none' : 'posts'))}>
          + Add engagers of posts
        </button>
        <button type="button" className={panel === 'people' ? 'btn-primary' : 'btn-secondary'} onClick={() => setPanel((p) => (p === 'people' ? 'none' : 'people'))}>
          + Add synced leads
        </button>
        <button type="button" className={panel === 'rules' ? 'btn-primary' : 'btn-secondary'} onClick={() => setPanel((p) => (p === 'rules' ? 'none' : 'rules'))}>
          ⚡ Rules
        </button>
        {manager ? (
          <button type="button" className={panel === 'team' ? 'btn-primary' : 'btn-secondary'} onClick={() => setPanel((p) => (p === 'team' ? 'none' : 'team'))}>
            👥 Team ({unassigned} not given out)
          </button>
        ) : null}
        {note ? <span className="self-center text-sm text-emerald-700">{note}</span> : null}
      </div>
      {panel === 'posts' ? <div className="mb-6"><AddFromPosts listId={id} onAdded={added} /></div> : null}
      {panel === 'people' ? <div className="mb-6"><AddFromPeople listId={id} onAdded={added} /></div> : null}
      {panel === 'rules' ? <div className="mb-6"><ListRules listId={id} onAdded={added} /></div> : null}
      {panel === 'team' && manager ? (
        <div className="mb-6">
          <ListTeam listId={id} unassigned={unassigned} members={members} setMembers={setMembers} tick={teamTick} onChanged={() => void load()}
            givenOpen={givenOpen.length} onTakeBackAll={takeBackAll} />
        </div>
      ) : null}

      <section className="card" aria-label="People in the list">
        <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3 text-sm">
          <input className="input w-56 py-1.5" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person or comment" aria-label="Find a person" />
          <select className="input py-1.5" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Engagement">
            <option value="all">Comments and likes</option>
            <option value="comment">Commenters</option>
            <option value="reaction">Likers</option>
            <option value="repost">Reposters</option>
            <option value="other">Synced leads</option>
          </select>
          <select className="input py-1.5" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="all">Any status</option>
            <option value="new">New</option>
            <option value="in leads">In leads, not contacted</option>
            <option value="contacted">Contacted</option>
            <option value="accepted">Accepted</option>
            <option value="replied">Replied</option>
          </select>
          {posts.length ? (
            <select className="input max-w-[220px] py-1.5" value={post} onChange={(e) => setPost(e.target.value)} aria-label="Post">
              <option value="all">All posts ({posts.length})</option>
              {posts.map(([pid, author]) => <option key={pid} value={pid}>{author}</option>)}
            </select>
          ) : null}
          {manager || items.some((i) => i.assigned_to) ? (
            <select className="input max-w-[220px] py-1.5" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Member">
              <option value="all">Any member</option>
              <option value="none">Not given out</option>
              {[...new Map(items.filter((i) => i.assigned_to).map((i) => [i.assigned_to as string, i.assigned_email ?? 'member'])).entries()].map(([mid, em]) => (
                <option key={mid} value={mid}>{em}</option>
              ))}
            </select>
          ) : null}
          <span className="text-xs text-slate-500">{shown.length} of {items.length}</span>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {manager && picked.size ? (
              <>
                <select className="input py-1 text-xs" value={giveTo} onChange={(e) => setGiveTo(e.target.value)} aria-label="Give to member">
                  <option value="">Give to…</option>
                  {(members ?? []).filter((m) => !m.pending).map((m) => <option key={m.member_id} value={m.member_id}>{m.email ?? m.member_id}</option>)}
                </select>
                <button type="button" className="btn-primary px-3 py-1 text-xs" disabled={busy || !giveTo} onClick={() => void give()}>
                  Give {picked.size}
                </button>
                <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={busy} onClick={() => void takeBack()}>
                  Take back
                </button>
              </>
            ) : null}
            <button type="button" className="btn-secondary px-3 py-1 text-xs" disabled={busy || picked.size === 0} onClick={() => void remove()}>
              Remove {picked.size || ''} from list
            </button>
          </span>
        </header>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">This list is empty. Add the engagers of your posts or your synced leads with the buttons above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="w-10 px-4 py-3">
                    <input type="checkbox" aria-label="Select everyone shown" checked={allPicked}
                      onChange={() => setPicked(allPicked ? new Set() : new Set(shown.map((i) => i.id)))} />
                  </th>
                  <th className="px-2 py-3 font-medium">Person</th>
                  <th className="px-2 py-3 font-medium">Engagement</th>
                  <th className="px-2 py-3 font-medium">From</th>
                  <th className="px-2 py-3 font-medium">Status</th>
                  <th className="px-2 py-3 font-medium">With</th>
                  <th className="px-4 py-3 font-medium">Added</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => {
                  const st = outreachStatus(i);
                  return (
                    <tr key={i.id} className="border-b border-slate-100 align-top last:border-0">
                      <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${i.full_name ?? i.linkedin_url}`} checked={picked.has(i.id)} onChange={() => toggle(i.id)} /></td>
                      <td className="max-w-[280px] px-2 py-3">
                        <a href={i.linkedin_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-slate-900 underline-offset-2 hover:underline">
                          {i.full_name ?? i.linkedin_url}
                        </a>
                        <p className="line-clamp-2 text-xs text-slate-500">{i.headline}</p>
                        {i.in_lists > 1 ? <p className="text-[11px] text-slate-400">also in {i.in_lists - 1} other {i.in_lists === 2 ? 'list' : 'lists'}</p> : null}
                      </td>
                      <td className="max-w-[320px] px-2 py-3 text-xs text-slate-600">
                        {i.engagement_kind === 'comment' ? <><b>Commented</b>{i.comment_text ? <p className="line-clamp-3">“{i.comment_text}”</p> : null}</>
                          : i.engagement_kind === 'reaction' ? 'Liked' : i.engagement_kind === 'repost' ? 'Reposted' : '—'}
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {i.post_id ? (i.post_url ? <a href={i.post_url} target="_blank" rel="noopener noreferrer" className="underline">{i.post_author ?? 'Post'}</a> : (i.post_author ?? 'Post'))
                          : i.source === 'lead' ? 'Find People' : 'People Search'}
                      </td>
                      <td className="px-2 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_TONE[st]}`}>{st}</span>
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {withWhom(i) ?? <span className="text-slate-400">—</span>}
                        {i.assigned_to && i.sync_status && !i.lead_id ? <span className="block text-[11px] text-slate-400">{i.sync_status === 'queued' ? 'waiting to sync' : i.sync_status === 'scraping' ? 'syncing' : i.sync_status}</span> : null}
                        {(i.sent_at || i.replied_at) && (canRead || (myEmail && (i.lead_owner_email ?? '').toLowerCase() === myEmail)) ? (
                          <MessagesToggle listId={id} itemId={i.id} />
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatDate(i.added_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="mt-3 text-xs text-slate-500">
        Status comes from the workspace’s leads: “contacted” means an invite or message was sent to this person by anyone in the workspace.
        The download contains the people shown with the filters above.
      </p>
    </>
  );
}

export function ListsPage() {
  const { id } = useParams();
  return id ? <ListDetail id={id} /> : <ListsIndex />;
}
