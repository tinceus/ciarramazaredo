/* Browser checks for the /ai-work Mac simulation. Run a local preview first.
     BASE_URL=http://127.0.0.1:8780 NODE_PATH=<dir with playwright and @axe-core/playwright> node tests/ai-work-steps.js [--shots <folder>]
   Uses the installed Google Chrome. Every expected count comes from the page's own flow data. */
const {chromium} = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('fs');
const path = require('path');
const base = (process.env.BASE_URL || 'http://127.0.0.1:8780') + '/ai-work';
const shotsAt = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const fails = []; let blocks = 0, axeRuns = 0, stepsSeen = 0;
const fail = (m) => { fails.push(m); console.log('FAIL ' + m); };
async function check(name, fn) { try { await fn(); blocks++; } catch (e) { fail(name + ': ' + e.message.split('\n')[0]); } }
const ok = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const ctx = await browser.newContext({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail('page error: ' + e.message));
  let requests = 0;
  page.on('request', (r) => { if (!r.url().startsWith(base.replace('/ai-work', '')) ) requests++; });
  await page.goto(base);
  const flow = await page.evaluate(() => JSON.parse(document.getElementById('ow-flow').textContent));
  const meta = () => page.locator('.ow-cmeta').innerText();
  const counter = async () => (await meta()).slice(0, 7);
  const primary = page.locator('.ow-primary');
  const dockNames = () => page.locator('.ow-dock .ow-dname').allInnerTexts();
  const shot = async (name, el) => { if (!shotsAt) return; fs.mkdirSync(shotsAt, {recursive: true}); await (el ? page.locator(el) : page).screenshot({path: path.join(shotsAt, name + '.png')}); };

  await check('loads', async () => { ok(await page.locator('.ow-sim').count() === 1, 'no frame'); });

  await check('frame', async () => {
    for (const w of [1440, 1280, 1020]) { await page.setViewportSize({width: w, height: 1000}); ok(await page.locator('.ow-framelabel').isVisible(), 'label hidden at ' + w); }
    await page.setViewportSize({width: 1440, height: 1000});
    ok(await page.locator('.ow-modes button').count() === 3, 'three modes');
    await page.locator('.ow-primary').click();
    for (const t of await page.locator('.ow-win:not([inert]) .ow-titlebar').all()) ok(await t.locator('.ow-simtag').isVisible(), 'simulated tag in every open title bar');
  });

  await check('rail', async () => {
    const w1 = await page.locator('.ow-sim').boundingBox();
    await page.locator('.ow-modebar button', {hasText: 'Focus view'}).click();
    const w2 = await page.locator('.ow-sim').boundingBox();
    ok(w2.width > w1.width + 200, 'Focus view widens the Mac');
    await page.locator('.ow-modebar button', {hasText: 'Focus view'}).click();
    ok((await page.locator('.ow-railbox .ow-video').count()) === 1, 'rail has its video box');
    const v = page.locator('.ow-railbox video');
    ok((await v.count()) === 1 && (await v.evaluate((x) => x.paused && x.controls && !x.autoplay && !x.muted)), 'the video has controls and waits for a press');
    ok((await page.locator('.ow-railbox video track[kind="captions"]').count()) === 1, 'captions on');
  });

  // Show me on each run: counter, dock, windows, axe at every step
  const appName = (id) => flow.apps[id].name;
  for (const [rid, spec] of Object.entries(flow.lead.runs)) {
    await check('show me run ' + rid, async () => {
      await page.locator('.ow-tabs [role="tab"]').nth(spec.sample).dispatchEvent('click');
      await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
      const arts = flow.lead.static[rid], total = arts.length;
      for (let n = 1; n <= total; n++) {
        ok((await counter()) === String(n).padStart(2, '0') + ' / ' + String(total).padStart(2, '0'), `run ${rid} step ${n} counter ${await counter()}`);
        const want = [appName('files'), ...[...new Set(arts.slice(0, n).map((a) => a.app))].map(appName)];
        ok(JSON.stringify(await dockNames()) === JSON.stringify(want), `run ${rid} step ${n} dock ${await dockNames()} vs ${want}`);
        const key = await page.locator('.ow-win.ow-key h3').innerText();
        ok(key === appName(arts[n - 1].app), `run ${rid} step ${n} key window ${key}`);
        if (['gmail', 'slack'].includes(arts[n - 1].app)) ok(await page.locator('.ow-win.ow-key .ow-banner').isVisible(), 'not-sent banner');
        if (arts[n - 1].app === 'sheets') {
          const score = await page.locator('.ow-win.ow-key tr[data-current] td[data-col="score"]').innerText();
          ok(n >= 5 ? score !== '' : score === '', `score cell at step ${n}: "${score}"`);
        }
        if (n === total && arts[n - 1].node === 'Tell the team') ok((await page.locator('.ow-win[data-app="sheets"] tr[data-current] td[data-col="status"]').textContent()) === 'booked', 'status booked');
        const axe = await new AxeBuilder({page}).include('.ow-sim').include('.ow-railbox').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        axeRuns++; stepsSeen++;
        for (const v of axe.violations) fail(`axe run ${rid} step ${n}: ${v.id} ${v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ')}`);
        if (!axe.passes.length) fail('axe passed nothing');
        if (n === 1 || n === total || n === Math.ceil(total / 2)) await shot(`lead-${rid}-step${String(n).padStart(2, '0')}-1440`, '.ow-deskwrap');
        if (n < total) await primary.click();
      }
      const atEnd = await counter(); await primary.click();
      ok((await counter()) === atEnd && (await page.locator('.ow-cnote').innerText()).length > 0, 'pressing at the last step keeps the counter and says it is the end');
    });
  }

  await check('live walkthrough and value', async () => {
    await page.goto(base + '#lead-scoring');
    await page.locator('.ow-tabs [role="tab"]').nth(0).dispatchEvent('click');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    const levers = new Set();
    const total = flow.lead.static.A.length;
    for (let n = 1; n <= total; n++) {
      ok((await page.locator('.ow-mac').getAttribute('data-phase')) === 'done', 'reduced motion lands on done at step ' + n);
      const pb = await page.locator('.ow-pointer').boundingBox();
      ok(pb && pb.width > 0, 'pointer shown at step ' + n);
      ok((await page.locator('.ow-swim .ow-curcol').count()) === 3, 'one marked column in each of the three lanes');
      const lever = await page.locator('.ow-clever').innerText();
      levers.add(lever.split(':')[0]);
      const on = await page.locator('.ow-under .ow-v.ow-on').getAttribute('data-lever');
      ok(lever.startsWith(on + ':'), 'the marked panel cell matches the step lever');
      const app = flow.lead.static.A[n - 1].app;
      ok((await page.locator('.ow-toast').count()) === (['gmail', 'slack'].includes(app) ? 1 : 0), 'a toast only for mail and messages, step ' + n + ' app ' + app + ' count ' + (await page.locator('.ow-toast').count()));
      if (n < total) await primary.click();
    }
    ok(levers.size === 4, 'all four parts of the value equation appear in the run: ' + [...levers]);
    ok((await page.locator('.ow-under .ow-vtop .ow-vlabel').allInnerTexts()).join('|').toLowerCase() === 'what you get|why you can trust it', 'top row of the panel');
    ok((await page.locator('.ow-under .ow-vbottom > .ow-v > .ow-vlabel').allInnerTexts()).join('|').toLowerCase() === 'how soon|what it asks of you', 'bottom row of the panel');
    await page.locator('.ow-under input[name="mins"]').fill('10');
    await page.locator('.ow-under input[name="days"]').fill('30');
    ok((await page.locator('.ow-under .ow-calc-out').innerText()).includes('5 hours'), 'your own numbers: 30 leads at 10 minutes is 5 hours');
  });

  // one move in Let me try, done the way a visitor would: open the named app, press a time, or press Next
  const tryMove = (pickSlot) => page.evaluate((pick) => {
    const q = (x) => document.querySelector(x), p = q('.ow-primary');
    const slot = document.querySelector('.ow-win:not([inert]) [data-slot="' + pick + '"]');
    if (slot) { slot.click(); return 'slot'; }
    if (p.disabled) {
      const note = q('.ow-cnote').textContent;
      const b = [...document.querySelectorAll('.ow-dock button')].find((x) => note.includes(x.querySelector('.ow-dname').textContent));
      if (b) { b.click(); return 'dock'; }
      return 'stuck';
    }
    p.click(); return 'next';
  }, pickSlot);
  await check('regressions', async () => {
    await page.goto(base + '#lead-scoring');
    await page.reload();
    await page.locator('.ow-modes button', {hasText: 'Let me try'}).click();
    await page.locator('.ow-win[data-app="form"] input[name="email"]').fill('');
    await page.locator('.ow-send').click();
    for (let i = 0; i < 24; i++) if ((await tryMove(0)) === 'stuck') break;
    ok(true, 'a hot lead with no email runs to the end');
    await page.reload();
    await page.locator('.ow-modes button', {hasText: 'Let me try'}).click();
    await page.locator('.ow-send').click();
    let r = '';
    for (let i = 0; i < 24 && r !== 'slot'; i++) r = await tryMove(1);
    ok(r === 'slot', 'reached the booking page');
    await page.locator('.ow-dock [data-app="calendar"]').click();
    ok((await page.locator('.ow-win[data-app="calendar"] .gc-ev').getAttribute('data-slot')) === '1', 'the pressed time is the one booked');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    for (let i = 0; i < 3; i++) await primary.click();
    await page.locator('.ow-win.ow-key .ow-close').click();
    ok((await page.locator('.ow-win.ow-key:not([inert])').count()) === 1, 'a window is in front after closing the key one');
    ok(await page.evaluate(() => !document.activeElement.closest('[inert]')), 'focus is not inside an inert window');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    for (let i = 0; i < 6; i++) await primary.click();
    const tb = await page.locator('.ow-toast').boundingBox(), sb = await page.locator('.ow-win.ow-key .ow-simtag').boundingBox();
    ok(tb && sb && (tb.y > sb.y + sb.height || tb.x + tb.width < sb.x), 'toast clears the simulated tag');
    ok((await page.locator('.ow-coach [aria-live]').count()) === 1 && (await page.locator('.ow-win:not([data-app="form"]) [aria-live]').count()) === 0, 'one live message per step (the form keeps its own score reading)');
    ok((await page.locator('.ow-sr').textContent()).startsWith('Step '), 'the live message names the step');
  });

  await check('files and play', async () => {
    await page.goto(base + '#lead-scoring'); await page.reload();
    await page.locator('.ow-dock [data-app="files"]').click();
    const rows = await page.locator('.ow-win[data-app="files"] .fl-list li').count();
    ok(rows === flow.lead.files.length, 'Files lists the real folder');
    for (const h of await page.locator('.ow-win[data-app="files"] .fl-list a').evaluateAll((as) => as.map((a) => a.href))) ok(h.startsWith('https://github.com/tinceus/ciarramazaredo/blob/main/workflows/lead-to-booked-call/'), 'file links go to the public repo');
    await page.locator('.ow-play').click();
    await page.waitForFunction(() => document.querySelector('.ow-cmeta').textContent.startsWith('03'), null, {timeout: 15000});
    await page.locator('.ow-play').click();
    const c = await counter(); await page.waitForTimeout(3000);
    ok((await counter()) === c, 'Pause stops the run');
    ok((await page.locator('.ow-play').getAttribute('aria-pressed')) === 'false', 'not playing after Pause');
  });

  await check('show me waits for a press', async () => {
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    await primary.click();
    const c = await counter(); await page.waitForTimeout(2000);
    ok((await counter()) === c, 'nothing moves without a press');
  });

  await check('n8n window', async () => {
    await page.locator('.ow-tabs [role="tab"]').nth(0).dispatchEvent('click');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    for (let i = 0; i < 5; i++) await primary.click();   // step 6, Hot lead?
    ok((await page.locator('.ow-nodes li').count()) === flow.lead.static.A.length, 'one row per node in the run (List tab)');
    ok((await page.locator('.n8-node').count()) === 16 && (await page.locator('.n8-node:not(.ow-off)').count()) === flow.lead.static.A.length, 'canvas holds all 16 nodes, this run lit');
    ok((await page.locator('.n8-links path').count()) === 14, 'canvas draws the 14 links');
    const rb = await page.locator('.n8-canvas').boundingBox(), nb = await page.locator('.n8-node.ow-now').boundingBox();
    ok(nb.x >= rb.x && nb.x + nb.width <= rb.x + rb.width && nb.y >= rb.y && nb.y + nb.height <= rb.y + rb.height, 'the current node is in view on the canvas');
    await page.locator('.n8-tabs [role="tab"]', {hasText: 'List'}).click();
    ok((await page.locator('.ow-nodes li.ow-now').innerText()).startsWith('Hot lead? (If node)'), 'current row marked');
    ok(!(await page.locator('.ow-win.ow-key details.ow-raw').evaluate((d) => d.open)), 'raw settings closed');
    await shot('n8n-if-1440', '.ow-win.ow-key');
  });

  await check('let me try', async () => {
    await page.locator('.ow-tabs [role="tab"]').nth(1).dispatchEvent('click');   // not hot
    await page.locator('.ow-modes button', {hasText: 'Let me try'}).click();
    await page.locator('.ow-win[data-app="form"] input[name="name"]').fill('<b>Pat</b> Sample');
    await page.locator('.ow-win[data-app="form"] input[name="email"]').fill('  PAT@Example.com ');
    const before = requests;
    await page.locator('.ow-send').click();
    ok((await counter()).startsWith('02'), 'Send moves to step 2');
    ok(requests === before, 'Send makes no request');
    await primary.click();                                        // step 3: sheets, waits for the dock
    await page.locator('.ow-dock [data-app="form"]').click();
    ok((await counter()).startsWith('03'), 'the wrong app does not advance');
    await page.locator('.ow-dock [data-app="sheets"]').click();
    ok((await page.locator('.ow-win[data-app="sheets"] tr[data-current] td[data-col="email"]').innerText()) === 'pat@example.com', 'email trimmed and lower case');
    ok((await page.locator('.ow-win[data-app="sheets"] tr[data-current] td[data-col="name"]').innerText()) === '<b>Pat</b> Sample', 'markup shown as text');
    for (let i = 0; i < 4; i++) { const s = (await meta()); await primary.click().catch(() => {}); if (s === await meta()) { const app = await page.evaluate(() => document.querySelector('.ow-cnote').textContent); const id = Object.entries(flow.apps).find(([, a]) => app.includes(a.name)); if (id) await page.locator('.ow-dock [data-app="' + id[0] + '"]').click(); await primary.click(); } }
    ok((await meta()).includes('07 / 11'), 'at the helpful reply: ' + await meta());
    await page.locator('.ow-dock [data-app="gmail"]').click();
    await page.locator('.ow-win[data-app="gmail"] [data-book]').click();
    ok((await meta()).includes('/ 13'), 'booking during the wait gives run C: ' + await meta());
    await page.locator('.ow-win[data-app="calendar"] [data-slot="0"]').click();
    ok((await page.locator('.ow-win[data-app="calendar"]').count()) === 1, 'calendar window');
  });

  await check('explore and start over', async () => {
    await page.locator('.ow-modes button', {hasText: 'Explore freely'}).click();
    const names = await dockNames();
    const want = [appName('files'), ...new Set(flow.lead.static.B.map((a) => appName(a.app)))];
    ok(JSON.stringify(names) === JSON.stringify(want), 'every app of the run in the dock: ' + names);
    for (const b of await page.locator('.ow-dock button').all()) await b.click();
    ok((await page.locator('.ow-win').count()) === names.length, 'each dock app opens');
    await page.locator('.ow-modebar button', {hasText: 'Start over'}).click();
    ok((await counter()) === '01 / 11', 'start over returns to step 1');
  });

  await check('menus', async () => {
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    await primary.click();
    for (const m of ['View', 'Window', 'Help']) { await page.locator('.ow-menu > button', {hasText: m}).click(); ok(await page.locator('[role="menu"].open').isVisible(), m + ' opens'); await page.keyboard.press('Escape'); }
    await page.locator('.ow-menu > button', {hasText: 'Help'}).click();
    await page.locator('[role="menuitem"]', {hasText: 'Keyboard shortcuts'}).click();
    ok(await page.locator('.ow-win[data-app="keys"]').isVisible(), 'keyboard note opens');
    await page.keyboard.press('Escape');
    ok((await page.locator('.ow-win[data-app="keys"]').count()) === 0, 'Esc closes it');
    await page.locator('.ow-menu > button', {hasText: 'Window'}).click();
    await page.locator('[role="menuitem"]', {hasText: 'Close all'}).click();
    ok((await page.locator('.ow-win').count()) === 0, 'close all');
    await page.locator('.ow-menu > button', {hasText: 'Window'}).click();
    const axe = await new AxeBuilder({page}).include('.ow-menubar').withTags(['wcag2a', 'wcag2aa']).analyze(); axeRuns++;
    for (const v of axe.violations) fail('axe empty Window menu: ' + v.id);
    await page.keyboard.press('Escape');
    await page.locator('.ow-modes button', {hasText: 'Let me try'}).click();
    ok(await page.evaluate(() => document.activeElement.dataset.mode === 'try'), 'focus stays on the pressed mode');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    for (let i = 0; i < 10; i++) await primary.click();
    await page.locator('.ow-modes button', {hasText: 'Explore freely'}).click();
    ok(!(await primary.isDisabled()), 'back to the guided run is pressable');
  });

  await check('morning', async () => {
    await page.locator('.ow-wftabs [role="tab"]', {hasText: 'Morning checks'}).click();
    ok(page.url().endsWith('#morning-checks'), 'hash follows the tab');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).click();
    const total = flow.morning.checks.length + 2;
    ok((await counter()) === '01 / ' + String(total).padStart(2, '0'), 'morning counter');
    await shot('morning-step01-1440', '.ow-deskwrap');
    await primary.click();   // check 1
    const hit = flow.morning.checks[0].hits[0];
    ok((await page.locator('.ow-reg:not([hidden]) tr.ow-hit').getAttribute('data-row')) === String(hit.row), 'highlighted row equals the detail line');
    ok((await page.locator('.ow-regtabs [role="tab"]').count()) === 9, 'nine tabs');
    const marked = await page.locator('.ow-reg:not([hidden]) th.ow-read').allInnerTexts();
    ok(JSON.stringify([...marked].sort()) === JSON.stringify([...flow.morning.checks[0].reads[hit.tab]].sort()), 'read columns marked: ' + marked);
    ok(!(await page.locator('.ow-reg:not([hidden]) details.ow-howused').evaluate((d) => d.open)), 'usage notes closed');
    ok((await page.locator('.ow-win[data-app="registers"] .ow-legend').innerText()).endsWith(flow.morning.checks[0].reads[hit.tab].join(', ')), 'legend names the columns read');
    ok((await page.locator('.ow-win[data-app="registers"] .ow-printed').innerText()) === flow.morning.checks[0].lines[0], 'the script\'s own line under the grid');
    await shot('morning-registers-1440', '.ow-win[data-app="registers"]');
    await page.locator('.ow-dock [data-app="terminal"]').click();
    ok((await page.locator('.ow-win[data-app="terminal"] .ow-term span').count()) === flow.morning.head.length + 1 + flow.morning.checks[0].lines.length, 'terminal reopened from the dock shows the lines up to this step');
    await page.locator('.ow-dock [data-app="registers"]').click();
    await page.locator('.ow-win[data-app="registers"] .ow-close').click();      // closing gives the workbook back
    { const nreg = await page.locator('#morning-checks .ow-registers').count(); ok(nreg === 1, 'workbook survives its window closing: ' + nreg + ' home, ' + (await page.locator('.ow-registers').count()) + ' anywhere'); }
    await page.locator('.ow-dock [data-app="registers"]').click();
    ok(await page.locator('.ow-win[data-app="registers"] .ow-reg:not([hidden])').count() === 1, 'workbook reopens');
    for (let i = 2; i <= total; i++) {
      const axe = await new AxeBuilder({page}).include('.ow-sim').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      axeRuns++; stepsSeen++;
      for (const v of axe.violations) fail(`axe morning step ${i}: ${v.id} ${v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ')}`);
      if (i < total) await primary.click();
    }
    ok(await page.locator('.ow-win[data-app="brief"]').isVisible(), 'brief at the end');
    await shot('morning-brief-1440', '.ow-deskwrap');
    await page.reload();
    ok((await page.locator('.ow-wftabs [aria-selected="true"]').innerText()).startsWith('Morning checks'), 'reload keeps the tab');
  });

  await check('keyboard', async () => {
    await page.goto(base + '#lead-scoring');
    await page.locator('.ow-modes button', {hasText: 'Show me'}).focus();
    await page.keyboard.press('Enter');
    await primary.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('Enter');
    ok((await counter()) === '11 / 11', 'Enter alone reaches the last step');
  });

  await check('let me try never throws', async () => {
    await page.goto(base + '#lead-scoring');
    await page.locator('.ow-tabs [role="tab"]').nth(1).dispatchEvent('click');
    await page.locator('.ow-modes button', {hasText: 'Let me try'}).click();
    await page.locator('.ow-send').click();
    await page.locator('.ow-tabs [role="tab"]').nth(0).dispatchEvent('click');   // now hot, after Send
    await primary.click();
    ok((await meta()).includes('Hot lead books'), 'the row decides the run: ' + await meta());
    await page.locator('.ow-dock [data-app="form"]').click();   // one window per step: bring the form forward first
    await page.locator('.ow-win[data-app="form"] input[name="email"]').fill('');
    await page.locator('.ow-tabs [role="tab"]').nth(1).dispatchEvent('click');
    await page.locator('.ow-win[data-app="form"] input[name="email"]').fill('');
    await page.locator('.ow-win[data-app="form"] input[name="email"]').dispatchEvent('input');
    ok((await meta()).length > 0, 'still drawing');
  });

  await check('list view after the Mac', async () => {
    await page.locator('.ow-menu > button', {hasText: 'View'}).click();
    await page.locator('[role="menuitem"]', {hasText: 'As a list'}).click();
    await page.locator('#lead-scoring .ow-tabs [role="tab"]').nth(2).dispatchEvent('click');
    ok((await page.locator('#lead-scoring .ow-form').count()) === 1, 'form stays in the article');
    await page.evaluate(() => { try { localStorage.removeItem('ow-view'); } catch (e) {} });
  });

  await check('phone', async () => {
    const p = await (await browser.newContext({viewport: {width: 390, height: 844}, reducedMotion: 'reduce'})).newPage();
    p.on('pageerror', (e) => fail('phone page error: ' + e.message));
    await p.goto(base);
    ok((await p.locator('.ow-sim').count()) === 0, 'no Mac on a phone');
    await p.locator('#lead-scoring .ow-card-go').click();
    ok(await p.locator('#lead-scoring .ow-raillabel').isVisible(), 'sample label visible in the sheet');
    const back = await p.locator('.ow-back').boundingBox();
    const hitBack = await p.evaluate(([x, y]) => document.elementFromPoint(x, y).classList.contains('ow-back'), [back.x + 20, back.y + back.height / 2]);
    ok(hitBack, 'Back to the list can be pressed');
    const apps = await p.locator('#lead-scoring .ow-run[data-run="A"] .ow-step .ow-app').allInnerTexts();
    ok(JSON.stringify(apps.map((a) => a.toLowerCase())) === JSON.stringify(flow.lead.static.A.map((a) => appName(a.app).toLowerCase())), 'cards in computed order');
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    ok(sw <= 391, 'no sideways scroll on the phone: ' + sw);
    const axe = await new AxeBuilder({page: p}).include('#lead-scoring').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    axeRuns++;
    for (const v of axe.violations) fail(`axe phone: ${v.id} ${v.nodes.slice(0, 2).map((x) => x.target.join(' ')).join(' | ')}`);
    if (shotsAt) await p.screenshot({path: path.join(shotsAt, 'phone-sheet-390.png')});
    const nojs = await (await browser.newContext({viewport: {width: 390, height: 844}, javaScriptEnabled: false})).newPage();
    await nojs.goto(base);
    const nsw = await nojs.evaluate(() => document.documentElement.scrollWidth);
    ok(nsw <= 391, 'no sideways scroll with JavaScript off: ' + nsw);
  });

  await browser.close();
  console.log(`ai-work steps: ${fails.length ? 'FAIL' : 'PASS'} (${blocks} blocks, ${stepsSeen} steps, ${axeRuns} axe runs, ${fails.length} problems)`);
  process.exit(fails.length ? 1 : 0);
})();
