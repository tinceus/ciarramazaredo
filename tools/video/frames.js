/* Pictures for the /ai-work videos. Every step picture is taken from the running simulation (fixed clock, no
   timers, logos off), then set into a 1280 x 800 frame in the site's look. Dev only: tools/ is not deployed.
   BASE_URL=http://127.0.0.1:8780 NODE_PATH=<dir with playwright> node tools/video/frames.js <out dir>
   Writes <out>/<item>/NN.png and <out>/<item>/frames.json. */
const {chromium} = require('playwright');
const fs = require('fs');
const path = require('path');
const base = process.env.BASE_URL || 'http://127.0.0.1:8780';
const out = process.argv[2];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

const FRAME = (f, img, strip) => `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
<style>
  html,body{margin:0;width:1280px;height:800px;overflow:hidden;background:#fff;font-family:Inter,sans-serif;color:#0E0E12}
  .wrap{position:absolute;inset:0;display:flex;flex-direction:column}
  .strip{position:absolute;left:0;right:0;bottom:0;height:40px;background:#C5F25C;display:flex;align-items:center;padding:0 28px;font-weight:700;font-size:16px;letter-spacing:.02em}
  .text{flex:1;display:flex;flex-direction:column;justify-content:center;padding:0 110px 60px}
  .rule{width:96px;height:6px;background:#5B3FE9;border-radius:3px;margin-bottom:28px}
  .big{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:58px;line-height:1.12;letter-spacing:-.01em;margin:0}
  .head{padding:26px 40px 14px;display:flex;align-items:baseline;gap:18px}
  .num{font-family:'Space Grotesk';font-weight:700;color:#5B3FE9;font-size:22px;white-space:nowrap}
  .line{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:34px;line-height:1.15;margin:0}
  .shot{flex:1;display:flex;justify-content:center;align-items:flex-start;padding:0 40px 54px;min-height:0}
  .shot img{max-width:100%;max-height:100%;border-radius:14px;box-shadow:0 10px 40px rgba(14,14,18,.18);object-fit:contain}
  .value{position:absolute;inset:0;background-size:cover;background-position:top center}
  .value::after{content:'';position:absolute;inset:0;background:rgba(255,255,255,.86)}
  .value{inset:-12px;filter:blur(3px)}  /* the app stays recognisable, its text no longer fights the headline */
  .value.bg::after{background:linear-gradient(90deg,rgba(255,255,255,.9) 0%,rgba(255,255,255,.8) 55%,rgba(255,255,255,.6) 100%)}
  .vbox{position:relative;z-index:1;flex:1;display:flex;flex-direction:column;justify-content:center;padding:0 110px 60px}
  .label{font-weight:700;font-size:20px;letter-spacing:.08em;text-transform:uppercase;color:#5B3FE9;margin:0 0 18px}
</style></head><body><div class="wrap">${
  f.kind === 'step' || f.kind === 'branch'
    ? `<div class="head">${f.kind === 'step' ? `<span class="num">${esc(f.num)}</span>` : ''}<p class="line">${esc(f.screen)}</p></div><div class="shot"><img src="${img}" alt=""></div>`
    : f.kind === 'value' || f.bg
      ? `${img ? `<div class="value${f.bg ? ' bg' : ''}" style="background-image:url('${img}')"></div>` : ''}<div class="vbox">${f.label ? `<p class="label">${esc(f.label)}</p>` : '<div class="rule"></div>'}<p class="big">${esc(f.screen)}</p></div>`
      : `<div class="text"><div class="rule"></div><p class="big">${esc(f.screen)}</p></div>`
}<div class="strip">${esc(strip)}</div></div></body></html>`;

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const page = await (await browser.newContext({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce', deviceScaleFactor: 2})).newPage();
  page.on('pageerror', (e) => { console.error('page error', e.message); process.exitCode = 1; });
  const comp = await (await browser.newContext({viewport: {width: 1280, height: 800}, deviceScaleFactor: 1})).newPage();
  await page.goto(base + '/ai-work?clock=09:41&still=1&logos=off');
  const flow = await page.evaluate(() => JSON.parse(document.getElementById('ow-flow').textContent));
  const ui = await page.evaluate(() => Object.fromEntries([...document.getElementById('ow-ui').content.querySelectorAll('p[data-k]')].map((p) => [p.dataset.k, p.textContent])));
  async function shoot(run, step) {
    await page.goto(base + '/ai-work?clock=' + (run === 'M' ? '08:07' : '09:41') + '&still=1&logos=off' + (run === 'M' ? '#morning-checks' : '#lead-scoring'));
    await page.addStyleTag({content: 'header.site-header, .skip { display: none !important; }'});  // the site header is not part of the Mac
    if (run !== 'M') await page.locator('.ow-tabs [role="tab"]').nth(flow.lead.runs[run].sample).dispatchEvent('click');
    await page.locator('.ow-modes button', {hasText: ui.mode_show}).click();
    for (let i = 1; i < step; i++) await page.locator('.ow-primary').click();
    await page.waitForTimeout(300);
    const buf = await page.locator('.ow-mac').screenshot();
    return 'data:image/png;base64,' + buf.toString('base64');
  }
  for (const [item, key] of [['lead-scoring', 'lead'], ['morning-checks', 'morning']]) {
    const dir = path.join(out, item);
    fs.mkdirSync(dir, {recursive: true});
    const frames = flow.narration[key];
    const total = key === 'lead' ? flow.lead.static.A.length : flow.morning.checks.length + 2;
    let lastShot = null;
    const log = [];
    for (let i = 0; i < frames.length; i++) {
      const f = Object.assign({}, frames[i]);
      let img = null;
      if (f.shot) img = lastShot = await shoot(f.shot.run, f.shot.step);
      else if (f.bg) img = await shoot(f.bg.run, f.bg.step);
      else if (f.kind === 'value') img = lastShot;
      if (f.kind === 'step') f.num = f.steps[0] === f.steps[1] ? `Step ${f.steps[0]} of ${total}` : `Steps ${f.steps[0]} to ${f.steps[1]} of ${total}`;
      await comp.setContent(FRAME(f, img, ui.rail_label), {waitUntil: 'networkidle'});
      await comp.evaluate(() => document.fonts.ready);
      const fontOk = await comp.evaluate(() => document.fonts.check('700 30px "Space Grotesk"'));
      if (!fontOk) throw new Error('Space Grotesk did not load; the frame would use a fallback font');
      const file = path.join(dir, String(i + 1).padStart(2, '0') + '.png');
      await comp.screenshot({path: file});
      log.push({file: path.basename(file), kind: f.kind, screen: f.screen, voice: f.voice, steps: f.steps || null});
    }
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(log, null, 2));
    console.log(item, frames.length, 'frames');
  }
  await browser.close();
})();
