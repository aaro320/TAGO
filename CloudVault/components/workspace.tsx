'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Folder, FileText, Image, Film, Music, Archive,
  HardDrive, Star, Clock, Trash2, Users, Settings, Menu, Upload, Plus,
  Search, Grid2X2, List, LogOut, ChevronRight, MoreHorizontal, Pencil, X,
  Share2, Link2, Copy,
} from 'lucide-react';
import { browser } from '@/lib/supabase';
import { Button } from './ui/button';

type F = { id: string; owner_id: string; folder_id: string | null; name: string; storage_path: string; size_bytes: number; mime_type: string; created_at: string; updated_at: string; trashed_at: string | null; ready: boolean };
type D = { id: string; owner_id: string; parent_id: string | null; name: string };
type Fav = { id: string; file_id: string | null; folder_id: string | null };
type Share = { file_id: string; recipient_id: string; permission: string };
type FolderShare = { folder_id: string; recipient_id: string; permission: string };
type ShareLink = { id: string; token: string; file_id: string; expires_at: string | null; created_at: string; has_passcode: boolean; permission?: string };
type FolderShareLink = { id: string; token: string; folder_id: string; expires_at: string | null; created_at: string; has_passcode: boolean; permission?: string };
type Collab = { recipient_id: string; email: string | null; display_name: string | null; permission: string };
type ShareTarget = { kind: 'file'; file: F } | { kind: 'folder'; folder: D } | null;
type Role = 'owner' | 'editor' | 'viewer' | null;
type Act = { id: number; action: string; item_name: string; created_at: string };

type InputDialogState =
  | { kind: 'new-folder' }
  | { kind: 'rename-folder'; folder: D }
  | { kind: 'rename-file'; file: F }
  | null;

type ConfirmDialogState =
  | { kind: 'trash-file'; file: F }
  | { kind: 'delete-file'; file: F }
  | { kind: 'delete-folder'; folder: D }
  | { kind: 'empty-trash'; files: F[] }
  | null;

