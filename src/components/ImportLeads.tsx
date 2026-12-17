import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { InlineError } from './ui';
import { MAX_IMPORT, importLeads, parseImport, type ImportResult } from '../lib/importLeads';
import { loadLists, type LeadList } from '../lib/lists';
import { xlsxToCsv } from '../lib/xlsxRead';
import type { FriendlyError } from '../lib/supabase';

/** A link from a file may lack "https://": make it open correctly. */
const href = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u.replace(/^\/+/, '')}`);

/** "Import a list": LinkedIn profile links from outside (pasted or a CSV file) go into People Search. */
export function ImportLeads({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  // text of a chosen file: shown as a list below, never dumped into the paste box
  const [fileText, setFileText] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [queue, setQueue] = useState(false);
  const [listId, setListId] = useState('');
  const [lists, setLists] = useState<LeadList[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<FriendlyError | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    void loadLists(false).then((r) => setLists((r.data ?? []).filter((l) => l.mine)));
  }, [open]);

  const parsed = parseImport(fileText ?? text);
  const tooMany = parsed.rows.length > MAX_IMPORT;

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    setResult(null);
    setErr(null);
    const lower = f.name.toLowerCase();
    if (lower.endsWith('.xls')) {
      setFileText(null);
      setErr({ message: 'This is an old Excel file (.xls). In Excel use File → Save As → Excel Workbook (.xlsx) or CSV, then choose that file.', hint: null, code: 'XLS' });
      return;
    }
    if (lower.endsWith('.xlsx')) {
      try {
        setFileText(await xlsxToCsv(f));
      } catch (e) {
        setFileText(null);
        setErr({ message: `The Excel file could not be read (${e instanceof Error ? e.message : 'unknown error'}). Save it as CSV and try again, or paste the links.`, hint: null, code: 'XLSX' });
        return;
      }
    } else {
      const t = await f.text();
      if (t.includes('\u0000') || (t.match(/\uFFFD/g)?.length ?? 0) > 3) {
        setFileText(null);
        setErr({ message: 'This file is not a text or CSV file, so it cannot be read. Use an Excel (.xlsx) or CSV file, or paste the links.', hint: null, code: 'BINARY' });
        return;
      }
      setFileText(t);
    }
    setText('');
    if (!label) setLabel(f.name.replace(/\.[^.]+$/, '').slice(0, 60));
  };

  const run = async () => {
    setBusy(true);
    setErr(null);
    setResult(null);
    const r = await importLeads(parsed.rows, { label: label.trim(), queue, listId: listId || null });
    setBusy(false);
    if (r.error) return setErr(r.error);
    setResult(r.data);
    setText('');
    setFileText(null);
    setFileName('');
    if (fileRef.current) fileRef.current.value = '';
    onDone();
  };

  return (
    <section className="card mb-6 p-5" aria-label="Import a list">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Import a list of leads</h2>
          <p className="text-xs text-slate-600">
            Have a list from somewhere else? Paste LinkedIn profile links or upload an Excel (.xlsx) or CSV file. They land here in People Search, and then get
            the same treatment as any other person: synced by the extension, profiled by the AI, invite note, messages, follow-ups and lists.
          </p>
        </div>
        <button type="button" className={open ? 'btn-secondary' : 'btn-primary'} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Close' : '＋ Import a list'}
        </button>
      </div>

      {open ? (
        <div className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="text-xs" aria-label="CSV file"
              onChange={(e) => void onFile(e.target.files?.[0])} />
            {fileName ? <span className="text-xs text-slate-500">{fileName}</span> : null}
            {fileText !== null ? (
              <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => { setFileText(null); setFileName(''); if (fileRef.current) fileRef.current.value = ''; }}>
                Remove file
              </button>
            ) : null}
          </div>
          <label className="block">
            <span className="label">Or paste profile links here, one per line (a name and headline after the link are optional)</span>
            <textarea className="input mt-1 min-h-[140px] font-mono text-xs" value={text} aria-label="Profile links"
              onChange={(e) => { setText(e.target.value); setFileText(null); setResult(null); }}
              placeholder={'https://www.linkedin.com/in/jane-doe/\nhttps://www.linkedin.com/in/john-smith/, John Smith, CEO at Acme'} />
          </label>
          <p className="text-xs text-slate-500">
            An Excel or CSV file can have a header row (columns like Profile URL, Name or First/Last name, Headline or Title, Company). Links hidden behind a
            name or text in Excel are found too. Without a header, the first LinkedIn link on each line is used. Excel files: the first sheet is read. Up to {MAX_IMPORT.toLocaleString()} people at a time.
          </p>

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="label">Name of this import</span>
              <input className="input w-56 py-1.5" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Expo visitors" aria-label="Name of this import" />
            </label>
            {lists.length ? (
              <label className="flex flex-col gap-1">
                <span className="label">Also add them to a list</span>
                <select className="input w-56 py-1.5" value={listId} onChange={(e) => setListId(e.target.value)} aria-label="Also add them to a list">
                  <option value="">No list</option>
                  {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </label>
            ) : null}
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={queue} onChange={(e) => setQueue(e.target.checked)} />
              Pick them for syncing right away
            </label>
          </div>

          {fileText !== null && parsed.rows.length ? (
            <div className="overflow-hidden rounded-md border border-slate-200" aria-label="People found in the file">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="w-10 px-3 py-1.5 font-medium">#</th>
                    <th className="px-3 py-1.5 font-medium">Name</th>
                    <th className="px-3 py-1.5 font-medium">Headline</th>
                    <th className="px-3 py-1.5 font-medium">LinkedIn profile</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.slice(0, 10).map((r, i) => (
                    <tr key={i} className="border-t border-slate-100 align-top">
                      <td className="px-3 py-1.5 tabular-nums text-slate-400">{i + 1}</td>
                      <td className="px-3 py-1.5 font-medium text-slate-900">
                        {r.name ? (
                          <a href={href(r.url)} target="_blank" rel="noopener noreferrer" className="hover:underline">{r.name}</a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="max-w-[320px] px-3 py-1.5 text-slate-600"><span className="line-clamp-2">{r.headline ?? ''}</span></td>
                      <td className="max-w-[260px] truncate px-3 py-1.5">
                        <a href={href(r.url)} target="_blank" rel="noopener noreferrer" title={href(r.url)} className="text-sky-700 underline underline-offset-2">
                          {r.url.replace(/^https?:\/\/(www\.)?/i, '')}
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {parsed.rows.length > 10 ? <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">…and {(parsed.rows.length - 10).toLocaleString()} more</p> : null}
            </div>
          ) : null}

          {(fileText ?? text).trim() ? (
            <p className={`text-xs ${tooMany ? 'text-red-700' : 'text-slate-600'}`} data-testid="import-preview">
              {parsed.rows.length.toLocaleString()} LinkedIn profile{parsed.rows.length === 1 ? '' : 's'} found
              {parsed.skipped ? `, ${parsed.skipped} line${parsed.skipped === 1 ? '' : 's'} without a profile link will be ignored` : ''}
              {tooMany ? `. That is more than ${MAX_IMPORT.toLocaleString()}; split the file.` : '.'}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" disabled={busy || !parsed.rows.length || tooMany} onClick={() => void run()}>
              {busy ? 'Importing…' : `Import ${parsed.rows.length ? parsed.rows.length.toLocaleString() : ''} ${parsed.rows.length === 1 ? 'person' : 'people'}`.replace('  ', ' ')}
            </button>
            <span className="text-xs text-slate-500">People who are already leads, or already in your People Search, are not added twice.</span>
          </div>

          {err ? <InlineError error={err} title="Not imported" /> : null}
          {result ? (
            <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              <p className="font-medium">{result.added} new {result.added === 1 ? 'person' : 'people'} added to People Search{result.queued ? ' and picked for syncing' : ''}.</p>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {result.already_in_people_search ? <li>{result.already_in_people_search} already in your People Search{result.queued ? ' (picked again if they were waiting)' : ''}</li> : null}
                {result.already_leads ? <li>{result.already_leads} are already leads in your workspace</li> : null}
                {result.duplicates_in_file ? <li>{result.duplicates_in_file} repeated in the file</li> : null}
                {result.invalid ? <li>{result.invalid} had no valid LinkedIn profile link (company pages and short links are not accepted)</li> : null}
                {result.added_to_list ? <li>{result.added_to_list} added to the list</li> : null}
              </ul>
              <p className="mt-2 text-xs">
                {result.queued
                  ? 'On LinkedIn (Find People task) press “▶️ Sync picked profiles” in the extension panel.'
                  : 'They are under Waiting: select them and press “Sync selected”.'}{' '}
                <Link to="/lists" className="underline">Lead lists →</Link>
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
