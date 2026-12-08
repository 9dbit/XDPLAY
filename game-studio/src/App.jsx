import './presets/cinematic.css';
import './presets/reel-motion.css';
import './presets/atlantis-refinement.css';
import './presets/atlantis-celebration.css';
import atlantisAssetManifest from './presets/atlantis-assets.json';
import atlantisOG from './presets/atlantis-og.json';
import {listProjects,getProject,isCreated,isEditable,studioRoute,projectStorageKey} from './projectRegistry.js';
import {makeVisualDraft} from './visualTemplate.js';
import {ComponentTree,ComponentDetails,RevisionPanel} from './ProjectComponents.jsx';
import {listRevisions,saveRevision,deleteRevision,snapshotVisual,restoreVisual} from './visualRevisions.js';
import { AtlantisReelPreview, AtlantisOceanPreview } from './presets/AtlantisPreview.jsx';
import cinematicManifest from './presets/animation-manifest.json';
import { validateAtlantisAnimation } from './presets/atlantis.js';
import './presets/atlantis-motion.js';
import './presets/atlantis-motion.css';
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Layers3, Image as ImageIcon, SlidersHorizontal, Music2, ChartNoAxesCombined,
  Share2, Download, Undo2, Redo2, Play, Square, Eye, EyeOff,
  Plus, Trash2, Lock, Unlock, Monitor, Smartphone, Grid2X2,
  Grip, MousePointer2, Upload, RotateCcw, Save, Check, AlertTriangle,
  FileCode2, ChevronDown, Info, Volume2, VolumeX, Folder, Search, Copy, Film,
} from "lucide-react";
import { DEFAULT_BRAND, previewBrand, generateBrandZip, buildMetaTags, validateBrand } from "./brandAssets.js";

