// /ai-work data and build checks. Run after `python3 tools/build_site.py`.
//   node tests/ai-work.test.js            every check
//   node tests/ai-work.test.js --release  also fails while a video is missing (run before any push)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { scoreLead } = require('../workflows/lead-to-booked-call/score-lead.js');
const R = require('../assets/ai-work-render.js');
const data = require('../tools/ai_work.json');
const wf = require('../workflows/lead-to-booked-call/workflow.json');
const page = fs.readFileSync(path.join(ROOT, 'ai-work.html'), 'utf8');
const island = JSON.parse(page.match(/<script type="application\/json" id="ow-flow">([\s\S]*?)<\/script>/)[1].replace(/<\\\//g, '</'));
const T = Object.fromEntries([...page.match(/<template id="ow-ui">([\s\S]*?)<\/template>/)[1].matchAll(/<p data-k="(\w+)">([\s\S]*?)<\/p>/g)]
  .map(([, k, v]) => [k, v.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')]));
const lead = data.items.find((i) => i.id === 'lead-scoring'), morn = data.items.find((i) => i.id === 'morning-checks');
let blocks = 0;
const block = (name, fn) => { fn(); blocks++; };

block('samples', () => {
  for (const s of lead.samples) {
    const r = scoreLead(s);
    assert.deepStrictEqual({ score: r.score, tier: r.tier, reasons: r.reasons }, { score: s.score, tier: s.tier, reasons: s.reasons }, s.name);
    assert.match(s.email, /@example\.com$/, s.name + ' email');
    assert.match(s.name, /Sample/, s.name + ' is plainly made up');
  }
});

// D1: walk the n8n file here, apart from the build, and compare
function walk(w) {
  const nodes = Object.fromEntries(w.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').map((n) => [n.name, n]));
  const inc = new Set(Object.values(w.connections).flatMap((c) => (c.main || []).flat().map((t) => t.node)));
  const out = [];
  const go = (name, trail) => {
    trail = [...trail, name];
    const outs = (w.connections[name] || {}).main || [];
    if (nodes[name].type === 'n8n-nodes-base.if') { [0, 1].forEach((i) => { const nx = outs[i] || []; if (nx.length) go(nx[0].node, trail); else out.push(trail); }); return; }
    const nx = outs[0] || [];
    if (nx.length) go(nx[0].node, trail); else out.push(trail);
  };
  Object.keys(nodes).filter((n) => !inc.has(n)).forEach((t) => go(t, []));
  return { nodes, paths: out };
}
block('lead flow', () => {
  const w = walk(wf);
  assert.deepStrictEqual(w.paths.map((p) => p.length), [8, 11, 10, 3]);
  assert.deepStrictEqual(island.lead.paths.map((p) => p.nodes), w.paths);
  const shown = new Set(Object.values(island.lead.seq).flat());
  assert.strictEqual(shown.size, Object.keys(w.nodes).length);
  assert.strictEqual(shown.size, 16);
  assert.deepStrictEqual(Object.fromEntries(Object.entries(island.lead.seq).map(([k, v]) => [k, v.length])), { A: 11, B: 11, C: 13 });
  const cut = JSON.parse(JSON.stringify(wf));
  cut.connections['Still not booked?'].main[0] = [];
  const stops = walk(cut).paths.filter((p) => p[p.length - 1] === 'Still not booked?');
  assert.strictEqual(stops.length, 2, 'both outputs of the second If stop when its links are gone');
  console.log('  paths', w.paths.map((p) => p.length).join(', '), '·', shown.size, 'of 16 nodes shown');
});

// D3: the browser renders the same steps and the same HTML as the build
// node parameters straight from workflow.json, so a page built from a stale workflow fails here
const fromFile = Object.assign({}, island.lead, { nodes: Object.fromEntries(wf.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote')
  .map((n) => [n.name, { type: n.type, app: (island.lead.nodes[n.name] || {}).app, params: n.parameters }])) });
block('mock text', () => {
  for (const [rid, spec] of Object.entries(data.items[0].runs)) {
    const s = lead.samples[spec.sample];
    const arts = R.simulate(fromFile, spec, s, scoreLead(s), s.received, lead.booking_owner);
    assert.deepStrictEqual(arts, island.lead.static[rid], 'run ' + rid + ' steps');
    for (const a of arts) {
      const html = R.artHTML(a, T, island.lead.columns, island.lead.panels);
      assert.ok(page.includes(html), 'run ' + rid + ' step ' + a.step + ' (' + a.node + ') HTML differs from the build');
      assert.ok(!/https?:/.test(html), 'no link address in mock text: ' + a.node);
    }
  }
  const lastIf = (rid) => island.lead.static[rid].filter((a) => a.node === 'Still not booked?')[0].branch;
  assert.strictEqual(lastIf('C'), 1, 'run C stops at the second If'); assert.strictEqual(lastIf('B'), 0, 'run B follows up');
  const exprs = new Set();
  JSON.stringify(wf.nodes.filter((n) => n.type !== 'n8n-nodes-base.code')).replace(/\{\{(.*?)\}\}/g, (m, e) => exprs.add(e.trim()));
  assert.ok(exprs.size >= 20, 'at least 20 expressions, found ' + exprs.size);
  assert.throws(() => R.expr('$json.body.name.toUpperCase()', { json: { body: {} } }), /unknown expression/);
  const noGuest = R.expr(R.BOOKING, { json: { attendees: [{ email: 'owner@example.com', self: true }] } });
  assert.notStrictEqual(noGuest, '', 'an event with no guest never matches a blank-email row');
  // a changed Set assignment changes the row
  const changed = JSON.parse(JSON.stringify(island.lead));
  changed.nodes['Clean fields'].params.assignments.assignments.find((a) => a.name === 'status').value = 'fresh';
  const s0 = lead.samples[0];
  assert.strictEqual(R.simulate(changed, data.items[0].runs.A, s0, scoreLead(s0), 'x', 'o@example.com')[2].row.status, 'fresh');
});

block('n8n panels', () => {
  const names = Object.keys(island.lead.panels);
  assert.strictEqual(names.length, 16);
  for (const n of names) {
    const h = island.lead.panels[n];
    for (const k of [T.starts, T.does, T.passes]) assert.ok(h.includes('>' + k + '<'), n + ' panel has ' + k);
    const type = island.lead.nodes[n].type;
    const wantRule = /\.(if|wait|code)$/.test(type);
    assert.strictEqual(h.includes('>' + T.rule + '<'), wantRule, n + ' rule line');
  }
  assert.ok(!/\?<\/|\? \</.test(page.replace(/Hot lead\? \(|Still not booked\? \(/g, '')), 'node names ending in ? are followed by their type');
});

// D4, D5, D7: morning checks from the printed run, on the rows shown
block('morning', () => {
  const term = morn.terminal;
  const nums = term.filter((l) => /^\d\. /.test(l));
  assert.strictEqual(nums.length, 6);
  const found = Number(term.find((l) => l.startsWith('Found: ')).slice(7));
  assert.strictEqual(found, nums.reduce((s, l) => s + Number(l.split(': ').pop()), 0));
  assert.match(term.find((l) => l.startsWith('Now: ')), /^Now: \d{4}-\d{2}-\d{2} \d{2}:\d{2}\. Registers: made-up registers$/);
  assert.ok(morn.command.includes(term.find((l) => l.startsWith('Now: ')).slice(5, 21)), 'command and Now line share the time');
  assert.strictEqual(new Set(Object.values(morn.reads).flatMap((r) => Object.keys(r))).size, 7);
  const tabs = term.find((l) => l.startsWith('Tabs read: ')).slice(11).split(', ');
  assert.strictEqual(tabs.length, 9);
  for (const l of term.filter((x) => x.startsWith('   - '))) {
    const m = l.match(/^ {3}- (\w+) row (\d+): /);
    assert.ok(morn.sheets[m[1]].rows[m[2] - 2], 'detail row exists: ' + l);
  }
  assert.ok(!('rows' in morn) && !('missing' in morn), 'typed rows and the old missing list are gone');
  assert.ok(page.includes('Six checks run from one command. In this run they read nine tabs and found three items.'), 'How soon sentence carries computed numbers');
  for (const [tab, s] of Object.entries(morn.sheets)) {
    assert.ok(s.rows.length > 0, tab + ' has rows');
    for (const r of s.rows) {
      assert.deepStrictEqual(Object.keys(r), s.header, tab + ' row keys');
      for (const v of Object.values(r)) {
        assert.ok(!/[.?!]$/.test(v), tab + ' cell ends in punctuation: ' + v);
        assert.ok(v.split(/\s+/).length <= 6, tab + ' cell over 6 words: ' + v);
      }
    }
  }
});

// C1: no visible copy typed into the scripts
block('no copy in script', () => {
  const allow = new Set(['application/json', 'ow-sample', 'ow-send', 'ow-view', 'n8n-nodes-base.webhook']);
  for (const f of ['assets/ai-work.js', 'assets/ai-work-render.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/new Error\([^)]*\)/g, '');
    const lits = [...src.matchAll(/'([^'\\\n]*)'/g)].map((m) => m[1]).filter((s) => /[A-Za-z]{2,} [A-Za-z]{2,}/.test(s) && !/[<>{}=#()]|\\/.test(s) && !/^(ow-|\.)/.test(s) && !s.split(' ').every((w) => /^(ow|gm|gs|gc|sk)-/.test(w)) && !allow.has(s));
    assert.deepStrictEqual(lits, [], f + ' has copy literals');
  }
});

// L1: tool names, logo slots, the trademark note
block('brands', () => {
  const apps = data.apps;
  const crypto = require('crypto');
  for (const [id, a] of Object.entries(apps)) {
    if (!a.logo) continue;
    assert.ok(a.logo_source && a.logo_sha256, id + ' logo has a source and a hash');
    const owner = { gmail: /\.gstatic\.com$/, sheets: /\.gstatic\.com$/, calendar: /\.gstatic\.com$/, slack: /(slack-edge\.com|slack\.com|widencollective\.com)$/ }[id];
    assert.ok(owner && owner.test(new URL(a.logo_source).hostname), id + ' logo comes from its owner');
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, a.logo.replace(/^\//, '')))).digest('hex');
    assert.strictEqual(hash, a.logo_sha256, id + ' logo file is the owner\'s file, unaltered');
  }
  assert.ok(page.includes(data.trademark[2]), 'Slack notice on the page');
  const visible = page.replace(/<script[\s\S]*?<\/script>/g, '').replace(data.trademark[2], '');
  const bad = [...visible.matchAll(/Slack(?! (app|channel|message|node|Technologies))/g)];
  assert.strictEqual(bad.length, 0, 'Slack always followed by app, channel or message');
  const gbad = [...visible.replace(data.trademark[0], '').matchAll(/(Gmail|Google Sheets|Google Calendar)(?! (app|node|booking|Trigger|calendar|spreadsheet))/g)].map((m) => m[0]);
  assert.deepStrictEqual(gbad, [], 'Google names used as adjectives');
});

block('video lines', () => {
  const v = (it) => it.value.map((x) => x[1]).join(' ');
  assert.ok(v(lead).includes('Your team knows who to call first.'), 'lead panel keeps the line video 1 leans on');
  assert.ok(v(lead).includes('Every score lists its reasons.'), 'lead panel keeps its reasons line');
  assert.ok(/One short list/.test(v(morn)), 'morning panel keeps its one short list line');
});

block('video', () => {
  for (const it of data.items) {
    if (process.argv.includes('--release')) assert.ok(it.video, it.id + ' has a video before release');
    if (it.video) {
      for (const k of ['src', 'poster', 'captions']) assert.ok(fs.existsSync(path.join(ROOT, it.video[k].replace(/^\//, ''))), it.id + ' ' + k + ' file exists');
      const cues = fs.readFileSync(path.join(ROOT, it.video.captions.replace(/^\//, '')), 'utf8').split('\n\n').slice(1).filter(Boolean).map((c) => c.trim().split('\n').slice(2).join(' '));
      const spoken = island.narration[it.id === 'lead-scoring' ? 'lead' : 'morning'].map((f) => f.voice);
      assert.deepStrictEqual(cues, spoken, it.id + ' captions equal the transcript');
      assert.ok(page.includes('<track kind="captions"'), 'captions track');
      assert.ok(!/<video[^>]*\b(autoplay|muted)\b/.test(page), 'no autoplay, no muted');
    }
  }
});

console.log('ai-work: PASS (' + blocks + ' blocks)');
