/**
 * Reads the first sheet of an .xlsx file in the browser, without a library: an .xlsx is a zip of XML files, and the browser
 * can inflate zip entries itself (DecompressionStream). Link targets are read too, because in Excel a person's name is often
 * a click-able link to the LinkedIn profile: the cell shows the name, the address is stored apart. Each such address is added
 * as an extra column at the end of the row, so nothing is lost. Returns CSV text for parseImport.
 */
const dec = new TextDecoder('utf-8');

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files inside a zip: name -> how to read it. Plain (non-zip64) zips only, which is what Excel and Google Sheets write. */
function zipEntries(buf: Uint8Array): Map<string, () => Promise<string>> {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('This is not an .xlsx file.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, () => Promise<string>>();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The file looks damaged.');
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    out.set(name, async () => {
      const lnLen = v.getUint16(local + 26, true);
      const leLen = v.getUint16(local + 28, true);
      const start = local + 30 + lnLen + leLen;
      const raw = buf.subarray(start, start + csize);
      if (method === 0) return dec.decode(raw);
      if (method === 8) return dec.decode(await inflate(raw));
      throw new Error('This .xlsx uses a compression the browser cannot open.');
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const unxml = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

const attr = (tag: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return m ? unxml(m[1]) : '';
};

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function textOf(xml: string): string {
  const parts: string[] = [];
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) parts.push(unxml(m[1]));
  return parts.join('');
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export async function xlsxToCsv(file: File): Promise<string> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Save the sheet as CSV instead.');
  const files = zipEntries(new Uint8Array(await file.arrayBuffer()));
  const read = async (name: string) => (files.has(name) ? files.get(name)!() : '');

  // first sheet of the workbook
  const wb = await read('xl/workbook.xml');
  const wbRels = await read('xl/_rels/workbook.xml.rels');
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const firstSheet = /<sheet\s[^>]*>/.exec(wb)?.[0];
  if (firstSheet) {
    const rid = attr(firstSheet, 'r:id');
    for (const m of wbRels.matchAll(/<Relationship\s[^>]*>/g)) {
      if (attr(m[0], 'Id') === rid) {
        const t = attr(m[0], 'Target');
        sheetPath = t.startsWith('/') ? t.slice(1) : `xl/${t}`;
      }
    }
  }
  const sheet = await read(sheetPath);
  if (!sheet) throw new Error('The first sheet could not be read.');

  const shared: string[] = [];
  for (const m of (await read('xl/sharedStrings.xml')).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]));

  // addresses behind click-able cells
  const relsName = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const rels = new Map<string, string>();
  for (const m of (await read(relsName)).matchAll(/<Relationship\s[^>]*>/g)) rels.set(attr(m[0], 'Id'), attr(m[0], 'Target'));
  const links = new Map<string, string>();
  for (const m of sheet.matchAll(/<hyperlink\s[^>]*\/?>/g)) {
    const target = rels.get(attr(m[0], 'r:id'));
    if (target) links.set(attr(m[0], 'ref'), target);
  }

  const rows: string[][] = [];
  const extra: string[][] = [];
  for (const rm of sheet.matchAll(/<row\s[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: string[] = [];
    const urls: string[] = [];
    for (const cm of (rm[1] ?? '').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(cm[1], 'r');
      const t = attr(cm[1], 't');
      const body = cm[2] ?? '';
      let value = '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      if (t === 's') value = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') value = textOf(body);
      else if (v !== undefined) value = unxml(v);
      const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(body)?.[1];
      const fm = f ? /HYPERLINK\(\s*(?:"|&quot;)(.*?)(?:"|&quot;)/i.exec(unxml(f)) : null;
      if (fm) urls.push(unxml(fm[1]));
      const target = links.get(ref);
      if (target) urls.push(target);
      if (ref) cells[colIndex(ref)] = value;
      else cells.push(value);
    }
    rows.push(Array.from(cells, (c) => c ?? ''));
    extra.push(urls);
  }
  const maxUrls = Math.max(0, ...extra.map((u) => u.length));
  return rows
    .map((r, i) => {
      const out = [...r];
      for (let k = 0; k < maxUrls; k++) out.push(extra[i][k] ?? (i === 0 ? `Link ${k + 1}` : ''));
      return out.map(csvCell).join(',');
    })
    .join('\n');
}
