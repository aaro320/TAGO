import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { admin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Shared file · TAGO', robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ token: string }> | { token: string };
  searchParams?: Promise<{ e?: string }> | { e?: string };
};

// Must match the browser: sha256(`${token}:${passcode}`) as hex (see hashPasscode in workspace.tsx).
const sha = (token: string, pass: string) => createHash('sha256').update(`${token}:${pass}`).digest('hex');
const sign = (token: string, hash: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`${token}:${hash}`).digest('hex');
const same = (a: string, b: string) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const cookieName = (token: string) => `tago_s_${token.slice(0, 16)}`;
const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

async function load(token: string) {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const { data: link } = await admin.from('public_shares').select('file_id, passcode_hash, expires_at').eq('token', token).maybeSingle();
  if (!link) return null;
  if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) return null;
  const { data: file } = await admin.from('files').select('name, size_bytes, mime_type, storage_path, ready, trashed_at').eq('id', link.file_id).maybeSingle();
  if (!file || !file.ready || file.trashed_at) return null;
  return { link, file };
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#f5f6fb] p-4 text-slate-900 dark:bg-[#0b1020] dark:text-slate-100">
      <section className="w-full max-w-3xl rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-white/10 dark:bg-[#111a2e] md:p-8">
        <p className="mb-4 text-[10px] font-bold uppercase tracking-[.2em] text-violet-500">TAGO shared file</p>
        {children}
      </section>
    </main>
  );
}

export default async function SharedPage(props: Props) {
  const { token } = await props.params;
  const sp = (await props.searchParams) ?? {};
  const found = await load(token);

  if (!found) {
    return (
      <Shell>
        <h1 className="text-xl font-bold">This link is unavailable</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">It may have expired, been revoked, or the file was removed. Ask the owner for a new link.</p>
      </Shell>
    );
  }

  const { link, file } = found;
  const hash = link.passcode_hash as string | null;

  async function unlock(form: FormData) {
    'use server';
    const again = await load(token);
    const stored = again?.link.passcode_hash as string | null | undefined;
    if (!stored) redirect(`/s/${token}`);
    if (!same(sha(token, String(form.get('passcode') ?? '')), stored)) {
      await new Promise((r) => setTimeout(r, 1000));
      redirect(`/s/${token}?e=1`);
    }
    (await cookies()).set(cookieName(token), sign(token, stored), {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: `/s/${token}`, maxAge: 3600,
    });
    redirect(`/s/${token}`);
  }

  if (hash) {
    const c = (await cookies()).get(cookieName(token))?.value;
    if (!c || !same(c, sign(token, hash))) {
      return (
        <Shell>
          <h1 className="text-xl font-bold">Passcode required</h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Enter the passcode the owner shared with you.</p>
          <form action={unlock} className="mt-5 grid gap-3">
            <input name="passcode" type="password" required autoFocus autoComplete="off" placeholder="Passcode" className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-violet-500 dark:border-white/10 dark:bg-white/5" />
            {sp.e && <p className="text-sm text-rose-500">Incorrect passcode. Try again.</p>}
            <button className="h-11 rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-700">Unlock</button>
          </form>
        </Shell>
      );
    }
  }

  const store = admin.storage.from('vault');
  const [view, dl] = await Promise.all([
    store.createSignedUrl(file.storage_path, 300),
    store.createSignedUrl(file.storage_path, 300, { download: file.name }),
  ]);
  if (view.error || dl.error || !view.data || !dl.data) {
    return <Shell><h1 className="text-xl font-bold">This file could not be loaded</h1></Shell>;
  }
  const url = view.data.signedUrl;
  const mime: string = file.mime_type || '';

  return (
    <Shell>
      <h1 className="break-words text-xl font-bold">{file.name}</h1>
      <p className="mt-1 text-xs text-slate-400">{bytes(Number(file.size_bytes))}{link.expires_at ? ` · Link expires ${new Date(link.expires_at).toUTCString()}` : ''}</p>
      <div className="mt-5">
        {mime.startsWith('image/') ? <img src={url} alt={file.name} className="mx-auto max-h-[65vh] rounded-xl object-contain" />
          : mime.startsWith('video/') ? <video controls src={url} className="max-h-[65vh] w-full rounded-xl bg-black" />
          : mime.startsWith('audio/') ? <audio controls src={url} className="w-full" />
          : mime === 'application/pdf' ? <iframe title={file.name} src={url} className="h-[65vh] w-full rounded-xl border border-slate-200 dark:border-white/10" />
          : <p className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500 dark:bg-white/5">No preview for this file type. Use Download to open it.</p>}
      </div>
      <a href={dl.data.signedUrl} className="mt-5 inline-flex h-11 items-center rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-700">Download</a>
    </Shell>
  );
}
