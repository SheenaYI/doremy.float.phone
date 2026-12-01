'use client';
import dynamic from 'next/dynamic';
const WorldApp=dynamic(()=>import('../world/world-app'),{loading:()=> <div style={{position:'absolute',inset:0,display:'grid',placeItems:'center',background:'#fafaf8',color:'#51685b',fontSize:14}}>正在打开世界…</div>});
/** Keep the original vn entry and bindings for existing installations/backups. */
export function VnApp({onClose}:{onClose:()=>void}) {return <WorldApp onClose={onClose}/>;}
