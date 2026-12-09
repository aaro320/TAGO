import { randomUUID, scryptSync, timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

const MAX_BYTES = 52428800, QUOTA = 1073741824;
const EXT = /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|webp|avif|mp4|webm|mov|mp3|wav|ogg|m4a|zip|txt|csv)$/i;
const admin = () => { const u = process.env.NEXT_PUBLIC_SUPABASE_URL, k = process.env.SUPABASE_SERVICE_ROLE_KEY; return u && k ? createClient(u, k, { auth: { persistSession: false, autoRefreshToken: false } }) : null; };
const msg = (e: unknown, f: string) => e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : f;
const err = (error: string, status: number, extra: object = {}) => NextResponse.json({ error, ...extra }, { status });
function verify(pass: string, hash: string) { const [salt, hex] = hash.split(':'); if (!salt || !hex) return false; const a = scryptSync(pass, salt, 32), b = Buffer.from(hex, 'hex'); return a.length === b.length && timingSafeEqual(a, b); }
type Ctx = { params: Promise<{ token: string }> };

export async function GET(_r: Request, c: Ctx) { return handle(null, {}, (await c.params).token); }
export async function POST(req: Request, c: Ctx) {
  const b = await req.json().catch(() => ({}));
  return handle(typeof b.passcode === 'string' ? b.passcode.trim() : '', b, (await c.params).token);
}

async function handle(pass: string | null, body: Record<string, unknown>, token: string) {
  try {
    const db = admin(); if (!db) return err('Server storage configuration is missing.', 503);
    const { data: share, error } = await db.from('folder_public_shares').select('id,folder_id,passcode_hash,expires_at,permission,folders(name,owner_id)').eq('token', token).maybeSingle();
    if (error) throw error;
    if (!share) return err('This folder link is unavailable.', 404);
    if (share.expires_at && new Date(share.expires_at).getTime() <= Date.now()) return err('This folder link has expired.', 410);
    const folder = share.folders as unknown as { name: string; owner_id: string };
    const perm: string = share.permission || 'viewer';
    if (share.passcode_hash && (!pass || !verify(pass, share.passcode_hash)))
      return NextResponse.json({ protected: true, folderName: folder?.name, ...(pass === null ? {} : { error: 'Incorrect passcode.' }) }, { status: pass === null ? 200 : 403 });
    const owner = folder.owner_id;
    const action = typeof body.action === 'string' ? body.action : '';

    // Folder ids included in this share (root + subfolders)
    const { data: dirs, error: dirError } = await db.from('folders').select('id,parent_id').eq('owner_id', owner); if (dirError) throw dirError;
    const included = new Set<string>([share.folder_id]); let changed = true;
    while (changed) { changed = false; for (const d of dirs || []) if (d.parent_id && included.has(d.parent_id) && !included.has(d.id)) { included.add(d.id); changed = true; } }

    // ---- write actions ----
    if (action) {
      const canUpload = perm === 'uploader' || perm === 'editor', canEdit = perm === 'editor';
      if (action === 'upload-init') {
        if (!canUpload) return err('This link does not allow uploads.', 403);
        const name = typeof body.name === 'string' ? body.name.trim() : ''; const size = Number(body.size); const mime = typeof body.mimeType === 'string' && body.mimeType ? body.mimeType : 'application/octet-stream';
        if (!name || name.length > 255 || /[\\/]/.test(name)) return err('Invalid file name.', 400);
        if (!EXT.test(name)) return err('Unsupported file extension.', 400);
        if (!Number.isFinite(size) || size < 0 || size > MAX_BYTES) return err('Maximum file size is 50 MiB.', 400);
        const { data: used } = await db.from('files').select('size_bytes').eq('owner_id', owner);
        if ((used || []).reduce((a, f) => a + Number(f.size_bytes), 0) + size > QUOTA) return err('The owner’s storage is full.', 413);
        const id = randomUUID(), path = `${owner}/${id}`;
        const { error: ie } = await db.from('files').insert({ id, owner_id: owner, folder_id: share.folder_id, name, storage_path: path, size_bytes: size, mime_type: mime });
        if (ie) throw ie;
        const { data: up, error: ue } = await db.storage.from('vault').createSignedUploadUrl(path);
        if (ue) { await db.from('files').delete().eq('id', id); throw ue; }
        return NextResponse.json({ id, path, token: up.token });
      }
      if (action === 'upload-finish') {
        if (!canUpload) return err('This link does not allow uploads.', 403);
        const id = typeof body.id === 'string' ? body.id : '';
        const { data: f } = await db.from('files').select('id,name,size_bytes,storage_path,folder_id,ready').eq('id', id).eq('owner_id', owner).eq('folder_id', share.folder_id).maybeSingle();
        if (!f) return err('Upload not found.', 404);
        const { data: obj } = await db.schema('storage').from('objects').select('metadata').eq('bucket_id', 'vault').eq('name', f.storage_path).maybeSingle();
        const actual = Number((obj?.metadata as { size?: number } | null)?.size);
        if (!obj || actual !== Number(f.size_bytes)) { await db.storage.from('vault').remove([f.storage_path]); await db.from('files').delete().eq('id', id); return err('Upload failed. Please try again.', 400); }
        await db.from('files').update({ ready: true }).eq('id', id);
        await db.from('activity_logs').insert({ user_id: owner, action: 'Uploaded via public link', item_name: f.name });
        return NextResponse.json({ ok: true });
      }
      if (action === 'rename' || action === 'delete') {
        if (!canEdit) return err('This link does not allow editing.', 403);
        const id = typeof body.id === 'string' ? body.id : '';
        const { data: f } = await db.from('files').select('id,name,folder_id').eq('id', id).eq('owner_id', owner).eq('ready', true).is('trashed_at', null).maybeSingle();
        if (!f || !f.folder_id || !included.has(f.folder_id)) return err('File not found.', 404);
        if (action === 'rename') {
          const name = typeof body.name === 'string' ? body.name.trim() : '';
          if (!name || name.length > 255 || /[\\/]/.test(name)) return err('Invalid file name.', 400);
          const { error: re } = await db.from('files').update({ name, updated_at: new Date().toISOString() }).eq('id', id); if (re) throw re;
          await db.from('activity_logs').insert({ user_id: owner, action: 'Renamed via public link', item_name: name });
        } else {
          // Moves to the owner's Trash (restorable) instead of deleting permanently.
          const { error: de } = await db.from('files').update({ trashed_at: new Date().toISOString() }).eq('id', id); if (de) throw de;
          await db.from('activity_logs').insert({ user_id: owner, action: 'Trashed via public link', item_name: f.name });
        }
        return NextResponse.json({ ok: true });
      }
      if (action !== 'unlock') return err('Unknown action.', 400);
    }

    // ---- listing ----
    const { data: files, error: fe } = await db.from('files').select('id,name,storage_path,size_bytes,mime_type,folder_id').eq('owner_id', owner).eq('ready', true).is('trashed_at', null);
    if (fe) throw fe;
    const items = await Promise.all((files || []).filter(f => f.folder_id && included.has(f.folder_id)).map(async f => {
      const { data, error: se } = await db.storage.from('vault').createSignedUrl(f.storage_path, 180); if (se) throw se;
      return { id: f.id, name: f.name, sizeBytes: f.size_bytes, mimeType: f.mime_type, url: data.signedUrl };
    }));
    return NextResponse.json({ protected: false, folderName: folder?.name, expiresAt: share.expires_at, permission: perm, items });
  } catch (e) { return err(msg(e, 'Unable to load folder'), 500); }
}
