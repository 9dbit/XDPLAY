import React,{useRef,useState} from 'react';
import {Layers3,Play,Music2,ChartNoAxesCombined,Share2,FolderOpen} from 'lucide-react';
import registry from './visual-registry.json';
import {files,importCheckpoints} from './project-model.mjs';
import {localExistingHistory} from './legacy-project.mjs';
import {decodeProjectBundle} from './project-bundle.mjs';

export const studioTabs=[['visual','Visual Editor',Layers3],['animation','Animation Studio',Play],['audio','Audio Studio',Music2],['economy','Economy Lab',ChartNoAxesCombined],['brand','Brand & Share',Share2]];

export function StudioHeader({game,onGame,onOpen,actions}){
 const [open,setOpen]=useState(false),[saved,setSaved]=useState([]),[legacy,setLegacy]=useState([]),[active,setActive]=useState({}),[error,setError]=useState('');const picker=useRef(null);
 async function show(){
  setOpen(true);setError('');
  const results=await Promise.allSettled([files(),localExistingHistory(),Promise.all(Object.keys(registry).map(async id=>{try{const r=await fetch('https://core.xd-play.com/visual/'+id,{signal:AbortSignal.timeout(8000)});if(!r.ok)return[id,null];return[id,await r.json()];}catch{return[id,null];}}))]);
  if(results[0].status==='fulfilled')setSaved(results[0].value);
  if(results[1].status==='fulfilled')setLegacy(results[1].value);
  if(results[2].status==='fulfilled')setActive(Object.fromEntries(results[2].value));
 }
 async function load(entry){try{await onOpen(entry);setOpen(false);}catch(e){setError(e.message);}}
 async function choose(e){const f=e.target.files?.[0];e.target.value='';if(!f)return;try{if(f.size>16*1024*1024)throw Error('Project bundle exceeds 16 MB.');const entry=decodeProjectBundle(JSON.parse(await f.text()));if(entry.kind==='adapter')await importCheckpoints(entry.project,entry.checkpoints);await load(entry);}catch(e){setError(e.message);}}
 return <><header className="app-top" data-studio-shell="existing">
  <div className="brand-mark"><img className="brand-logo" src="/brand/xdplay-logo-locked.webp" alt="XDPLAY"/><span className="brand-separator">/</span><span className="brand-product-label">UNIVERSAL GAME STUDIO</span></div>
  <button className="export-project-button" onClick={show}><FolderOpen size={14}/> Open Project</button>
  <div className="project-chip"><span className="status-dot"/><select aria-label="Game project" value={game} onChange={e=>onGame(e.target.value)}>{Object.entries(registry).map(([id,g])=><option key={id} value={id}>{g.name}</option>)}<option value="cyber-punk">Cyber Punk</option></select></div>
  <div className="top-right">{actions}</div>
 </header>{open&&<div className="existing-modal-backdrop"><section role="dialog" aria-modal="true" aria-label="Open Project" className="existing-modal studio-open-project"><button onClick={()=>setOpen(false)}>Close</button><h2>Open Project</h2><p>All games use this Studio. Opening or importing a project only changes the draft.</p><button onClick={()=>picker.current.click()}>Choose file</button><input ref={picker} type="file" accept=".json,.xdstudio" hidden onChange={choose}/>{error&&<p role="alert">{error}</p>}<h3>Game projects</h3><div className="studio-bundle-grid">{Object.entries(registry).map(([id,g])=><button key={id} onClick={async()=>{try{await onGame(id);setOpen(false);}catch(e){setError(e.message);}}}><strong>{g.name}</strong><small>{active[id]?.id==='baseline'?'Published bundle':active[id]?.id?'Published design':'Checking published state…'}</small></button>)}</div><h3>Saved project files</h3>{!saved.length&&!legacy.length&&<p>No local checkpoints yet.</p>}{saved.map(p=><button className="studio-saved-file" key={p.id} onClick={()=>load(decodeProjectBundle(p))}><span>{p.name} · {registry[p.game]?.name}</span>{active[p.game]?.project_id===p.id&&<small>Contains published design</small>}</button>)}{legacy.slice(0,30).map(cp=><button className="studio-saved-file" key={cp.id} onClick={()=>load(decodeProjectBundle(cp.project))}><span>{cp.project.name} · {new Date(cp.created_at).toLocaleString()}</span><small>Existing Studio checkpoint</small></button>)}</section></div>}</>;
}

export function StudioTabs({tab,onTab,children}){return <nav className="workspace-tabs" aria-label="Studio sections">{studioTabs.map(([id,label,Icon])=><button key={id} className={tab===id?'selected':''} onClick={()=>onTab(id)}><Icon size={16}/>{label}</button>)}{children}<div className="workspace-tabs-note">EXISTING STUDIO · DRAFT UNTIL PUBLISHED</div></nav>;}
