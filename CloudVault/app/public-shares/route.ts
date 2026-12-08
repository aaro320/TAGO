import { randomBytes, scryptSync } from 'crypto';
import { NextResponse } from 'next/server';
import { server } from '@/lib/server';

function hashPasscode(passcode: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(passcode, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export async function POST(req: Request) {
  try {
    const supabase = await server();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json()) as {
      fileId?: string;
      expiresInHours?: number | null;
      passcode?: string;
    };

    if (!body.fileId) {
      return NextResponse.json({ error: 'fileId is required' }, { status: 400 });
    }

    const token = randomBytes(24).toString('base64url');
    const cleanPasscode = body.passcode?.trim() || '';
    const passcodeHash = cleanPasscode ? hashPasscode(cleanPasscode) : null;

    let expiresAt: string | null = null;
    if (body.expiresInHours && body.expiresInHours > 0) {
      expiresAt = new Date(
        Date.now() + body.expiresInHours * 60 * 60 * 1000
      ).toISOString();
    }

    const { data, error } = await supabase
      .from('public_shares')
      .insert({
        file_id: body.fileId,
        owner_id: user.id,
        token,
        passcode_hash: passcodeHash,
        expires_at: expiresAt,
      })
      .select('id, file_id, token, expires_at, created_at, passcode_hash')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({
      share: {
        id: data.id,
        file_id: data.file_id,
        token: data.token,
        expires_at: data.expires_at,
        created_at: data.created_at,
        has_passcode: Boolean(data.passcode_hash),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to create link' },
      { status: 500 }
    );
  }
}
