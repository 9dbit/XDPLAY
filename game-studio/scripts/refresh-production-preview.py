from pathlib import Path
import json, re, hashlib

import argparse
parser=argparse.ArgumentParser(description='Build Studio presentation adapters from reviewed production source files; never writes to games.')
parser.add_argument('source_directory',type=Path)
args=parser.parse_args()
live=args.source_directory
studio=Path(__file__).resolve().parents[1]
out = studio / 'src' / 'production-preview'
out.mkdir(exist_ok=True)
games = ['uno-luck','mahjong-wild','skygate-5000','empire-of-atlantis','legend-ball-x1000']
origins = ['https://uno.xd-play.com/play/','https://mahjong.xd-play.com/play/','https://skygate.xd-play.com/play/','https://atlantis.xd-play.com/play/','https://legendball.xd-play.com/play/']
metadata = {}
previews = {}
for game,origin in zip(games,origins):
    html=(live/(game+'.html')).read_text()
    previews[game]=html
    metadata[game]={'origin':origin,'captured_at':'2026-12-31','html_sha256':hashlib.sha256(html.encode()).hexdigest(),'sources':[]}
(studio/'src/native-previews.json').write_text(json.dumps(previews,ensure_ascii=False,separators=(',',':'))+'\n')

prefix='''// Production presentation code, scoped to the isolated preview document.
// Game bootstrap, accounts, wallet, outcomes and network clients are excluded.
export default function install(document, window) {
const location=window.location, navigator=window.navigator;
const matchMedia=window.matchMedia.bind(window), getComputedStyle=window.getComputedStyle.bind(window);
const ResizeObserver=window.ResizeObserver, MutationObserver=window.MutationObserver, Image=window.Image, Event=window.Event;
const requestAnimationFrame=window.requestAnimationFrame.bind(window), cancelAnimationFrame=window.cancelAnimationFrame.bind(window);
const setTimeout=window.setTimeout.bind(window),clearTimeout=window.clearTimeout.bind(window);
const addEventListener=window.addEventListener.bind(window);
const innerHeight=window.innerHeight,innerWidth=window.innerWidth;
'''
def module(name, files, transform=None):
    code='\n'.join((live/f).read_text() for f in files)
    if transform: code=transform(code)
    (out/(name+'.js')).write_text(prefix+code+'\n}\n')
    return [{'file':f,'sha256':hashlib.sha256((live/f).read_bytes()).hexdigest()} for f in files]
def layout(code):
    start=code.index('window.SkygateApplyLayout=')
    end=code.index('window.SkygateSyncChrome',start)
    return code[start:end]
metadata['empire-of-atlantis']['sources']+=module('atlantis-layout',['atlantis-release.js'],layout)
metadata['skygate-5000']['sources']+=module('skygate-layout',['skygate-release.js'],layout)
metadata['empire-of-atlantis']['sources']+=module('atlantis-refinement',['empire-of-atlantis-atlantis-refinement.js'],lambda c:c.replace("typeof globalThis!=='undefined'?globalThis:this","window"))
for game in ['empire-of-atlantis','skygate-5000','legend-ball-x1000']:
    metadata[game]['sources']+=module(game+'-reels',[game+'-reels.js'])
metadata['legend-ball-x1000']['sources']+=module('legend-layout',['legend-ball-x1000-legend_raster-layout.js','legend-ball-x1000-legend_curated-v9.js','legend-ball-x1000-legend_unified-v10.js','legend-ball-x1000-legend_art.js'])
metadata['mahjong-wild']['sources']+=module('mahjong-layout',['mahjong-wild-_assets_fullframe-v086_layout.js'])
metadata['uno-luck']['sources']+=module('uno-wheel',['uno-luck-_assets_art_ledwheel.js'])

# Only presentation data is retained from native game project documents.
def presentation(p):
    return {k:p[k] for k in ['presentation','stage','layers','grid','spinMotion'] if k in p} | {'math':{'reference_rules':True}}
atl=json.loads((live/'atlantis-release.json').read_text())
sky=json.loads(re.search(r'=\s*(\{.*\})\s*;', (live/'skygate-5000.js').read_text(),re.S)[1])
legend=json.loads(re.search(r'=\s*(\{.*\})\s*;', (live/'legend-ball-x1000-legend_default-project.js').read_text(),re.S)[1])
data={'empire-of-atlantis':{'id':atl['id'],'project':presentation(atl['project']),'overrides':atl.get('overrides',{})},'skygate-5000':{'id':'restored-presentation-20261227','project':presentation(sky['project']),'overrides':sky['overrides']},'legend-ball-x1000':{'id':legend['ui']['revision'],'project':presentation(legend),'overrides':{}}}
(out/'baselines.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
for game in games: metadata[game]['presentation']=data.get(game,{}).get('id','native-dom')
(out/'manifest.json').write_text(json.dumps(metadata,indent=2)+'\n')

uno=(live/'uno-luck-_assets_orbit.js').read_text()
card=uno[uno.index('function symbol('):uno.index('function resetRing')]
(out/'uno-cards.js').write_text('export function createCards(document){const COLORS=["red","blue","yellow","green"];\n'+card+'\nreturn htmlCard;\n}\n')
mahjong=(live/'mahjong-game.js').read_text()
tile=mahjong[mahjong.index('  function tile('):mahjong.index('  async function preparedRender')]
demo=re.search(r'  const demo=.*?;\n',mahjong)[0]
(out/'mahjong-board.js').write_text('''export function mountBoard(document, window){
const $=id=>document.getElementById(id),Image=window.Image;
const assets='/assets/approved-v082/',tileAssets='/assets/portrait-v085/';
const tileUrl=t=>`${tileAssets}tiles/${t.symbol}-${t.enhanced?'gold':'normal'}.webp`;
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
'''+demo+tile+'\nrender(demo);\n}\n')
print('Prepared five production presentation sources; no wallet or game bootstrap included.')
