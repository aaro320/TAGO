import { createClient } from '@supabase/supabase-js';

// SERVER ONLY. Uses the service role key, which bypasses RLS.
// Never import this file from a 'use client' component.
export const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
