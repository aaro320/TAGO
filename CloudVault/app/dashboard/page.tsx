import {server} from '@/lib/server';import {redirect} from 'next/navigation';import Workspace from '@/components/workspace';
export default async function Dashboard(){const s=await server();const {data:{user}}=await s.auth.getUser();if(!user)redirect('/');return <Workspace uid={user.id} email={user.email||''}/>}
