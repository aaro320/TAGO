import { scryptSync,timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
const admin=()=>{const u=process.env.NEXT_PUBLIC_SUPABASE_URL,k=process.env.SUPABASE_SERVICE_ROLE_KEY;return u&&k?createClient(u,k,{auth:{persistSession:false,autoRefreshToken:false}}):null};
function verify(pass:string,hash:string){const [salt,hex]=hash.split(':');if(!salt||!hex)return false;const a=scryptSync(pass,salt,32),b=Buffer.from(hex,'hex');return a.length===b.length&&timingSafeEqual(a,b);}
export async function GET(_req:Request,{params}:{params:Promise<{token:string}>}){return handle(null,await params);}
export async function POST(req:Request,{params}:{params:Promise<{token:string}>}){const b=await req.json().catch(()=>({}));return handle(typeof b.passcode==='string'?b.passcode.trim():'',await params);}
async function handle(pass:string|null,{token}:{token:string}){
 try{
  const db=admin();if(!db)return NextResponse.json({error:'Server storage configuration is missing.'},{status:503});
  const {data:share,error}=await db.from('folder_public_shares').select('id,folder_id,passcode_hash,expires_at,folders(name,owner_id)').eq('token',token).maybeSingle();
  if(error)throw error;if(!share)return NextResponse.json({error:'This folder link is unavailable.'},{status:404});
  if(share.expires_at&&new Date(share.expires_at).getTime()<=Date.now())return NextResponse.json({error:'This folder link has expired.'},{status:410});
  if(share.passcode_hash&&(!pass||!verify(pass,share.passcode_hash)))return NextResponse.json({protected:true,folderName:(share.folders as any)?.name,...(pass===null?{}:{error:'Incorrect passcode.'})},{status:pass===null?200:403});
  const {data:files,error:fileError}=await db.from('files').select('id,name,storage_path,size_bytes,mime_type,folder_id,ready,trashed_at').eq('owner_id',(share.folders as any).owner_id).eq('ready',true).is('trashed_at',null);
  if(fileError)throw fileError;
  const {data:dirs,error:dirError}=await db.from('folders').select('id,parent_id').eq('owner_id',(share.folders as any).owner_id);if(dirError)throw dirError;
  const included=new Set<string>([share.folder_id]);let changed=true;while(changed){changed=false;for(const d of dirs||[])if(d.parent_id&&included.has(d.parent_id)&&!included.has(d.id)){included.add(d.id);changed=true;}}
  const items=await Promise.all((files||[]).filter(f=>f.folder_id&&included.has(f.folder_id)).map(async f=>{const {data,error}=await db.storage.from('vault').createSignedUrl(f.storage_path,180);if(error)throw error;return {id:f.id,name:f.name,sizeBytes:f.size_bytes,mimeType:f.mime_type,url:data.signedUrl};}));
  return NextResponse.json({protected:false,folderName:(share.folders as any)?.name,expiresAt:share.expires_at,items});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Unable to load folder'},{status:500});}
}
