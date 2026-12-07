'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud, Folder, FileText, Image, Film, Music, Archive, HardDrive, Star,
  Clock, Trash2, Users, Settings, Menu, Upload, Plus, Search, Grid2X2,
  List, LogOut, ChevronRight, MoreHorizontal, X,
} from 'lucide-react';
import { browser } from '@/lib/supabase';
import { Button } from './ui/button';

type F = { id: string; owner_id: string; folder_id: string | null; name: string; storage_path: string; size_bytes: number; mime_type: string; created_at: string; updated_at: string; trashed_at: string | null; ready: boolean };
type D = { id: string; parent_id: string | null; name: string };
type Fav = { id: string; file_id: string | null; folder_id: string | null };
type Share = { file_id: string; recipient_id: string; permission: string };
type Act = { id: number; action: string; item_name: string; created_at: string };

const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const nav = [['My drive', HardDrive], ['Recent', Clock], ['Favorites', Star], ['Shared with me', Users], ['Trash', Trash2], ['Settings', Settings]] as const;
const fileIcon = (f: F) => f.mime_type.startsWith('image/') ? Image : f.mime_type.startsWith('video/') ? Film : f.mime_type.startsWith('audio/') ? Music : f.name.endsWith('.zip') ? Archive : FileText;
function check<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }

