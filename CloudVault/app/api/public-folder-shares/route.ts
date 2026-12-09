import { randomBytes, scryptSync } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
export async function POST(req: Request) {
  try {
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key) return NextResponse.json({error:'Server storage configuration is missing.'},{status:503});
    const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const auth=req.headers.get('authorization')||''; const jwt=auth.startsWith('Bearer ')?auth.slice(7):'';
    if(!jwt) return NextResponse.json({error:'Sign in again.'},{status:401});
    const {data:user,error:userError}=await admin.auth.getUser(jwt); if(userError||!user.user) return NextResponse.json({error:'Sign in again.'},{status:401});
    const body=await req.json().catch(()=>({})); const folderId=typeof body.folderId==='string'?body.folderId:'';
    const hours=body.expiresInHours; const perm=['viewer','uploader','editor'].includes(body.permission)?body.permission:'viewer'; const pass=typeof body.passcode==='string'?body.passcode.trim():'';
    if(!folderId) return NextResponse.json({error:'Missing folder.'},{status:400});
    if(pass.length>200) return NextResponse.json({error:'Passcode is too long.'},{status:400});
    if(hours!==null&&(!Number.isInteger(hours)||hours<1||hours>8760)) return NextResponse.json({error:'Invalid expiry.'},{status:400});
    const {data:folder,error:folderError}=await admin.from('folders').select('id').eq('id',folderId).eq('owner_id',user.user.id).maybeSingle();
    if(folderError) return NextResponse.json({error:folderError.message},{status:500});
    if(!folder) return NextResponse.json({error:'Folder not found.'},{status:404});
    const token=randomBytes(24).toString('hex'); const salt=randomBytes(16).toString('hex');
    const {error}=await admin.from('folder_public_shares').insert({permission:perm,folder_id:folderId,owner_id:user.user.id,token,passcode_hash:pass?`${salt}:${scryptSync(pass,salt,32).toString('hex')}`:null,expires_at:hours===null?null:new Date(Date.now()+hours*3600000).toISOString()});
    if(error) {
      const missing = error.code==='42P01' || error.code==='PGRST205' || /schema cache|does not exist/i.test(error.message);
      return NextResponse.json({error: missing ? 'Folder sharing is not set up in the database yet. Run supabase/migrations/003_sharing.sql in the Supabase SQL Editor.' : error.message},{status:500});
    }
    return NextResponse.json({token});
  } catch(e) { return NextResponse.json({error:e instanceof Error?e.message:'Unable to create folder link'},{status:500}); }
}
