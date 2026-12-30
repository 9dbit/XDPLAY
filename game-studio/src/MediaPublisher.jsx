import React,{useEffect,useState} from 'react';
import {canonical,saveCheckpoint} from './project-model.mjs';
import {audioDocument,brandDocument,validateMedia} from './studio-media-schema.mjs';
const documentFor=(p,c)=>c==='audio'?audioDocument(p.workspace.audio):brandDocument(p.workspace.brand);
export default function MediaPublisher({channel,project,bridge,onMetadata,onRestore,onStatus,saveLocal}){
 const title=channel==='audio'?'Audio':'Brand',document=documentFor(project,channel),content=canonical(document);
 const [state,setState]=useState(null),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(null),[digest,setDigest]=useState('');
 const remote=project.remoteMedia?.[channel],head=state?.history?.find(h=>h.project_id===project.id);
 const saved=remote?.content===content,active=state?.active,published=!!(active?.id!=='baseline'&&active?.project_id===project.id&&active?.digest===digest);
 useEffect(()=>{let alive=true;if(!globalThis.crypto?.subtle){setDigest('');return()=>{alive=false;};}crypto.subtle.digest('SHA-256',new TextEncoder().encode(content)).then(b=>{if(alive)setDigest([...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''));});return()=>{alive=false;};},[content]);
 useEffect(()=>{let alive=true;setState(null);fetch('https://core.xd-play.com/visual/'+project.game+'/'+channel,{signal:AbortSignal.timeout(8000)}).then(r=>{if(!r.ok)throw Error('Status unavailable');return r.json();}).then(active=>{if(alive)setState({active,history:[]});}).catch(()=>{});return()=>{alive=false;};},[project.game,project.id,channel]);
 const call=(action,input)=>bridge.request(project.game,action,input,channel);
 async function read(){const s=await call('read');setState(s);return s;}
 async function run(fn){if(busy)return;setBusy(true);try{await fn();}catch(e){onStatus(e.message);}finally{setBusy(false);}}
 async function save(){await run(async()=>{
  validateMedia(channel,document);if(saveLocal)await saveLocal();else await saveCheckpoint(project,'Saved '+title.toLowerCase());
  if(!bridge.connected){onStatus(title+' checkpoint saved in this browser. Connect XDPLAY to save and publish the server version.');return;}
  const s=await read(),h=s.history.find(h=>h.project_id===project.id);
  // An acknowledged equivalent checkpoint reconciles a previous timeout without creating a duplicate.
  if(h?.digest===digest){onMetadata(channel,{id:h.id,content});onStatus(title+' checkpoint already saved; ready to publish.');return;}
  const revision=await call('save',{document,project_id:project.id,project_name:project.name,checkpoint_name:'Saved '+title+' '+new Date().toLocaleTimeString(),expected_revision:s.active.id,expected_checkpoint:remote?.id||null});
  onMetadata(channel,{id:revision.id,content});await read();onStatus(title+' checkpoint saved. Publish activates this channel only.');
 });}
 async function publish(id){await run(async()=>{
  // Compare with the state the user reviewed; a concurrent publication is never silently overwritten.
  if(!state?.active)throw Error('Refresh channel status before publishing.');
  const revision=await call('publish',{revision:id,expected_revision:state.active.id});
  await read();setConfirm(null);onStatus(id==='baseline'?title+' restored to native baseline. New game openings use it.':'Published '+title.toLowerCase()+' '+revision.id+'. New game openings use this checkpoint.');
 });}
 async function restore(h){await run(async()=>{const r=await call('revision',{id:h.id}),s=await read();onRestore(channel,r.document,{id:s.history.find(x=>x.project_id===project.id)?.id||null,content:null});onStatus(title+' checkpoint loaded into the draft. Save, then Publish to activate.');});}
 return <section className="studio-media-publisher" aria-label={title+' publication'}>
  <div className="studio-media-actions"><strong>{title} publication</strong><span className={'studio-badge '+(published?'published':'draft')}>{published?'Published '+title.toLowerCase():active?.id==='baseline'?'Native baseline':active?'Draft '+title.toLowerCase():'Status unavailable'}</span><button disabled={busy} onClick={save}>Save {title}</button><button disabled={busy||!bridge.connected||!saved||!active} onClick={()=>setConfirm(remote.id)}>Publish {title}</button><button disabled={busy||!bridge.connected} onClick={()=>run(read)}>Refresh {title.toLowerCase()} checkpoints</button>{active?.id&&active.id!=='baseline'&&<button disabled={busy||!bridge.connected} onClick={()=>setConfirm('baseline')}>Restore native {title.toLowerCase()}</button>}</div>
  <p>{channel==='audio'?'Publish makes these uploaded tracks available in an optional in-game Studio audio player. Native game sound controls remain separate.':'Publish updates the game title, metadata, theme color and public share page. It does not replace the WeTube catalog.'} Save preserves a checkpoint; Publish activates it.</p>
  {channel==='brand'&&active?.id&&active.id!=='baseline'&&<a href={'https://core.xd-play.com/visual/'+project.game+'/share'} target="_blank" rel="noopener noreferrer">Open published share page</a>}
  <details><summary>{title} checkpoints for this file ({state?.history?.filter(h=>h.project_id===project.id).length||0})</summary>{!head&&<p>Save a checkpoint, or refresh after connecting XDPLAY.</p>}{state?.history?.filter(h=>h.project_id===project.id).map(h=><div className="studio-checkpoint" key={h.id}><span>{h.checkpoint_name}<small>{new Date(h.created_at).toLocaleString()}</small>{active.id===h.id&&<span className="studio-badge published">Published {title.toLowerCase()}</span>}</span><button disabled={busy} onClick={()=>restore(h)}>Load {title.toLowerCase()} checkpoint</button><button disabled={busy||!bridge.connected||active.id===h.id} onClick={()=>setConfirm(h.id)}>Publish this checkpoint</button></div>)}</details>
  {confirm&&<div className="studio-media-confirm" role="dialog" aria-label={'Confirm '+title.toLowerCase()+' publication'}><p>{confirm==='baseline'?'Restore native '+title.toLowerCase()+' on new game openings?':'Publish '+title.toLowerCase()+' checkpoint '+confirm+' on new game openings?'}</p><button disabled={busy} onClick={()=>publish(confirm)}>Confirm {title.toLowerCase()} publication</button><button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button></div>}
 </section>;
}
