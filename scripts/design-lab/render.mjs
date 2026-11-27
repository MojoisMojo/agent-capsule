// Run against a fresh, local headless Chrome instance. The gallery needs no tooling.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import "../../docs/design-lab/page-copy.js";
const [endpoint, output] = process.argv.slice(2);
if (!endpoint || !output || new URL(endpoint).hostname !== "127.0.0.1")
  throw Error(
    "Supply a loopback Chrome DevTools websocket and a directory for verification screenshots.",
  );
const root = resolve(import.meta.dirname, "../../docs/design-lab");
const socket = new WebSocket(endpoint),
  pending = new Map();
let seq = 0,
  session;
socket.addEventListener("message", ({ data }) => {
  const msg = JSON.parse(data),
    request = pending.get(msg.id);
  if (!request) return;
  pending.delete(msg.id);
  if (msg.error) request.reject(Error(msg.error.message));
  else request.resolve(msg.result);
});
await new Promise((ok, fail) => {
  socket.addEventListener("open", ok, { once: true });
  socket.addEventListener("error", fail, { once: true });
});
function call(method, params = {}, sessionId = session) {
  const id = ++seq;
  const result = new Promise((resolve, reject) =>
    pending.set(id, { resolve, reject }),
  );
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return result;
}
async function evaluate(expression) {
  const result = await call("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails)
    throw Error(
      result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text,
    );
  return result.result.value;
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function navigate(url) {
  await call("Page.navigate", { url });
  for (let n = 0; n < 100; n++) {
    if (
      await evaluate(
        "location.href === " +
          JSON.stringify(url) +
          ' && document.readyState === "complete"',
      )
    )
      break;
    await wait(50);
  }
  if (
    !(await evaluate(
      "location.href === " +
        JSON.stringify(url) +
        ' && document.readyState === "complete"',
    ))
  )
    throw Error("Navigation timeout " + url);
  await evaluate("document.fonts.ready.then(()=>true)");
}
async function viewport(width, height, scale) {
  await call("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: false,
  });
}
async function screenshot(path, format, width, height) {
  const shot = await call("Page.captureScreenshot", {
    format,
    ...(format === "webp" ? { quality: 96 } : {}),
    captureBeyondViewport: false,
    fromSurface: true,
    clip: { x: 0, y: 0, width, height, scale: 1 },
  });
  writeFileSync(path, Buffer.from(shot.data, "base64"));
}
const {concepts, scenes} = globalThis.capsuleDesign;
const options = new Set(process.argv.slice(4));
const results = [];
try {
  const {targetId} = await call('Target.createTarget', {url:'about:blank'});
  session = (await call('Target.attachToTarget', {targetId, flatten:true})).sessionId;
  await call('Page.enable');
  mkdirSync(output, {recursive:true});
  if (!options.has('--gallery-only')) for (const concept of concepts) {
    for (const scene of scenes) for (const lang of ['zh', 'en']) {
      if(options.has('--hero-only') && scene!=='hero')continue;
      const url = pathToFileURL(join(root, 'scene.html'));
      url.search = new URLSearchParams({style:concept.id, scene, lang});
      await viewport(1280, 900, 2);
      await navigate(url.href);
      const height = await evaluate(`(async()=>{
        await Promise.all([...document.images].map(i=>i.decode()));
        return Math.ceil(document.querySelector('#art').getBoundingClientRect().height);
      })()`);
      if (height < 400 || height > 4200) throw Error('Unexpected artwork height '+url.search+' '+height);
      await viewport(1280,height,2);
      const audit = await evaluate(`(() => {
        const art = document.querySelector('#art'), w=document.createTreeWalker(art,NodeFilter.SHOW_TEXT), overflow=[];
        for(let n=w.nextNode();n;n=w.nextNode()){
          if(!n.textContent.trim())continue;
          if(n.parentElement.closest('[aria-hidden="true"]'))continue;
          const range=document.createRange();range.selectNodeContents(n);
          for(const box of range.getClientRects()) if(box.width && box.height &&
            (box.left < -2 || box.right > 1282 || box.top < -2 || box.bottom > innerHeight+2))overflow.push(n.textContent);
        }
        return {overflow, images:[...art.querySelectorAll('img')].map(i=>i.naturalWidth),text:art.innerText};
      })()`);
      if(audit.overflow.length)throw Error(url.search+' overflow: '+audit.overflow.join(', '));
      if(scene!=='hero' && !audit.text.trim())throw Error('Missing typeset dialogue');
      if(scene==='rop' && (!audit.text.includes('GPT 6.2') || !audit.text.includes('ROP')))throw Error('Missing Codex conversation');
      await screenshot(join(root,concept.dir,scene+'-'+lang+'.webp'),'webp',1280,height);
      results.push({style:concept.id,scene,lang,pixels:[2560,height*2],castImages:audit.images.length});
    }
  }
  let combinations=0, zooms=0;
  if(!options.has('--art-only')) for (const width of [1440,768,390,320]) {
    const height=width>=768?900:844;
    await viewport(width,height,1);
    await navigate(pathToFileURL(join(root,'gallery.html')).href);
    for(const lang of ['zh','en']) for(const concept of concepts) {
      await evaluate(`document.querySelector('[data-lang="${lang}"]').click();document.querySelector('[data-concept="${concept.id}"]').click();true`);
      for(const scene of scenes){
        await evaluate(`document.querySelector('[data-scene="${scene}"]').click();Promise.all([...document.querySelectorAll('#compare img,#article .story img')].map(i=>{i.loading='eager';return i.decode()})).then(()=>true)`);
        if(!await evaluate(`document.documentElement.scrollWidth<=innerWidth && document.querySelectorAll('#compare figure').length===3 && document.querySelectorAll('#article .story img').length===4 && [...document.querySelectorAll('#compare img,#article .story img')].every(i=>i.naturalWidth===2560)`))
          throw Error('Gallery layout or asset failed '+[width,lang,concept.id,scene].join('/'));
        combinations++;
        if(width===1440){
          const opened=await evaluate(`(async()=>{
            const button=[...document.querySelectorAll('#compare [data-zoom]')][${concepts.indexOf(concept)}];
            button.click();
            const dialog=document.querySelector('#lightbox'),img=dialog.querySelector('img');
            await img.decode();
            const ok=dialog.open && img.naturalWidth===2560 && img.currentSrc.includes('${concept.dir}/${scene}-${lang}.webp');
            dialog.close();return ok;
          })()`);
          if(!opened)throw Error('Full-resolution preview failed '+[lang,concept.id,scene].join('/'));
          zooms++;
        }
      }
    }
    await evaluate("document.querySelector('[data-lang=zh]').click();document.querySelector('[data-scene=bbq]').click();document.querySelector('[data-concept=v1]').click();scrollTo(0,0);true");
    await wait(250);
    await screenshot(join(output,'gallery-'+width+'.png'),'png',width,height);
  }
  console.log(JSON.stringify({artwork:results,combinations,zooms},null,2));
} finally {
  socket.close();
}
