'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  Clock,
  Cloud,
  Download,
  FileText,
  Loader2,
  Lock,
} from 'lucide-react';

type ShareData = {
  protected: boolean;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  expiresAt: string | null;
  previewUrl?: string;
  downloadUrl?: string;
};

const formatBytes = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;

export default function PublicSharePage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<ShareData | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch(`/api/public-shares/${encodeURIComponent(token)}`);
        const json = (await res.json()) as ShareData & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Unable to load shared file');
        if (active) setData(json);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load shared file');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!data?.previewUrl) return;
    const isText =
      data.mimeType.startsWith('text/') ||
      data.mimeType === 'application/json' ||
      /\.(md|txt|json|csv|xml|log)$/i.test(data.fileName);
    if (!isText) return;

    let active = true;
    void (async () => {
      try {
        const res = await fetch(data.previewUrl!);
        const txt = await res.text();
        if (active) setTextPreview(txt.slice(0, 100_000));
      } catch {
        if (active) setTextPreview(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [data]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlocking(true);
    setError('');
    try {
      const res = await fetch(`/api/public-shares/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = (await res.json()) as ShareData & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Incorrect passcode');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock');
    } finally {
      setUnlocking(false);
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 p-4 sm:p-8">
      <div className="mx-auto max-w-4xl">
        <header className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/20">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900">TAGO</p>
              <p className="text-xs text-slate-500">Shared file link</p>
            </div>
          </div>
          {data?.expiresAt && (
            <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 shadow-sm">
              <Clock className="h-3.5 w-3.5 text-indigo-500" />
              Expires {new Date(data.expiresAt).toLocaleString()}
            </div>
          )}
        </header>

        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xl shadow-indigo-950/5 sm:p-8">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
              Loading shared file…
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
            <form onSubmit={handleUnlock} className="mx-auto max-w-sm py-8">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                <Lock className="h-6 w-6" />
              </div>
              <h1 className="text-xl font-bold text-slate-900">{data.fileName}</h1>
              <p className="mt-1 text-sm text-slate-500">
                {formatBytes(data.sizeBytes)} · Enter the passcode to view or download.
              </p>
              {error && (
                <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </p>
              )}
              <input
                type="password"
                required
                autoFocus
                placeholder="Enter passcode"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="mt-4 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
              />
              <button
                type="submit"
                disabled={unlocking}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                {unlocking && <Loader2 className="h-4 w-4 animate-spin" />}
                Unlock file
              </button>
            </form>
          ) : data ? (
            <>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div className="min-w-0">
                  <h1 className="truncate text-xl font-bold text-slate-900">
                    {data.fileName}
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatBytes(data.sizeBytes)} · Read-only shared link
                  </p>
                </div>
                {data.downloadUrl && (
                  <a
                    href={data.downloadUrl}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
                  >
                    <Download className="h-4 w-4" />
                    Download
                  </a>
                )}
              </div>

              {data.previewUrl && data.mimeType.startsWith('image/') ? (
                <img
                  src={data.previewUrl}
                  alt={data.fileName}
                  className="mx-auto max-h-[65vh] rounded-2xl object-contain"
                />
              ) : data.previewUrl && data.mimeType.startsWith('video/') ? (
                <video
                  controls
                  src={data.previewUrl}
                  className="max-h-[65vh] w-full rounded-2xl bg-black"
                />
              ) : data.previewUrl && data.mimeType.startsWith('audio/') ? (
                <audio controls src={data.previewUrl} className="w-full" />
              ) : data.previewUrl && data.mimeType === 'application/pdf' ? (
                <iframe
                  title={data.fileName}
                  src={data.previewUrl}
                  className="h-[65vh] w-full rounded-2xl border border-slate-200 bg-slate-100"
                />
              ) : textPreview !== null ? (
                <pre className="max-h-[65vh] overflow-auto rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-800">
                  {textPreview}
                </pre>
              ) : (
                <div className="flex flex-col items-center rounded-2xl bg-slate-50 py-14 text-center">
                  <FileText className="mb-3 h-10 w-10 text-slate-400" />
                  <p className="text-sm text-slate-600">
                    Preview is not available for this file type. Use the Download button above.
                  </p>
                </div>
              )}
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}
