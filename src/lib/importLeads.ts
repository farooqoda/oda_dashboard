import { supabase, supabaseConfigError, toFriendlyError, type FriendlyError } from './supabase';

/**
 * Import an outside list of LinkedIn profiles (pasted or from a CSV file) into People Search.
 * From there the normal Impact Connect path applies: the extension syncs each profile, the AI profiles it and
 * writes the invite note, it becomes a lead (messages, follow-ups, replies, lists, assignment all work).
 */
export interface ImportRow {
  url: string;
  name?: string;
  headline?: string;
}

export interface ImportParse {
  rows: ImportRow[];
  /** lines or cells that had no LinkedIn profile link */
  skipped: number;
}

export interface ImportResult {
  sent: number;
  added: number;
  invalid: number;
  duplicates_in_file: number;
  already_leads: number;
  already_in_people_search: number;
  added_to_list: number;
  label: string;
  queued: boolean;
}

export const MAX_IMPORT = 2000;
const PROFILE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s,;"'<>)]+/i;

/** Split one CSV line, handling "quoted, values" and "" escapes. */
function splitCsv(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Pasted text or a CSV file's text: one profile per line, optionally with name and headline. */
export function parseImport(text: string): ImportParse {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows: ImportRow[] = [];
  let skipped = 0;
  if (!lines.length) return { rows, skipped };
  const sep = (lines[0].match(/\t/g)?.length ?? 0) > 0 ? '\t' : (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';

  // a header row names the columns
  const head = splitCsv(lines[0], sep).map((h) => h.toLowerCase());
  const hasHeader = !PROFILE.test(lines[0]) && head.length > 1;
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const iUrl = hasHeader ? col(/url|profile|linkedin|link/) : -1;
  const iName = hasHeader ? col(/^(full ?name|name)$/) : -1;
  const iFirst = hasHeader ? col(/first/) : -1;
  const iLast = hasHeader ? col(/last/) : -1;
  const iHead = hasHeader ? col(/headline|title|position|role/) : -1;
  const iCompany = hasHeader ? col(/company|organi[sz]ation/) : -1;

  for (const line of hasHeader ? lines.slice(1) : lines) {
    const cells = splitCsv(line, sep);
    const cellUrl = iUrl >= 0 ? cells[iUrl] : '';
    const m = PROFILE.exec(cellUrl || '') ?? PROFILE.exec(line);
    if (!m) {
      skipped++;
      continue;
    }
    const url = m[0];
    let name = iName >= 0 ? cells[iName] : [iFirst >= 0 ? cells[iFirst] : '', iLast >= 0 ? cells[iLast] : ''].filter(Boolean).join(' ');
    let headline = iHead >= 0 ? cells[iHead] : '';
    if (iCompany >= 0 && cells[iCompany]) headline = headline ? `${headline} at ${cells[iCompany]}` : cells[iCompany];
    if (!hasHeader && cells.length > 1) {
      // no header: the cells next to the link are name, then headline
      const others = cells.filter((c) => c && !PROFILE.test(c));
      name = others[0] ?? '';
      headline = others[1] ?? '';
    }
    rows.push({ url, name: name || undefined, headline: headline || undefined });
  }
  return { rows, skipped };
}

export async function importLeads(
  rows: ImportRow[],
  opts: { label: string; queue: boolean; listId: string | null },
): Promise<{ data: ImportResult; error: null } | { data: null; error: FriendlyError }> {
  if (!supabase) return { data: null, error: { message: supabaseConfigError ?? 'Not configured', hint: null, code: 'CONFIG' } };
  const { data, error } = await supabase.rpc('gab_search_import', {
    p_rows: rows,
    p_label: opts.label || null,
    p_queue: opts.queue,
    p_list: opts.listId,
  });
  if (error) return { data: null, error: toFriendlyError(error) };
  return { data: data as ImportResult, error: null };
}