const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const nav = [['My drive', HardDrive], ['Recent', Clock], ['Favorites', Star], ['Shared with me', Users], ['Shared by me', Share2], ['Trash', Trash2], ['Settings', Settings]] as const;
const fileIcon = (f: F) => f.mime_type.startsWith('image/') ? Image : f.mime_type.startsWith('video/') ? Film : f.mime_type.startsWith('audio/') ? Music : f.name.endsWith('.zip') ? Archive : FileText;
const EXPIRY: Record<string, number | null> = { '24h': 24, '7d': 168, '30d': 720, never: null };
const linkExpired = (l: ShareLink) => !!l.expires_at && new Date(l.expires_at).getTime() <= Date.now();
const linkActive = (l: ShareLink) => !linkExpired(l);
const linkStatus = (l: ShareLink) => linkExpired(l) ? 'Expired' : l.expires_at ? `Expires ${new Date(l.expires_at).toLocaleString()}` : 'Never expires';
const linkUrl = (token: string) => `${typeof window === 'undefined' ? '' : window.location.origin}/share/${token}`;
const field = 'h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-white/10 dark:bg-white/5';
const miniSelect = 'h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#151d31]';
const tones = { violet: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300', emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', amber: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' };
function Badge({ tone, children }: { tone: keyof typeof tones; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${tones[tone]}`}>{children}</span>;
}
function check<T>(r: { data: T; error: { message: string } | null }): T { if (r.error) throw new Error(r.error.message); return r.data; }

export default function Workspace({ uid, email }: { uid: string; email: string }) {
  const s = useMemo(() => browser(), []);
  const [files, Fset] = useState<F[]>([]);
  const [folders, Dset] = useState<D[]>([]);
  const [favorites, Favset] = useState<Fav[]>([]);
  const [shares, Shset] = useState<Share[]>([]);
  const [folderShares, FShset] = useState<FolderShare[]>([]);
  const [links, Linkset] = useState<ShareLink[]>([]);
  const [folderLinks, FolderLinkset] = useState<FolderShareLink[]>([]);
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
  const [share, ShareSet] = useState<ShareTarget>(null);
  const [collabs, Collabs] = useState<Collab[]>([]);
  const [linkExpiry, LinkExpiry] = useState('7d');
  const [folderLinkPerm, FolderLinkPerm] = useState('viewer');
  const [linkPass, LinkPass] = useState('');
  const [recipient, Recipient] = useState('');
  const [permission, Permission] = useState('viewer');
  const [move, Move] = useState<F | null>(null);
  const [target, Target] = useState('');
  const [inputDialog, setInputDialog] = useState<InputDialogState>(null);
  const [inputValue, setInputValue] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function refresh() {
    const r = await Promise.all([
      s.from('files').select('*'),
      s.from('folders').select('*'),
      s.from('favorites').select('*'),
      s.from('file_shares').select('*'),
      s.from('folder_shares').select('*'),
      s.from('public_shares').select('id,token,file_id,expires_at,created_at,passcode_hash').order('created_at', { ascending: false }),
      s.from('folder_public_shares').select('id,token,folder_id,expires_at,created_at,passcode_hash,permission').order('created_at', { ascending: false }),
      s.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(12),
    ]);
    Fset(check(r[0]) || []); Dset(check(r[1]) || []); Favset(check(r[2]) || []); Shset(check(r[3]) || []); FShset(check(r[4]) || []); Linkset((check(r[5]) || []).map(({ passcode_hash, ...l }: { passcode_hash: string | null } & Omit<ShareLink, 'has_passcode'>) => ({ ...l, has_passcode: !!passcode_hash }))); FolderLinkset((check(r[6]) || []).map(({ passcode_hash, ...l }: { passcode_hash: string | null } & Omit<FolderShareLink, 'has_passcode'>) => ({ ...l, has_passcode: !!passcode_hash }))); Aset(check(r[7]) || []);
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

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        Preview(null);
        ShareSet(null);
        Move(null);
        setInputDialog(null);
        setConfirmDialog(null);
        MenuSet(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!share) { Collabs([]); return; }
    let dead = false;
    void (async () => {
      try {
        const r = share.kind === 'file'
          ? await s.rpc('get_file_shares_details', { p_file_id: share.file.id })
          : await s.rpc('get_folder_shares_details', { p_folder_id: share.folder.id });
        const data = check(r) as Collab[] | null;
        if (!dead) Collabs(data || []);
      } catch (e) { if (!dead) notify(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { dead = true; };
  }, [s, share, shares, folderShares]);

  const mine = (x: { owner_id: string }) => x.owner_id === uid;
  const own = files.filter(mine);
  const ownFolders = folders.filter(mine);
  const used = own.reduce((a, f) => a + Number(f.size_bytes), 0);
  const favorite = (id: string) => favorites.some((x) => x.file_id === id || x.folder_id === id);
  function folderRole(id: string | null): Role {
    let cur = id; let best: Role = null; const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const d = folders.find((x) => x.id === cur);
      if (!d) break;
      if (d.owner_id === uid) return 'owner';
      const sh = folderShares.find((x) => x.folder_id === cur && x.recipient_id === uid);
      if (sh?.permission === 'editor') return 'editor';
      if (sh) best = 'viewer';
      cur = d.parent_id;
    }
    return best;
  }
  function fileRole(f: F): Role {
    if (f.owner_id === uid) return 'owner';
    const direct = shares.find((x) => x.file_id === f.id && x.recipient_id === uid)?.permission;
    const inherited = folderRole(f.folder_id);
    if (direct === 'editor' || inherited === 'editor' || inherited === 'owner') return 'editor';
    return direct || inherited ? 'viewer' : null;
  }
  const canEdit = (r: Role) => r === 'owner' || r === 'editor';
  const editable = (f: F) => canEdit(fileRole(f));
  const fileIsShared = (f: F) => shares.some((x) => x.file_id === f.id) || links.some((l) => l.file_id === f.id && linkActive(l));
  const folderIsShared = (d: D) => folderShares.some((x) => x.folder_id === d.id);
  const q = search.toLowerCase();
  const sharedRootFile = (f: F) => !f.folder_id || !folders.some((d) => d.id === f.folder_id);
  const sharedRootDir = (d: D) => !d.parent_id || !folders.some((p) => p.id === d.parent_id);

  const visible = files
    .filter((f) => {
      if (section === 'Trash') return mine(f) && (!!f.trashed_at || !f.ready);
      if (!f.ready || f.trashed_at) return false;
      if (section === 'Shared with me') return !mine(f) && (search ? true : folder === null ? sharedRootFile(f) : f.folder_id === folder);
      if (section === 'Shared by me') return mine(f) && fileIsShared(f);
      if (section === 'Favorites') return favorite(f.id);
      if (section === 'Recent') return mine(f);
      return mine(f) && (search ? true : f.folder_id === folder);
    })
    .filter((f) => f.name.toLowerCase().includes(q) && (filter === 'all' || f.mime_type.startsWith(filter) || f.name.toLowerCase().endsWith('.' + filter)))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.size_bytes - a.size_bytes : b.updated_at.localeCompare(a.updated_at));

  const dirs = folders.filter((d) => {
    if (!d.name.toLowerCase().includes(q)) return false;
    if (section === 'My drive') return mine(d) && (search ? true : d.parent_id === folder);
    if (section === 'Shared with me') return !mine(d) && (search ? true : folder === null ? sharedRootDir(d) : d.parent_id === folder);
    if (section === 'Shared by me') return mine(d) && folderIsShared(d);
    if (section === 'Favorites') return favorite(d.id);
    return false;
  });
  const chain: D[] = [];
  let parent = folders.find((d) => d.id === folder);
  while (parent && !chain.some((d) => d.id === parent?.id)) { chain.unshift(parent); parent = folders.find((d) => d.id === parent?.parent_id); }

  const badgeFor = (owned: boolean, shared: boolean, role: Role) =>
    owned ? (shared ? <Badge tone="violet">Shared</Badge> : null)
      : role ? <Badge tone={role === 'editor' ? 'emerald' : 'amber'}>{role === 'editor' ? 'Editor' : 'Viewer'}</Badge> : null;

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
        check(await s.storage.from('vault').remove([f.storage_path]));
      }
      check(await s.rpc('change_file', { p_id: f.id, p_action: action, p_name: n ?? null, p_folder: d ?? null }));
      notify(action === 'delete' ? 'File permanently deleted' : action === 'trash' ? 'Moved to trash' : action === 'restore' ? 'File restored' : 'File updated');
    });
  }

  async function handleInputSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || !inputDialog) return;

    const current = inputDialog;
    setInputDialog(null);

    if (current.kind === 'new-folder') {
      await run(async () => {
        check(await s.from('folders').insert({ name: trimmed, parent_id: folder, owner_id: uid }));
        notify('Folder created');
      });
    } else if (current.kind === 'rename-folder') {
      if (trimmed === current.folder.name) return;
      await run(async () => {
        const rows = check(await s.from('folders').update({ name: trimmed }).eq('id', current.folder.id).select('id'));
        if (!rows?.length) throw new Error('You do not have permission to rename this folder');
        notify('Folder renamed');
      });
    } else if (current.kind === 'rename-file') {
      if (trimmed === current.file.name) return;
      if (current.file.owner_id === uid) await change(current.file, 'rename', trimmed);
      else await run(async () => { check(await s.rpc('rename_shared_file', { p_file_id: current.file.id, p_name: trimmed })); notify('File renamed'); });
    }
  }

  async function handleConfirmAction() {
    if (!confirmDialog) return;
    const current = confirmDialog;
    setConfirmDialog(null);

    if (current.kind === 'trash-file') {
      await change(current.file, 'trash');
    } else if (current.kind === 'delete-file') {
      await change(current.file, 'delete');
    } else if (current.kind === 'delete-folder') {
      await run(async () => {
        check(await s.from('folders').delete().eq('id', current.folder.id));
        notify('Folder deleted');
      });
    } else if (current.kind === 'empty-trash') {
      await run(async () => {
        const paths = current.files.map((f) => f.storage_path).filter(Boolean);
        if (paths.length) {
          check(await s.storage.from('vault').remove(paths));
        }
        for (const f of current.files) {
          check(await s.rpc('change_file', { p_id: f.id, p_action: 'delete', p_name: null, p_folder: null }));
        }
        notify(`Emptied ${current.files.length} item${current.files.length === 1 ? '' : 's'} from trash`);
      });
    }
  }

  async function addCollaborator(e: React.FormEvent) {
    e.preventDefault();
    if (!share) return;
    const cur = share;
    await run(async () => {
      check(await (cur.kind === 'file'
        ? s.rpc('share_file', { p_id: cur.file.id, p_email: recipient.trim(), p_permission: permission })
        : s.rpc('share_folder', { p_folder_id: cur.folder.id, p_email: recipient.trim(), p_permission: permission })));
      Recipient('');
      notify('Sharing permission saved');
    });
  }

  async function changeCollab(c: Collab, perm: string) {
    if (!share || perm === c.permission) return;
    const cur = share;
    await run(async () => {
      check(await (cur.kind === 'file'
        ? s.rpc('update_file_share_permission', { p_file_id: cur.file.id, p_recipient_id: c.recipient_id, p_permission: perm })
        : s.rpc('update_folder_share_permission', { p_folder_id: cur.folder.id, p_recipient_id: c.recipient_id, p_permission: perm })));
      notify(`Changed to ${perm}`);
    });
  }

  async function removeCollab(c: Collab) {
    if (!share) return;
    const cur = share;
    await run(async () => {
      check(cur.kind === 'file'
        ? await s.from('file_shares').delete().eq('file_id', cur.file.id).eq('recipient_id', c.recipient_id)
        : await s.from('folder_shares').delete().eq('folder_id', cur.folder.id).eq('recipient_id', c.recipient_id));
      notify('Access revoked');
    });
  }

  async function copyLink(token: string) {
    try { if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable'); await navigator.clipboard.writeText(linkUrl(token)); notify('Link copied'); }
    catch { notify(`Copy this link: ${linkUrl(token)}`); }
  }

  async function createLink() {
    if (!share || share.kind !== 'file') return;
    const cur = share;
    await run(async () => {
      const sessionResult = await s.auth.getSession();
      const session = sessionResult.data.session;
      if (!session) throw new Error('Sign in again');
      const res = await fetch('/api/public-shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ fileId: cur.file.id, expiresInHours: EXPIRY[linkExpiry], passcode: linkPass.trim() || null }),
      });
      const responseText = await res.text();
      let json: { token?: string; error?: string } = {};
      try { json = responseText ? JSON.parse(responseText) : {}; }
      catch {
        const preview = responseText.replace(/\s+/g, ' ').slice(0, 160);
        throw new Error(`File-sharing API returned a non-JSON response (HTTP ${res.status}). Check app/api/public-shares/route.ts and the Vercel deployment. ${preview}`);
      }
      if (!res.ok || !json.token) throw new Error(json.error || `Could not create link (HTTP ${res.status})`);
      LinkPass('');
      try { if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable'); await navigator.clipboard.writeText(linkUrl(json.token)); notify('Link created and copied'); }
      catch { notify(`Link created: ${linkUrl(json.token)}`); }
    });
  }

  async function createFolderLink() {
    if (!share || share.kind !== 'folder') return;
    const cur = share;
    await run(async () => {
      const session = (await s.auth.getSession()).data.session;
      if (!session) throw new Error('Sign in again');
      const res = await fetch('/api/public-folder-shares', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          folderId: cur.folder.id,
          expiresInHours: EXPIRY[linkExpiry],
          passcode: linkPass.trim() || null,
          permission: folderLinkPerm,
        }),
      });

      // Read as text first: Vercel/Next may return an HTML 404/500 page
      // when the API route is missing or the deployment is outdated.
      const responseText = await res.text();
      let json: { token?: string; error?: string } = {};
      try {
        json = responseText ? JSON.parse(responseText) : {};
      } catch {
        const preview = responseText.replace(/\s+/g, ' ').slice(0, 180);
        throw new Error(
          `Folder-sharing API returned a non-JSON response (HTTP ${res.status}). ` +
          `Check that app/api/public-folder-shares/route.ts is deployed and Vercel Root Directory is CloudVault. ` +
          (preview ? `Server response: ${preview}` : '')
        );
      }
      if (!res.ok || !json.token) {
        throw new Error(json.error || `Could not create folder link (HTTP ${res.status})`);
      }
      LinkPass('');
      const url = `${window.location.origin}/share-folder/${json.token}`;
      try { if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable'); await navigator.clipboard.writeText(url); notify('Folder link created and copied'); } catch { notify(`Folder link created: ${url}`); }
    });
  }

  async function revokeFolderLink(l: FolderShareLink) {
    await run(async () => { const rows = check(await s.from('folder_public_shares').delete().eq('id', l.id).select('id')); if (!rows?.length) throw new Error('Could not revoke folder link'); notify('Folder link revoked'); });
  }

  async function revokeLink(l: ShareLink) {
    await run(async () => {
      const rows = check(await s.from('public_shares').delete().eq('id', l.id).select('id'));
      if (!rows?.length) throw new Error('Could not revoke link');
      notify('Link revoked');
    });
  }

  function openFolder(d: D) { Section(d.owner_id === uid ? 'My drive' : 'Shared with me'); FolderSet(d.id); SearchSet(''); }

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

  function go(v: string) { Section(v); FolderSet(null); SearchSet(''); MenuSet(null); Mobile(false); }

  const isCollapsed = collapsed && !mobile;
  const initial = email[0]?.toUpperCase() || 'U';
  const hasModal = Boolean(preview || share || move || inputDialog || confirmDialog);

  return (
    <div className="tago-app flex h-dvh overflow-hidden bg-[#f5f6fb] text-slate-900 dark:bg-[#0b1020] dark:text-slate-100">
      {mobile && <div className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm md:hidden" onClick={() => Mobile(false)} aria-hidden="true" />}

      {/* Sidebar */}
      <aside className={`fixed md:static inset-y-0 left-0 z-40 flex h-full shrink-0 flex-col overflow-hidden border-r border-slate-200/80 bg-white/95 backdrop-blur-xl transition-all duration-300 dark:border-white/10 dark:bg-[#10172a]/95 ${isCollapsed ? 'md:w-[80px] md:px-3 md:py-5' : 'w-[268px] p-5'} ${mobile ? 'flex w-[min(268px,88vw)] p-4 sm:p-5' : 'hidden md:flex'}`}>
        <div className="shrink-0">
          <div className={`mb-6 flex items-center ${isCollapsed ? 'justify-center' : 'gap-3 px-1'}`}>
            <img src="/tago-logo.png" alt="TAGO logo" className="h-11 w-11 shrink-0 rounded-2xl object-cover shadow-lg shadow-indigo-500/20" />
            {!isCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-[19px] font-extrabold tracking-tight">TAGO</p>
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
              <p className="truncate text-xs font-semibold">{name || 'TAGO user'}</p>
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
        <header className="flex min-h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200/70 bg-white/80 px-3 py-2 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b1020]/80 sm:gap-4 sm:px-4 md:px-8">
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
          <div className="mx-auto w-full max-w-[1480px] p-3 sm:p-4 md:p-8 lg:p-10">
            <input ref={picker} type="file" multiple hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ''; }} />
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4 sm:mb-8 sm:items-end">
              <div>
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.2em] text-violet-600 dark:text-violet-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Your cloud workspace</p>
                <h1 className="break-words text-2xl font-extrabold tracking-tight sm:text-3xl md:text-4xl">{section}<span className="text-violet-500">.</span></h1>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Keep everything you need, right where you need it.</p>
              </div>
              {section === 'My drive' && (
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  <Button
                    variant="outline"
                    disabled={busy}
                    className="h-11 min-w-0 flex-1 rounded-xl border-slate-200 bg-white px-3 dark:border-white/10 dark:bg-white/5 sm:flex-none sm:px-4"
                    onClick={() => { setInputValue(''); setInputDialog({ kind: 'new-folder' }); }}
                  >
                    <span className="flex items-center gap-2"><Folder size={17} /> New folder</span>
                  </Button>
                  <Button disabled={busy} className="h-11 min-w-0 flex-1 rounded-xl bg-violet-600 px-3 text-white hover:bg-violet-700 sm:flex-none sm:px-4" onClick={() => picker.current?.click()}>
                    <span className="flex items-center gap-2"><Upload size={17} /> Upload</span>
                  </Button>
                </div>
              )}
              {section === 'Trash' && visible.length > 0 && (
                <Button
                  variant="outline"
                  disabled={busy}
                  className="h-11 rounded-xl border-rose-200 bg-rose-50 px-4 text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                  onClick={() => setConfirmDialog({ kind: 'empty-trash', files: visible })}
                >
                  <span className="flex items-center gap-2"><Trash2 size={17} /> Empty trash</span>
                </Button>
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
                      ['Folders', ownFolders.length, 'Organized spaces', Folder, 'from-amber-400 to-orange-500'],
                      ['Shared items', new Set([...shares.filter((x) => own.some((f) => f.id === x.file_id)).map((x) => x.file_id), ...folderShares.filter((x) => ownFolders.some((d) => d.id === x.folder_id)).map((x) => x.folder_id)]).size, 'Collaborations', Users, 'from-pink-500 to-rose-500'],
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

                {(section === 'My drive' || section === 'Shared with me') && (
                  <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                    <button className="font-semibold text-violet-600 hover:underline" onClick={() => FolderSet(null)}>{section}</button>
                      {chain.map((d) => <span key={d.id} className="flex items-center gap-2 text-slate-400"><ChevronRight size={14} /><button className="font-medium text-slate-600 hover:text-violet-600 dark:text-slate-300" onClick={() => FolderSet(d.id)}>{d.name}</button></span>)}
                  </div>
                )}

                {section === 'My drive' && (
                  <>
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
                    {dirs.map((d) => {
                      const role = folderRole(d.id);
                      const isOwner = d.owner_id === uid;
                      return (
                        <div key={d.id} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-md dark:border-white/10 dark:bg-white/[.04]">
                          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openFolder(d)}>
                            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-500/10"><Folder size={23} /></div>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold">{d.name}</span>
                              <span className="mt-1 block">{badgeFor(isOwner, folderIsShared(d), role)}</span>
                            </span>
                          </button>
                          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-white/10" title="Favorite" aria-label="Favorite folder" onClick={() => void fav(d.id, true)}><Star size={16} fill={favorite(d.id) ? 'currentColor' : 'none'} /></button>
                          {isOwner && (
                            <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-violet-500 dark:hover:bg-white/10" title="Share folder" aria-label="Share folder" onClick={() => { ShareSet({ kind: 'folder', folder: d }); Recipient(''); }}><Share2 size={15} /></button>
                          )}
                          {canEdit(role) && (
                            <button
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-violet-500 dark:hover:bg-white/10"
                              title="Rename folder"
                              aria-label="Rename folder"
                              onClick={() => { setInputValue(d.name); setInputDialog({ kind: 'rename-folder', folder: d }); }}
                            >
                              <Pencil size={15} />
                            </button>
                          )}
                          {isOwner && (
                            <button
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-white/10"
                              title="Delete empty folder"
                              aria-label="Delete empty folder"
                              onClick={() => setConfirmDialog({ kind: 'delete-folder', folder: d })}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      );
                    })}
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
                                {badgeFor(f.owner_id === uid, fileIsShared(f), fileRole(f)) && <span className="mt-1.5 block">{badgeFor(f.owner_id === uid, fileIsShared(f), fileRole(f))}</span>}
                              </span>
                            </button>
                            <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10" aria-label="File actions" onClick={() => MenuSet(menu === f.id ? null : f.id)}><MoreHorizontal size={19} /></button>
                          </div>
                          {menu === f.id && (
                            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-xs dark:border-white/10">
                              {section === 'Trash' ? (
                                <>
                                  {f.ready && <button className="rounded-lg bg-emerald-50 px-3 py-2 font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" onClick={() => { MenuSet(null); void change(f, 'restore'); }}>Restore</button>}
                                  <button className="rounded-lg bg-rose-50 px-3 py-2 font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" onClick={() => { MenuSet(null); setConfirmDialog({ kind: 'delete-file', file: f }); }}>Delete forever</button>
                                </>
                              ) : (
                                <>
                                  <button className="secondary" onClick={() => { MenuSet(null); void open(f, true); }}>Download</button>
                                  <button className="secondary" onClick={() => { MenuSet(null); void fav(f.id); }}>{favorite(f.id) ? 'Unfavorite' : 'Favorite'}</button>
                                  {editable(f) && (
                                    <button
                                      className="secondary"
                                      onClick={() => { MenuSet(null); setInputValue(f.name); setInputDialog({ kind: 'rename-file', file: f }); }}
                                    >
                                      Rename
                                    </button>
                                  )}
                                  {f.owner_id === uid && (
                                    <>
                                      <button className="secondary" onClick={() => { MenuSet(null); Move(f); Target(f.folder_id || ''); }}>Move</button>
                                      <button className="secondary" onClick={() => { MenuSet(null); ShareSet({ kind: 'file', file: f }); Recipient(''); }}>Share</button>
                                      <button className="secondary text-rose-600 dark:text-rose-400" onClick={() => { MenuSet(null); setConfirmDialog({ kind: 'trash-file', file: f }); }}>Trash</button>
                                    </>
                                  )}
                                </>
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

      {hasModal && (
        <div
          className="fixed inset-0 z-50 grid items-start justify-items-center overflow-y-auto overscroll-contain bg-slate-950/70 px-2 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-[max(.5rem,env(safe-area-inset-top))] backdrop-blur-sm sm:place-items-center sm:p-4 md:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              Preview(null);
              ShareSet(null);
              Move(null);
              setInputDialog(null);
              setConfirmDialog(null);
            }
          }}
        >
          {(preview || share || move) && (
            <section role="dialog" aria-modal="true" className={`box-border max-h-[calc(100dvh-1rem)] max-h-[calc(100svh-1rem)] min-w-0 w-full ${share ? 'max-w-2xl' : 'max-w-4xl'} overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl sm:rounded-3xl border border-white/10 bg-white p-3 shadow-2xl dark:bg-[#111a2e] sm:p-5 md:p-6`}>
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[.2em] text-violet-500">
                    {preview ? 'TAGO preview' : share ? (share.kind === 'file' ? 'Share file' : 'Share folder') : 'Move file'}
                  </p>
                  <h2 className="mt-1 truncate font-bold">{preview?.file.name || (share ? (share.kind === 'file' ? share.file.name : share.folder.name) : '') || move?.name}</h2>
                </div>
                <button className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10" aria-label="Close dialog" onClick={() => { Preview(null); ShareSet(null); Move(null); }}><X /></button>
              </div>
              {preview && (
                <>
                  {preview.file.mime_type.startsWith('image/') ? <img src={preview.url} alt={preview.file.name} className="mx-auto max-h-[65vh] max-w-full rounded-xl object-contain" /> : preview.file.mime_type.startsWith('video/') ? <video controls playsInline src={preview.url} className="max-h-[65vh] w-full rounded-xl bg-black" /> : preview.file.mime_type.startsWith('audio/') ? <audio controls src={preview.url} className="w-full" /> : preview.file.mime_type === 'application/pdf' ? <iframe title={preview.file.name} src={preview.url} className="h-[65vh] w-full rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10" /> : /\.(doc|docx|xls|xlsx|ppt|pptx)$/i.test(preview.file.name) ? <iframe title={`${preview.file.name} online preview`} src={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(preview.url)}`} className="h-[65vh] w-full rounded-xl border border-slate-200 bg-white dark:border-white/10" /> : /\.(txt|md|json|csv|xml|html|css|js|ts|tsx|jsx|yml|yaml|log|ini|sql|py|java|c|cpp|h|sh|php|rs|go|rb)$/i.test(preview.file.name) || preview.file.mime_type.startsWith('text/') || preview.file.mime_type === 'application/json' ? <iframe title={`${preview.file.name} text preview`} src={preview.url} className="h-[65vh] w-full rounded-xl border border-slate-200 bg-white dark:border-white/10" /> : <div className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500 dark:bg-white/5">This file can be stored and downloaded, but its format needs a compatible viewer to preview.</div>}
                  <Button className="mt-4 rounded-xl bg-violet-600 text-white" onClick={() => void open(preview.file, true)}><span className="flex items-center gap-2"><Upload size={16} /> Download file</span></Button>
                </>
              )}
              {share && (
                <div className="grid min-w-0 gap-5 sm:gap-7">
                  <form className="grid min-w-0 gap-3" onSubmit={(e) => void addCollaborator(e)}>
                    <label className="grid min-w-0 gap-2 text-sm font-medium">Registered recipient email<input type="email" required autoComplete="email" placeholder="name@example.com" className={`${field} w-full min-w-0`} value={recipient} onChange={(e) => Recipient(e.target.value)} /></label>
                    <label className="grid min-w-0 gap-2 text-sm font-medium">Permission
                      <select aria-label="Permission" className={`${field} w-full min-w-0`} value={permission} onChange={(e) => Permission(e.target.value)}>
                        <option value="viewer">Viewer — preview and download</option>
                        <option value="editor">{share.kind === 'file' ? 'Editor — also rename' : 'Editor — also rename items inside'}</option>
                      </select>
                    </label>
                    <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl bg-violet-600 text-white">{share.kind === 'file' ? 'Share file' : 'Share folder'}</Button>
                  </form>

                  <section className="min-w-0">
                    <h3 className="mb-2 font-semibold">People with access</h3>
                    {collabs.length ? collabs.map((c) => (
                      <div key={c.recipient_id} className="grid min-w-0 grid-cols-1 gap-2 border-t border-slate-100 py-3 dark:border-white/10 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold">{c.display_name || c.email || 'Unknown user'}</p>
                          {c.display_name && c.email && <p className="break-all text-xs text-slate-400">{c.email}</p>}
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:gap-3">
                          <select aria-label={`Permission for ${c.display_name || c.email || 'user'}`} className={`${miniSelect} w-full min-w-0`} disabled={busy} value={c.permission} onChange={(e) => void changeCollab(c, e.target.value)}>
                            <option value="viewer">Viewer</option>
                            <option value="editor">Editor</option>
                          </select>
                          <button type="button" className="rounded-lg px-2 py-2 text-xs font-semibold text-rose-500 disabled:opacity-50" disabled={busy} onClick={() => void removeCollab(c)}>Remove</button>
                        </div>
                      </div>
                    )) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-400 dark:bg-white/[.03]">Not shared with anyone yet.</p>}
                  </section>

                  {share.kind === 'folder' ? (
                  <section>
                    <h3 className="flex items-center gap-2 font-semibold"><Link2 size={16} /> Public folder link</h3>
                    <p className="mt-1 text-xs text-slate-400">Anyone with this URL can {folderLinkPerm === 'editor' ? 'view, download, upload, rename and delete files' : folderLinkPerm === 'uploader' ? 'view, download and upload files' : 'view and download files'} in this folder{folderLinkPerm === 'viewer' ? ' and its subfolders' : ''}. {folderLinkPerm !== 'viewer' && 'Use a passcode and a short expiry.'}</p>
                    <select aria-label="Folder link permission" className={`${field} mt-3 w-full min-w-0`} value={folderLinkPerm} onChange={e => FolderLinkPerm(e.target.value)}><option value="viewer">Viewer — view and download</option><option value="uploader">Uploader — also upload files</option><option value="editor">Editor — upload, rename, delete</option></select>
                    <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <select aria-label="Folder link expiry" className={`${field} w-full min-w-0`} value={linkExpiry} onChange={e => LinkExpiry(e.target.value)}><option value="24h">Expires in 24 hours</option><option value="7d">Expires in 7 days</option><option value="30d">Expires in 30 days</option><option value="never">Never expires</option></select>
                      <input aria-label="Folder link passcode" type="password" autoComplete="off" placeholder="Passcode (optional)" className={`${field} w-full min-w-0`} value={linkPass} onChange={e => LinkPass(e.target.value)} />
                      <Button disabled={busy} className="h-11 w-full rounded-xl bg-violet-600 text-white sm:w-auto" onClick={() => void createFolderLink()}>Create link</Button>
                    </div>
                    {folderLinks.filter(l => l.folder_id === share.folder.id).map(l => <div key={l.id} className="mt-3 grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-slate-100 p-3 text-xs dark:border-white/10 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"><div className="min-w-0"><p className="break-all font-mono text-[11px]">{`${typeof window === 'undefined' ? '' : window.location.origin}/share-folder/${l.token}`}</p><p className="text-[10px] text-slate-400">{l.expires_at ? `Expires ${new Date(l.expires_at).toLocaleString()}` : 'Never expires'}{l.has_passcode ? ' · Passcode protected' : ''} · {l.permission === 'editor' ? 'Editor' : l.permission === 'uploader' ? 'Uploader' : 'Viewer'}</p></div><button type="button" className="flex min-h-11 w-full items-center justify-center rounded-lg border border-slate-200 px-3 py-2 dark:border-white/10 sm:w-auto" onClick={() => { const u = `${window.location.origin}/share-folder/${l.token}`; void navigator.clipboard.writeText(u).then(() => notify('Link copied')).catch(() => notify(u)); }}> <span className="flex items-center gap-1"><Copy size={12}/> Copy</span></button><button type="button" className="min-h-11 w-full rounded-lg px-2 py-2 text-center font-semibold text-rose-500 sm:w-auto" onClick={() => void revokeFolderLink(l)}>Revoke</button></div>)}
                  </section>
                  ) : (
                  <section>
                    <h3 className="flex items-center gap-2 font-semibold"><Link2 size={16} /> Public link</h3>
                    <p className="mt-1 text-xs text-slate-400">Anyone with the link can view and download. Links are read-only.</p>
                    <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <select aria-label="Link expiry" className={`${field} w-full min-w-0`} value={linkExpiry} onChange={(e) => LinkExpiry(e.target.value)}>
                        <option value="24h">Expires in 24 hours</option><option value="7d">Expires in 7 days</option><option value="30d">Expires in 30 days</option><option value="never">Never expires</option>
                      </select>
                      <input aria-label="Optional passcode" type="text" autoComplete="off" placeholder="Passcode (optional)" className={`${field} w-full min-w-0`} value={linkPass} onChange={(e) => LinkPass(e.target.value)} />
                      <Button type="button" disabled={busy} className="h-11 w-full rounded-xl bg-violet-600 px-3 text-sm text-white sm:w-auto" onClick={() => void createLink()}>Create link</Button>
                    </div>
                    {links.filter((l) => l.file_id === share.file.id).map((l) => (
                      <div key={l.id} className="mt-3 grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-slate-100 p-3 text-xs dark:border-white/10 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[11px] text-slate-500">{linkUrl(l.token)}</p>
                          <p className="mt-1 text-slate-400">{linkStatus(l)}{l.has_passcode ? ' · Passcode protected' : ''}</p>
                        </div>
                        <div className="flex items-center justify-end gap-4">
                          {linkActive(l) && <button type="button" className="flex min-h-10 items-center gap-1 font-semibold text-violet-600" onClick={() => void copyLink(l.token)}><Copy size={13} /> Copy</button>}
                          <button type="button" className="min-h-10 font-semibold text-rose-500 disabled:opacity-50" disabled={busy} onClick={() => void revokeLink(l)}>Revoke</button>
                        </div>
                      </div>
                    ))}
                  </section>
                  )}
                </div>
              )}
              {move && (
                <div className="grid gap-4">
                  <label className="grid gap-2 text-sm font-medium">Destination folder<select className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5" value={target} onChange={(e) => Target(e.target.value)}><option value="">My drive (root)</option>{ownFolders.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
                  <Button className="rounded-xl bg-violet-600 text-white" onClick={() => { void change(move, 'move', undefined, target || null); Move(null); }}>Move here</Button>
                </div>
              )}
            </section>
          )}

          {inputDialog && (
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="input-dialog-title"
              className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#111a2e]"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.2em] text-violet-500">
                    {inputDialog.kind === 'new-folder' ? 'Create space' : 'Rename item'}
                  </p>
                  <h2 id="input-dialog-title" className="mt-1 text-lg font-bold">
                    {inputDialog.kind === 'new-folder'
                      ? 'New folder'
                      : inputDialog.kind === 'rename-folder'
                        ? 'Rename folder'
                        : 'Rename file'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                  aria-label="Close dialog"
                  onClick={() => setInputDialog(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={(e) => void handleInputSubmit(e)} className="grid gap-4">
                <label className="grid gap-2 text-sm font-medium">
                  {inputDialog.kind === 'new-folder' ? 'Folder name' : 'New name'}
                  <input
                    autoFocus
                    type="text"
                    required
                    placeholder={inputDialog.kind === 'new-folder' ? 'e.g. Project assets' : 'Enter name'}
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none transition focus:border-violet-500 focus:bg-white focus:ring-4 focus:ring-violet-500/10 dark:border-white/10 dark:bg-white/5 dark:focus:bg-white/10"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="outline" className="rounded-xl" onClick={() => setInputDialog(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={busy || !inputValue.trim()} className="rounded-xl bg-violet-600 text-white hover:bg-violet-700">
                    {inputDialog.kind === 'new-folder' ? 'Create folder' : 'Save name'}
                  </Button>
                </div>
              </form>
            </section>
          )}

          {confirmDialog && (
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-dialog-title"
              className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#111a2e]"
            >
              <div className="flex items-start gap-3.5">
                <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${confirmDialog.kind === 'trash-file' ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'}`}>
                  <AlertTriangle size={21} />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 id="confirm-dialog-title" className="text-lg font-bold">
                    {confirmDialog.kind === 'trash-file'
                      ? 'Move to trash?'
                      : confirmDialog.kind === 'delete-file'
                        ? 'Delete permanently?'
                        : confirmDialog.kind === 'delete-folder'
                          ? 'Delete empty folder?'
                          : 'Empty trash?'}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                    {confirmDialog.kind === 'trash-file'
                      ? `“${confirmDialog.file.name}” will be moved to Trash. You can restore it anytime before permanent deletion.`
                      : confirmDialog.kind === 'delete-file'
                        ? `“${confirmDialog.file.name}” will be permanently removed from your storage and cannot be recovered.`
                        : confirmDialog.kind === 'delete-folder'
                          ? `Folder “${confirmDialog.folder.name}” will be deleted. Folders must be empty before deleting.`
                          : `All ${confirmDialog.files.length} item${confirmDialog.files.length === 1 ? '' : 's'} in Trash will be permanently deleted and cannot be recovered.`}
                  </p>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <Button type="button" variant="outline" className="rounded-xl" onClick={() => setConfirmDialog(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmAction()}
                  className={`rounded-xl text-white ${confirmDialog.kind === 'trash-file' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-rose-600 hover:bg-rose-700'}`}
                >
                  {confirmDialog.kind === 'trash-file'
                    ? 'Move to trash'
                    : confirmDialog.kind === 'empty-trash'
                      ? 'Empty trash'
                      : 'Delete forever'}
                </Button>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
