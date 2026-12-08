/* Browser check for every page: status, one h1, one main, title, no sideways scroll,
   automated WCAG A/AA checks (axe), no dead local links, keyboard menu, no-JS menu.
   Routes come from tools/build_site.py. Run a local preview first (tools/serve.py).
     BASE_URL=http://127.0.0.1:8780 NODE_PATH=<dir with playwright and @axe-core/playwright> node tests/site-smoke.js
   Uses the installed Google Chrome, so no browser download is needed. */
const {chromium} = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default;
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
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
  assert.ok(await page.locator('main [tabindex]').evaluateAll(nodes => nodes.every(n => n.tabIndex <= 0)),
    'keyboard order must follow the DOM');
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

const menuLinks = [
  ['About', '/#about'], ['Expertise', '/roles'], ['Selected Work', '/case-studies'],
  ['AI Lab', '/workflows'], ['Working With Me', '/#ways'], ['Résumé', '/resume']
];

async function menuDestinations(page, route, noScript = false) {
  const anchors = page.locator('#nav-menu a');
  assert.deepEqual(await anchors.evaluateAll(nodes => nodes.map(n => [n.textContent, n.getAttribute('href')])), menuLinks);
  const talk = page.locator('header .nav-cta');
  assert.deepEqual([await talk.textContent(), await talk.getAttribute('href')], ['Let’s Talk', '/contact']);
  const group = route.startsWith('/industries') || route.startsWith('/roles') ? '/roles' :
    route.startsWith('/case-studies') ? '/case-studies' : ['/workflows', '/ai-work'].includes(route) ? '/workflows' :
    ['/how-i-work', '/test-me', '/sample-assessment', '/ai-sprint'].includes(route) ? '/#ways' : null;
  if (group) assert.equal(await page.locator('#nav-menu [aria-current]').getAttribute('href'), group);
  if (noScript) {
    for (const anchor of await anchors.all()) assert.ok(await anchor.isVisible(), route + ': no-JS menu');
    const children = {'/roles': ['/industries', '/#what-i-run', ...roleSlugs.map(slug => '/roles/' + slug)],
      '/': ['/test-me', '/ai-sprint', '/how-i-work'], '/workflows': ['/ai-work#lead-scoring']};
    for (const href of children[route] || []) assert.ok(await page.locator('main a[href="' + href + '"]').first().isVisible(), href);
  }
}

async function inquiryDrafts(page) {
  await page.goto(base + '/contact?role=executive-assistant#hiring');
  assert.equal(await page.inputValue('#role'), 'executive-assistant');
  await page.fill('#priority', 'Calendar & board prep');
  await page.locator('#hiring-form button').click();
  const hiring = page.locator('#hiring-form [data-draft]');
  const mail = new URL(await hiring.getAttribute('href'));
  assert.equal(mail.protocol + mail.pathname, 'mailto:ciarramazaredo@gmail.com');
  assert.equal(mail.searchParams.get('subject'), 'Employment inquiry: Executive Assistant to CEO');
  assert.equal(mail.searchParams.get('body'), 'First priority: Calendar & board prep');
  assert.ok(await hiring.evaluate(el => el === document.activeElement));
  await page.fill('#priority', 'New priority');
  assert.ok(await hiring.isHidden());
  await page.fill('#process-name', 'Weekly report');
  await page.fill('#tools', 'Sheets & email');
  await page.locator('#consulting-form button').click();
  const consulting = new URL(await page.locator('#consulting-form [data-draft]').getAttribute('href'));
  assert.equal(consulting.protocol + consulting.pathname, 'mailto:ciarramazaredo@gmail.com');
  assert.equal(consulting.searchParams.get('subject'), 'Consulting inquiry');
  assert.equal(consulting.searchParams.get('body'), 'Process: Weekly report\r\nTools: Sheets & email');
  await page.goto(base + '/contact?role=unlisted');
  assert.equal(await page.inputValue('#role'), '');
}

