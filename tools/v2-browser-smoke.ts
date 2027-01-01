import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openChromePage} from './chrome-cdp.ts';
import {startNextTestServer,BROWSER_RUNTIME_FIXTURE,MANUAL_SAVE_FIXTURE} from './next-test-server.ts';
import {GAMES} from '../packages/catalog/src/index.ts';
const STAR_GAME_ID=GAMES[1].gameId;

const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function main(){
  const profile=await mkdtemp(join(tmpdir(),'slopboy-v2-browser-'));
  const server=await startNextTestServer();
  const port=server.port;
  let browser:Awaited<ReturnType<typeof openChromePage>>|undefined;
  try{
    browser=await openChromePage('http://127.0.0.1:'+port+'/play/tiny-catcher',join(profile,'chrome'));
    const evalJs=browser.evaluate;
    const deadline=Date.now()+15000;
    let booted=false;
    while(Date.now()<deadline){
      const info=await evalJs("JSON.stringify({ready:!!document.querySelector('.v2-led.on'),canvas:!!document.querySelector('.v2-display canvas'),error:document.querySelector('.v2-status')?.textContent||''})");
      const state=JSON.parse(String(info));
      if(state.ready&&state.canvas){booted=true;break;}
      if(state.error.includes('Game stopped'))throw Error('V2 playback error: '+state.error);
      await sleep(150);
    }
    if(!booted)throw Error('Canonical player runtime did not become ready');
    if(await evalJs("!!document.querySelector('[data-testid=\"open-game-saves\"]')")===true)throw Error('No-save game exposed progress controls');
    const firstPath=String(await evalJs('location.pathname'));
    if(firstPath!=='/play/'+GAMES[0].gameId)throw Error('Legacy slug bookmark did not redirect to canonical game UUID: '+firstPath);
    const dimensions=String(await evalJs("document.querySelector('.v2-display canvas').width+'x'+document.querySelector('.v2-display canvas').height"));
    if(dimensions!=='160x144')throw Error('Incorrect hardware resolution '+dimensions);
    const headerFooter=await evalJs("document.querySelectorAll('.sb-v2-header').length===1 && document.querySelectorAll('.sb-v2-footer').length===1");
    if(headerFooter!==true)throw Error('Shared V2 header and footer missing or duplicated');
    const sharedBrand=String(await evalJs("document.querySelector('.sb-v2-brand').getAttribute('href')"));
    if(sharedBrand!=='/')throw Error('Shared brand must point to the devices home');
    const quickTrigger=await evalJs("!!document.querySelector('.v2-change-game') && !!document.querySelector('.v2-full-library-link')");
    if(quickTrigger!==true)throw Error('Player must provide in-place cartridge selection and full library');
    if(Number(await evalJs("document.querySelectorAll('.v2-cartridge-strip, .v2-header').length"))!==0)
      throw Error('Duplicated legacy V2 game header still visible');
    await evalJs("document.querySelector('.sb-v2-theme-toggle').click();true");
    await sleep(350);
    const sharedLight=await evalJs("document.querySelector('.sb-v2-shell').dataset.v2Theme==='light'&&document.querySelector('.v2-player').dataset.v2Theme==='light'");
    if(sharedLight!==true)throw Error('Shared theme did not propagate into player without duplicate controls');
    let brandedButton='';
    for(let i=0;i<30;i++){
      brandedButton=String(await evalJs("getComputedStyle(document.querySelector('.sb-v2-theme-toggle')).backgroundColor"));
      if(brandedButton==='rgb(240, 238, 228)')break;
      await sleep(100);
    }
    if(brandedButton!=='rgb(240, 238, 228)')
      throw Error('Approved HeroUI light secondary surface missing: '+brandedButton);
    const brandedText=String(await evalJs("getComputedStyle(document.querySelector('.sb-v2-theme-toggle')).color"));
    if(brandedText!=='rgb(40, 68, 46)')throw Error('HeroUI theme toggle text must use Slopboy ink: '+brandedText);
    const duplicateTheme=await evalJs("!!document.querySelector('.v2-appearance-mode, .v2-theme-button')");
    if(duplicateTheme===true)throw Error('Redundant theme switches were not removed');

    const animation=await evalJs("!!document.querySelector('.v2-cartridge-entrant')&&!!document.querySelector('.v2-boot-screen')");
    if(animation!==true)throw Error('Cartridge insertion or real boot overlay is missing');
    // Verify gamepad analog input reaches the real pixel-v1 game, not merely the UI.
    // Chromium CI has no physical controller, so inject only the navigator Gamepad API.
    const locatePlayer=async()=>{
      const result=await evalJs(`(()=>{const canvas=document.querySelector('.v2-display canvas');
        if(!canvas)return -1;
        const pixels=canvas.getContext('2d').getImageData(0,131,160,1).data;
        for(let x=0;x<160;x++){const i=x*4;if(pixels[i]===32&&pixels[i+1]===59&&pixels[i+2]===51)return x;}
        return -1;})()`);
      return Number(result);
    };
    let beforePad=-1;
    for(let i=0;i<16;i++){beforePad=await locatePlayer();if(beforePad>=0)break;await sleep(60);}
    if(beforePad<0)throw Error('Cannot locate live Tiny Catcher sprite before analog input');
    await evalJs("Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[{buttons:Array.from({length:16},()=>({pressed:false})),axes:[1,0]}]});true");
    await sleep(750);
    const afterPad=await locatePlayer();
    await evalJs("delete navigator.getGamepads;true");
    if(afterPad<beforePad+18)throw Error('Gamepad analog input did not move the actual sprite: '+beforePad+' -> '+afterPad);
    const initial=String(await evalJs("document.querySelector('.v2-display canvas').toDataURL()"));
    await evalJs("window.__frame=document.querySelector('.v2-isolated-frame');window.dispatchEvent(new KeyboardEvent('keydown',{code:'ArrowRight',bubbles:true}));true");
    await sleep(900);
    await evalJs("window.dispatchEvent(new KeyboardEvent('keyup',{code:'ArrowRight',bubbles:true}));true");
    const moved=String(await evalJs("document.querySelector('.v2-display canvas').toDataURL()"));
    if(initial===moved)throw Error('Real game framebuffer did not change on player input');
    const canvasTintBefore=String(await evalJs("JSON.stringify(Array.from(document.querySelector('.v2-display canvas').getContext('2d').getImageData(1,1,1,1).data).slice(0,3))"));
    await evalJs("document.querySelectorAll('.v2-palettes button')[1].click();true");
    await sleep(180);
    const canvasTintAfter=String(await evalJs("JSON.stringify(Array.from(document.querySelector('.v2-display canvas').getContext('2d').getImageData(1,1,1,1).data).slice(0,3))"));
    if(canvasTintBefore===canvasTintAfter)throw Error('LCD selection did not recolor the actual framebuffer');
    const pal=await evalJs("document.querySelectorAll('.v2-palettes button')[1].getAttribute('aria-pressed')");
    if(pal!=='true')throw Error('LCD palette did not change');
    const finishBefore=String(await evalJs("getComputedStyle(document.querySelector('.v2-device-stage')).getPropertyValue('--v2-shell')"));
    await evalJs("document.querySelectorAll('.v2-swatches button')[2].click();true");
    const finishAfter=String(await evalJs("getComputedStyle(document.querySelector('.v2-device-stage')).getPropertyValue('--v2-shell')"));
    if(finishBefore===finishAfter)throw Error('Shell swatch did not change hardware finish');
    const skin=await evalJs("document.querySelectorAll('.v2-swatches button')[2].getAttribute('aria-pressed')");
    if(skin!=='true')throw Error('Shell finish did not change');
    const fxNode=String(await evalJs("document.querySelector('.v2-display').classList.contains('fx-active')"));
    if(fxNode!=='true')throw Error('Classic LCD did not enable the real WebGL screen FX layer');
    const fxOutputBefore=String(await evalJs("document.querySelector('.v2-fx-output').toDataURL()"));
    await evalJs("document.querySelector('.v2-fx-presets button:nth-child(3)').click();true");
    await sleep(200);
    const fxOutputPhosphor=String(await evalJs("document.querySelector('.v2-fx-output').toDataURL()"));
    if(fxOutputBefore===fxOutputPhosphor)throw Error('Phosphor preset did not change the actual GPU output');
    await evalJs("document.querySelector('.v2-fx-details summary').click();true");
    await evalJs("const slider=document.querySelector('#v2-fx-glow');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'92');slider.dispatchEvent(new Event('input',{bubbles:true}));true");
    await sleep(150);
    const fxSetting=await evalJs("document.querySelector('#v2-fx-glow').value");
    if(String(fxSetting)!=='92')throw Error('Fine-tuning screen effect slider failed');
    const resetVisible=Boolean(await evalJs("!!document.querySelector('.v2-fx-reset')"));
    if(!resetVisible)throw Error('Custom preset reset control missing');
    const persisted=String(await evalJs("localStorage.getItem('slopboy:v2:screen-fx:v1')"));
    if(!persisted.includes('"glow":92'))throw Error('Screen settings were not persisted');
    await evalJs("document.querySelector('#v2-screen-refresh').value='20';document.querySelector('#v2-screen-refresh').dispatchEvent(new Event('change',{bubbles:true}));true");
    await sleep(100);
    if(String(await evalJs("JSON.parse(localStorage.getItem('slopboy:v2:screen-fx:v1')).refresh"))!=='20')
      throw Error('Display-only refresh cap preference not saved');
    await evalJs("document.querySelector('[aria-label=\"Screen effects\"]').click();true");
    const off=await evalJs("document.querySelector('[aria-label=\"Screen effects\"]').getAttribute('aria-checked')==='false'&&!document.querySelector('.v2-display').classList.contains('fx-active')");
    if(off!==true)throw Error('Complete screen FX bypass not working');
    const glassOff=await evalJs("getComputedStyle(document.querySelector('.v2-display-glass')).opacity");
    if(Number(glassOff)!==0)throw Error('Screen FX off must also bypass optical glass overlay');
    const rawStillAvailable=await evalJs("document.querySelector('.v2-raw-frame').getContext('2d').getImageData(0,0,1,1).data[3]===255");
    if(rawStillAvailable!==true)throw Error('Effect bypass broke the underlying frame');
    await evalJs("document.querySelector('.v2-fx-presets button:first-child').click();true");
    const clean=await evalJs("document.querySelector('.v2-display').classList.contains('fx-active')");
    if(clean!==false)throw Error('Clean pixels must bypass GPU layer');
    await evalJs("document.querySelector('.v2-controlbar button').click();true");
    const same=await evalJs("document.querySelector('.v2-device-stage').classList.contains('v2-game-mode')&&window.__frame===document.querySelector('.v2-isolated-frame')");
    if(same!==true)throw Error('Game mode restarted the live sandbox');
    await evalJs("document.querySelector('.v2-controlbar button:last-child').click();true");
    let restarted=false;
    const end=Date.now()+9000;
    while(Date.now()<end){
      const isOn=await evalJs("!!document.querySelector('.v2-led.on')&&window.__frame!==document.querySelector('.v2-isolated-frame')");
      if(isOn===true){restarted=true;break;}
      await sleep(150);
    }
    if(!restarted)throw Error('Restart failed to recover a fresh sandbox');
    // The quick shelf must not navigate to a separate library page just to choose a new game.
    const oldGameFrame=await evalJs("window.__frame=document.querySelector('.v2-isolated-frame');true");
    if(oldGameFrame!==true)throw Error('Current game iframe missing before cartridge swap');
    await evalJs("document.querySelector('.v2-change-game').click();true");
    const quickDeadline=Date.now()+6000;
    let quickVisible=false;
    while(Date.now()<quickDeadline){
      quickVisible=await evalJs("!!document.querySelector('.v2-quick-library-drawer')")===true;
      if(quickVisible)break;
      await sleep(130);
    }
    if(!quickVisible)throw Error('Quick cartridge Drawer never opened');
    const simultaneous=await evalJs("!!document.querySelector('.v2-led.on')&&window.__frame===document.querySelector('.v2-isolated-frame')");
    if(simultaneous!==true)throw Error('Opening quick cartridge Drawer restarted or paused the active runtime');
    let quickCount=0;
    for(let i=0;i<100;i++){quickCount=Number(await evalJs("document.querySelectorAll('.v2-quick-cartridge-list .v2-quick-cartridge').length"));if(quickCount===4)break;await sleep(100);}
    if(quickCount!==4)throw Error('Quick cartridge shelf must show database-published titles: '+quickCount);
    await evalJs(`document.querySelector('.v2-quick-cartridge[href="/play/${STAR_GAME_ID}"]').click();true`);
    const swappedDeadline=Date.now()+15000;
    let swapped=false;
    while(Date.now()<swappedDeadline){
      try{
        swapped=await evalJs(`location.pathname==='/play/${STAR_GAME_ID}' && !!document.querySelector('.v2-led.on') && document.querySelector('.v2-session-id strong')?.textContent==='Star Patrol' && window.__frame!==document.querySelector('.v2-isolated-frame')`)===true;
        if(swapped)break;
      }catch{/* Client navigation may briefly replace the execution context. */}
      await sleep(180);
    }
    if(!swapped)throw Error('New cartridge failed to boot in the same Play workspace after quick selection');
    const persistentHeader=await evalJs("document.querySelectorAll('.sb-v2-header').length===1 && document.querySelector('.sb-v2-shell').dataset.v2Theme==='light'");
    if(persistentHeader!==true)throw Error('Changing a cartridge lost the shared V2 header or theme');

    // Exercise the actual HeroUI mobile drawer on a device-width viewport.
    await browser.setViewport(390,844);
    await sleep(450);
    const mobileReady=await evalJs("window.matchMedia('(max-width:760px)').matches && getComputedStyle(document.querySelector('.v2-mobile-settings')).display!=='none'");
    if(mobileReady!==true)throw Error('Mobile settings trigger not visible');
    await evalJs("document.querySelector('.v2-mobile-settings').click();true");
    let drawerOpen=false;
    const drawerDeadline=Date.now()+5000;
    while(Date.now()<drawerDeadline){
      drawerOpen=await evalJs("!!document.querySelector('.v2-mobile-drawer')")===true;
      if(drawerOpen)break;
      await sleep(150);
    }
    if(!drawerOpen)throw Error('HeroUI mobile device settings drawer failed to open');
    const liveDuringSettings=await evalJs("!!document.querySelector('.v2-led.on')&&!!document.querySelector('.v2-isolated-frame')");
    if(liveDuringSettings!==true)throw Error('Opening mobile drawer interrupted live cartridge');
    // Back to game library: real curated cartridges, not a header game strip.
    await evalJs("window.location.assign('/library');true");
    let libraryReady=false;
    const libraryDeadline=Date.now()+12000;
    while(Date.now()<libraryDeadline){
      try{
        libraryReady=await evalJs("!!document.querySelector('.v2-cart-grid')&&!!document.querySelector('.v2-library-game')")===true;
        if(libraryReady)break;
      }catch{/* Navigation can replace execution context. */}
      await sleep(180);
    }
    if(!libraryReady)throw Error('Library route failed to render');
    const libraryPaths=JSON.parse(String(await evalJs("JSON.stringify(Array.from(document.querySelectorAll('.v2-cart-grid .v2-library-game .v2-cartridge-link')).map(link=>new URL(link.href).pathname))"))) as string[];
    const expectedLibraryPaths=[...GAMES.map(game=>'/play/'+game.gameId),'/play/'+BROWSER_RUNTIME_FIXTURE.gameId];
    const missingLibraryPaths=expectedLibraryPaths.filter(path=>!libraryPaths.includes(path));
    if(missingLibraryPaths.length>0)throw Error('Database-backed library fixtures missing: '+missingLibraryPaths.join(', ')+' (found '+libraryPaths.length+' database-backed cartridges)');
    if(new Set(libraryPaths).size!==libraryPaths.length)throw Error('Database-backed library contains duplicate cartridge entries');
    if(libraryPaths.length<expectedLibraryPaths.length)throw Error('Database-backed library returned fewer entries than its required fixtures');
    const librarySharedChrome=await evalJs("document.querySelectorAll('.sb-v2-header').length===1&&document.querySelectorAll('.sb-v2-footer').length===1&&!document.querySelector('.v2-library-header,.v2-library-footer')");
    if(librarySharedChrome!==true)throw Error('Library incorrectly rendered a duplicated local header or footer');
    let lightPersisted=false;
    const themeReloadDeadline=Date.now()+5000;
    while(Date.now()<themeReloadDeadline){
      lightPersisted=await evalJs("document.querySelector('.sb-v2-shell').dataset.v2Theme==='light'&&document.querySelector('.v2-library').dataset.v2Theme==='light'")===true;
      if(lightPersisted)break;
      await sleep(120);
    }
    if(!lightPersisted)throw Error('One shared theme did not persist after rehydration on library navigation');
    const libraryHeroControl=String(await evalJs("getComputedStyle(document.querySelector('.v2-library-actions button.sb-control')).color"));
    if(libraryHeroControl!=='rgb(40, 68, 46)')throw Error('HeroUI library button is not Slopboy light theme: '+libraryHeroControl);

    const libraryStats=await evalJs("JSON.parse(localStorage.getItem('slopboy:v2:history:v2:"+GAMES[0].gameId+"')||'{}').launches>=1");
    if(libraryStats!==true)throw Error('Real game launch was not recorded locally');
    const cloudStatus=String(await evalJs("document.querySelector('.v2-cloud-state')?.textContent||''"));
    if(!cloudStatus.includes('Not connected'))throw Error('Cloud saves must not claim unsupported sync');
    // A real IndexedDB / localStorage upgrade with historical names, not a mock driver.
    const circuit=GAMES[2];
    const legacySave='save-v1:slopboy-1000@0.1.0:'+circuit.legacySlug;
    const uuidSave='save-v2:slopboy-1000@0.1.0:'+circuit.gameId;
    const oldBackup='slopboy:local-backup:v1:slopboy-1000:'+circuit.legacySlug+':2';
    const uuidBackup='slopboy:local-backup:v2:slopboy-1000:'+circuit.gameId+':2';
    const gameProgress=JSON.stringify({version:1,tiles:[1,2,3,4,5,6,7,0,8],seed:4242});
    const backupValue=JSON.stringify({createdAt:2468,save:gameProgress});
    const oldHistory='slopboy:v2:history:v1:'+circuit.legacySlug;
    const newHistory='slopboy:v2:history:v2:'+circuit.gameId;
    await evalJs(`localStorage.setItem(${JSON.stringify(oldHistory)},${JSON.stringify(JSON.stringify({gameId:circuit.legacySlug,launches:7,activeMs:1234,lastPlayedAt:2468}))});true`);
    await evalJs(`(function(){
      window.__seedStatus='pending';
      const req=indexedDB.open('slopboy-local-saves',1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('cartridges'))req.result.createObjectStore('cartridges');};
      req.onerror=()=>window.__seedStatus='error';
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction('cartridges','readwrite'),store=tx.objectStore('cartridges');
        store.put(${JSON.stringify(gameProgress)},${JSON.stringify(legacySave)});
        store.put(${JSON.stringify(backupValue)},${JSON.stringify(oldBackup)});
        tx.oncomplete=()=>{db.close();window.__seedStatus='done';};
        tx.onerror=()=>window.__seedStatus='error';
      };
    })();true`);
    let seeded=false;
    for(let i=0;i<80;i++){
      if(await evalJs("window.__seedStatus")==='done'){seeded=true;break;}
      await sleep(60);
    }
    if(!seeded)throw Error('Could not seed legacy IndexedDB autosave and backup for real Chrome test');
    await evalJs('window.location.reload();true');
    let migratedHistory=false;
    for(let i=0;i<120;i++){
      try{
        migratedHistory=await evalJs(`JSON.parse(localStorage.getItem(${JSON.stringify(newHistory)})||'{}').launches===7
          && document.querySelectorAll('.v2-library-game').length===4`)===true;
        if(migratedHistory)break;
      }catch{}
      await sleep(80);
    }
    if(!migratedHistory)throw Error('Guest play history did not recover from legacy slug after reload');
    await evalJs(`document.querySelector('.v2-library-actions button[aria-controls="v2-save-${circuit.gameId}"]').click();true`);
    let foundBackup=false;
    for(let i=0;i<80;i++){
      foundBackup=await evalJs("document.querySelectorAll('.v2-local-slot').length===1")===true;
      if(foundBackup)break;
      await sleep(60);
    }
    if(!foundBackup)throw Error('Legacy local backup not visible in UUID library after migration');
    await evalJs(`window.location.assign('/play/${circuit.gameId}');true`);
    let circuitBoot=false;
    for(let i=0;i<180;i++){
      try{
        circuitBoot=await evalJs(`location.pathname==='/play/${circuit.gameId}'&&!!document.querySelector('.v2-led.on')`)===true;
        if(circuitBoot)break;
      }catch{}
      await sleep(80);
    }
    if(!circuitBoot)throw Error('Circuit Slide did not boot via UUID route');
    await evalJs(`(function(){
      window.__migrationStatus='pending';
      const req=indexedDB.open('slopboy-local-saves',1);
      req.onerror=()=>window.__migrationStatus='error';
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction('cartridges','readonly'),store=tx.objectStore('cartridges');
        const keys=${JSON.stringify([legacySave,uuidSave,oldBackup,uuidBackup])};
        const values={};
        for(const key of keys)store.get(key).onsuccess=e=>values[key]=e.target.result;
        tx.oncomplete=()=>{db.close();window.__migrationData=JSON.stringify(values);window.__migrationStatus='done';};
        tx.onerror=()=>window.__migrationStatus='error';
      };
    })();true`);
    let snapshot:null|string=null;
    for(let i=0;i<80;i++){
      if(await evalJs("window.__migrationStatus")==='done'){
        snapshot=String(await evalJs("window.__migrationData"));break;
      }
      await sleep(60);
    }
    if(!snapshot)throw Error('Could not read migrated IndexedDB keys');
    const values=JSON.parse(snapshot) as Record<string,string>;
    const migratedSave=JSON.parse(values[uuidSave]||'null') as {format?:string;gameId?:string;data?:string}|null;
    if(values[legacySave]!==gameProgress||values[oldBackup]!==backupValue||values[uuidBackup]!==backupValue
      ||migratedSave?.format!=='slopboy-save-v2'||migratedSave.gameId!==circuit.gameId||migratedSave.data!==gameProgress)
      throw Error('Guest autosave or backup was not copied exactly and non-destructively to UUID identity');
    // Named slot acceptance on the actual browser and IndexedDB. Existing legacy bytes stay intact.
    const waitSave=async(expression:string,message:string)=>{
      for(let i=0;i<160;i++){try{if(await evalJs(expression)===true)return;}catch{}await sleep(80);}
      throw Error(message);
    };
    await waitSave("!!document.querySelector('[data-testid=open-game-saves]')&&!document.querySelector('[data-testid=open-game-saves]').disabled",'Save manager trigger unavailable');
    await evalJs("document.querySelector('[data-testid=open-game-saves]').click();true");
    await waitSave("!!document.querySelector('[data-testid=new-playthrough]')",'Save manager did not list local slots');
    await evalJs("document.querySelector('[data-testid=new-playthrough]').click();true");
    await waitSave("!!document.querySelector('[data-testid=confirm-new-game]')",'New game confirmation missing');
    await evalJs("document.querySelector('[data-testid=confirm-new-game]').click();true");
    await waitSave("!document.querySelector('[data-testid=player-save-manager]')&&!!document.querySelector('.v2-led.on')",'New game did not boot');
    await evalJs("document.querySelector('[data-testid=open-game-saves]').click();true");
    await waitSave("!!document.querySelector('[data-testid=save-snapshot][data-kind=auto][data-active=true]')",'Autosave not acknowledged');
    if(await evalJs("!!document.querySelector('[data-testid=playthrough]')||!!document.querySelector('[data-testid=save-technical-details]')")===true)throw Error('Internal save groups or technical metadata visible');
    await evalJs("document.querySelector('[data-testid=save-snapshot][data-kind=auto][data-active=true] [data-testid=backup-autosave]').click();true");
    await waitSave("!!document.querySelector('[data-testid=confirm-save-name]')",'Autosave backup editor missing');
    await evalJs("document.querySelector('[data-testid=confirm-save-name]').click();true");
    await waitSave("!!document.querySelector('[data-testid=save-snapshot][data-kind=backup]')",'Permanent backup missing from manual saves');
    if(await evalJs("!!document.querySelector('[data-testid=save-snapshot][data-kind=auto]')")===true)throw Error('Autosave leaked into manual list');
    await evalJs("document.querySelector('[data-testid=sort-saves]').click();true");
    await waitSave("document.querySelector('[data-testid=sort-saves]')?.textContent==='Oldest first'",'Sort order did not change');
    // Disabled real API must not block local play or falsely acknowledge a cloud write.
    await waitSave("!!document.querySelector('[data-testid=refresh-cloud-saves]')",'Integrated cloud controls unavailable');
    await evalJs("document.querySelector('[data-testid=refresh-cloud-saves]').click();true");
    await waitSave("document.querySelector('[data-testid=cloud-save-notice]')?.textContent.includes('unavailable')===true",'Disabled cloud API did not fail closed');
    // Mock only the HTTP boundary; export/import and IndexedDB remain real.
    await evalJs(`(()=>{window.__originalCloudFetch=window.fetch;window.__cloudFixture=null;window.fetch=async(input,init)=>{
      if(typeof input!=='string'||!input.includes('/cloud-snapshots'))return window.__originalCloudFetch(input,init);
      const respond=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
      const hash=async(raw)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');
      if(init?.method==='POST'){
        const raw=init.body,v=JSON.parse(raw),s=v.snapshot;
        const row={id:crypto.randomUUID(),slotId:v.slotId,slotName:v.slotName,snapshotId:s.id,snapshotName:s.name,kind:s.kind,
          revisionId:s.revisionId,releaseVersion:s.releaseVersion,schemaVersion:s.schemaVersion,hardwareId:v.hardwareId+'@'+v.hardwareVersion,
          snapshotCreatedAt:s.createdAt,payloadBytes:s.bytes,payloadDigest:s.digest,bytes:new TextEncoder().encode(raw).byteLength,
          digest:await hash(raw),storedAt:new Date().toISOString()};
        window.__cloudFixture={raw,row};
        return respond({snapshots:[row],usedBytes:row.bytes},201);
      }
      const f=window.__cloudFixture;
      if(input.includes('?backupId='))return f?respond({snapshot:f.raw}):respond({error:'NOT_FOUND'},404);
      return respond({snapshots:f?[f.row]:[],usedBytes:f?.row.bytes??0});
    };return true;})()`);
    await evalJs("document.querySelector('[data-testid=refresh-cloud-saves]').click();true");
    await waitSave("!!document.querySelector('[data-testid=save-snapshot][data-kind=backup] [data-testid=upload-local-snapshot]')",'Inline cloud backup missing');
    await evalJs("document.querySelector('[data-testid=save-snapshot][data-kind=backup] [data-testid=upload-local-snapshot]').click();true");
    await waitSave("document.querySelector('[data-testid=cloud-save-notice]')?.textContent==='Cloud backup saved.'",'Cloud upload acknowledgement missing');
    await waitSave("document.querySelector('[data-testid=save-snapshot][data-kind=backup] [data-testid=save-location]')?.textContent==='On this device + cloud'",'Exact cloud match not shown');
    if(await evalJs("!!document.querySelector('[data-testid=cloud-snapshot]')")===true)throw Error('Matched cloud save duplicated');
    await evalJs("document.querySelector('[data-testid=save-snapshot][data-kind=backup] [data-testid=save-options]').click();true");
    await waitSave("!!document.querySelector('[data-testid=delete-save]:not(:disabled)')",'Local backup deletion unavailable');
    await evalJs("document.querySelector('[data-testid=delete-save]').click();true");
    await evalJs("document.querySelector('[data-testid=confirm-save-change]').click();true");
    await waitSave("!!document.querySelector('[data-testid=cloud-snapshot]')&&!document.querySelector('[data-testid=save-snapshot][data-kind=backup]')",'Remote copy missing after local deletion');
    await evalJs("document.querySelector('[data-testid=select-cloud-restore]').click();true");
    await waitSave("!!document.querySelector('[data-testid=keep-both-cloud]')",'Explicit restore confirmation missing');
    await evalJs("document.querySelector('[data-testid=keep-both-cloud]').click();true");
    await waitSave("document.querySelector('[data-testid=cloud-save-notice]')?.textContent.includes('active save is unchanged')===true",'Cloud copy not confirmed');
    await evalJs("window.fetch=window.__originalCloudFetch;document.querySelector('[data-testid=open-manual-saves]').click();true");
    await waitSave("Array.from(document.querySelectorAll('[data-testid=save-snapshot][data-kind=fork]')).some(x=>x.textContent.includes('cloud copy')&&x.dataset.active==='false')",'Keep both changed active save or failed to persist copy');
    await evalJs("document.querySelector('[data-testid=open-autosaves]').click();true");
    await waitSave("!!document.querySelector('[data-testid=save-snapshot][data-kind=auto][data-active=true]')",'Active autosave was not retained');
    await evalJs("Array.from(document.querySelectorAll('[data-testid=player-save-manager] button')).find(b=>b.textContent==='Resume').click();true");
    // Routing cutover: canonical app must not load the legacy layout.
    const navigate=async(path:string,expected:string,expression:string)=>{
      try{await evalJs('window.location.assign('+JSON.stringify(path)+');true');}catch{}
      const until=Date.now()+12000;
      while(Date.now()<until){
        try{
          const ok=await evalJs('location.pathname==='+JSON.stringify(expected)+'&&('+expression+')');
          if(ok===true)return;
        }catch{/* Navigation tears down the previous execution context. */}
        await sleep(120);
      }
      throw Error('Navigation failed: '+path+' -> '+expected+' with '+expression);
    };
    await navigate('/','/',"!!document.querySelector('.sb-v2-header')&&!!document.querySelector('.v2-hub')&&!document.querySelector('.hero')");
    const homeControls=JSON.parse(String(await evalJs(`(()=>{
      const hero=document.querySelector('.v2-hub-cta');
      const discovery=document.querySelector('.v2-hub-library a[href="/library"]');
      const kaplay=document.querySelector('.v2-hub-concepts a[href="/labs/kaplay"]');
      const nav=[...document.querySelectorAll('.sb-v2-nav a')];
      const footer=[...document.querySelectorAll('.sb-v2-footer nav a')];
      return JSON.stringify({
        hero:!!hero&&hero.matches('a.button.button--primary[href="/library"]'),
        discovery:!!discovery&&discovery.matches('a.button.button--secondary'),
        kaplay:!!kaplay&&kaplay.matches('a.button.button--secondary'),
        nav:nav.length===3&&nav.every(a=>a.classList.contains('button')),
        account:nav.some(a=>a.getAttribute('href')==='/dashboard'&&a.textContent?.trim()==='Account'),
        activeNav:nav.filter(a=>a.getAttribute('aria-current')==='page').length,
        footer:footer.length===3&&footer.every(a=>a.classList.contains('link')),
        heroRadius:hero?getComputedStyle(hero).borderRadius:'',
      });
    })()`)));
    if(!homeControls.hero||!homeControls.discovery||!homeControls.kaplay||
      !homeControls.nav||!homeControls.account||homeControls.activeNav!==1||!homeControls.footer||
      homeControls.heroRadius!=='9999px')
      throw Error('Home still renders hand-styled controls instead of approved HeroUI: '+JSON.stringify(homeControls));
    await navigate('/v2','/',"!!document.querySelector('.sb-v2-header')");
    await navigate('/v2/library?source=bookmark#shelf','/library',
      "location.search==='?source=bookmark'&&location.hash==='#shelf'&&!!document.querySelector('.v2-cart-grid')");
    await navigate('/v2/play/star-patrol','/play/'+STAR_GAME_ID,
      "!!document.querySelector('.v2-led.on')");
    await navigate('/auth/sign-in','/auth/sign-in',
      "!!document.querySelector('.sb-auth-hardware')&&!!document.querySelector('.sb-auth-card')");
    const authPanel=await evalJs(`(()=>{const form=document.querySelector('.sb-auth-card');
      const email=form?.querySelector('input[type="email"]');
      const password=form?.querySelector('input[type="password"]');
      const guest=form?.querySelector('a[href="/library"]');
      return !!email?.disabled&&!!password?.disabled&&!!guest&&form.textContent.includes('Authentication is not configured');})()`);
    if(authPanel!==true)throw Error('Unconfigured auth panel must retain disabled credentials and guest navigation');
    await browser.setViewport(390,844);
    await sleep(200);
    const mobileAuth=await evalJs("document.documentElement.scrollWidth<=window.innerWidth&&!!document.querySelector('.sb-auth-card')");
    if(mobileAuth!==true)throw Error('Auth panel overflows the mobile viewport');
    await browser.setViewport(1280,900);
    await navigate('/legacy','/legacy',"!!document.querySelector('.hero')&&!document.querySelector('.sb-v2-header')");
    const legacyHubLinks=await evalJs("JSON.stringify([...document.querySelectorAll('.links a')].map(a=>a.getAttribute('href')))");
    if(!String(legacyHubLinks).includes('/legacy/library'))throw Error('Legacy home links to canonical rather than legacy library');
    await navigate('/legacy/library','/legacy/library',
      "document.querySelectorAll('.game-card-grid .game-card').length===3&&!document.querySelector('.sb-v2-header')");
    const legacyLinks=await evalJs("JSON.stringify([...document.querySelectorAll('.game-card-play')].map(a=>a.getAttribute('href')))");
    const legacyExpected=GAMES.map(g=>'/legacy/play/'+g.legacySlug);
    if(JSON.stringify(JSON.parse(String(legacyLinks)))!==JSON.stringify(legacyExpected))
      throw Error('Legacy game shelf links must keep old slug-based V1 pages');
    await navigate('/legacy/play/circuit-slide','/legacy/play/circuit-slide',
      "!!document.querySelector('.player-root')&&!!document.querySelector('.isolated-game-frame')");
    await navigate('/create','/legacy/create',
      "!!document.querySelector('.creator-main')&&!document.querySelector('.sb-v2-header')");
    await navigate('/play','/library',
      "!!document.querySelector('.v2-library')");
    // Verify the official library also works independently after returning from legacy.
    await navigate('/library','/library',
      "!!document.querySelector('.sb-v2-header')&&document.querySelectorAll('.v2-library-game').length===4");
    // Route navigation can finish before the theme's saved preference is applied.
    // Guard the actual rehydrated light theme rather than racing its first dark frame.
    let liveTheme:{enabled:boolean;theme:string;headerShadow:string;primary:string}|null=null;
    const themedDeadline=Date.now()+5000;
    while(Date.now()<themedDeadline){
      const value=await evalJs("(()=>{const s=document.querySelector('.sb-v2-shell'),h=document.querySelector('.sb-v2-header');return JSON.stringify({enabled:!!s?.classList.contains('sb-heroui-live'),theme:s?.dataset.theme??'',headerShadow:h?getComputedStyle(h).boxShadow:'missing',primary:s?getComputedStyle(s).getPropertyValue('--sb-ui-primary').trim():''})})()");
      liveTheme=JSON.parse(String(value));
      if(liveTheme?.enabled&&liveTheme.theme==='light'&&liveTheme.headerShadow==='none'&&liveTheme.primary==='#28442e')break;
      await sleep(120);
    }
    if(!liveTheme?.enabled||liveTheme.theme!=='light'||liveTheme.headerShadow!=='none'||liveTheme.primary!=='#28442e')
      throw Error('Approved live HeroUI theme did not rehydrate correctly after legacy navigation: '+JSON.stringify(liveTheme));
    await navigate('/labs/design-system','/labs/design-system',
      "!!document.querySelector('.sb-design-lab')&&!!document.querySelector('.sb-lab-frame.sb-lab-proposed.sb-heroui-preview')");
    const labIsolated=await evalJs("(()=>{const s=document.querySelector('.sb-v2-shell');return !s.classList.contains('sb-heroui-live')&&document.querySelectorAll('.sb-lab-frame.sb-lab-current').length>0&&document.querySelectorAll('.sb-lab-frame.sb-lab-proposed.sb-heroui-preview').length>0})()");
    if(labIsolated!==true)throw Error('Original vs approved Design Lab comparison regressed');
    await navigate('/library','/library',"document.querySelector('.sb-v2-shell.sb-heroui-live')&&document.querySelectorAll('.v2-library-game').length===4");
    // Add a separate digest-verified fixture only to this disposable database.
    // No production cartridge or curated immutable lock is changed.
    if(!server.publishManualFixture)throw Error('Manual fixture setup unavailable');
    await server.publishManualFixture();
    const manualPath='/play/'+MANUAL_SAVE_FIXTURE.gameId;
    await navigate(manualPath,manualPath,"!!document.querySelector('.v2-led.on')");
    const pressA=async()=>{
      await evalJs("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyZ',bubbles:true}));true");
      await sleep(120);
      await evalJs("window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyZ',bubbles:true}));true");
      await sleep(120);
    };
    const capture=async(count:number)=>{
      await evalJs("document.querySelector('[data-testid=open-game-saves]').click();true");
      await waitSave("!!document.querySelector('[data-testid=open-manual-saves]')",'Manual saves tab unavailable');
      await evalJs("document.querySelector('[data-testid=open-manual-saves]').click();true");
      await waitSave("!!document.querySelector('[data-testid=manual-save]')&&!document.querySelector('[data-testid=manual-save]').disabled",'Manual capture unavailable');
      await evalJs("document.querySelector('[data-testid=manual-save]').click();true");
      await waitSave("!!document.querySelector('[data-testid=confirm-save-name]')",'Manual name editor missing');
      await evalJs("document.querySelector('[data-testid=confirm-save-name]').click();true");
      await waitSave("document.querySelectorAll('[data-testid=save-snapshot][data-kind=manual]').length==="+count,'Manual capture was not persisted');
      await evalJs("Array.from(document.querySelectorAll('[data-testid=player-save-manager] button')).find(b=>b.textContent==='Resume').click();true");
    };
    await pressA();await capture(1);
    await pressA();await capture(2);
    const readManual=async()=>{
      await evalJs(`(()=>{window.__manualData=null;const req=indexedDB.open('slopboy-local-saves',1);
        req.onsuccess=()=>{const db=req.result,tx=db.transaction('cartridges','readonly');
          const get=tx.objectStore('cartridges').get('slopboy-save-slots-v1:slopboy-1000@0.1.0:${MANUAL_SAVE_FIXTURE.gameId}');
          get.onsuccess=()=>{const r=JSON.parse(get.result);window.__manualData=JSON.stringify(r.slots.flatMap(s=>s.snapshots.map(x=>({kind:x.kind,data:x.data}))));};
          tx.oncomplete=()=>db.close();
        };})()`);
      await waitSave("typeof window.__manualData==='string'",'Could not read actual IndexedDB manual captures');
      return JSON.parse(String(await evalJs("window.__manualData"))) as {kind:string;data:string}[];
    };
    const first=await readManual();
    if(JSON.stringify(first)!==JSON.stringify([{kind:'manual',data:'1'},{kind:'manual',data:'2'}]))
      throw Error('Manual saves must capture live state rather than the previous save: '+JSON.stringify(first));
    await pressA(); // unsaved state=3; reload must restore persisted state=2
    await evalJs('window.location.reload();true');
    await waitSave("!!document.querySelector('.v2-led.on')&&!!document.querySelector('[data-testid=open-game-saves]')",'Manual fixture did not reload');
    await capture(3);
    const restored=await readManual();
    if(restored.length!==3||restored[2].kind!=='manual'||restored[2].data!=='2')
      throw Error('Manual save did not restore after reload: '+JSON.stringify(restored));
    await pressA(); // live state 3
    await evalJs("document.querySelector('[data-testid=open-game-saves]').click();true");
    await waitSave("!!document.querySelector('[data-testid=open-manual-saves]')",'Manual tab missing before overwrite');
    await evalJs("document.querySelector('[data-testid=open-manual-saves]').click();true");
    await waitSave("document.querySelectorAll('[data-testid=save-snapshot][data-kind=manual]').length===3",'Manual saves missing before overwrite');
    await evalJs("document.querySelector('[data-testid=save-snapshot][data-kind=manual] [data-testid=save-options]').click();true");
    await waitSave("!!document.querySelector('[data-testid=replace-save]')",'Overwrite action missing');
    await evalJs("document.querySelector('[data-testid=replace-save]').click();true");
    await waitSave("!!document.querySelector('[data-testid=confirm-save-change]')",'Overwrite confirmation missing');
    await evalJs("document.querySelector('[data-testid=cancel-save-change]').click();true");
    if(JSON.stringify(await readManual())!==JSON.stringify(restored))throw Error('Cancelled overwrite changed saved data');
    await evalJs("document.querySelector('[data-testid=replace-save]').click();true");
    await evalJs("document.querySelector('[data-testid=confirm-save-change]').click();true");
    await waitSave("document.querySelector('[data-testid=player-save-manager] [role=status]')?.textContent==='Save overwritten.'",'Overwrite not acknowledged');
    const overwritten=await readManual();
    if(overwritten.length!==3||overwritten[2].data!=='3')throw Error('Overwrite must store fresh live state: '+JSON.stringify(overwritten));
    await evalJs("document.querySelector('[data-testid=save-snapshot][data-kind=manual][data-active=false] [data-testid=save-options]').click();true");
    await waitSave("!!document.querySelector('[data-testid=delete-save]:not(:disabled)')",'Delete action missing');
    await evalJs("document.querySelector('[data-testid=delete-save]').click();true");
    await evalJs("document.querySelector('[data-testid=confirm-save-change]').click();true");
    await waitSave("document.querySelectorAll('[data-testid=save-snapshot][data-kind=manual]').length===2",'Delete did not remove exactly one local save');
    const deleted=await readManual();
    if(deleted.length!==2||deleted[1].data!=='3')throw Error('Delete affected current state: '+JSON.stringify(deleted));
    console.log('Canonical routes, offline guest continuity, HeroUI and live manual save capture/restore/management smoke passed');
  }finally{
    browser?.close();
    await server.stop();
    await sleep(450);
    await rm(profile,{force:true,recursive:true,maxRetries:20,retryDelay:150}).catch(err=>console.warn('Chrome temp cleanup:',err));
  }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
