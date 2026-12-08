/* Browser check for every page: status, one h1, one main, title, no sideways scroll,
   automated WCAG A/AA checks (axe), no dead local links, keyboard menu, no-JS menu.
   Routes come from tools/build_site.py. Run a local preview first (tools/serve.py).
     BASE_URL=http://127.0.0.1:8780 NODE_PATH=<dir with playwright and @axe-core/playwright> node tests/site-smoke.js
   Uses the installed Google Chrome, so no browser download is needed. */
const {chromium} = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const base = process.env.BASE_URL || 'http://127.0.0.1:8780';
const routes = JSON.parse(execFileSync('python3', [path.join(root, 'tools/build_site.py'), '--routes'], {encoding: 'utf8'}));
const fails = [];
const fail = msg => { fails.push(msg); console.log('FAIL ' + msg); };

const roleSlugs = ['chief-of-staff', 'executive-assistant', 'operations-manager', 'marketing-operations', 'ai-automation'];

async function homeRoleDoors(page) {
  assert.equal(await page.locator('h1').textContent(), 'I turn leadership priorities into progress.');
  assert.equal(await page.locator('#top .roles').textContent(), 'Executive Operations × People Leadership × Intelligent Systems');
  assert.equal(await page.locator('#top .about-block > p').first().textContent(),
    'I help organizations align people, priorities, and processes, combining psychology-informed management with practical technology.');
  assert.ok(await page.getByRole('link', {name: 'Download résumé', exact: true}).first().isVisible());
  await page.locator('#top a[href="#case-studies"]').click();
  assert.equal(new URL(page.url()).hash, '#case-studies');
  await page.locator('#top a[href="#role-fit"]').click();
  assert.equal(new URL(page.url()).hash, '#role-fit');
  const doors = page.locator('#role-fit a');
  assert.deepEqual(await doors.allTextContents(), ['Chief of Staff', 'Executive Assistant to CEO', 'Operations Manager', 'Marketing Operations', 'AI Automation Specialist']);
  for (const [i, slug] of roleSlugs.entries()) {
    await doors.nth(i).click();
    assert.equal(new URL(page.url()).pathname, '/roles/' + slug);
    await page.goBack();
  }
}

async function homeReadingOrder(page) {
  const sections = await page.locator('main > section').evaluateAll(nodes => nodes.map(n => [n.id, n.getBoundingClientRect().top]));
  assert.deepEqual(sections.map(([id]) => id), ['top', 'numbers', 'recognition', 'case-studies', 'what-i-run', 'experience',
    'leadership', 'ai-lab', 'testimonials', 'ways', 'contact']);
  assert.ok(sections.every(([, y], i) => !i || y > sections[i - 1][1]), 'visual order must follow the DOM');
}

