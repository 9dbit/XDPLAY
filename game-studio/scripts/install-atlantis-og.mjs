import {readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync} from "node:fs";
import {resolve,dirname,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const source=process.argv[2];
if(!source||!existsSync(source))throw new Error("Usage: node scripts/install-atlantis-og.mjs <approved JPEG file>");
const data=readFileSync(source);
const hash=createHash("sha256").update(data).digest("hex");
const expected="40b9ca258df19ceb1b4e342d74efb8183002ee855aa53c0367bd5a2821afb35b";
assert.equal(hash,expected,"Not the exact approved Atlantis OG JPEG; refusing substitution.");
assert.equal(data.readUInt16BE(0),0xffd8,"Expected JPEG");
let dimensions=null;
for(let i=2;i<data.length-8;){
 if(data[i++]!==255)throw Error("Invalid JPEG marker");
 while(data[i]===255)i++;
 const marker=data[i++];
 if(marker===0xda||marker===0xd9)break;
 if(marker===1||(marker>=0xd0&&marker<=0xd7))continue;
 const len=data.readUInt16BE(i);
 if([0xc0,0xc1,0xc2,0xc3].includes(marker)){dimensions=[data.readUInt16BE(i+5),data.readUInt16BE(i+3)];break;}
 if(len<2)throw Error("Invalid JPEG segment");
 i+=len;
}
assert.deepEqual(dimensions,[1600,1600]);
const assetPath="/og/empire-of-atlantis.jpg";
const read=x=>readFileSync(resolve(root,x),"utf8");
const write=(x,s)=>writeFileSync(resolve(root,x),s);
const catalog=JSON.parse(read("src/presets/atlantis-assets.json"));
const previous=catalog.assets.find(x=>x.path==="/og/empire-of-atlantis.png");
assert.ok(previous,"Existing OG fallback missing from asset catalog");
const config={url:assetPath,filename:"og-telegram.jpg",width:1600,height:1600,mime:"image/jpeg",sha256:hash,approved:true};
let html=read("index.html").replace(/\/og\/empire-of-atlantis\.(png|jpg)/g,assetPath).replace(/(property="og:image:type" content=")image\/(png|jpeg)"/,'$1image/jpeg"');
// Avoid ambiguous numbered replacement syntax by matching the full attributes explicitly.
html=html.replace(/<meta property="og:image:width"[^>]*>/,'<meta property="og:image:width" content="1600" />').replace(/<meta property="og:image:height"[^>]*>/,'<meta property="og:image:height" content="1600" />');
assert.ok(html.includes('property="og:image:width" content="1600"')&&html.includes('property="og:image:height" content="1600"')&&html.includes('property="og:image:type" content="image/jpeg"'));
const target=resolve(root,"public/og/empire-of-atlantis.jpg");
mkdirSync(dirname(target),{recursive:true});writeFileSync(target,data);
if(!catalog.assets.some(x=>x.sha256===hash))catalog.assets.push({id:hash.slice(0,16),sha256:hash,name:"Empire of Atlantis Approved Open Graph",filename:basename(target),path:assetPath,category:"branding",type:"jpg",bytes:data.length,width:1600,height:1600,alpha:false,aliases:[]});
catalog.uniqueCount=catalog.assets.length;
catalog.assets.sort((a,b)=>a.category.localeCompare(b.category)||a.name.localeCompare(b.name));
write("src/presets/atlantis-assets.json",JSON.stringify(catalog,null,2)+"\n");
write("src/presets/atlantis-og.json",JSON.stringify(config,null,2)+"\n");
write("index.html",html);
console.log("APPROVED_OG_INSTALLED",hash,dimensions.join("x"),data.length);