import { ATLANTIS_GAME, ATLANTIS_VIEWPORT, createAtlantisDraft, exportAtlantisProject, importAtlantisProject, symbolAssets, atlantisAudioUrl, ATLANTIS_RUNTIME, normalizeAtlantisSpinMotion } from "./presets/atlantis.js";
const activeId=new URLSearchParams(window.location.search).get("game")||"cyber-punk";
const activeProject=getProject(activeId);
const isAtlantis=activeId===ATLANTIS_GAME;
const isNewVisual=isCreated(activeProject);
const ATLANTIS_CELEBRATION_PREVIEWS=Object.freeze({multiplier:{title:"MULTIPLIER",amount:"×100",description:"Pengali hasil simulasi"},big:{title:"BIG WIN",amount:"1,500,000.00",description:"Total hasil ronde · kredit virtual"},mega:{title:"MEGA WIN",amount:"3,500,000.00",description:"Total hasil ronde · kredit virtual"},super:{title:"SUPER WIN",amount:"10,000,000.00",description:"Total hasil ronde · kredit virtual"},jackpot:{title:"MEGA JACKPOT",amount:"120,000.00",description:"Total jackpot · kredit virtual"},bonus:{title:"FREE SPINS",amount:"15 SPINS",description:"Bonus demo · kredit virtual"}});
const STORAGE_KEY = projectStorageKey(activeId) || "softtech-universal-game-studio-v1"; // existing keys retained, including xdplay-atlantis-studio-alpha03b
const INITIAL = {
  name: "Cyber Punk",
  canvas: { device: "desktop", grid: "dots", background: "#23252a", gridSize: 24, gridOpacity: 28, zoom: 75, snap: false },
  layers: [
    { id: "background", name: "Backdrop", type: "background", x: 0, y: 0, width: 960, height: 540, opacity: 100, visible: true, locked: true, fill: "#101324" },
    { id: "heading", name: "Game Title", type: "text", x: 305, y: 38, width: 350, height: 72, mobile: { x: 22, y: 100, width: 346, height: 70 }, opacity: 100, visible: true, locked: false, fill: "#e9d5ff", text: "CYBER PUNK" },
    { id: "reels", name: "Slot Reels", type: "reels", x: 170, y: 129, width: 620, height: 290, mobile: { x: 15, y: 245, width: 360, height: 300 }, opacity: 100, visible: true, locked: false, fill: "#262146" },
    { id: "spin", name: "Spin Button", type: "button", x: 410, y: 442, width: 140, height: 62, mobile: { x: 112, y: 598, width: 166, height: 68 }, opacity: 100, visible: true, locked: false, fill: "#8258f2", text: "SPIN" },
    { id: "balance", name: "Balance Label", type: "text", x: 28, y: 460, width: 260, height: 42, mobile: { x: 30, y: 717, width: 330, height: 42 }, opacity: 100, visible: true, locked: false, fill: "#a8b9d8", text: "DEMO BALANCE 10,000" },
  ],
  audio: [
    { id: "music", name: "Background Music", volume: 65, muted: false },
    { id: "spin", name: "Spin / Reel", volume: 80, muted: false },
    { id: "win", name: "Big Win", volume: 90, muted: false },
    { id: "bonus", name: "Free Spin", volume: 75, muted: false },
  ],
  economy: { minBet: 100, maxBet: 10000, paylines: 20, reels: 5, rows: 3, targetRtp: 96 },
  brand: { ...DEFAULT_BRAND },
};
const swatches = ["#111111", "#23252a", "#42454d", "#bfc3ca", "#f5f5f5", "#ffffff"];
const reelSymbols = ["⚡", "💎", "🤖", "✦", "🔷", "🟣"];
const defaultDraft = () => isAtlantis ? createAtlantisDraft(DEFAULT_BRAND) : isNewVisual ? makeVisualDraft(activeProject,DEFAULT_BRAND) : structuredClone(INITIAL);
const safeLoad = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultDraft();
    const p = JSON.parse(raw);
    if (!p || !Array.isArray(p.layers) || !p.canvas || !p.audio || !p.economy || !p.brand) throw Error("invalid");
    if (isAtlantis) {
      const fresh = defaultDraft();
      if (p.gameId !== ATLANTIS_GAME || p.adapterVersion !== 2 || p.layers.length !== fresh.layers.length) return fresh;
      const oldById = new Map(p.layers.map(l => [l.id, l]));
      if (fresh.layers.some(l => !oldById.has(l.id))) return fresh;
      return { ...p, animation:p.animation?validateAtlantisAnimation(p.animation):fresh.animation,spinMotion:normalizeAtlantisSpinMotion(p.spinMotion), layers: fresh.layers.map(f => ({
        ...oldById.get(f.id), ...(window.AtlantisRefinementCanMigrate?.(p.layers)?window.AtlantisRefinementLegacyRect?.(oldById.get(f.id),f)||{}:{}), asset: f.asset, src: f.src, caption: f.caption,
        type: f.type, atlas: f.atlas, initialGrid: f.initialGrid, engineCircle: f.engineCircle, engineW:f.engineW,engineH:f.engineH
      })) };
    }
    if(isNewVisual){if(p.gameId!==activeId||p.visualOnly!==true||p.template!==activeProject.template)return defaultDraft();return {...p,name:activeProject.name,economy:{},visualOnly:true,brand:{...p.brand,release:"sandbox"}};}
    return p;
  } catch { return defaultDraft(); }
};
const int = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
const rgba = (hex, alpha) => {
  const clean = String(hex).replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return "transparent";
  return "rgba(" + [0, 2, 4].map(n => parseInt(clean.slice(n, n + 2), 16)).join(",") + "," + alpha + ")";
};
const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
};
function Button({ children, onClick, active = false, title, disabled = false, className = "" }) {
  return <button type="button" title={title} className={"tool-button " + (active ? "active " : "") + className} onClick={onClick} disabled={disabled}>{children}</button>;
}
function Field({ label, value, onChange, type = "text", min, max, step = 1, placeholder }) {
  return <label className="field"><span>{label}</span><input type={type} value={value ?? ""} min={min} max={max} step={step} placeholder={placeholder} onChange={e => onChange(type === "number" || type === "range" ? int(e.target.value) : e.target.value)} /></label>;
}
function GroupTitle({ children, accessory }) {
  return <div className="group-title"><b>{children}</b>{accessory}</div>;
}
function getRect(layer, device) {
  if (isAtlantis && layer.mobile) return layer.mobile;
  if (device === "desktop") return { x: layer.x, y: layer.y, width: layer.width, height: layer.height };
  if (layer.mobile) return layer.mobile;
  return { x: Math.round(layer.x * .40625), y: Math.round(layer.y * 1.56), width: Math.round(layer.width * .40625), height: Math.round(layer.height * 1.56) };
}
function AtlantisMotionGuardian({layer}) {
  const host=useRef(null), img=useRef(null);
  useEffect(()=>{
    const fallback=window.AtlantisMotion?.mount(host.current,img.current,p=>import.meta.env.BASE_URL+"presets/empire-of-atlantis/controls/"+p.split("/").at(-1));
    const player=new window.XDCinematic.Player({manifest:cinematicManifest,base:import.meta.env.BASE_URL+'atlantis-animation/animations/',quality:'HIGH'});
    const media=matchMedia('(prefers-reduced-motion: reduce)'),stage=host.current.closest('[data-atl-motion-paused]');
    const sync=()=>{const paused=stage?.dataset.atlMotionPaused==='true';player.setPolicy({hidden:document.hidden,reduced:media.matches});if(paused||document.hidden||media.matches){player.stopAll();return;}void player.play('guardian',host.current,'guardian-calm-idle',{loop:true,interruption:'ignore'});};
    const observer=new MutationObserver(sync);if(stage)observer.observe(stage,{attributes:true,attributeFilter:['data-atl-motion-paused']});document.addEventListener('visibilitychange',sync);media.addEventListener('change',sync);sync();
    return()=>{observer.disconnect();document.removeEventListener('visibilitychange',sync);media.removeEventListener('change',sync);player.destroy();fallback?.();};
  },[layer.src]);
  return <div ref={host} className="atlantis-motion-guardian"><img ref={img} alt={layer.name} draggable={false} className="stage-image" src={layer.src}/></div>;
}
function GameLayer({ layer, selected, preview, device, spinIteration, spinMotion, spinMode, frameRows, onSelect, onPointerDown, onPointerMove, onPointerUp }) {
  const rect = getRect(layer, device);
  if (!layer.visible) return null;
  const style = {
    position: "absolute", left: rect.x, top: rect.y, width: rect.width, height: rect.height, opacity: layer.opacity / 100,
    zIndex: layer.z ?? (layer.type === "background" ? 0 : undefined),
    transform: layer.rotate ? "rotate("+layer.rotate+"deg)" : undefined,
    outline: selected && !preview ? "2px solid #0d99ff" : "none",
    outlineOffset: 1,
    cursor: preview || layer.locked ? "default" : "move",
    touchAction: "none",
  };
  let view;
  if (layer.type === "background") {
    view = <div style={{ width: "100%", height: "100%", background: "radial-gradient(ellipse at 68% 42%, " + rgba("#925aff", .3) + ", transparent 55%)," + layer.fill }} />;
  } else if (layer.type === "reels" && layer.atlas) {
    view=<AtlantisReelPreview layer={layer} spinIteration={spinIteration} motion={spinMotion} mode={spinMode}/>;
  } else if (layer.type === "reels" && isNewVisual) {
    view=<div className="static-layout-grid" style={{background:layer.fill}} aria-label="Static grid layout placeholder">{Array.from({length:15},(_,i)=><span key={i}/>)}</div>;
  } else if (layer.type === "reels") {
    view = <div className="reel-wrap" style={{ background: layer.fill }}>
      {Array.from({ length: 15 }, (_, i) => <div key={i} className="reel-cell">{reelSymbols[(i * 7 + (spinIteration ? (spinIteration + i * 3) : 0)) % reelSymbols.length]}</div>)}
    </div>;
  } else if (layer.type === "button") {
    view = <div className="game-button" style={{ background: layer.fill }}>{layer.text || "BUTTON"}</div>;
  } else if (layer.type === "image" && isAtlantis && layer.id==="reelframe" && frameRows?.every(n=>n>=0)) {
    view=<div className="atl-frame-slices">{window.AtlantisRefinement.frameSliceRects(frameRows).map((part,i)=><img key={i} className="atl-frame-slice" alt="" draggable={false} style={{top:part.top+"px",height:part.height+"px"}} src={import.meta.env.BASE_URL+"atlantis-animation/assets/alpha23/frame-"+(i+1)+".webp"}/>)}</div>;
  } else if (layer.type === "image") {
    view = <>{isAtlantis&&layer.id==="guardian"?<AtlantisMotionGuardian layer={layer}/>:isAtlantis&&layer.id==="sky"?<AtlantisOceanPreview layer={layer}/>:<img alt={layer.name} draggable={false} className="stage-image" src={layer.src} />}{layer.caption&&<span className="atlantis-layer-caption">{layer.caption}</span>}</>;
  } else {
    view = <div className={"game-text " + (layer.id === "heading" ? "game-heading" : "")} style={{ color: layer.fill, fontSize: layer.fontSize || undefined }}>{layer.text || layer.name}</div>;
  }
  return <div data-layer-id={layer.id} className={"scene-layer " + (selected && !preview ? "selected" : "")} style={style} onPointerDown={e => { onSelect(layer.id); if (!preview && !layer.locked) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); onPointerDown(e, layer); } }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>{view}{selected&&!preview&&<span className="selection-handles" aria-hidden="true"><i/><i/><i/><i/></span>}</div>;
}
function assetBytes(bytes){return bytes>=1048576?(bytes/1048576).toFixed(1)+" MB":Math.max(1,Math.round(bytes/1024))+" KB";}
const assetCategoryNames={branding:"Branding & identity",celebration:"Celebrations",cinematic:"Cinematic video",controls:"UI & controls",fx:"Underwater FX",audio:"Audio",splash:"Splash artwork",symbols:"Reel symbols"};
function AssetBrowser({assets,sourceCount}){
 const [query,setQuery]=useState("");const [category,setCategory]=useState("all");const [selected,setSelected]=useState(null);
 const counts=assets.reduce((out,item)=>{out[item.category]=(out[item.category]||0)+1;return out;},{});
 const categories=Object.keys(counts).sort((a,b)=>(assetCategoryNames[a]||a).localeCompare(assetCategoryNames[b]||b));
 const filtered=assets.filter(item=>(category==="all"||item.category===category)&&(!query||[item.name,item.filename,item.path,item.category,...item.aliases].join(" ").toLowerCase().includes(query.toLowerCase())));
 const locations=item=>[item.path,...item.aliases];
 return <div className="asset-browser">
  <div className="asset-browser-summary"><strong>{assets.length} unique assets</strong><span>{sourceCount} packaged file references</span></div>
  <label className="asset-search"><Search size={14}/><input aria-label="Search all Atlantis assets" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search images, symbols, FX, audio..."/></label>
  <label className="asset-filter"><span>Category</span><select aria-label="Filter asset category" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All assets ({assets.length})</option>{categories.map(key=><option key={key} value={key}>{assetCategoryNames[key]||key} ({counts[key]})</option>)}</select></label>
  <div className="asset-browser-count"><span>{filtered.length} assets shown</span><span>SHA-256 deduplicated</span></div>
  <div className="asset-browser-grid" aria-label="Complete Atlantis asset catalog">
   {filtered.map(item=><button type="button" key={item.id} className={"asset-card"+(selected?.id===item.id?" selected":"")} aria-label={"Preview "+item.name} onClick={()=>setSelected(item)}>
    <span className="asset-card-preview">
     {item.type==="mp4"?<><img src={item.poster} alt="" loading="lazy"/><span className="asset-type-chip"><Film size={11}/> VIDEO</span></>:item.type==="wav"?<span className="asset-audio-thumb"><Music2 size={24}/><small>WAV AUDIO</small></span>:<img src={item.path} alt="" loading="lazy"/>}
    </span>
    <span className="asset-card-name">{item.name}</span>
    <span className="asset-card-meta">{assetCategoryNames[item.category]||item.category} · {item.type.toUpperCase()}</span>
    {item.aliases.length>0&&<span className="asset-card-alias">{item.aliases.length+1} file locations</span>}
   </button>)}
  </div>
  {filtered.length===0&&<div className="asset-empty">No assets match this search.</div>}
  {selected&&<section className="asset-detail">
   <div className="asset-detail-head"><div><strong>{selected.name}</strong><small>{assetCategoryNames[selected.category]||selected.category} · {assetBytes(selected.bytes)}</small></div><button type="button" className="asset-copy-path" onClick={()=>navigator.clipboard?.writeText(locations(selected).join("\n"))}><Copy size={12}/> Copy paths</button></div>
   {selected.type==="mp4"?<video className="asset-detail-media" controls playsInline preload="metadata" poster={selected.poster} src={selected.path}/>:selected.type==="wav"?<audio className="asset-detail-audio" controls preload="none" src={selected.path}/>:<img className="asset-detail-media" src={selected.path} alt={selected.name}/>}
   <div className="asset-detail-spec">{selected.width&&selected.height?selected.width+" × "+selected.height+" px · ":""}{selected.type.toUpperCase()} · {selected.alpha?"Transparent":"Opaque"} · {assetBytes(selected.bytes)}</div>
   <details className="asset-locations"><summary>All file locations ({locations(selected).length})</summary><ul>{locations(selected).map(path=><li key={path}><code>{path}</code></li>)}</ul></details>
  </section>}
 </div>;
}

