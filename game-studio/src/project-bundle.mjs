import {format,validateProject} from './project-model.mjs';
import {LEGACY_FORMAT,validateExisting} from './legacy-project.mjs';

// Keep both existing file formats readable. Opening a file never publishes it.
export function decodeProjectBundle(raw){
 const p=raw?.project||raw;
 if(raw?.format===LEGACY_FORMAT||p?.gameId==='empire-of-atlantis'&&Array.isArray(p.layers))
  return {kind:'existing',game:'empire-of-atlantis',project:validateExisting(p)};
 if(p?.format===format){
  const project=validateProject(p);
  return {kind:'adapter',game:project.game,project,checkpoints:Array.isArray(raw.checkpoints)?raw.checkpoints:[]};
 }
 throw Error('Choose an existing Studio .xdstudio or JSON project bundle.');
}
export function canonicalStudioURL(href,game){
 const u=new URL(href);u.searchParams.delete('workspace');u.searchParams.set('game',game);return u;
}
