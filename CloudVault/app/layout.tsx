import './globals.css';
import type {Metadata} from 'next';
export const metadata:Metadata={title:'TAGO',description:'Your private cloud workspace',icons:{icon:'/tago-logo.png',apple:'/tago-logo.png'}};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
