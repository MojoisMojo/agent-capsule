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
const { concepts, scenes } = globalThis.capsuleDesign;
const results = [];
try {
  const { targetId } = await call("Target.createTarget", {
    url: "about:blank",
  });
  session = (await call("Target.attachToTarget", { targetId, flatten: true }))
    .sessionId;
  await call("Page.enable");
  await call("Emulation.setDefaultBackgroundColorOverride", {
    color: { r: 0, g: 0, b: 0, a: 0 },
  });
  mkdirSync(output, { recursive: true });
  for (const concept of concepts)
    for (const scene of scenes)
      for (const lang of ["en", "zh"]) {
        const url = pathToFileURL(join(root, "scene.html"));
        url.search = new URLSearchParams({ style: concept.id, scene, lang });
        await viewport(1120, 610, 2);
        await navigate(url.href);
        const issues = await evaluate(`(()=>{
      const root=document.querySelector('#art'),w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),bad=[];
      for(let node=w.nextNode();node;node=w.nextNode()){
        if(!node.textContent.trim())continue;
        const r=document.createRange();r.selectNodeContents(node);
        for(const box of r.getClientRects()){
          if(!box.width||!box.height||box.left<0||box.right>1121||box.top<0||box.bottom>611)bad.push(node.textContent);
        }
      }
      return bad;
    })()`);
        if (issues.length)
          throw Error(
            concept.id +
              " " +
              scene +
              " " +
              lang +
              " text outside artwork: " +
              issues.join(", "),
          );
        await screenshot(
          join(root, concept.dir, scene + "-" + lang + ".webp"),
          "webp",
          1120,
          610,
        );
        results.push({ style: concept.id, scene, lang, pixels: [2240, 1220] });
      }
  for (const width of [1440, 768, 390, 320]) {
    const height = width >= 768 ? 900 : 844;
    await viewport(width, height, 1);
    const url = pathToFileURL(join(root, "gallery.html")).href;
    await navigate(url);
    for (const lang of ["zh", "en"])
      for (const concept of concepts) {
        await evaluate(
          `document.querySelector('[data-lang="${lang}"]').click();document.querySelector('[data-concept="${concept.id}"]').click();true`,
        );
        for (const scene of scenes) {
          await evaluate(
            `document.querySelector('[data-scene="${scene}"]').click();Promise.all([...document.images].map(i=>{i.loading='eager';return i.decode()})).then(()=>true)`,
          );
          const valid = await evaluate(
            `document.documentElement.scrollWidth<=innerWidth && document.querySelectorAll('.compare figure').length===3 && document.querySelectorAll('.story img').length===4 && [...document.querySelectorAll('.compare img,.story img')].every(i=>i.naturalWidth===2240 && i.naturalHeight===1220)`,
          );
          if (!valid)
            throw Error(
              "Gallery overflow or bad image at " +
                [width, lang, concept.id, scene].join("/"),
            );
        }
      }
    await evaluate(
      "document.querySelector('[data-lang=zh]').click();document.querySelector('[data-scene=hero]').click();document.querySelector('[data-concept=a]').click();scrollTo(0,0);true",
    );
    await wait(100);
    await screenshot(
      join(output, "gallery-" + width + ".png"),
      "png",
      width,
      height,
    );
  }
  console.log(
    JSON.stringify(
      {
        artwork: results,
        widths: [1440, 768, 390, 320],
        galleryStatesChecked: 96,
      },
      null,
      2,
    ),
  );
} finally {
  socket.close();
}