async function aboutTimeline(page) {
  assert.ok(await page.locator('#experience #about img[alt="Ciarra Amor G. Mazaredo"]').isVisible());
  assert.match(await page.locator('#about').textContent(), /A psychology degree and years of executive support/);
  const entries = await page.locator('#experience .xp-row').evaluateAll(nodes => nodes.map(n => [
    n.querySelector('.xp-role').firstChild.textContent.trim(), n.querySelector('.xp-when').firstChild.textContent.trim()
  ]));
  assert.deepEqual(entries, [
    ['Head of People & Culture', 'Jun 2024 to Oct 2026'], ['Real Estate Marketing Operations Head', 'Aug 2023 to Feb 2024'],
    ['Digital Marketing Specialist', 'Mar 2022 to Dec 2023'], ['SEO Analyst', 'Feb 2021 to Mar 2022'],
    ['Executive Assistant', 'Jul 2019 to Jan 2022']
  ]);
  assert.match(await page.locator('#experience .xp-extra').textContent(), /BS Psychology/);
}

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const links = new Set();
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce'});
      const page = await context.newPage();
      page.on('pageerror', e => fail(`page error at ${width}: ${e.message}`));
      for (const route of routes) {
        const res = await page.goto(base + route);
        if (route === '/') {
          await homeReadingOrder(page);
          await aboutTimeline(page);
          await homeRoleDoors(page);
        }
        const want = route === '/404' ? 404 : 200;
        if (res.status() !== 200 && !(route === '/404' && res.status() === want)) fail(`${route}: status ${res.status()}`);
        if (await page.locator('h1').count() !== 1) fail(`${route}: needs exactly one h1`);
        if (await page.locator('main').count() !== 1) fail(`${route}: needs exactly one main`);
        if (!(await page.title())) fail(`${route}: no title`);
        const cta = (await page.locator('header .nav-cta').innerText()).trim();
        if (!['Email me', 'Book a fit call', 'Book a call'].includes(cta)) fail(`${route}: header button reads "${cta}"`);
        const layout = await page.evaluate(() => ({vw: innerWidth, sw: document.documentElement.scrollWidth}));
        if (layout.sw > layout.vw + 1) fail(`${route}: sideways scroll at ${width} (${layout.sw} > ${layout.vw})`);
        for (const href of await page.locator('a[href]').evaluateAll(ns => ns.map(n => n.href))) if (href.startsWith(base)) links.add(href.split('#')[0]);
        const axe = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        for (const v of axe.violations) fail(`${route} at ${width}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
      }
      if (width === 390) {
        await page.goto(base + '/workflows');
        const toggle = page.locator('.nav-toggle');
        await toggle.focus(); await page.keyboard.press('Enter');
        if (await toggle.getAttribute('aria-expanded') !== 'true') fail('menu does not open from the keyboard');
        await page.keyboard.press('Escape');
        if (await toggle.getAttribute('aria-expanded') !== 'false') fail('Escape does not close the menu');
        if (!(await toggle.evaluate(el => el === document.activeElement))) fail('focus does not return to the menu button');
      }
      await context.close();
    }
    const ctx = await browser.newContext();
    for (const href of links) {
      const r = await ctx.request.get(href, {maxRedirects: 0});
      if (r.status() >= 400) fail(`dead local link: ${href} (${r.status()})`);
    }
    await ctx.close();
    const plain = await browser.newContext({javaScriptEnabled: false, viewport: {width: 390, height: 844}});
    const p = await plain.newPage();
    for (const route of routes.filter(r => r !== '/404')) {
      await p.goto(base + route);
      if (!(await p.locator('nav a[href="/workflows"]').isVisible())) fail(`${route}: menu links hidden without JavaScript`);
      if (!(await p.locator('h1').isVisible())) fail(`${route}: h1 hidden without JavaScript`);
    }
    await p.goto(base + '/case-studies');
    if (!(await p.locator('.cs-static a').first().isVisible())) fail('/case-studies: story list hidden without JavaScript');
    await plain.close();
    // AI Sprint and fit check (stage 7).
    const sp = await (await browser.newContext({viewport: {width: 390, height: 844}, reducedMotion: 'reduce'})).newPage();
    sp.on('pageerror', e => fail('ai-sprint page error: ' + e.message));
    await sp.goto(base + '/ai-sprint#fit-check'); await sp.waitForTimeout(300);
    const hb = await sp.locator('header').boundingBox(), fb = await sp.locator('#fit-check').boundingBox();
    if (fb.y < hb.height - 1) fail('fit check heading hides under the sticky header');
    await sp.goto(base + '/ai-sprint?workflow=weekly-report');
    if (await sp.inputValue('#process') !== 'weekly-report') fail('fit check does not prefill the workflow from the card link');
    const href0 = await sp.locator('[data-sprint-inquiry]').first().getAttribute('href');
    if (!/weekly%20report/.test(href0)) fail('Sprint email subject does not name its source: ' + href0);
    const pick = async v => { for (const [k, val] of Object.entries(v)) await sp.selectOption('#' + k, val); await sp.locator('#fit-form button').click(); return sp.locator('#fit-result').innerText(); };
    if (!/setting it up/i.test(await pick({frequency: 'daily', systems: 'supported', examples: 'yes', actions: 'draft'}))) fail('fit route: setup');
    if (!(await sp.locator('#fit-result').evaluate(el => el === document.activeElement))) fail('fit result does not take focus');
    if (!/fit call/i.test(await pick({actions: 'write'}))) fail('fit route: sprint');
    if (!/examples first/i.test(await pick({examples: 'no'}))) fail('fit route: prepare');
    if (!/free workflow/i.test(await pick({examples: 'yes', actions: 'draft', frequency: 'occasional'}))) fail('fit route: starter');
    for (const configured of ['https://example.com/fit', 'javascript:alert(1)']) {
      await sp.route('**/assets/site-config.js', r => r.fulfill({contentType: 'application/javascript', body: 'window.SITE=' + JSON.stringify({sprintBookingUrl: configured})}));
      await sp.goto(base + '/ai-sprint?workflow=weekly-report');
      const h = await sp.locator('[data-sprint-inquiry]').first().getAttribute('href');
      if (configured.startsWith('https') ? !/example\.com\/fit.*workflow=weekly-report/.test(h) : !h.startsWith('mailto:')) fail('booking link handling: ' + configured + ' gave ' + h);
      await sp.unroute('**/assets/site-config.js');
    }
    await sp.goto(base + '/ai-sprint?workflow=%3Cscript%3E');
    if (await sp.inputValue('#process') !== '' || (await sp.locator('[data-sprint-inquiry]').first().getAttribute('href')).includes('script')) fail('unsafe workflow value is not ignored');
    const np = await (await browser.newContext({javaScriptEnabled: false})).newPage();
    await np.goto(base + '/ai-sprint');
    if (await np.locator('#fit-form').isVisible()) fail('fit form shows without JavaScript');
    if (!(await np.locator('a[data-sprint-inquiry]').first().isVisible())) fail('Sprint email link hidden without JavaScript');
    if (!(await np.locator('.nojs-fit').isVisible())) fail('no-JS fit note hidden');
    await sp.goto(base + '/ai-sprint?workflow=error-alerts');
    if (await sp.inputValue('#process') !== 'error-alerts') fail('fit check does not prefill error-alerts');
    console.log(fails.length ? `\nsite smoke: ${fails.length} problem(s)` : `site smoke: PASS (${routes.length} routes at 1440 and 390, axe WCAG A/AA, ${links.size} local links, keyboard menu, no-JS menu)`);
    process.exitCode = fails.length ? 1 : 0;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
