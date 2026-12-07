import {createBrowserClient} from '@supabase/ssr';
export const browser = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
