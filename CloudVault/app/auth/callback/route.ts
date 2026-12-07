import { server } from '@/lib/server';
import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const u = new URL(req.url);
  const code = u.searchParams.get('code');
  const oauthError = u.searchParams.get('error_description') || u.searchParams.get('error');

  if (oauthError) {
    return NextResponse.redirect(
      new URL(`/?error=${encodeURIComponent(oauthError)}`, u.origin)
    );
  }

  if (!code) {
    return NextResponse.redirect(new URL('/?error=missing_code', u.origin));
  }

  const s = await server();
  const { error } = await s.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(
      new URL(`/?error=${encodeURIComponent(error.message)}`, u.origin)
    );
  }

  const next = u.searchParams.get('next') === '/reset' ? '/reset' : '/dashboard';
  return NextResponse.redirect(new URL(next, u.origin));
}