export default function Workspace({ uid, email }: { uid: string; email: string }) {
  const s = useMemo(() => browser(), []);
  const [files, Fset] = useState<F[]>([]);
  const [folders, Dset] = useState<D[]>([]);
  const [favorites, Favset] = useState<Fav[]>([]);
  const [shares, Shset] = useState<Share[]>([]);
  const [activities, Aset] = useState<Act[]>([]);
  const [section, Section] = useState('My drive');
  const [folder, FolderSet] = useState<string | null>(null);
  const [search, SearchSet] = useState('');
  const [sort, Sort] = useState('new');
  const [filter, Filter] = useState('all');
  const [view, View] = useState('grid');
  const [theme, Theme] = useState('system');
  const [name, Name] = useState('');
  const [message, Msg] = useState('');
  const [loading, Loading] = useState(true);
  const [busy, Busy] = useState(false);
  const [progress, Progress] = useState(0);
  const [collapsed, Collapse] = useState(false);
  const [mobile, Mobile] = useState(false);
  const [preview, Preview] = useState<{ file: F; url: string } | null>(null);
  const [menu, MenuSet] = useState<string | null>(null);
  const [share, ShareSet] = useState<F | null>(null);
  const [recipient, Recipient] = useState('');
  const [permission, Permission] = useState('viewer');
  const [move, Move] = useState<F | null>(null);
  const [target, Target] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  async function refresh() {
    const r = await Promise.all([
      s.from('files').select('*'),
      s.from('folders').select('*'),
      s.from('favorites').select('*'),
      s.from('file_shares').select('*'),
      s.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(12),
    ]);
    Fset(check(r[0]) || []); Dset(check(r[1]) || []); Favset(check(r[2]) || []); Shset(check(r[3]) || []); Aset(check(r[4]) || []);
  }
  function notify(t: string) { Msg(t); }
  async function run(fn: () => Promise<void>) {
    Busy(true);
    try { await fn(); await refresh(); } catch (e) { notify(e instanceof Error ? e.message : String(e)); } finally { Busy(false); }
  }

  useEffect(() => {
    void (async () => {
      try {
        await refresh();
        const p = check(await s.from('profiles').select('*').eq('id', uid).maybeSingle());
        const v = check(await s.from('user_settings').select('*').eq('user_id', uid).maybeSingle());
        if (p) Name(p.display_name);
        if (v) { Theme(v.theme); View(v.view_mode); }
      } catch (e) { notify(String(e)); } finally { Loading(false); }
    })();
  }, [s, uid]);

  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && m.matches));
    apply();
    m.addEventListener('change', apply);
    return () => m.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => Msg(''), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const own = files.filter((f) => f.owner_id === uid);
  const used = own.reduce((a, f) => a + Number(f.size_bytes), 0);
  const favorite = (id: string) => favorites.some((x) => x.file_id === id || x.folder_id === id);
  const editable = (f: F) => f.owner_id === uid || shares.some((x) => x.file_id === f.id && x.recipient_id === uid && x.permission === 'editor');

  const visible = files
    .filter((f) => {
      if (section === 'Trash') return f.owner_id === uid && (!!f.trashed_at || !f.ready);
      if (!f.ready || f.trashed_at) return false;
      if (section === 'Shared with me') return f.owner_id !== uid;
      if (section === 'Favorites') return favorite(f.id);
      if (section === 'Recent') return f.owner_id === uid;
      return f.owner_id === uid && (search ? true : f.folder_id === folder);
    })
    .filter((f) => f.name.toLowerCase().includes(search.toLowerCase()) && (filter === 'all' || f.mime_type.startsWith(filter) || f.name.toLowerCase().endsWith('.' + filter)))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.size_bytes - a.size_bytes : b.updated_at.localeCompare(a.updated_at));

  const dirs = folders.filter((d) => (section === 'My drive' ? (search ? true : d.parent_id === folder) : section === 'Favorites' ? favorite(d.id) : false) && d.name.toLowerCase().includes(search.toLowerCase()));
  const chain: D[] = [];
  let parent = folders.find((d) => d.id === folder);
  while (parent && !chain.some((d) => d.id === parent?.id)) { chain.unshift(parent); parent = folders.find((d) => d.id === parent?.parent_id); }

  async function upload(list: FileList | File[]) {
    if (busy) return;
    await run(async () => {
      let count = 0;
      const arr = Array.from(list);
      for (const file of arr) {
        let f: F | null = null;
        try {
          f = check(await s.rpc('reserve_file', { p_name: file.name, p_size: file.size, p_mime: file.type || 'application/octet-stream', p_folder: folder })) as F;
          const current = f;
          const sessionResult = await s.auth.getSession();
          if (sessionResult.error) throw new Error(sessionResult.error.message);
          const session = sessionResult.data.session;
          if (!session) throw new Error('Sign in again');
          await new Promise<void>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/vault/${current.storage_path}`);
            xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
            xhr.setRequestHeader('apikey', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
            xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
            xhr.upload.onprogress = (e) => { if (e.lengthComputable) Progress(Math.round(((count + e.loaded / e.total) / arr.length) * 100)); };
            xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText));
            xhr.onerror = () => reject(new Error('Network error'));
            xhr.send(file);
          });
          check(await s.rpc('finish_file', { p_id: f.id }));
          count++;
          Progress(Math.round((count / arr.length) * 100));
        } catch (e) {
          if (f) { await s.storage.from('vault').remove([f.storage_path]); await s.rpc('change_file', { p_id: f.id, p_action: 'delete' }); }
          notify(`${file.name}: ${String(e)}`);
          continue;
        }
      }
      notify(`Uploaded ${count} of ${arr.length} files`);
      Progress(0);
    });
  }

  async function change(f: F, action: string, n?: string, d?: string | null) {
    await run(async () => {
      if (action === 'delete') {
        if (!confirm(`Permanently delete ${f.name}?`)) return;
        check(await s.storage.from('vault').remove([f.storage_path]));
      }
      check(await s.rpc('change_file', { p_id: f.id, p_action: action, p_name: n ?? null, p_folder: d ?? null }));
      notify('File updated');
    });
  }

  async function fav(id: string, dir = false) {
    await run(async () => {
      const old = favorites.find((x) => x.file_id === id || x.folder_id === id);
      if (old) check(await s.from('favorites').delete().eq('id', old.id));
      else check(await s.from('favorites').insert({ user_id: uid, [dir ? 'folder_id' : 'file_id']: id }));
    });
  }

  async function open(f: F, download = false) {
    try {
      const data = check(await s.storage.from('vault').createSignedUrl(f.storage_path, 120, download ? { download: f.name } : undefined));
      if (!data) throw new Error('No URL');
      if (download) { const a = document.createElement('a'); a.href = data.signedUrl; a.click(); }
      else Preview({ file: f, url: data.signedUrl });
    } catch (e) { notify(String(e)); }
  }

  async function saveSettings(t = theme, v = view) {
    try { check(await s.from('user_settings').upsert({ user_id: uid, theme: t, view_mode: v })); Theme(t); View(v); }
    catch (e) { notify(String(e)); }
  }

  function go(v: string) { Section(v); FolderSet(null); SearchSet(''); Mobile(false); }

  const isCollapsed = collapsed && !mobile;
  const initial = email[0]?.toUpperCase() || 'U';

  return (
    <div className="flex h-dvh overflow-hidden bg-[#f5f6fb] text-slate-900 dark:bg-[#0b1020] dark:text-slate-100">
      {mobile && <div className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm md:hidden" onClick={() => Mobile(false)} aria-hidden="true" />}

      {/* Sidebar */}
      <aside className={`fixed md:static inset-y-0 left-0 z-40 flex h-full shrink-0 flex-col overflow-hidden border-r border-slate-200/80 bg-white/95 backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-[#10172a]/95 ${isCollapsed ? 'md:w-[80px] md:px-3 md:py-5' : 'w-[268px] p-5'} ${mobile ? 'flex w-[268px] p-5' : 'hidden md:flex'}`}>
        {/* Fixed Top: Brand + Upload */}
        <div className="shrink-0">
          <div className={`mb-6 flex items-center ${isCollapsed ? 'justify-center' : 'gap-3 px-1'}`}>
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-500 text-white shadow-lg shadow-indigo-500/25"><Cloud size={24} /></div>
            {!isCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-[19px] font-extrabold tracking-tight">CloudVault</p>
                <p className="truncate text-[10px] uppercase tracking-[.22em] text-slate-400">Your space, organized</p>
              </div>
            )}
            <button className="ml-auto text-slate-500 md:hidden" onClick={() => Mobile(false)} aria-label="Close menu"><X /></button>
          </div>

          <Button
            onClick={() => { go('My drive'); picker.current?.click(); }}
            title="Upload files"
            className={`flex h-11 w-full items-center justify-center rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/20 hover:from-violet-700 hover:to-indigo-700 ${isCollapsed ? 'px-0' : 'gap-2 px-4'}`}
          >
            <Plus size={18} className="shrink-0" />
            {!isCollapsed && <span>Upload files</span>}
          </Button>
        </div>

        {/* Scrollable Middle: Nav + Storage Overview */}
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto pr-0.5 space-y-6">
          <div>
            {!isCollapsed && <p className="mb-2.5 px-3 text-[10px] font-bold uppercase tracking-[.2em] text-slate-400">Workspace</p>}
            <nav className="grid gap-1.5">
              {nav.map(([label, Icon]) => (
                <button
                  key={label}
                  title={label}
                  onClick={() => go(label)}
                  className={`group flex items-center rounded-xl py-2.5 text-sm font-medium transition-all ${isCollapsed ? 'justify-center px-0' : 'gap-3 px-3.5'} ${section === label ? 'bg-violet-50 text-violet-700 shadow-sm dark:bg-violet-500/15 dark:text-violet-300' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white'}`}
                >
                  <Icon size={19} className={`shrink-0 ${section === label ? 'text-violet-600 dark:text-violet-300' : 'text-slate-400 group-hover:text-current'}`} />
                  {!isCollapsed && <span className="truncate">{label}</span>}
                  {!isCollapsed && section === label && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-violet-500" />}
                </button>
              ))}
            </nav>
          </div>

          {!isCollapsed && (
            <div className="rounded-2xl bg-gradient-to-br from-[#211b48] via-[#30266b] to-[#4b3aa0] p-4 text-white shadow-xl shadow-violet-900/15">
              <div className="flex items-center justify-between"><span className="text-xs font-semibold text-violet-100">Storage overview</span><HardDrive size={16} className="text-violet-200" /></div>
              <p className="mt-3 text-2xl font-bold">{bytes(used)}</p>
              <p className="text-[11px] text-violet-200">of 1 GB used</p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-gradient-to-r from-fuchsia-300 to-cyan-200" style={{ width: `${Math.min(100, (used / 1073741824) * 100)}%` }} /></div>
              <p className="mt-2 text-[10px] text-violet-200">{Math.max(0, 100 - (used / 1073741824) * 100).toFixed(1)}% available</p>
            </div>
          )}
        </div>

        {/* Fixed Bottom: Account + Sign out (stacks cleanly when collapsed) */}
        <div className={`mt-3 shrink-0 border-t border-slate-200/80 pt-3 dark:border-white/10 flex items-center ${isCollapsed ? 'flex-col gap-3' : 'gap-2.5 px-1'}`}>
          <button
            onClick={() => go('Settings')}
            title="Account settings"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-amber-300 to-orange-400 text-sm font-bold text-white shadow-sm"
          >
            {initial}
          </button>
          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{name || 'CloudVault user'}</p>
              <p className="truncate text-[10px] text-slate-400">{email}</p>
            </div>
          )}
          <button
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-white/5"
            onClick={async () => { const { error } = await s.auth.signOut(); if (error) notify(error.message); else location.assign('/'); }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b1020]/80 md:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3 max-w-2xl">
            <button className="shrink-0 rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Toggle navigation" onClick={() => { if (innerWidth < 768) Mobile(!mobile); else Collapse(!collapsed); }}><Menu size={20} /></button>
            <div className="relative flex-1">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input aria-label="Search files" className="h-10 w-full rounded-2xl border border-slate-200 bg-slate-50 pl-11 pr-4 text-sm outline-none transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-white/5 dark:focus:bg-white/10" placeholder="Search files and folders..." value={search} onChange={(e) => SearchSet(e.target.value)} />
            </div>
          </div>
          <button className="hidden sm:grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-amber-300 to-orange-400 text-sm font-bold text-white shadow-sm" onClick={() => go('Settings')} title="Account settings">{initial}</button>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1480px] p-4 md:p-8 lg:p-10">
            <input ref={picker} type="file" multiple hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ''; }} />
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.2em] text-violet-600 dark:text-violet-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Your cloud workspace</p>
                <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{section}<span className="text-violet-500">.</span></h1>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Keep everything you need, right where you need it.</p>
              </div>
              {section === 'My drive' && (
                <div className="flex gap-2">
                  <Button variant="outline" disabled={busy} className="h-11 rounded-xl border-slate-200 bg-white px-4 dark:border-white/10 dark:bg-white/5" onClick={() => { const n = prompt('Folder name'); if (n?.trim()) void run(async () => { check(await s.from('folders').insert({ name: n.trim(), parent_id: folder, owner_id: uid })); notify('Folder created'); }); }}><span className="flex items-center gap-2"><Folder size={17} /> New folder</span></Button>
                  <Button disabled={busy} className="h-11 rounded-xl bg-violet-600 px-4 text-white hover:bg-violet-700" onClick={() => picker.current?.click()}><span className="flex items-center gap-2"><Upload size={17} /> Upload</span></Button>
                </div>
              )}
            </div>

            {section === 'Settings' ? (
              <div className="max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-white/[.04] md:p-8">
                <div className="mb-6"><h2 className="text-xl font-bold">Account preferences</h2><p className="mt-1 text-sm text-slate-500">Manage your profile and workspace appearance.</p></div>
                <div className="grid gap-5">
                  <label className="grid gap-2 text-sm font-medium">Email<input className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5" value={email} readOnly /></label>
                  <label className="grid gap-2 text-sm font-medium">Display name<input className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5" value={name} onChange={(e) => Name(e.target.value)} /></label>
                  <Button className="w-fit rounded-xl bg-violet-600 text-white" onClick={() => void run(async () => { check(await s.from('profiles').upsert({ id: uid, display_name: name })); notify('Profile saved'); })}>Save profile</Button>
                  <label className="grid gap-2 text-sm font-medium">Appearance<select className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-[#151d31]" value={theme} onChange={(e) => void saveSettings(e.target.value)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
                  <Button variant="outline" className="w-fit rounded-xl" onClick={() => void run(async () => { check(await s.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/auth/callback?next=/reset' })); notify('Recovery email sent'); })}>Send password recovery email</Button>
                </div>
              </div>
            ) : (
              <>
                {section === 'My drive' && folder === null && (
                  <div className="mb-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
                    {[
                      ['Total files', own.filter((f) => f.ready && !f.trashed_at).length, 'Files in your drive', FileText, 'from-violet-500 to-indigo-500'],
                      ['Storage used', bytes(used), 'Across your files', HardDrive, 'from-cyan-500 to-blue-500'],
                      ['Folders', folders.length, 'Organized spaces', Folder, 'from-amber-400 to-orange-500'],
                      ['Shared files', new Set(shares.filter((x) => own.some((f) => f.id === x.file_id)).map((x) => x.file_id)).size, 'Collaborations', Users, 'from-pink-500 to-rose-500'],
                    ].map(([k, v, sub, Icon, gradient]) => {
                      const I = Icon as typeof FileText;
                      return (
                        <div key={String(k)} className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_5px_24px_-18px_rgba(15,23,42,.25)] transition hover:-translate-y-1 hover:shadow-lg dark:border-white/10 dark:bg-white/[.04] md:p-5">
                          <div className={`mb-4 grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br ${gradient} text-white shadow-lg`}><I size={19} /></div>
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{String(k)}</p>
                          <p className="mt-1 text-2xl font-extrabold tracking-tight">{String(v)}</p>
                          <p className="mt-1 text-[11px] text-slate-400">{String(sub)}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {section === 'My drive' && (
                  <>
                    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                      <button className="font-semibold text-violet-600 hover:underline" onClick={() => FolderSet(null)}>My drive</button>
                      {chain.map((d) => <span key={d.id} className="flex items-center gap-2 text-slate-400"><ChevronRight size={14} /><button className="font-medium text-slate-600 hover:text-violet-600 dark:text-slate-300" onClick={() => FolderSet(d.id)}>{d.name}</button></span>)}
                    </div>
                    <div className="group mb-7 rounded-3xl border-2 border-dashed border-violet-200 bg-gradient-to-br from-violet-50 via-white to-indigo-50/70 px-5 py-7 text-center transition hover:border-violet-400 dark:border-violet-400/20 dark:from-violet-500/[.08] dark:via-white/[.02] dark:to-indigo-500/[.06]" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files); }}>
                      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-white text-violet-600 shadow-sm dark:bg-white/10"><Upload size={22} /></div>
                      <p className="font-semibold">{busy ? `Uploading your files… ${progress}%` : 'Drop files here to upload'}</p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">or click the Upload button to browse your device</p>
                      {busy && <progress className="mt-4 h-2 w-full overflow-hidden rounded-full accent-violet-600" max={100} value={progress} />}
                    </div>
                  </>
                )}

                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <div className="mr-auto"><h2 className="text-base font-bold">{section === 'My drive' ? 'Your files' : section}</h2><p className="mt-0.5 text-xs text-slate-400">Browse and manage your content</p></div>
                  <select aria-label="Sort" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#151d31]" value={sort} onChange={(e) => Sort(e.target.value)}><option value="new">Recently modified</option><option value="name">Name</option><option value="size">Size</option></select>
                  <select aria-label="Filter" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-white/10 dark:bg-[#151d31]" value={filter} onChange={(e) => Filter(e.target.value)}><option value="all">All files</option><option value="image/">Images</option><option value="video/">Videos</option><option value="audio/">Audio</option><option value="pdf">PDF</option><option value="zip">ZIP</option></select>
                  <div className="flex rounded-xl border border-slate-200 bg-white p-1 dark:border-white/10 dark:bg-white/5">
                    <button className={`rounded-lg p-2 ${view === 'grid' ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300' : 'text-slate-400'}`} aria-label="Grid view" onClick={() => void saveSettings(theme, 'grid')}><Grid2X2 size={17} /></button>
                    <button className={`rounded-lg p-2 ${view === 'list' ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300' : 'text-slate-400'}`} aria-label="List view" onClick={() => void saveSettings(theme, 'list')}><List size={17} /></button>
                  </div>
                </div>

                {loading ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-400 dark:border-white/10 dark:bg-white/[.03]">Loading your workspace…</div>
                ) : (
                  <div className={view === 'grid' ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'grid gap-2'}>
                    {dirs.map((d) => (
                      <div key={d.id} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-md dark:border-white/10 dark:bg-white/[.04]">
                        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => { Section('My drive'); FolderSet(d.id); SearchSet(''); }}>
                          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-500/10"><Folder size={23} /></div>
                          <span className="truncate text-sm font-semibold">{d.name}</span>
                        </button>
                        <button className="text-slate-400 hover:text-amber-500" title="Favorite" onClick={() => void fav(d.id, true)}><Star size={16} fill={favorite(d.id) ? 'currentColor' : 'none'} /></button>
                        <button className="text-slate-400 hover:text-violet-500" title="Rename folder" onClick={() => { const n = prompt('Folder name', d.name); if (n?.trim()) void run(async () => { check(await s.from('folders').update({ name: n.trim() }).eq('id', d.id)); }); }}>✎</button>
                        <button className="text-slate-400 hover:text-rose-500" title="Delete empty folder" onClick={() => { if (confirm('Delete this empty folder?')) void run(async () => { check(await s.from('folders').delete().eq('id', d.id)); }); }}><Trash2 size={16} /></button>
                      </div>
                    ))}
                    {visible.map((f) => {
                      const Icon = fileIcon(f);
                      return (
                        <article key={f.id} className="group relative min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-violet-200 hover:shadow-xl hover:shadow-violet-900/5 dark:border-white/10 dark:bg-white/[.04]">
                          <div className="flex items-start gap-3">
                            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={!f.ready || section === 'Trash'} onClick={() => void open(f)}>
                              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-100 text-violet-600 dark:from-violet-500/15 dark:to-indigo-500/10 dark:text-violet-300"><Icon size={23} /></div>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold" title={f.name}>{f.name}</span>
                                <span className="mt-1 block text-[11px] text-slate-400">{bytes(f.size_bytes)} · {new Date(f.updated_at).toLocaleDateString()}</span>
                              </span>
                            </button>
                            <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10" aria-label="File actions" onClick={() => MenuSet(menu === f.id ? null : f.id)}><MoreHorizontal size={19} /></button>
                          </div>
                          {menu === f.id && (
                            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-xs dark:border-white/10">
                              {section === 'Trash' ? (
                                <>{f.ready && <button className="rounded-lg bg-emerald-50 px-3 py-2 font-medium text-emerald-700" onClick={() => void change(f, 'restore')}>Restore</button>}<button className="rounded-lg bg-rose-50 px-3 py-2 font-medium text-rose-700" onClick={() => void change(f, 'delete')}>Delete forever</button></>
                              ) : (
                                <><button className="secondary" onClick={() => void open(f, true)}>Download</button><button className="secondary" onClick={() => void fav(f.id)}>{favorite(f.id) ? 'Unfavorite' : 'Favorite'}</button>{editable(f) && <button className="secondary" onClick={() => { const n = prompt('New name', f.name); if (n?.trim()) void change(f, 'rename', n.trim()); }}>Rename</button>}{f.owner_id === uid && <><button className="secondary" onClick={() => { Move(f); Target(f.folder_id || ''); }}>Move</button><button className="secondary" onClick={() => { ShareSet(f); Recipient(''); }}>Share</button><button className="secondary" onClick={() => { if (confirm('Move to trash?')) void change(f, 'trash'); }}>Trash</button></>}</>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                    {!dirs.length && !visible.length && (
                      <div className="col-span-full rounded-3xl border border-dashed border-slate-200 bg-white/70 px-6 py-16 text-center dark:border-white/10 dark:bg-white/[.02]">
                        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-violet-50 text-violet-500 dark:bg-violet-500/10"><Folder size={26} /></div>
                        <p className="font-semibold">Nothing here yet</p>
                        <p className="mt-1 text-sm text-slate-400">Your files and folders will appear here when you add them.</p>
                      </div>
                    )}
                  </div>
                )}

                {section === 'My drive' && folder === null && (
                  <section className="mt-8 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/[.04]">
                    <div className="mb-4 flex items-center justify-between"><div><h2 className="font-bold">Recent activity</h2><p className="mt-1 text-xs text-slate-400">A timeline of your latest workspace actions</p></div><Clock size={18} className="text-violet-500" /></div>
                    {activities.length ? activities.map((a) => (
                      <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 py-3 text-sm dark:border-white/10" key={a.id}>
                        <span className="font-medium"><span className="capitalize">{a.action}</span>: {a.item_name}</span>
                        <span className="text-xs text-slate-400">{new Date(a.created_at).toLocaleString()}</span>
                      </div>
                    )) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-400 dark:bg-white/[.03]">No activity yet.</p>}
                  </section>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {message && <div role="status" className="fixed bottom-5 right-5 z-50 max-w-[90vw] rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium shadow-2xl dark:border-white/10 dark:bg-[#182139]">{message}<button className="ml-4 text-slate-400" onClick={() => Msg('')}>×</button></div>}

      {(preview || share || move) && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/65 p-3 backdrop-blur-sm md:p-6">
          <section role="dialog" aria-modal="true" className="max-h-[92vh] w-full max-w-4xl overflow-auto rounded-3xl border border-white/10 bg-white p-5 shadow-2xl dark:bg-[#111a2e] md:p-6">
            <div className="mb-5 flex items-center justify-between gap-3">
              <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-violet-500">CloudVault preview</p><h2 className="mt-1 truncate font-bold">{preview?.file.name || share?.name || move?.name}</h2></div>
              <button className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10" aria-label="Close dialog" onClick={() => { Preview(null); ShareSet(null); Move(null); }}><X /></button>
            </div>
            {preview && (
              <>
                {preview.file.mime_type.startsWith('image/') ? <img src={preview.url} alt={preview.file.name} className="mx-auto max-h-[65vh] rounded-xl object-contain" /> : preview.file.mime_type.startsWith('video/') ? <video controls src={preview.url} className="max-h-[65vh] w-full rounded-xl bg-black" /> : preview.file.mime_type.startsWith('audio/') ? <audio controls src={preview.url} className="w-full" /> : preview.file.mime_type === 'application/pdf' ? <iframe title={preview.file.name} src={preview.url} className="h-[65vh] w-full rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10" /> : <p className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500 dark:bg-white/5">This format requires a compatible local application. Download to open.</p>}
                <Button className="mt-4 rounded-xl bg-violet-600 text-white" onClick={() => void open(preview.file, true)}><span className="flex items-center gap-2"><Upload size={16} /> Download file</span></Button>
              </>
            )}
            {share && (
              <>
                <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { check(await s.rpc('share_file', { p_id: share.id, p_email: recipient, p_permission: permission })); Recipient(''); notify('Sharing permission saved'); }); }}>
                  <label className="grid gap-2 text-sm font-medium">Registered recipient email<input type="email" required className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5" value={recipient} onChange={(e) => Recipient(e.target.value)} /></label>
                  <select className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5" value={permission} onChange={(e) => Permission(e.target.value)}><option value="viewer">Viewer — preview and download</option><option value="editor">Editor — also rename</option></select>
                  <Button disabled={busy} className="rounded-xl bg-violet-600 text-white">Share file</Button>
                </form>
                <h3 className="mt-6 font-semibold">Existing access</h3>
                {shares.filter((x) => x.file_id === share.id).map((x) => (
                  <div key={x.recipient_id} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 py-3 text-xs dark:border-white/10"><span>{x.recipient_id} · {x.permission}</span><button className="font-semibold text-rose-500" onClick={() => void run(async () => { check(await s.from('file_shares').delete().eq('file_id', x.file_id).eq('recipient_id', x.recipient_id)); notify('Access revoked'); })}>Revoke access</button></div>
                ))}
              </>
            )}
            {move && (
              <div className="grid gap-4">
                <label className="grid gap-2 text-sm font-medium">Destination folder<select className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5" value={target} onChange={(e) => Target(e.target.value)}><option value="">My drive (root)</option>{folders.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
                <Button className="rounded-xl bg-violet-600 text-white" onClick={() => { void change(move, 'move', undefined, target || null); Move(null); }}>Move here</Button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
