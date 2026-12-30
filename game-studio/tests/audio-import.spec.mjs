import {test,expect} from '@playwright/test';
import path from 'node:path';
const base=process.env.STUDIO_TEST_URL||'http://127.0.0.1:5173';
const audio=path.resolve('public/audio-library/whoosh-379079.mp3'),click=path.resolve('public/audio-library/ui-button-click-147358.mp3');
test.use({launchOptions:{executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--no-sandbox']},viewport:{width:1440,height:1000}});
test.beforeEach(async({page})=>{await page.route('https://core.xd-play.com/**',r=>r.fulfill({json:{id:'baseline',css:'',nodes:[],document:null},headers:{'Access-Control-Allow-Origin':'*'}}));});
for(const game of ['uno-luck','mahjong-wild','skygate-5000','empire-of-atlantis','legend-ball-x1000'])test(game+': file import, real decoding, playback, mixer and bundle round trip',async({page})=>{
 await page.goto(base+'/?workspace=native-layout&game='+game);await page.getByRole('button',{name:'Audio Studio',exact:true}).click();
 await page.getByLabel('Import audio files').setInputFiles(audio);
 await expect(page.getByText('Audio imported and decoded.',{exact:false}).first()).toBeVisible();const track=page.locator('.studio-track').first(),el=track.locator('audio');
 await expect.poll(()=>el.evaluate(a=>a.duration)).toBeGreaterThan(2);
 await track.getByRole('button',{name:'Loop',exact:true}).click();await track.getByRole('button',{name:'Play track',exact:true}).click();
 await expect.poll(()=>el.evaluate(a=>!a.paused&&a.currentTime>0)).toBe(true);
 await track.getByRole('button',{name:'Mute',exact:true}).click();expect(await el.evaluate(a=>a.muted)).toBe(true);
 await track.getByLabel('Playback speed').selectOption('1.5');expect(await el.evaluate(a=>a.playbackRate)).toBe(1.5);
 await track.getByRole('button',{name:'Stop track'}).click();expect(await el.evaluate(a=>a.paused&&a.currentTime===0)).toBe(true);
 await track.getByLabel('Trim start (s)').fill('0.1');await track.getByLabel('Trim end (s)').fill('0.5');await track.getByRole('button',{name:'Play track',exact:true}).click();
 await expect.poll(()=>el.evaluate(a=>!a.paused&&a.currentTime>=.1&&a.currentTime<=.8)).toBe(true);
 await page.getByLabel('Replace whoosh-379079.mp3').setInputFiles(click);await expect.poll(()=>el.evaluate(a=>a.duration)).toBeLessThan(1);await expect(track.getByRole('button',{name:'Play track',exact:true})).toBeVisible();expect(await el.evaluate(a=>a.paused)).toBe(true);
 // Broken imports are atomic and do not discard the current valid track.
 await page.getByLabel('Import audio files').setInputFiles({name:'broken.mp3',mimeType:'audio/mpeg',buffer:Buffer.from('not audio')});await expect(page.getByText('Unsupported or damaged audio.',{exact:false}).first()).toBeVisible();await expect(page.locator('.studio-track')).toHaveCount(1);
 await page.getByLabel('Import audio files').setInputFiles({name:'truncated.mp3',mimeType:'audio/mpeg',buffer:Buffer.from('ID3'+'x'.repeat(80))});await expect(page.getByText('This browser cannot decode this audio file.',{exact:false}).first()).toBeVisible();await expect(page.locator('.studio-track')).toHaveCount(1);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export Bundle',exact:true}).click();const d=await download;const f=await d.path();
 await track.getByRole('button',{name:'Remove track'}).click();await expect(page.locator('.studio-track')).toHaveCount(0);
 const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Choose File',exact:true}).click();await (await chooser).setFiles(f);await page.getByRole('button',{name:'Audio Studio',exact:true}).click();await expect(page.locator('.studio-track')).toHaveCount(1);expect(await page.locator('.studio-track audio').getAttribute('src')).toMatch(/^data:audio\/mpeg;base64,/);
});
test('existing Atlantis: replacement, undo, repeated file and rejected import preserve original layers',async({page})=>{
 await page.goto(base+'/?game=empire-of-atlantis');await page.getByRole('button',{name:'Audio Studio',exact:true}).click();
 await page.getByLabel('Upload Spin Start',{exact:true}).setInputFiles(audio);await expect(page.getByText('Audio imported and decoded.',{exact:false})).toBeVisible();const track=page.locator('.audio-track').filter({has:page.getByLabel('Upload Spin Start',{exact:true})}).locator('.studio-track');
 await track.getByRole('button',{name:'Play track',exact:true}).click();await expect.poll(()=>track.locator('audio').evaluate(a=>!a.paused&&a.currentTime>0)).toBe(true);
 await page.getByLabel('Upload Spin Start',{exact:true}).setInputFiles(click);await expect.poll(()=>track.locator('audio').evaluate(a=>a.duration)).toBeLessThan(1);expect(await track.locator('audio').evaluate(a=>a.paused)).toBe(true);
 await page.getByRole('button',{name:'Undo',exact:true}).click();await expect.poll(()=>track.locator('audio').evaluate(a=>a.duration)).toBeGreaterThan(2);
 await page.getByLabel('Upload Spin Start',{exact:true}).setInputFiles({name:'broken.mp3',mimeType:'audio/mpeg',buffer:Buffer.from('not audio')});await expect(page.getByText('Unsupported or damaged audio.',{exact:false})).toBeVisible();await expect.poll(()=>track.locator('audio').evaluate(a=>a.duration)).toBeGreaterThan(2);
});
test('library effects load and decode from bundled files',async({page})=>{
 await page.goto(base+'/?game=uno-luck');await page.getByRole('button',{name:'Audio Studio',exact:true}).click();await page.getByText('Sound effect library · 3 effects',{exact:true}).click();
 for(const name of ['UI Button Click','Spin transition · Whoosh','Coin feedback · Coin Drop']){await page.getByRole('button',{name:'Add '+name,exact:true}).click();await expect(page.locator('.studio-track').last().getByLabel('Track name')).toHaveValue(name);await expect.poll(()=>page.locator('.studio-track audio').last().evaluate(a=>a.duration)).toBeGreaterThan(0);}
 await expect(page.locator('.studio-track')).toHaveCount(3);
});
