import { randomBytes, scryptSync } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Creates a public share link. The passcode is hashed here as `salt:scryptHex`,
// which is the format app/api/public-shares/[token]/route.ts verifies.
export async function POST(req: Request) {
  try {
    return await create(req);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unable to create link' }, { status: 500 });
  }
}

async function create(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is missing on the server.' }, { status: 503 });
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const header = req.headers.get('authorization') ?? '';
  const jwt = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!jwt) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  const { data: auth, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !auth.user) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });

  let body: { fileId?: unknown; expiresInHours?: unknown; passcode?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }

  const fileId = typeof body.fileId === 'string' ? body.fileId : '';
  const hours = body.expiresInHours;
  const pass = typeof body.passcode === 'string' ? body.passcode.trim() : '';
  if (!fileId) return NextResponse.json({ error: 'Missing file.' }, { status: 400 });
  if (hours !== null && (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > 8760)) {
    return NextResponse.json({ error: 'Invalid expiry.' }, { status: 400 });
  }
  if (pass.length > 200) return NextResponse.json({ error: 'Passcode is too long.' }, { status: 400 });

  const { data: file, error: fileError } = await admin
    .from('files').select('id')
    .eq('id', fileId).eq('owner_id', auth.user.id).eq('ready', true).is('trashed_at', null)
    .maybeSingle();
  if (fileError) return NextResponse.json({ error: fileError.message }, { status: 500 });
  if (!file) return NextResponse.json({ error: 'File not found.' }, { status: 404 });

  const token = randomBytes(24).toString('hex');
  const salt = randomBytes(16).toString('hex');
  const { error: insertError } = await admin.from('public_shares').insert({
    file_id: fileId,
    owner_id: auth.user.id,
    token,
    passcode_hash: pass ? `${salt}:${scryptSync(pass, salt, 32).toString('hex')}` : null,
    expires_at: hours === null ? null : new Date(Date.now() + (hours as number) * 3600000).toISOString(),
  });
  if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });

  return NextResponse.json({ token });
}
