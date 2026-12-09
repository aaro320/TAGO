'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { AlertCircle, Clock, Download, FileText, FolderOpen, Loader2, Lock, Pencil, Trash2, Upload } from 'lucide-react';
import { createClient } from '@supabase/supabase-js';

type Item = { id: string; name: string; sizeBytes: number; mimeType: string; url: string };
type FolderData = { protected: boolean; folderName?: string; expiresAt?: string | null; permission?: 'viewer' | 'uploader' | 'editor'; items?: Item[] };

const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

export default function PublicFolderPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<FolderData | null>(null);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [unlocking, setUnlocking] = useState(false);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState('');
  const url = `/api/public-folder-shares/${encodeURIComponent(token)}`;
  const canUpload = data?.permission === 'uploader' || data?.permission === 'editor';
  const canEdit = data?.permission === 'editor';

  async function call(body: Record<string, unknown>) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode, ...body }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Request failed');
    return json;
  }
  async function reload() { setData(await call({ action: 'unlock' })); }
  async function act(fn: () => Promise<void>) {
    setWorking(true); setNote('');
    try { await fn(); await reload(); } catch (e) { setNote(e instanceof Error ? e.message : 'Something went wrong'); } finally { setWorking(false); }
  }
  function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []); e.target.value = '';
    if (!files.length) return;
    void act(async () => {
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
      for (const f of files) {
        const init = await call({ action: 'upload-init', name: f.name, size: f.size, mimeType: f.type });
        const { error: ue } = await sb.storage.from('vault').uploadToSignedUrl(init.path, init.token, f, { contentType: f.type || 'application/octet-stream' });
        if (ue) throw new Error(ue.message);
        await call({ action: 'upload-finish', id: init.id });
      }
      setNote(`${files.length} file(s) uploaded`);
    });
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/public-folder-shares/${encodeURIComponent(token)}`);
        const json = (await res.json()) as FolderData & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Unable to load shared folder');
        if (active) setData(json);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Unable to load shared folder');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [token]);

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlocking(true);
    setError('');
    try {
      const res = await fetch(`/api/public-folder-shares/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = (await res.json()) as FolderData & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Incorrect passcode');
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to unlock');
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 p-4 sm:p-8">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/tago-logo.png" alt="TAGO logo" className="h-10 w-10 rounded-xl object-cover shadow-md" />
            <div>
              <p className="text-lg font-bold text-slate-900">TAGO</p>
              <p className="text-xs text-slate-500">Shared folder link</p>
            </div>
          </div>
          {data?.expiresAt && (
            <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600">
              <Clock className="h-3.5 w-3.5 text-indigo-500" /> Expires {new Date(data.expiresAt).toLocaleString()}
            </div>
          )}
        </header>

        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xl sm:p-8">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" /> Loading shared folder…
            </div>
          ) : error && !data ? (
            <div className="flex flex-col items-center py-12 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h1 className="text-lg font-bold text-slate-900">Link unavailable</h1>
              <p className="mt-1 max-w-md text-sm text-slate-500">{error}</p>
            </div>
          ) : data?.protected ? (
            <form onSubmit={unlock} className="mx-auto max-w-sm py-8">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                <Lock className="h-6 w-6" />
              </div>
              <h1 className="text-xl font-bold text-slate-900">{data.folderName || 'Shared folder'}</h1>
              <p className="mt-1 text-sm text-slate-500">Enter the passcode to view or download.</p>
              {error && <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
              <input
                type="password" required autoFocus placeholder="Enter passcode" value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="mt-4 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
              />
              <button type="submit" disabled={unlocking}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white disabled:opacity-60">
                {unlocking && <Loader2 className="h-4 w-4 animate-spin" />} Unlock folder
              </button>
            </form>
          ) : data ? (
            <>
              <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-500">
                  <FolderOpen className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <h1 className="truncate text-xl font-bold text-slate-900">{data.folderName}</h1>
                  <p className="text-xs text-slate-500">{data.items?.length ?? 0} file(s) · {canEdit ? 'Can upload, rename and delete' : canUpload ? 'Can upload' : 'Read-only'}</p>
                </div>
              </div>
              {canUpload && (
                <label className="mb-4 flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700">
                  <Upload className="h-4 w-4" /> {working ? 'Working…' : 'Upload files'}
                  <input type="file" multiple className="hidden" disabled={working} onChange={onUpload} />
                </label>
              )}
              {note && <p className="mb-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">{note}</p>}
              {data.items?.length ? (
                <ul className="space-y-2">
                  {data.items.map((f) => (
                    <li key={f.id} className="flex items-center gap-3 rounded-2xl border border-slate-100 p-3">
                      <FileText className="h-5 w-5 shrink-0 text-indigo-500" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900">{f.name}</p>
                        <p className="text-xs text-slate-500">{formatBytes(f.sizeBytes)}</p>
                      </div>
                      <a href={f.url} download={f.name} target="_blank" rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                      {canEdit && (
                        <>
                          <button type="button" aria-label="Rename" disabled={working} className="rounded-lg border border-slate-200 p-2 text-slate-600"
                            onClick={() => { const n = window.prompt('New file name', f.name); if (n && n.trim() && n.trim() !== f.name) void act(async () => { await call({ action: 'rename', id: f.id, name: n.trim() }); }); }}>
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" aria-label="Delete" disabled={working} className="rounded-lg border border-rose-200 p-2 text-rose-600"
                            onClick={() => { if (window.confirm(`Move "${f.name}" to trash?`)) void act(async () => { await call({ action: 'delete', id: f.id }); }); }}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">This folder has no files.</p>
              )}
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}