async function emailAlongsideBooking(page) {
  const interview = 'https://example.com/interview', discovery = 'https://example.com/discovery';
  for (const [bookingUrl, sprintBookingUrl] of [[null, null], ['bad url', 'javascript:void(0)'],
    [interview, null], [null, discovery], [interview, discovery]]) {
    await page.route('**/assets/site-config.js', route => route.fulfill({contentType: 'application/javascript',
      body: 'window.SITE=' + JSON.stringify({bookingUrl, sprintBookingUrl})}));
    await page.goto(base + '/contact');
    for (const [key, expected] of [['bookingUrl', bookingUrl === interview ? interview : null],
      ['sprintBookingUrl', sprintBookingUrl === discovery ? discovery : null]]) {
      const calendar = page.locator('[data-calendar="' + key + '"]');
      assert.equal(await calendar.isVisible(), Boolean(expected));
      assert.equal(await calendar.getAttribute('href'), expected);
      const email = calendar.locator('..').locator('a[href^="mailto:"]');
      assert.ok(await email.isVisible());
      assert.match(decodeURIComponent(await email.getAttribute('href')), key === 'bookingUrl' ? /Employment inquiry/ : /Consulting inquiry/);
    }
    await page.unroute('**/assets/site-config.js');
  }
}

const roleChecks = {
  'chief-of-staff': {
    proof: '/case-studies/edgyvis-people-ops', resume: '/resume', file: 'ChiefOfStaff',
    plan: ['Map priorities and stakeholders.', 'Own leadership reporting and accountability.', 'Improve cross-functional execution.']
  },
  'executive-assistant': {
    proof: '/case-studies/yokly-onboarding', resume: '/resume-executive-assistant', file: 'ATS_ExecutiveAssistant',
    plan: ['Audit calendar, inbox and meeting routines.', 'Own prep, scheduling and follow-ups.', 'Reduce administrative friction.']
  },
  'operations-manager': {
    proof: '/case-studies/edgyvis-people-ops', resume: '/resume-operations-manager', file: 'ATS_OperationsManager',
    plan: ['Map processes and bottlenecks.', 'Standardize critical workflows.', 'Measure operational improvement.']
  },
  'marketing-operations': {
    proof: '/case-studies/email-funnel', resume: '/resume-marketing-ops', file: 'ATS_MarketingOps',
    plan: ['Audit funnel, channels and measurement.', 'Improve campaign execution and reporting.', 'Optimize using data and tests.']
  },
  'ai-automation': {
    proof: '/ai-work', resume: '/resume-ai-automation', file: 'ATS_AIAutomation',
    plan: ['Map repetitive workflows and risk.', 'Build and test selected automations.', 'Evaluate reliability, impact and adoption.']
  }
};

async function rolePlanMatchesRole(page, slug) {
  const rows = await page.locator('.start li').allTextContents();
  const horizons = ['Days 1 to 30.', 'Days 31 to 60.', 'Days 61 to 90.'];
  assert.deepEqual(rows, roleChecks[slug].plan.map((step, i) => horizons[i] + ' ' + step));
  assert.match(await page.locator('.start').locator('xpath=preceding-sibling::p[1]').textContent(), /proposed plan/i);
}

async function firstProofByRole(page, slug) {
  assert.equal(await page.locator('.lede + h2').textContent(), 'Curated proof');
  await page.locator('.lede + h2 + .next a').first().click();
  assert.equal(new URL(page.url()).pathname, roleChecks[slug].proof);
  await page.goBack();
}

async function roleDownloads(page, slug) {
  const expected = roleChecks[slug], next = page.locator('article .cta-row').last();
  const href = await next.getByRole('link', {name: 'Download my résumé'}).getAttribute('href');
  assert.equal(href, expected.resume);
  const pdf = await page.request.get(base + href);
  const stem = '/assets/Ciarra_Mazaredo_Resume_' + expected.file;
  assert.equal(new URL(pdf.url()).pathname, stem + '.pdf');
  assert.ok(pdf.ok() && (await pdf.body()).subarray(0, 5).equals(Buffer.from('%PDF-')));
  if (['executive-assistant', 'operations-manager'].includes(slug)) {
    const wordHref = await next.getByRole('link', {name: 'Word file'}).getAttribute('href');
    assert.equal(wordHref, stem + '.docx');
    const docx = await page.request.get(base + wordHref);
    assert.ok(docx.ok() && (await docx.body()).readUInt32LE(0) === 0x04034b50);
  }
  await next.getByRole('link', {name: 'Discuss an opportunity'}).click();
  assert.equal(new URL(page.url()).hash, '#hiring');
  assert.equal(await page.inputValue('#role'), slug);
  await page.goBack();
}

