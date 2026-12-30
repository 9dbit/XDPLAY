// The existing editor keeps its native audio slots and brand-export fields.
// Only uploaded tracks enter the independent publication channel.
export const publicationTrackId=id=>id.length<6?'track_'+id:id;
export function existingMediaProject(project){
 const audio=project.audio.filter(t=>typeof t.src==='string'&&t.src.startsWith('data:audio/')).map(t=>({id:publicationTrackId(t.id),name:t.name,src:t.src,volume:t.volume??100,muted:!!t.muted,solo:!!t.solo,loop:!!t.loop,rate:t.rate??1,start:t.start??0,end:t.end??0}));
 const b=project.brand;
 return {id:project.studioMediaId,name:project.name,game:project.gameId,workspace:{audio,brand:{name:b.name||project.name,description:b.description||'',url:b.publicUrl||'',accent:b.color||'#0d99ff'}}};
}
export function restoreExistingAudio(current,tracks){
 const next=tracks.map(t=>({...t,id:current.find(a=>publicationTrackId(a.id)===t.id)?.id||t.id}));
 return [...current.filter(t=>!t.src?.startsWith('data:audio/')&&!next.some(n=>n.id===t.id)),...next];
}
