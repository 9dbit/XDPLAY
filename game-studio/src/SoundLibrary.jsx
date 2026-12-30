import React,{useState} from 'react';
import {SOUND_EFFECTS,importLibraryEffect} from './audio-import.mjs';
export default function SoundLibrary({onAdd,onStatus}){
 const [busy,setBusy]=useState(false);
 async function add(effect){if(busy)return;setBusy(true);try{await onAdd(await importLibraryEffect(effect),effect);onStatus('Sound effect added to the draft. Existing audio is preserved.');}catch(e){onStatus(e.message);}finally{setBusy(false);}}
 return <details className="studio-sound-library"><summary>Sound effect library · 3 effects</summary><p>Audition effects, then add them to your draft. Existing tracks are kept. Save preserves the selection; publication is separate.</p><div className="studio-sound-library-grid">{SOUND_EFFECTS.map(effect=><article key={effect.id}><strong>{effect.name}</strong><p>{effect.author} · Pixabay</p><audio controls preload="none" aria-label={effect.name+' sample'} src={'/audio-library/'+effect.file}/><p><button disabled={busy} onClick={()=>add(effect)}>Add {effect.name}</button> <a href={'/audio-library/'+effect.file} download={effect.file}>Download sample effect</a> · <a href={effect.source} target="_blank" rel="noopener noreferrer">Source</a></p></article>)}</div></details>;
}