(async () => {
  const browser = await chromium.launch({channel: 'chrome', headless: true});
  const links = new Set();
  try {
    const shots = process.env.SCREENSHOT_DIR;
    if (shots) fs.mkdirSync(shots, {recursive: true});
    for (const width of [1440, 390]) {
      const context = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce'});
      const page = await context.newPage();
      page.on('pageerror', e => fail(`page error at ${width}: ${e.message}`));
      if (shots && process.env.BASELINE_URL) {
        await page.goto(process.env.BASELINE_URL);
        await page.screenshot({path: path.join(shots, 'home-before-' + width + '.png'), fullPage: true});
      }
      for (const route of routes) {
        const res = await page.goto(base + route);
        if (shots && ['/', '/contact', '/roles', '/ai-sprint', ...roleSlugs.map(s => '/roles/' + s)].includes(route)) {
          const file = (route === '/' ? 'home' : route.slice(1).replaceAll('/', '-')) + '-' + width + '.png';
          await page.screenshot({path: path.join(shots, file), fullPage: true});
          if (route === '/') await page.locator('#about').screenshot({path: path.join(shots, 'about-' + width + '.png')});
        }
        if (route === '/') {
          await homeReadingOrder(page);
          await aboutTimeline(page);
          await homeRoleDoors(page);
        }
        if (route.startsWith('/roles/')) {
          const slug = route.split('/').pop();
          await rolePlanMatchesRole(page, slug);
          await firstProofByRole(page, slug);
          await roleDownloads(page, slug);
        }
        if (route.startsWith('/industries/')) {
          assert.match(await page.locator('.start li').first().textContent(), /Meet the team and map the recurring work/);
          assert.match(await page.locator('.start li').last().textContent(), /agree how to measure it/);
        }
        const want = route === '/404' ? 404 : 200;
        if (res.status() !== 200 && !(route === '/404' && res.status() === want)) fail(`${route}: status ${res.status()}`);
        if (await page.locator('h1').count() !== 1) fail(`${route}: needs exactly one h1`);
        if (await page.locator('main').count() !== 1) fail(`${route}: needs exactly one main`);
        if (!(await page.title())) fail(`${route}: no title`);
        await menuDestinations(page, route);
        const layout = await page.evaluate(() => ({vw: innerWidth, sw: document.documentElement.scrollWidth}));
        if (layout.sw > layout.vw + 1) fail(`${route}: sideways scroll at ${width} (${layout.sw} > ${layout.vw})`);
        for (const href of await page.locator('a[href]').evaluateAll(ns => ns.map(n => n.href))) if (href.startsWith(base)) links.add(href.split('#')[0]);
        const axe = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        for (const v of axe.violations) fail(`${route} at ${width}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
      }
      await inquiryDrafts(page);
      await emailAlongsideBooking(page);
      if (width === 390) {
        await page.goto(base + '/workflows');
        const toggle = page.locator('.nav-toggle');
        await toggle.focus(); await page.keyboard.press('Enter');
        if (shots) await page.screenshot({path: path.join(shots, 'menu-' + width + '.png')});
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
      await menuDestinations(p, route, true);
      if (route.startsWith('/roles/')) {
        assert.ok(await p.locator('article a[href^="mailto:"][href*="subject="]').isVisible(), route + ': no-JS role email');
      }
      if (route === '/contact') {
        assert.ok(await p.locator('#hiring-form').isHidden() && await p.locator('#consulting-form').isHidden());
        for (const intent of ['Employment', 'Consulting']) assert.ok(await p.locator('a[href*="subject=' + intent + '"]').isVisible());
      }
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
      assert.ok(h.startsWith('mailto:') && h.includes('weekly%20report'), 'Sprint email remains available');
      const calendar = sp.locator('[data-calendar="sprintBookingUrl"]').first();
      if (configured.startsWith('https')) {
        assert.match(await calendar.getAttribute('href'), /example\.com\/fit.*workflow=weekly-report/);
        assert.ok(await calendar.isVisible());
      } else assert.ok(await calendar.isHidden());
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
