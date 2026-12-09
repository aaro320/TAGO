'use client';

import { useEffect, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';

type Props = { url: string; name: string; mime: string; size?: number };

type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'docx' | 'sheet' | 'csv' | 'text' | 'zip' | 'office' | 'none';

type SheetView = { name: string; rows: string[][]; truncated: boolean };
type View =
  | { t: 'loading' }
  | { t: 'error'; msg: string }
  | { t: 'text'; text: string; truncated: boolean }
  | { t: 'table'; sheets: SheetView[] }
  | { t: 'doc'; html: string }
  | { t: 'zip'; entries: string[]; truncated: boolean };

const MB = 1048576;
const LIMIT: Partial<Record<Kind, number>> = { text: 2 * MB, csv: 5 * MB, docx: 20 * MB, sheet: 20 * MB, zip: 50 * MB };
const MAX_ROWS = 300;
const MAX_COLS = 30;
const MAX_CHARS = 200_000;
const MAX_ZIP_ENTRIES = 500;

const TEXT_EXT = new Set((
  'txt md markdown log json jsonc xml yaml yml toml ini cfg conf properties html htm css scss sass less js jsx mjs cjs ts tsx ' +
  'py rb php java kt kts c h cc cpp hpp cs go rs swift sh bash zsh bat cmd ps1 sql r lua pl dart vue svelte tex srt vtt ' +
  'gitignore env dockerfile makefile gradle'
).split(' '));
const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus']);
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'heic', 'heif']);
const OFFICE_EXT = new Set(['doc', 'xls', 'ppt', 'pptx']);

function extOf(name: string) {
  const i = name.lastIndexOf('.');
  return i < 0 ? name.toLowerCase() : name.slice(i + 1).toLowerCase();
}

export function previewKind(name: string, mime: string): Kind {
  const ext = extOf(name);
  const m = (mime || '').toLowerCase();
  if (m.startsWith('image/') || IMAGE_EXT.has(ext)) return 'image';
  if (m.startsWith('video/') || VIDEO_EXT.has(ext)) return 'video';
  if (m.startsWith('audio/') || AUDIO_EXT.has(ext)) return 'audio';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'sheet';
  if (ext === 'csv' || ext === 'tsv' || m === 'text/csv') return 'csv';
  if (ext === 'zip' || m === 'application/zip' || m === 'application/x-zip-compressed') return 'zip';
  if (OFFICE_EXT.has(ext)) return 'office';
  if (m.startsWith('text/') || m === 'application/json' || m === 'application/xml' || TEXT_EXT.has(ext)) return 'text';
  return 'none';
}

// Small CSV/TSV parser: quoted fields, escaped quotes, CRLF.
function parseDelimited(raw: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < raw.length && rows.length <= MAX_ROWS; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === '"' && raw[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const truncated = rows.length > MAX_ROWS;
  return { rows: rows.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS)), truncated };
}

function cellText(v: unknown) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toLocaleDateString();
  return String(v);
}

const docShell = (body: string) =>
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
  '<style>body{font:15px/1.65 system-ui,sans-serif;color:#172033;margin:0;padding:20px;overflow-wrap:anywhere}' +
  'img{max-width:100%;height:auto}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #cbd5e1;padding:4px 8px}' +
  'h1,h2,h3{line-height:1.25}</style>' + body;

const box = 'rounded-xl border border-slate-200 bg-slate-50 text-slate-800 dark:border-white/10 dark:bg-white/5 dark:text-slate-200';

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl bg-slate-50 px-4 py-10 text-center text-sm text-slate-500 dark:bg-white/5 dark:text-slate-400">
      <FileText className="h-9 w-9 text-slate-400" />
      {children}
    </div>
  );
}

