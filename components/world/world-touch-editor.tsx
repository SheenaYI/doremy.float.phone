'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Eraser, Hand, Plus, Trash2 } from 'lucide-react';
import { getThemeAssetDataUrl } from '@/lib/theme-storage';
import { loadWorldTouchMask, saveWorldTouchMask, encodeTouchCells, decodeTouchCells, touchViewRect, touchViewPoint, deriveTouchMask, paintTouchCells, type TouchView } from '@/lib/world-touch';
import { worldId } from '@/lib/world-storage';
import { WorldHeader, WorldNotice } from './world-ui';
import styles from './world.module.css';
type Point = {x:number;y:number};
export default function WorldTouchEditor({ characterId, spriteId, assetId, onClose }: {characterId:string;spriteId:string;assetId:string;onClose:()=>void}) {
    const original=useRef(loadWorldTouchMask(characterId,spriteId));
    const [parts,setParts]=useState(original.current?.parts || [{id:worldId(),name:'头发'},{id:worldId(),name:'脸颊'},{id:worldId(),name:'手'}]);
    const [active,setActive]=useState(0),[radius,setRadius]=useState(.035),[erase,setErase]=useState(false),[dirty,setDirty]=useState(false),[notice,setNotice]=useState(''),[discard,setDiscard]=useState(false),[panMode,setPanMode]=useState(false),[zoom,setZoom]=useState(1),[anchor,setAnchor]=useState<'eye'|'mouth'|null>(null),[replace,setReplace]=useState(false),[loaded,setLoaded]=useState(false);
    const stage=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),image=useRef<HTMLImageElement|null>(null),overlay=useRef<HTMLCanvasElement|null>(null),frame=useRef<number|null>(null);
    const grid=useRef({cols:original.current?.cols||96,rows:original.current?.rows||192}),cells=useRef(decodeTouchCells(original.current?.rle||'',grid.current.cols*grid.current.rows));
    const view=useRef<TouchView>({zoom:1,x:0,y:0}),eye=useRef<Point|null>(null),last=useRef<Point|null>(null),drag=useRef<{id:number;x:number;y:number}|null>(null);
    const draw=()=>{
        const el=canvas.current,img=image.current,box=stage.current;if(!el||!img||!box)return;
        const rect=box.getBoundingClientRect(),ratio=Math.min(2,devicePixelRatio||1);el.width=Math.round(rect.width*ratio);el.height=Math.round(rect.height*ratio);
        const ctx=el.getContext('2d');if(!ctx)return;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,rect.width,rect.height);
        const fit=touchViewRect(rect.width,rect.height,img.naturalWidth,img.naturalHeight,view.current);ctx.drawImage(img,fit.x,fit.y,fit.w,fit.h);
        const {cols,rows}=grid.current,layer=overlay.current||(overlay.current=document.createElement('canvas'));layer.width=cols;layer.height=rows;const lc=layer.getContext('2d');if(!lc)return;
        const pixels=lc.createImageData(cols,rows),palette=[[116,151,133],[174,133,132],[133,146,181],[177,163,112],[149,127,168]];
        for(let i=0;i<cells.current.length;i++){const v=cells.current[i];if(!v)continue;const c=palette[(v-1)%palette.length],at=i*4;pixels.data[at]=c[0];pixels.data[at+1]=c[1];pixels.data[at+2]=c[2];pixels.data[at+3]=v===active+1?155:80;}
        lc.putImageData(pixels,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(layer,fit.x,fit.y,fit.w,fit.h);
        if(eye.current){ctx.fillStyle='#fff';ctx.strokeStyle='#182c21';ctx.lineWidth=2;ctx.beginPath();ctx.arc(fit.x+eye.current.x*fit.w,fit.y+eye.current.y*fit.h,5,0,Math.PI*2);ctx.fill();ctx.stroke();}
    };
    const drawRef=useRef(draw);drawRef.current=draw;
    const schedule=()=>{if(frame.current===null)frame.current=requestAnimationFrame(()=>{frame.current=null;drawRef.current();});};
    useEffect(()=>{let alive=true;void getThemeAssetDataUrl(assetId).then(url=>{if(!url)throw new Error('立绘图片已失效');const img=new Image();img.onload=()=>{if(!alive)return;image.current=img;if(!original.current){grid.current={cols:96,rows:Math.max(24,Math.min(384,Math.round(96*img.naturalHeight/img.naturalWidth)))};cells.current=new Uint8Array(grid.current.cols*grid.current.rows);}setLoaded(true);drawRef.current();};img.onerror=()=>{if(alive)setNotice('图片无法读取');};img.src=url;}).catch(e=>{if(alive)setNotice(e.message);});const observer=new ResizeObserver(()=>drawRef.current());if(stage.current)observer.observe(stage.current);return()=>{alive=false;observer.disconnect();if(frame.current!==null)cancelAnimationFrame(frame.current);};},[assetId]);
    useEffect(()=>{drawRef.current();},[active]);
    const point=(e:React.PointerEvent)=>{const img=image.current,el=stage.current;return img&&el?touchViewPoint(e.clientX,e.clientY,el.getBoundingClientRect(),img.naturalWidth,img.naturalHeight,view.current):null;};
    const paint=(e:React.PointerEvent)=>{if(!parts[active])return;const p=point(e);if(!p){last.current=null;return;}const from=last.current||p,steps=Math.min(200,Math.ceil(Math.hypot(p.x-from.x,p.y-from.y)/.004));for(let i=0;i<=steps;i++){const t=steps?i/steps:1;paintTouchCells(cells.current,grid.current.cols,grid.current.rows,from.x+(p.x-from.x)*t,from.y+(p.y-from.y)*t,radius,erase?0:active+1);}last.current=p;setDirty(true);schedule();};
    const calibrate=(e:React.PointerEvent)=>{const p=point(e);if(!p)return;if(anchor==='eye'){eye.current=p;setAnchor('mouth');setNotice('再点击嘴巴中心。');schedule();return;}const img=image.current;if(!eye.current||!img)return;try{const {cols,rows}=grid.current,layer=document.createElement('canvas');layer.width=cols;layer.height=rows;const ctx=layer.getContext('2d');if(!ctx)throw new Error('无法读取图片');ctx.drawImage(img,0,0,cols,rows);const rgba=ctx.getImageData(0,0,cols,rows).data,alpha=new Uint8Array(cols*rows);for(let i=0;i<alpha.length;i++)alpha[i]=rgba[i*4+3];const mask=deriveTouchMask(cols,rows,alpha,eye.current,p);cells.current=decodeTouchCells(mask.rle,cols*rows);setParts(mask.parts);setActive(0);setDirty(true);setAnchor(null);eye.current=null;setNotice('已推算部位。可选择各部位继续涂抹、擦除或改名；保存后才会生效。');schedule();}catch(err){setNotice(err instanceof Error?err.message:'自动定位失败');}};
    const begin=()=>{setReplace(false);setAnchor('eye');eye.current=null;setPanMode(false);setNotice('点击两眼之间的中心位置，再点击嘴巴中心。');schedule();};
    const save=()=>{try{saveWorldTouchMask(characterId,spriteId,{...grid.current,parts,rle:encodeTouchCells(cells.current)});setDirty(false);onClose();}catch(e){setNotice(e instanceof Error?e.message:'保存失败');}};
    return <section className={styles.page}><WorldHeader title="触摸区域" onBack={()=>{if(dirty&&!discard){setDiscard(true);setNotice('尚未保存，再次返回将放弃本次修改');return;}onClose();}}><button aria-label="保存触摸区域" disabled={!loaded||!parts.length} onClick={save}><Check size={20}/></button></WorldHeader><div className={styles.scroll}>
      <p className={styles.hint}>可手绘，或标定眼睛与嘴巴推算全身区域。自动结果只是初始范围，请按姿势修整；坐标始终对应原图。</p>
      <div className={styles.actions}><button disabled={!loaded} onClick={()=>{if(cells.current.some(v=>v>0))setReplace(true);else begin();}}>辅助定位</button><button aria-pressed={panMode} onClick={()=>{setPanMode(v=>!v);setAnchor(null);eye.current=null;schedule();}}><Hand size={16}/>{panMode?'切回绘制':'拖动图片'}</button><button onClick={()=>{view.current={zoom:1,x:0,y:0};setZoom(1);schedule();}}>复位视图</button></div>
      {replace&&<div><p>辅助定位会替换当前编辑中的区域，确认后仍需保存才生效。</p><button onClick={begin}>确认重新定位</button><button onClick={()=>setReplace(false)}>取消</button></div>}
      {anchor&&<p role="status">{anchor==='eye'?'点击眼睛中心':'点击嘴巴中心'}<button onClick={()=>{setAnchor(null);eye.current=null;schedule();}}>取消定位</button></p>}
      <label>图片缩放 {zoom.toFixed(1)}倍<input type="range" min="1" max="5" step=".1" value={zoom} onChange={e=>{const value=Number(e.target.value);view.current.zoom=value;setZoom(value);schedule();}}/></label>
      <div ref={stage} className={styles.editorCanvas}><canvas ref={canvas} aria-label="涂抹触摸区域" style={{touchAction:'none',cursor:panMode?'grab':'crosshair'}} onPointerDown={e=>{if(!loaded||drag.current)return;if(anchor){calibrate(e);return;}drag.current={id:e.pointerId,x:e.clientX,y:e.clientY};last.current=null;e.currentTarget.setPointerCapture(e.pointerId);if(!panMode)paint(e);}} onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;if(panMode){view.current.x+=e.clientX-d.x;view.current.y+=e.clientY-d.y;d.x=e.clientX;d.y=e.clientY;schedule();}else paint(e);}} onPointerUp={()=>{drag.current=null;last.current=null;}} onPointerCancel={()=>{drag.current=null;last.current=null;}}/></div>
      <div className={styles.partList}>{parts.map((p,i)=><button key={p.id} aria-pressed={active===i&&!erase} onClick={()=>{setActive(i);setErase(false);}}>{p.name}</button>)}<button disabled={parts.length>=40} onClick={()=>{setParts(p=>[...p,{id:worldId(),name:`新部位 ${p.length+1}`}]);setActive(parts.length);setErase(false);setDirty(true);}}><Plus size={16}/>部位</button></div>
      <div className={styles.brushTools}><label>笔刷大小<input type="range" min=".01" max=".12" step=".005" value={radius} onChange={e=>setRadius(Number(e.target.value))}/></label><button aria-pressed={erase} onClick={()=>setErase(v=>!v)}><Eraser size={18}/>擦除</button></div>
      {parts[active]&&<div className={styles.row}><label>部位名称<input value={parts[active].name} maxLength={30} onChange={e=>{setParts(ps=>ps.map((p,i)=>i===active?{...p,name:e.target.value}:p));setDirty(true);}}/></label><button aria-label="删除所选部位" onClick={()=>{const remove=active+1;for(let i=0;i<cells.current.length;i++){if(cells.current[i]===remove)cells.current[i]=0;else if(cells.current[i]>remove)cells.current[i]--;}setParts(ps=>ps.filter((_,i)=>i!==active));setActive(0);setDirty(true);schedule();}}><Trash2 size={18}/></button></div>}
      <WorldNotice text={notice}/><div className={styles.actions}><button className={styles.primary} disabled={!loaded||!parts.length} onClick={save}>保存区域</button></div>
    </div></section>;
}
