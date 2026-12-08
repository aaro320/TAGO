import { scryptSync, timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function verifyPasscode(passcode: string, stored: string) {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actual = scryptSync(passcode, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

type ShareRow = {
  id: string;
  token: string;
  passcode_hash: string | null;
  expires_at: string | null;
  files: {
    id: string;
    name: string;
    storage_path: string;
    size_bytes: number;
    mime_type: string;
    ready: boolean;
    trashed_at: string | null;
  } | null;
};

async function loadShare(token: string) {
  const admin = getAdminClient();
  if (!admin) {
    return {
      error: NextResponse.json(
        {
          error:
            'Public share links require SUPABASE_SERVICE_ROLE_KEY in server environment variables.',
        },
        { status: 503 }
      ),
    };
  }

  const { data, error } = await admin
    .from('public_shares')
    .select(
      'id, token, passcode_hash, expires_at, files(id, name, storage_path, size_bytes, mime_type, ready, trashed_at)'
    )
    .eq('token', token)
    .maybeSingle();

  if (error) {
    return { error: NextResponse.json({ error: error.message }, { status: 500 }) };
  }

  const row = data as unknown as ShareRow | null;
  if (!row || !row.files || !row.files.ready || row.files.trashed_at) {
    return {
      error: NextResponse.json(
        { error: 'This share link is invalid or no longer available.' },
        { status: 404 }
      ),
    };
  }

  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return {
      error: NextResponse.json(
        { error: 'This share link has expired.' },
        { status: 410 }
      ),
    };
  }

  return { admin, row, file: row.files };
}

async function mintUrls(
  admin: NonNullable<ReturnType<typeof getAdminClient>>,
  storagePath: string,
  fileName: string
) {
  const [previewRes, downloadRes] = await Promise.all([
    admin.storage.from('vault').createSignedUrl(storagePath, 120),
    admin.storage
      .from('vault')
      .createSignedUrl(storagePath, 120, { download: fileName }),
  ]);

  if (previewRes.error || downloadRes.error) {
    throw new Error(
      previewRes.error?.message || downloadRes.error?.message || 'Failed to sign URL'
    );
  }

  return {
    previewUrl: previewRes.data.signedUrl,
    downloadUrl: downloadRes.data.signedUrl,
  };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const loaded = await loadShare(token);
    if ('error' in loaded) return loaded.error;

    const { admin, row, file } = loaded;

    if (row.passcode_hash) {
      return NextResponse.json({
        protected: true,
        fileName: file.name,
        sizeBytes: file.size_bytes,
        mimeType: file.mime_type,
        expiresAt: row.expires_at,
      });
    }

    const urls = await mintUrls(admin, file.storage_path, file.name);
    return NextResponse.json({
      protected: false,
      fileName: file.name,
      sizeBytes: file.size_bytes,
      mimeType: file.mime_type,
      expiresAt: row.expires_at,
      ...urls,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to load shared file' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const loaded = await loadShare(token);
    if ('error' in loaded) return loaded.error;

    const { admin, row, file } = loaded;
    const body = (await req.json()) as { passcode?: string };

    if (row.passcode_hash) {
      const provided = body.passcode?.trim() || '';
      if (!provided || !verifyPasscode(provided, row.passcode_hash)) {
        return NextResponse.json(
          { error: 'Incorrect passcode.' },
          { status: 403 }
        );
      }
    }

    const urls = await mintUrls(admin, file.storage_path, file.name);
    return NextResponse.json({
      protected: false,
      fileName: file.name,
      sizeBytes: file.size_bytes,
      mimeType: file.mime_type,
      expiresAt: row.expires_at,
      ...urls,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to unlock file' },
      { status: 500 }
    );
  }
}