function Table({ rows }: { rows: string[][] }) {
  return (
    <div className={`max-h-[60dvh] overflow-auto ${box}`}>
      <table className="w-full border-collapse text-left text-xs">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td
                  key={j}
                  className={`max-w-[18rem] truncate whitespace-nowrap border border-slate-200 px-2 py-1 dark:border-white/10 ${i === 0 ? 'sticky top-0 bg-slate-100 font-semibold dark:bg-[#1b2440]' : ''}`}
                  title={c}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function FilePreview({ url, name, mime, size }: Props) {
  const kind = previewKind(name, mime);
  const [view, setView] = useState<View>({ t: 'loading' });
  const [broken, setBroken] = useState(false);
  const [sheet, setSheet] = useState(0);

  useEffect(() => { setBroken(false); setSheet(0); }, [url]);

  useEffect(() => {
    if (kind !== 'text' && kind !== 'csv' && kind !== 'docx' && kind !== 'sheet' && kind !== 'zip') return;
    const limit = LIMIT[kind];
    if (limit && size !== undefined && size > limit) {
      setView({ t: 'error', msg: 'This file is too large to preview. Download it to open.' });
      return;
    }
    const ctrl = new AbortController();
    setView({ t: 'loading' });

    void (async () => {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('The file could not be loaded.');
      const buf = await res.arrayBuffer();

      if (kind === 'text') {
        let text = new TextDecoder().decode(buf);
        if (extOf(name) === 'json' && text.length < 1_000_000) {
          try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* show as-is */ }
        }
        setView({ t: 'text', text: text.slice(0, MAX_CHARS), truncated: text.length > MAX_CHARS });
      } else if (kind === 'csv') {
        const raw = new TextDecoder().decode(buf);
        const first = raw.split(/\r?\n/, 1)[0] ?? '';
        const delimiter = extOf(name) === 'tsv' ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
        const { rows, truncated } = parseDelimited(raw, delimiter);
        setView({ t: 'table', sheets: [{ name, rows, truncated }] });
      } else if (kind === 'sheet') {
        const { default: readExcelFile } = await import('read-excel-file/browser');
        const sheets = await readExcelFile(new Blob([buf]));
        setView({
          t: 'table',
          sheets: sheets.map((s) => ({
            name: s.sheet,
            rows: s.data.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map(cellText)),
            truncated: s.data.length > MAX_ROWS,
          })),
        });
      } else if (kind === 'docx') {
        const mod = await import('mammoth');
        const lib = (mod as unknown as { default?: typeof mod }).default ?? mod;
        const out = await lib.convertToHtml({ arrayBuffer: buf });
        setView({ t: 'doc', html: docShell(out.value) });
      } else {
        const JSZip = (await import('jszip')).default;
        const zip = await JSZip.loadAsync(buf);
        const all = Object.keys(zip.files).sort();
        setView({ t: 'zip', entries: all.slice(0, MAX_ZIP_ENTRIES), truncated: all.length > MAX_ZIP_ENTRIES });
      }
    })().catch((err: unknown) => {
      if (ctrl.signal.aborted) return;
      setView({ t: 'error', msg: err instanceof Error && err.message === 'The file could not be loaded.' ? err.message : 'This file could not be previewed. Download it to open.' });
    });

    return () => ctrl.abort();
  }, [url, kind, size, name]);

  if (broken) return <Message>Your browser can&apos;t show this file. Download it to open.</Message>;

  if (kind === 'image') {
    return <img src={url} alt={name} onError={() => setBroken(true)} className="mx-auto max-h-[65dvh] max-w-full rounded-xl object-contain" />;
  }
  if (kind === 'video') {
    return <video controls playsInline preload="metadata" src={url} onError={() => setBroken(true)} className="max-h-[65dvh] w-full rounded-xl bg-black" />;
  }
  if (kind === 'audio') {
    return <audio controls preload="metadata" src={url} onError={() => setBroken(true)} className="w-full" />;
  }
  if (kind === 'pdf') {
    return (
      <>
        <iframe title={name} src={url} className="h-[65dvh] w-full rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10" />
        <a href={url} target="_blank" rel="noreferrer" className="mt-3 block text-center text-sm font-medium text-violet-600 sm:hidden">
          Phone not showing the PDF? Open it in a new tab
        </a>
      </>
    );
  }
  if (kind === 'office') {
    return (
      <Message>
        <p>This Office format can&apos;t be previewed here. Download it to open.</p>
        <a
          href={`https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(url)}`}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-white/10 dark:bg-white/10 dark:text-slate-200"
        >
          Try Microsoft&apos;s online viewer
        </a>
        <p className="max-w-sm text-xs text-slate-400">This sends a temporary link to the file to Microsoft, and it stops working after a few minutes.</p>
      </Message>
    );
  }
  if (kind === 'none') return <Message>No preview for this file type. Download it to open.</Message>;

  if (view.t === 'loading') {
    return <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /> Loading preview…</div>;
  }
  if (view.t === 'error') return <Message>{view.msg}</Message>;

  if (view.t === 'text') {
    return (
      <>
        <pre className={`max-h-[65dvh] overflow-auto whitespace-pre-wrap break-words p-4 text-xs leading-relaxed ${box}`}>{view.text}</pre>
        {view.truncated && <p className="mt-2 text-xs text-slate-400">Showing the first {MAX_CHARS.toLocaleString()} characters. Download the file to see everything.</p>}
      </>
    );
  }
  if (view.t === 'table') {
    const cur = view.sheets[Math.min(sheet, view.sheets.length - 1)];
    return (
      <>
        {view.sheets.length > 1 && (
          <div className="mb-2 flex gap-1 overflow-x-auto pb-1">
            {view.sheets.map((s, i) => (
              <button
                key={s.name + i}
                type="button"
                onClick={() => setSheet(i)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ${i === sheet ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}
        {cur.rows.length ? <Table rows={cur.rows} /> : <Message>This sheet is empty.</Message>}
        {cur.truncated && <p className="mt-2 text-xs text-slate-400">Showing the first {MAX_ROWS} rows and {MAX_COLS} columns. Download the file to see everything.</p>}
      </>
    );
  }
  if (view.t === 'doc') {
    // Sandboxed with no permissions, so nothing inside the document can run code.
    return <iframe title={name} sandbox="" srcDoc={view.html} className="h-[65dvh] w-full rounded-xl border border-slate-200 bg-white dark:border-white/10" />;
  }
  return (
    <>
      <ul className={`max-h-[60dvh] overflow-auto p-3 font-mono text-xs leading-relaxed ${box}`}>
        {view.entries.map((e) => <li key={e} className="break-all py-0.5">{e}</li>)}
      </ul>
      {view.truncated && <p className="mt-2 text-xs text-slate-400">Showing the first {MAX_ZIP_ENTRIES} entries.</p>}
    </>
  );
}