function BrandPage({ brand, updateBrand, isAtlantis = false }) {
  const [preview, setPreview] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");
  const ogArtwork = isAtlantis ? atlantisOG.url : null;
  const ogOptions = isAtlantis ? {ogImageUrl:atlantisOG.url,ogFileName:atlantisOG.filename,ogWidth:atlantisOG.width,ogHeight:atlantisOG.height,ogMime:atlantisOG.mime} : undefined;
  useEffect(() => {
    try { const generated=previewBrand(brand);setPreview(ogArtwork?{...generated,og:ogArtwork}:generated); } catch { setPreview(null); }
  }, [brand, ogArtwork]);
  const problems = validateBrand(brand);
  const exportZip = async () => {
    setExporting(true);
    setMessage("");
    try {
      const file = await generateBrandZip(brand, ogOptions);
      downloadBlob(file.blob, file.filename);
      setMessage("Asset pack downloaded. Upload and publish still require a separate deployment.");
    } catch (e) { setMessage("Gagal export: " + e.message); }
    finally { setExporting(false); }
  };
  return <div className="brand-workspace">
    <div className="workspace-intro"><div><h2>Brand & Share Assets</h2><p>Generate independent icons, metadata, and link-preview artwork. Everything remains a draft until published.</p></div>
      <button className="primary-button" onClick={exportZip} disabled={exporting}><Download size={15} />{exporting ? "Generating…" : "Export asset pack"}</button>
    </div>
    <div className="brand-columns">
      <section className="brand-editor soft-panel">
        <GroupTitle>IDENTITY</GroupTitle>
        <Field label="Game name" value={brand.name} onChange={v => updateBrand("name", v)} />
        <Field label="Short app name" value={brand.shortName} onChange={v => updateBrand("shortName", v)} />
        <label className="field"><span>SEO description</span><textarea rows={4} maxLength={200} value={brand.description} onChange={e => updateBrand("description", e.target.value)} /></label>
        <div className="char-counter">{String(brand.description || "").length}/160 recommended characters</div>
        <Field label="Public HTTPS URL" placeholder="https://games.example.com/cyber-punk" value={brand.publicUrl} onChange={v => updateBrand("publicUrl", v)} />
        <div className="field-line"><label className="field"><span>Accent</span><input type="color" value={brand.color} onChange={e => updateBrand("color", e.target.value)} /></label>
          <label className="field"><span>Background</span><input type="color" value={brand.background} onChange={e => updateBrand("background", e.target.value)} /></label></div>
        <div className="info-note"><Info size={16} />Sandbox metadata automatically uses noindex. Production requires a separate release gate.</div>
      </section>
      <section className="brand-previews">
        <div className="preview-row">
          <div className="preview-card soft-panel"><GroupTitle>FAVICON / BROWSER TAB</GroupTitle><div className="browser-sample"><div className="browser-dot"/>{preview && <img src={preview.icon} alt="Favicon preview" />} <span>{brand.name || "New Game"} | XDPLAY</span></div><p>SVG, ICO, PNG 16 × 16 and 32 × 32</p></div>
          <div className="preview-card soft-panel"><GroupTitle>APPLE TOUCH / APP ICON</GroupTitle><div className="touch-sample">{preview && <img src={preview.icon} alt="Apple touch icon preview" />}</div><p>180 × 180, Android 192 / 512 and maskable</p></div>
        </div>
        <div className="preview-card soft-panel"><GroupTitle>TELEGRAM / SOCIAL OPEN GRAPH</GroupTitle><div className="og-card">{preview && <img src={preview.og} alt={isAtlantis?"Empire of Atlantis game artwork Open Graph preview":"Telegram Open Graph preview"} />}</div><p>{isAtlantis ? atlantisOG.width+" x "+atlantisOG.height+" "+(atlantisOG.mime==="image/jpeg"?"JPEG":"PNG")+". "+(atlantisOG.approved?"Approved square Atlantis artwork.":"Existing published artwork. Approved square JPEG pending installation.") : "1200 x 630 PNG. Telegram may crop or cache the published image."}</p></div>
        <div className="soft-panel metadata"><GroupTitle>META TAGS PREVIEW <button className="mini-button" onClick={() => navigator.clipboard?.writeText(buildMetaTags(brand, ogOptions))}>Copy tags</button></GroupTitle><pre>{buildMetaTags(brand, ogOptions)}</pre></div>
      </section>
    </div>
    {problems.length > 0 && <div className="warning"><AlertTriangle size={15} />{problems.join(" ") } Export is allowed for a draft, but the link cannot be verified yet.</div>}
    {message && <div className="toast">{message}</div>}
  </div>;
}
function App() {
  const [motionPlaying,setMotionPlaying]=useState(true);
  const [motionFrame,setMotionFrame]=useState(0);
  const [project, setProject] = useState(safeLoad);
  const projectId=activeId;
  const [revisions,setRevisions]=useState(()=>listRevisions(projectId));
  const [revisionMessage,setRevisionMessage]=useState("");
  const [tab, setTab] = useState("visual");
  const [sidebar, setSidebar] = useState("layers");
  const [selection, setSelection] = useState(isAtlantis ? "spinbutton" : isNewVisual ? "heading" : "spin");
  const [preview, setPreview] = useState(false);
  const [spinIteration, setSpinIteration] = useState(0);
  const [spinMode,setSpinMode]=useState("normal");
  const [splashPreview,setSplashPreview]=useState(false);
  const [noticePreview,setNoticePreview]=useState("none");
  useEffect(()=>{const receive=e=>{if(e.origin===location.origin&&e.source===document.getElementById("atlSplashPreview")?.contentWindow&&e.data?.type==="xdplay-splash-close"){setSplashPreview(false);setPreview(true);}};window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive);},[]);
  const [assetInfo, setAssetInfo] = useState("");
  const [audioFiles, setAudioFiles] = useState(()=>isAtlantis?{bgm_celestial_loop:atlantisAudioUrl}:{});
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [fitToView, setFitToView] = useState(true);
  const [historyState, forceHistory] = useState(0);
  const undoStack = useRef([]);
  const redoStack = useRef([]);
  const drag = useRef(null);
  const imagePicker = useRef(null);
  const layoutPicker = useRef(null);
  const [layoutStatus,setLayoutStatus]=useState("");
  const audioRefs = useRef({});
  const viewportRef = useRef(null);
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); } catch { /* local draft may exceed storage limit */ } }, [project]);
  const commit = (makeNext) => setProject(prev => {
    const next = typeof makeNext === "function" ? makeNext(prev) : makeNext;
    if (JSON.stringify(next) === JSON.stringify(prev)) return prev;
    undoStack.current.push(JSON.stringify(prev));
    if (undoStack.current.length > 60) undoStack.current.shift();
    redoStack.current = [];
    forceHistory(n => n + 1);
    return next;
  });
  useEffect(() => {
    if(!isAtlantis)return;
    const handler=e=>{const frame=document.getElementById('atlantisAnimationFrame');if(e.origin!==location.origin||e.source!==frame?.contentWindow)return;
      if(e.data?.type==='xdplay-animation-ready'&&project.animation)frame.contentWindow.postMessage({type:'xdplay-animation-load',project:project.animation},location.origin);
      if(e.data?.type==='xdplay-animation-apply'){try{const animation=validateAtlantisAnimation(e.data.project);commit(prev=>({...prev,animation}));setLayoutStatus('Animation applied to draft');}catch(err){setLayoutStatus(err.message);}}
    };window.addEventListener('message',handler);return()=>window.removeEventListener('message',handler);
  },[isAtlantis,project.animation]);
  const undo = () => {
    if (!undoStack.current.length) return;
    const previous = undoStack.current.pop();
    redoStack.current.push(JSON.stringify(project));
    setProject(JSON.parse(previous)); forceHistory(n => n + 1);
  };
  const redo = () => {
    if (!redoStack.current.length) return;
    const next = redoStack.current.pop();
    undoStack.current.push(JSON.stringify(project));
    setProject(JSON.parse(next)); forceHistory(n => n + 1);
  };
  useEffect(() => {
    const handler = e => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
      e.preventDefault(); if (e.shiftKey) redo(); else undo();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  const patch = (section, changes) => commit(prev => ({ ...prev, [section]: { ...prev[section], ...changes } }));
  const patchLayer = (id, changes) => commit(prev => ({ ...prev, layers: prev.layers.map(l => l.id === id ? { ...l, ...changes } : l) }));
  const patchAudio = (id, changes) => commit(prev => ({ ...prev, audio: prev.audio.map(t => t.id === id ? { ...t, ...changes } : t) }));
  const layer = project.layers.find(l => l.id === selection);
  const canvas = project.canvas;
  const device = canvas.device;
  const gridColor = rgba(canvas.background === "#ffffff" || canvas.background === "#f5f5f5" ? "#394151" : "#e2e8f0", canvas.gridOpacity / 100);
  const gridStyle = {
    backgroundColor: canvas.background,
    backgroundSize: canvas.gridSize + "px " + canvas.gridSize + "px",
    backgroundImage: canvas.grid === "dots" ? "radial-gradient(circle, " + gridColor + " 1px, transparent 1.5px)"
      : canvas.grid === "squares" ? "linear-gradient(" + gridColor + " 1px, transparent 1px), linear-gradient(90deg, " + gridColor + " 1px, transparent 1px)" : "none",
  };
  const stageSize = isAtlantis ? ATLANTIS_VIEWPORT : device === "desktop" ? { width: 960, height: 540 } : { width: 390, height: 844 };
  const stageStyle = { width: stageSize.width, height: stageSize.height, transform: "scale(" + (canvas.zoom / 100) + ")", transformOrigin: "top left" };
  const fitZoomFor = (el, mode) => {
    if (!el) return null;
    const dimensions = isAtlantis ? ATLANTIS_VIEWPORT : mode === "desktop" ? { width: 960, height: 540 } : { width: 390, height: 844 };
    const ratio = Math.min(
      Math.max(1, el.clientWidth - 70) / dimensions.width,
      Math.max(1, el.clientHeight - 72) / dimensions.height
    );
    return Math.max(25, Math.min(125, Math.floor(ratio * 100)));
  };
  useEffect(() => {
    if (tab !== "visual" || !fitToView || !viewportRef.current) return;
    const el = viewportRef.current;
    const update = () => {
      const zoom = fitZoomFor(el, project.canvas.device);
      if (zoom !== null) setProject(prev => prev.canvas.zoom === zoom ? prev : {
        ...prev, canvas: { ...prev.canvas, zoom }
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tab, fitToView, project.canvas.device, timelineOpen]);
  const switchDevice = nextDevice => {
    if(isAtlantis && nextDevice !== "mobile")return;
    setFitToView(true);
    patch("canvas", { device: nextDevice });
  };
  const fitCanvas = () => {
    setFitToView(true);
    const zoom = fitZoomFor(viewportRef.current, device);
    if (zoom !== null) patch("canvas", { zoom });
  };
  const manualZoom = nextZoom => {
    setFitToView(false);
    patch("canvas", { zoom: Math.max(25, Math.min(160, nextZoom)) });
  };
  const addLayer = (type) => {
    if(isAtlantis){setAssetInfo("Atlantis v1 maps existing engine layers only.");return;}
    const id = "layer-" + Math.random().toString(36).slice(2, 10);
    const fresh = { id, type, name: type === "button" ? "New Button" : type === "image" ? "New Image" : "New Text", x: 315, y: 220, width: type === "text" ? 240 : 180, height: 60,
      mobile: { x: 70, y: 320, width: 220, height: 60 }, opacity: 100, fill: type === "button" ? "#0d99ff" : "#ffffff", text: type === "button" ? "BUTTON" : "Edit text", visible: true, locked: false };
    commit(prev => ({ ...prev, layers: [...prev.layers, fresh] })); setSelection(id);
  };
  const importImage = (file) => {
    if(isAtlantis){setAssetInfo("Use Atlantis engine Studio to replace artwork; this adapter exports layout only.");return;}
    if (!file) return;
    if (!["image/png","image/jpeg","image/webp","image/gif"].includes(file.type) || file.size > 1024 * 1024) {
      setAssetInfo("Only images up to 1 MB can be added to this browser-local draft."); return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const id = "image-" + Date.now();
      const fresh = { id, name: file.name, type: "image", x: 350, y: 200, width: 180, height: 160, mobile: { x: 105, y: 350, width: 180, height: 160 }, opacity: 100, visible: true, locked: false, src: reader.result };
      commit(prev => ({ ...prev, layers: [...prev.layers, fresh] })); setSelection(id); setAssetInfo("Image added to the local draft.");
    };
    reader.readAsDataURL(file);
  };
  const onDragStart = (e, item) => {
    const rect = getRect(item, device);
    undoStack.current.push(JSON.stringify(project)); redoStack.current = []; forceHistory(n => n + 1);
    drag.current = { id: item.id, x: e.clientX, y: e.clientY, start: rect, device };
  };
  const onDragMove = e => {
    if (!drag.current || preview) return;
    const d = drag.current;
    const dx = (e.clientX - d.x) / (canvas.zoom / 100);
    const dy = (e.clientY - d.y) / (canvas.zoom / 100);
    const snap = v => canvas.snap ? Math.round(v / 8) * 8 : Math.round(v);
    const changes = { x: snap(d.start.x + dx), y: snap(d.start.y + dy), width: d.start.width, height: d.start.height };
    setProject(prev => ({ ...prev, layers: prev.layers.map(l => {
      if (l.id !== d.id) return l;
      return d.device === "mobile" ? { ...l, mobile: changes } : { ...l, x: changes.x, y: changes.y };
    }) }));
  };
  const onDragEnd = () => { drag.current = null; };
  const changeRect = (key, value) => {
    if (!layer) return;
    if (device === "desktop") patchLayer(layer.id, { [key]: value });
    else {const r={...getRect(layer,"mobile"),[key]:value};if(layer.engineCircle&&(key==="width"||key==="height"))r.width=r.height=value;patchLayer(layer.id,{mobile:r});}
  };
  const removeLayer = () => {
    if (!layer || layer.locked || isAtlantis) return;
    commit(prev => ({ ...prev, layers: prev.layers.filter(l => l.id !== layer.id) }));
    setSelection(isNewVisual?"heading":"spin");
  };
  const importLayout = async file => {if(!file)return;try{if(file.size>1024*1024)throw Error("Layout JSON exceeds 1 MB");const next=importAtlantisProject(JSON.parse(await file.text()),DEFAULT_BRAND);commit(next);setSelection("spinbutton");setLayoutStatus("Engine layout imported. Math and assets unchanged.");}catch(e){setLayoutStatus("Import rejected: "+e.message);}};
  const exportProject = () => {try {const value=isAtlantis?exportAtlantisProject(project):isNewVisual?{schema:"xdplay/visual-draft-v1",gameId:activeId,name:activeProject.name,template:activeProject.template,visualOnly:true,visual:snapshotVisual(project,false)}:project;downloadBlob(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}),isAtlantis?"atlantis-engine-project.json":isNewVisual?activeId+"-visual-draft.json":"xdplay-cyber-punk-studio-draft.json");}catch(e){alert(e.message);}};
  const triggerAudio = (id, file) => {
    if (!file || !file.type.startsWith("audio/")) return;
    if (audioFiles[id]?.startsWith("blob:")) URL.revokeObjectURL(audioFiles[id]);
    const url = URL.createObjectURL(file);
    setAudioFiles(prev => ({ ...prev, [id]: url }));
  };
  useEffect(() => {
    project.audio.forEach(t => {
      const el = audioRefs.current[t.id];
      if (el) { el.volume = t.muted ? 0 : t.volume / 100; }
    });
  }, [project.audio, audioFiles]);
  const names = { animation: "Animation Studio", visual: "Visual Editor", audio: "Audio Studio", economy: "Economy Lab", brand: "Brand & Share" };
  return <div className={"app-shell studio-shell"+(isAtlantis?" studio-atlantis":"")}>
    <header className="app-top">
      <div className="brand-mark"><img className="brand-logo" src="/brand/xdplay-logo-locked.webp" alt="XDPLAY"/><span className="brand-separator">/</span><span className="brand-product-label">UNIVERSAL GAME STUDIO</span></div>
      <a className="project-home" href="/?view=projects">Projects</a><div className="project-chip"><span className="status-dot"/><select aria-label="Game project" value={projectId} onChange={e=>{location.href=studioRoute(e.target.value);}}>{listProjects().map(p=><option key={p.id} value={p.id} disabled={!isEditable(p)}>{p.name}{!isEditable(p)?" (adapter pending)":""}</option>)}</select></div>
      <div className="top-right"><span className="draft-pill"><Check size={13} />Local draft</span>
        <Button title="Undo" disabled={!undoStack.current.length} onClick={undo}><Undo2 size={17}/></Button>
        <Button title="Redo" disabled={!redoStack.current.length} onClick={redo}><Redo2 size={17}/></Button>
        <button className="export-project-button" title="Export project JSON" onClick={exportProject}><Save size={14}/> Export JSON</button>
        <button className={"preview-toggle " + (preview ? "playing" : "")} onClick={() => {setTab("visual");setPreview(v => !v);}}>{preview ? <Square size={14}/> : <Play size={14}/>} {preview ? "Edit" : "Preview"}</button>
      </div>
    </header>
    <nav className="workspace-tabs" aria-label="Studio sections">
      {[["visual", Layers3], ...(isAtlantis?[["animation",Play]]:[]), ["audio", Music2], ...(!isNewVisual?[["economy",ChartNoAxesCombined]]:[]), ["brand", Share2]].map(([id, Icon]) => <button key={id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}><Icon size={16}/>{names[id]}</button>)}
      {isAtlantis&&<span className="atlantis-layout-status" role="status">{layoutStatus||"Layout bridge v2"}</span>}<div className="workspace-tabs-note">V1 SANDBOX · NO LIVE GAME</div>
    </nav>
    {tab==="visual"&&isAtlantis&&<div className="scene-tools"><span>SCENE PREVIEW</span>{isAtlantis&&<><input ref={layoutPicker} type="file" hidden accept=".json,application/json" aria-label="Import Atlantis engine JSON" onChange={e=>{importLayout(e.target.files?.[0]);e.target.value="";}}/><Button title="Import Atlantis engine layout" onClick={()=>layoutPicker.current?.click()}><Upload size={16}/></Button><button type="button" className="atlantis-runtime-link" onClick={()=>{setTab("visual");setSplashPreview(v=>!v);}}>{splashPreview?"Close splash":"Splash preview"}</button><select className="atl-editor-spin-mode" aria-label="Preview motion speed" value={spinMode} onChange={e=>setSpinMode(e.target.value)}><option value="normal">Normal</option><option value="quick">Quick</option><option value="turbo">Turbo</option></select><select className="atl-editor-spin-mode" aria-label="Static notice preview" value={noticePreview} onChange={e=>setNoticePreview(e.target.value)}><option value="none">Notice</option><option value="multiplier">Multiplier</option><option value="big">Big Win</option><option value="mega">Mega Win</option><option value="super">Super Win</option><option value="jackpot">Jackpot</option><option value="bonus">Free Spins</option></select><a className="atlantis-runtime-link" href={ATLANTIS_RUNTIME} target="_blank" rel="noopener noreferrer">Runtime</a></>}</div>}
    {tab === "animation" && isAtlantis && <iframe id="atlantisAnimationFrame" title="Universal Animation Studio" src="/atlantis-animation/animation-studio.html" />}
    {tab === "visual" && <div className="editor-grid">
      <aside className={"editor-panel left-panel"+(sidebar==="assets"?" has-asset-browser":"")}>
        <div className="panel-tabs"><button className={sidebar === "layers" ? "current" : ""} onClick={() => setSidebar("layers")}><Layers3 size={15}/> Layers</button><button className={sidebar === "assets" ? "current" : ""} onClick={() => setSidebar("assets")}><ImageIcon size={15}/> Assets</button></div>
        {sidebar === "layers" ? <>
          <GroupTitle>SCENE GRAPH {!isAtlantis&&<button className="mini-button" onClick={() => addLayer("text")}><Plus size={13}/> Add</button>}</GroupTitle>
          <ComponentTree layers={project.layers} selection={selection} isAtlantis={isAtlantis} onSelect={setSelection} onPatch={patchLayer}/>
          <div className="subtle-label">Every UI element is independent; edit visuals without changing game mathematics.</div>
        </> : <>
          <GroupTitle>ASSET LIBRARY</GroupTitle>
          <div className="asset-actions"><button onClick={() => addLayer("text")}><FileCode2 size={17}/> Text</button><button onClick={() => addLayer("button")}><Plus size={17}/> Button</button><button onClick={() => imagePicker.current?.click()}><Upload size={17}/> Image</button></div>
          <input ref={imagePicker} hidden type="file" accept="image/*" onChange={e => { importImage(e.target.files?.[0]); e.target.value = ""; }}/>
          {isAtlantis?<AssetBrowser assets={atlantisAssetManifest.assets} sourceCount={atlantisAssetManifest.sourceFileCount}/>:<div className="asset-browser"><div className="asset-browser-summary"><strong>Project images</strong><span>Images in this local draft</span></div><div className="asset-browser-grid">{project.layers.filter(x=>x.type==="image"&&x.src).map(x=><button key={x.id} type="button" className="asset-card" onClick={()=>setSelection(x.id)}><span className="asset-card-preview"><img src={x.src} alt=""/></span><span className="asset-card-name">{x.name}</span></button>)}</div></div>}
          {assetInfo && <p className="subtle-label">{assetInfo}</p>}
        </>}
      </aside>
      <main className="editor-main">
        <div className="canvas-toolbar">
          <div className="toolbar-group"><span className="move-tool" title="Move tool"><MousePointer2 size={16}/></span></div>
          <div className="toolbar-group device-toggle"><Button disabled={isAtlantis} active={device === "desktop"} title="Desktop preview" onClick={() => switchDevice("desktop")}><Monitor size={16}/></Button><Button active={device === "mobile"} title="Mobile preview" onClick={() => switchDevice("mobile")}><Smartphone size={16}/></Button></div>
          <div className="toolbar-group"><Grid2X2 size={14}/><select aria-label="Canvas grid pattern" value={canvas.grid} onChange={e => patch("canvas", { grid: e.target.value })}><option value="dots">Dot grid</option><option value="squares">Square grid</option><option value="clean">Clean</option></select></div>
          <div className="toolbar-group zoom-control"><button title="Zoom out" aria-label="Zoom out" onClick={() => manualZoom(canvas.zoom - 10)}>−</button><span>{canvas.zoom}%</span><button title="Zoom in" aria-label="Zoom in" onClick={() => manualZoom(canvas.zoom + 10)}>+</button><button title="Fit canvas to view" aria-label="Fit canvas to view" className={fitToView ? "zoom-fit active" : "zoom-fit"} onClick={fitCanvas}>Fit</button></div>
        </div>
        <div className="canvas-viewport" ref={viewportRef} style={gridStyle}>
          <div className="stage-outer" style={{ width: stageSize.width * canvas.zoom / 100, height: stageSize.height * canvas.zoom / 100, "--tick-step":(10*canvas.zoom/100)+"px" }}>
            <div className="artboard-label"><b>{splashPreview?"Splash":"Gameplay"} / {isAtlantis?"iPhone 15 Pro":device}</b><span>{stageSize.width} × {stageSize.height}</span></div>
            <div className="ruler-x" aria-hidden="true">{Array.from({length:Math.floor(stageSize.width/100)+1},(_,i)=><span key={i} style={{left:(i*100/stageSize.width*100)+"%"}}>{i*100}</span>)}</div>
            <div className="ruler-y" aria-hidden="true">{Array.from({length:Math.floor(stageSize.height/100)+1},(_,i)=><span key={i} style={{top:(i*100/stageSize.height*100)+"%"}}>{i*100}</span>)}</div>
            <div className={"game-stage"+(isAtlantis?" atlantis-stage":"")} data-atl-motion-paused={isAtlantis&&!motionPlaying?"true":"false"} style={{...stageStyle,...(isAtlantis&&!motionPlaying?{"--atl-motion-x":(motionFrame%6*20)+"%","--atl-motion-y":(Math.floor(motionFrame/6)*100/3)+"%"}:{})}}>
              {isAtlantis&&<div className="atl-editor-ground" aria-hidden="true"/>}
              {project.layers.map(l => <GameLayer key={l.id} layer={l} selected={selection === l.id} preview={preview} device={device} spinIteration={spinIteration} spinMotion={project.spinMotion} spinMode={spinMode} frameRows={isAtlantis?window.AtlantisRefinement.frameRows(project.layers.find(x=>x.id==="reels").mobile,project.layers.find(x=>x.id==="reelframe").mobile):null} onSelect={setSelection} onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd}/>)}
              {isAtlantis&&noticePreview!=="none"&&!splashPreview&&(()=>{const sample=ATLANTIS_CELEBRATION_PREVIEWS[noticePreview];return <div className="atl-editor-celebration-backdrop" data-kind={noticePreview} role="img" aria-label={sample.title+" "+sample.amount}><div className="atl-editor-celebration-card"><video className="atl-editor-celebration-film" src={import.meta.env.BASE_URL+"atlantis-animation/assets/celebration/relic-light.mp4"} autoPlay muted loop playsInline/><img className="atl-editor-celebration-frame" src={import.meta.env.BASE_URL+"atlantis-animation/assets/celebration/relic-frame.webp"} alt=""/><div className="atl-editor-celebration-copy"><h2>{sample.title}</h2><strong>{sample.amount}</strong><p>{sample.description}</p><span>PREVIEW ONLY</span></div></div></div>;})()}
              {isAtlantis&&splashPreview&&<iframe id="atlSplashPreview" title="Existing Atlantis cinematic splash" className="atl-editor-splash-frame" src={import.meta.env.BASE_URL+"atlantis-animation/splash-preview.html"}/>}
              {!isNewVisual && preview && !splashPreview && <button title="Demonstrate reel visuals only. Not a real spin." className="preview-spin-overlay" style={{ left: getRect(project.layers.find(l => (l.id === "spin" || l.id === "spinbutton")) || INITIAL.layers[3], device).x, top: getRect(project.layers.find(l => (l.id === "spin" || l.id === "spinbutton")) || INITIAL.layers[3], device).y, width: getRect(project.layers.find(l => (l.id === "spin" || l.id === "spinbutton")) || INITIAL.layers[3], device).width, height: getRect(project.layers.find(l => (l.id === "spin" || l.id === "spinbutton")) || INITIAL.layers[3], device).height }} onClick={() => setSpinIteration(n => n + 1)} /> }
            </div>
          </div>
          <div className="canvas-corner-note">{isNewVisual ? "STATIC VISUAL TEMPLATE ONLY" : preview ? "PLAYABLE VISUAL PREVIEW ONLY · NOT RNG / WALLET" : "DRAG AN ELEMENT TO REPOSITION"}</div>
        </div>
        {timelineOpen && <div className="timeline"><div className="timeline-head"><b>Animation timeline</b><span>{isAtlantis?"Guardian motion preview":"Visual reference · No keyframes yet"}</span><button onClick={() => setTimelineOpen(false)}>Hide</button></div>{isAtlantis?<div className="timeline-track"><Button title={motionPlaying?"Pause motion":"Play motion"} onClick={()=>setMotionPlaying(v=>!v)}>{motionPlaying?<Square size={13}/>:<Play size={13}/>}</Button><input type="range" aria-label="Motion timeline frame" min="0" max="23" value={motionFrame} onChange={e=>{setMotionPlaying(false);setMotionFrame(Number(e.target.value));}}/><span>{motionPlaying?"Playing":("Frame "+(motionFrame+1)+"/24")}</span></div>:<div className="timeline-track"><div>Scene</div><div className="track-markers"><span/><span/><span/><span/><span/></div><span>Reference</span></div>}</div>}
        {!timelineOpen && <button className="timeline-reveal" onClick={() => setTimelineOpen(true)}>Show timeline</button>}
      </main>
      <aside className="editor-panel right-panel">
        <GroupTitle>CANVAS SETTINGS <SlidersHorizontal size={15}/></GroupTitle>
        <div className="inspector-section">
          <div className="field-label">Workspace color</div>
          <div className="swatches">{swatches.map(hex => <button key={hex} title={hex} aria-label={"Set canvas " + hex} className={canvas.background.toLowerCase() === hex ? "picked" : ""} style={{ background: hex }} onClick={() => patch("canvas", { background: hex })}/>)}
            <input title="Custom canvas color" aria-label="Custom canvas color" type="color" value={canvas.background} onChange={e => patch("canvas", { background: e.target.value })}/>
          </div>
          <div className="field-label">Grid</div>
          <div className="three-way">{[["clean", "Clean"], ["squares", "Square"], ["dots", "Dots"]].map(([v, t]) => <button key={v} className={canvas.grid === v ? "chosen" : ""} onClick={() => patch("canvas", { grid: v })}>{t}</button>)}</div>
          {canvas.grid !== "clean" && <><Field label="Grid spacing (px)" value={canvas.gridSize} type="number" min={8} max={100} onChange={v => patch("canvas", { gridSize: Math.max(8, Math.min(100, v)) })}/><label className="range-field"><span>Grid opacity <b>{canvas.gridOpacity}%</b></span><input type="range" min={0} max={100} value={canvas.gridOpacity} onChange={e => patch("canvas", { gridOpacity: int(e.target.value) })}/></label></>}
          <label className="toggle-line"><input type="checkbox" checked={canvas.snap} onChange={e => patch("canvas", { snap: e.target.checked })}/> Snap dragging to 8px</label>
        </div>
        <GroupTitle>OBJECT INSPECTOR</GroupTitle>
        {!layer ? <div className="empty-inspector">Select a layer to edit its position, size, text, opacity and colors.</div> : <div className="inspector-section">
          <div className="selected-name">{layer.name}<span>{layer.type}</span></div><ComponentDetails layer={layer} assetCatalog={isAtlantis?atlantisAssetManifest.assets:[]} isAtlantis={isAtlantis}/>
          <div className="inspector-grid">
            {["x", "y", "width", "height"].map(key => <Field key={key} label={key.toUpperCase()} type="number" value={getRect(layer, device)[key]} onChange={v => changeRect(key, Math.max(key === "width" || key === "height" ? 1 : -2000, v))}/>)}
          </div>
          <label className="range-field"><span>Opacity <b>{layer.opacity}%</b></span><input type="range" min={0} max={100} value={layer.opacity} onChange={e => patchLayer(layer.id, { opacity: int(e.target.value) })}/></label>
          {layer.fill && <label className="field"><span>Fill color</span><input type="color" value={layer.fill} onChange={e => patchLayer(layer.id, { fill: e.target.value })}/></label>}
          {(layer.type === "button" || layer.type === "text") && <Field label="Text content" value={layer.text || ""} onChange={v => patchLayer(layer.id, { text: v })}/>}
          <div className="inspector-actions"><button onClick={() => patchLayer(layer.id, { locked: !layer.locked })}>{layer.locked ? <Unlock size={14}/> : <Lock size={14}/>} {layer.locked ? "Unlock" : "Lock"}</button><button onClick={removeLayer} disabled={layer.locked || isAtlantis}><Trash2 size={14}/> Remove</button></div>
          <div className="subtle-label">Editing the {device} layout. Position changes are saved independently for mobile.</div>
        </div>}
        <RevisionPanel rows={revisions} message={revisionMessage} onSave={()=>{try{if(isAtlantis)exportAtlantisProject(project);setRevisions(saveRevision(projectId,snapshotVisual(project,isAtlantis)));setRevisionMessage("Visual snapshot saved locally.");}catch(e){setRevisionMessage(e.message);}}} onRestore={r=>{try{const next=restoreVisual(project,r.visual,isAtlantis);if(isAtlantis)exportAtlantisProject(next);commit(next);setSelection(next.layers.some(l=>l.id===selection)?selection:next.layers[0]?.id);setRevisionMessage("Snapshot restored to local draft.");}catch(e){setRevisionMessage(e.message);}}} onDelete={id=>{try{setRevisions(deleteRevision(projectId,id));setRevisionMessage("Snapshot deleted.");}catch(e){setRevisionMessage(e.message);}}}/>
      </aside>
    </div>}
    {tab === "audio" && <div className="simple-workspace">
      <div className="workspace-intro"><div><h2>Audio Studio</h2><p>Upload local sample tracks and tune mix levels. Assets and triggers will connect to the runtime later.</p></div><span className="soft-tag">BROWSER-LOCAL PREVIEW</span></div>
      <div className="audio-list">{project.audio.map(t => <section className="audio-track soft-panel" key={t.id}><div className="audio-title"><Music2 size={18}/><strong>{t.name}</strong><span>{t.muted ? "Muted" : t.volume + "%"}</span><Button title={t.muted ? "Unmute" : "Mute"} onClick={() => patchAudio(t.id, { muted: !t.muted })}>{t.muted ? <VolumeX size={17}/> : <Volume2 size={17}/>}</Button></div>
        <label className="range-field"><span>Volume</span><input type="range" min={0} max={100} value={t.volume} onChange={e => patchAudio(t.id, { volume: int(e.target.value) })}/></label>
        <input type="file" accept="audio/*" aria-label={"Upload " + t.name} onChange={e => triggerAudio(t.id, e.target.files?.[0])}/>
        {audioFiles[t.id] ? <audio ref={el => { audioRefs.current[t.id] = el; }} controls src={audioFiles[t.id]}/> : <div className="subtle-label">No audio uploaded for preview.</div>}
      </section>)}</div>
    </div>}
    {!isNewVisual && tab === "economy" && <div className="simple-workspace economy-workspace">
      <div className="workspace-intro"><div><h2>Economy & Math Lab</h2><p>Keep draft game parameters separate from visuals. These are not certified mathematical outcomes.</p></div><span className="soft-tag danger"><AlertTriangle size={14}/> NOT VERIFIED</span></div>
      <section className="economy-card soft-panel"><GroupTitle>DRAFT GAME CONFIGURATION</GroupTitle><div className="economy-fields">
        <Field label="Minimum bet" type="number" min={1} value={project.economy.minBet} onChange={v => patch("economy", { minBet: v })}/>
        <Field label="Maximum bet" type="number" min={1} value={project.economy.maxBet} onChange={v => patch("economy", { maxBet: v })}/>
        <Field label="Reels" type="number" min={1} value={project.economy.reels} onChange={v => patch("economy", { reels: v })}/>
        <Field label="Rows" type="number" min={1} value={project.economy.rows} onChange={v => patch("economy", { rows: v })}/>
        <Field label="Paylines" type="number" min={1} value={project.economy.paylines} onChange={v => patch("economy", { paylines: v })}/>
        <Field label="Target RTP (%)" type="number" min={0} max={100} step={.1} value={project.economy.targetRtp} onChange={v => patch("economy", { targetRtp: v })}/>
      </div></section>
      <section className="economy-notice soft-panel"><AlertTriangle size={24}/><div><strong>Simulation not connected</strong><p>Target RTP is a design target, not measured RTP. No math model, RNG audit, or simulated-spin proof exists in this V1 editor. Production approval is blocked until independent math, security, wallet and performance tests pass.</p></div></section>
      <button className="secondary-button" onClick={() => downloadBlob(new Blob([JSON.stringify(project.economy, null, 2)], { type: "application/json" }), "xdplay-economy-draft.json")}><Download size={15}/> Export draft configuration</button>
    </div>}
    {tab === "brand" && <BrandPage brand={project.brand} updateBrand={(key, v) => patch("brand", { [key]: v })} isAtlantis={isAtlantis}/>}
    <footer className="app-status"><span><span className="status-dot"/> Studio V1 · isolated branch</span><span>{tab === "visual" ? device + " canvas · " + canvas.zoom + "% zoom" : names[tab]} </span><span>Browser-local draft · {window.location.hostname.endsWith(".up.railway.app") ? "Railway staging" : "Local preview"}</span></footer>
  </div>;
}
export default App;
