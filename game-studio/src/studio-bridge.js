import {editorId} from './editor-id.mjs';
import {useEffect,useRef,useState} from 'react';
export function useStudioBridge(){
 const win=useRef(null),pending=useRef(new Map()),[connected,setConnected]=useState(false);
 useEffect(()=>{const handler=e=>{if(e.origin!=='https://xd-play.com'||e.source!==win.current||e.data?.type!=='xdplay.visual.response')return;const p=pending.current.get(e.data.id);if(!p)return;clearTimeout(p.timer);pending.current.delete(e.data.id);e.data.error?p.reject(Error(e.data.error)):p.resolve(e.data.result);};window.addEventListener('message',handler);return()=>{window.removeEventListener('message',handler);for(const p of pending.current.values()){clearTimeout(p.timer);p.reject(Error('Editor closed'));}pending.current.clear();};},[]);
 function connect(){win.current=window.open('https://xd-play.com/console/visual-bridge.html','xdplay-visual-bridge','width=620,height=440');setConnected(!!win.current);return !!win.current;}
 function request(game,action,input,channel){if(!win.current||win.current.closed){setConnected(false);throw Error('Connect XDPLAY to save a server checkpoint or publish. Local Save remains available.');}return new Promise((resolve,reject)=>{const id=editorId(),timer=setTimeout(()=>{pending.current.delete(id);reject(Error('Response not received. Refresh published state before retrying; your local checkpoint is safe.'));},20000);pending.current.set(id,{resolve,reject,timer});win.current.postMessage({type:'xdplay.visual.request',id,game,action,input,channel},'https://xd-play.com');});}
 return {connected,connect,request};
}
