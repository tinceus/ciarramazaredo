/* Renders the lead workflow's own n8n expressions for the /ai-work simulation.
   Only the expression shapes the workflow file uses are known; any other shape throws, so a change to the
   workflow cannot be shown wrong in silence. tools/build_site.py holds the same rules in Python. */
(function (root) {
  const BOOKING = '((($json.attendees || []).find(a => !a.self && !a.resource) || {}).email || "no-guest-on-this-event").toLowerCase()';
  const S = (v) => (v === undefined || v === null ? '' : String(v));
  const RULES = [
    [/^\$now\.toISO\(\)$/, (m, c) => c.now],
    [/^\(\$json\.body\.(\w+) \|\| ""\)\.trim\(\)(\.toLowerCase\(\))?$/, (m, c) => { const v = S(c.json.body[m[1]]).trim(); return m[2] ? v.toLowerCase() : v; }],
    [/^\$json\.body\.(\w+) \|\| "([^"]*)"$/, (m, c) => S(c.json.body[m[1]]) || m[2]],
    [/^\$json\.(\w+)$/, (m, c) => c.json[m[1]]],
    [/^\$json\.(\w+)\.split\(' '\)\[0\]$/, (m, c) => S(c.json[m[1]]).split(' ')[0]],
    [/^\$\('([^']+)'\)\.item\.json\.(\w+)(\.split\(' '\)\[0\])?$/, (m, c) => { const n = c.nodes[m[1]]; if (!n) throw new Error('no output yet for ' + m[1]); const v = n[m[2]]; return m[3] ? S(v).split(' ')[0] : v; }],
  ];

  function expr(e, ctx) {
    e = e.trim();
    if (e === BOOKING) return (S(((ctx.json.attendees || []).find((a) => !a.self && !a.resource) || {}).email) || 'no-guest-on-this-event').toLowerCase();
    for (const [re, fn] of RULES) { const m = e.match(re); if (m) return fn(m, ctx); }
    throw new Error('unknown expression: ' + e);
  }
  // A parameter value: plain text, or "=" followed by text with {{ expressions }}.
  function value(v, ctx) {
    if (typeof v !== 'string' || v[0] !== '=') return v;
    const body = v.slice(1), whole = body.match(/^\{\{([\s\S]*?)\}\}$/);
    if (whole) return expr(whole[1], ctx);  // a lone expression keeps its type (a score stays a number)
    return body.replace(/\{\{([\s\S]*?)\}\}/g, (_, e) => S(expr(e, ctx)));
  }
  // An If node: output 0 when the condition holds, output 1 when it does not.
  function decide(params, ctx) {
    const c = params.conditions;
    const results = c.conditions.map((k) => {
      const left = S(value(k.leftValue, ctx)), right = S(value(k.rightValue, ctx)), op = k.operator.operation;
      if (op === 'equals') return left === right;
      if (op === 'notEquals') return left !== right;
      throw new Error('unknown operator: ' + op);
    });
    return (c.combinator === 'or' ? results.some(Boolean) : results.every(Boolean)) ? 0 : 1;
  }
  // ---- one run for one lead: the same walk as simulate() in tools/ai_work_build.py
  function seqOf(flow, spec) {
    const P = Object.fromEntries(flow.paths.map((p) => [p.id, p]));
    if (spec.insert) {
      const base = P[spec.path], ins = P[spec.insert.path], at = base.nodes.indexOf(spec.insert.after) + 1;
      return [...base.nodes.slice(0, at).map((n) => [n, base]), ...ins.nodes.map((n) => [n, ins]), ...base.nodes.slice(at).map((n) => [n, base])];
    }
    return spec.paths.flatMap((id) => P[id].nodes.map((n) => [n, P[id]]));
  }
  function simulate(flow, spec, lead, score, now, owner) {
    const row = {}, seen = {}, prev = {}, arts = [], stopped = new Set();
    for (const [name, path] of seqOf(flow, spec)) {
      if (stopped.has(path.id)) continue;
      const n = flow.nodes[name], t = n.type, p = n.params, trig = flow.triggers.includes(name);
      const c = { json: trig ? {} : (prev[path.id] || {}), nodes: seen, now };
      let out, art;
      if (t === 'n8n-nodes-base.webhook') {
        out = { body: Object.fromEntries(flow.fields.map((k) => [k, lead[k] || ''])) };
        art = { kind: 'form', fields: flow.fields.map((k) => [k, out.body[k]]) };
      } else if (t === 'n8n-nodes-base.googleCalendarTrigger') {
        out = { summary: p.options.matchTerm, attendees: [{ email: owner, self: true }, { email: lead.email || '' }] };
        art = { kind: 'calendar', title: p.options.matchTerm, guest: lead.email || '' };
      } else if (t === 'n8n-nodes-base.set') {
        out = {}; p.assignments.assignments.forEach((a) => { out[a.name] = value(a.value, c); });
        art = { kind: 'n8n', node: name, out: Object.keys(out).map((k) => [k, out[k]]) };
      } else if (t === 'n8n-nodes-base.code') {
        out = Object.assign({}, c.json, { score: score.score, tier: score.tier, reasons: score.reasons.join('; ') });
        art = { kind: 'n8n', node: name, score: score.score, tier: score.tier, reasons: score.reasons };
      } else if (t === 'n8n-nodes-base.if') {
        const b = decide(p, c);
        if (name in path.branch && path.branch[name] !== b) throw new Error(name + ' decides ' + b + ', the path says ' + path.branch[name]);
        out = c.json; art = { kind: 'n8n', node: name, branch: b };
      } else if (t === 'n8n-nodes-base.wait') {
        out = c.json; art = { kind: 'n8n', node: name };
      } else if (t === 'n8n-nodes-base.googleSheets') {
        const op = p.operation, before = Object.assign({}, row);
        if (op === 'append') Object.assign(row, c.json);
        else if (op === 'update') {
          const vals = {}; Object.entries(p.columns.value).forEach(([k, v]) => { vals[k] = value(v, c); });
          const key = p.columns.matchingColumns[0];
          if (S(vals[key]) !== S(row[key])) { stopped.add(path.id); arts.push({ kind: 'nomatch', step: arts.length + 1, node: name, app: n.app }); continue; }
          Object.assign(row, vals);
        } else {
          const f = p.filtersUI.values[0];
          if (S(value(f.lookupValue, c)) !== S(row[f.lookupColumn])) throw new Error('read found no row');
        }
        out = Object.assign({}, row);
        art = { kind: 'sheets', op, tab: p.sheetName.value, row: Object.assign({}, row), changed: Object.keys(row).filter((k) => before[k] !== row[k]) };
      } else if (t === 'n8n-nodes-base.gmail') {
        art = { kind: 'gmail', to: value(p.sendTo, c), subject: p.subject, body: value(p.message, c) }; out = c.json;
      } else if (t === 'n8n-nodes-base.slack') {
        art = { kind: 'slack', channel: p.channelId.value, text: value(p.text, c) }; out = c.json;
      } else throw new Error('no app for ' + t);
      seen[name] = out; prev[path.id] = out;
      Object.assign(art, { step: arts.length + 1, node: name, app: n.app });
      arts.push(art);
    }
    return arts;
  }

  // ---- one step's artifact as HTML: the same string art_html() writes into the page
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };
  const esc = (v) => S(v).replace(/[&<>"']/g, (ch) => ESC[ch]);
  const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (k in o ? S(o[k]) : m));
  const disp = (T) => (v, key) => { v = S(v); if ((key === 'name' || key === 'email') && !v.trim()) return T.not_given; return v.replace(/https?:\/\/\S+/g, T.booking_link).split('+-').join('-'); };
  const pair = (k, v) => '<div class="ow-pair"><p class="ow-k">' + esc(k) + '</p><p>' + esc(v) + '</p></div>';
  function artHTML(a, T, cols, panels) {
    const d = disp(T); let body;
    if (a.kind === 'form') body = a.fields.map(([f, v]) => pair(T['field_' + f], d(v, f))).join('');
    else if (a.kind === 'sheets') {
      const head = cols.map((c) => '<th scope="col"><span>' + esc(c) + '</span></th>').join('');
      const cells = cols.map((c) => '<td data-col="' + esc(c) + '"' + (a.changed.includes(c) ? ' class="ow-new"' : '') + '><span>' + esc(d(a.row[c] === undefined ? '' : a.row[c], c)) + '</span></td>').join('');
      body = '<p class="ow-sheetbar">' + esc(a.tab) + '</p><div class="ow-grid" role="region" tabindex="0" aria-label="' + esc(a.tab) + '"><table><thead><tr>' + head + '</tr></thead><tbody><tr>' + cells + '</tr></tbody></table></div>';
    } else if (a.kind === 'gmail') {
      body = '<p class="ow-banner">' + esc(T.not_sent) + '</p>' + pair(T.to, d(a.to, 'email')) + pair(T.subject, a.subject) + '<div class="ow-mailbody">' + a.body.split('\n\n').map((x) => '<p>' + esc(d(x)) + '</p>').join('') + '</div>';
    } else if (a.kind === 'slack') body = '<p class="ow-banner">' + esc(T.not_posted) + '</p>' + pair(T.channel, a.channel) + '<p class="ow-msg">' + esc(d(a.text)) + '</p>';
    else if (a.kind === 'calendar') body = '<p class="ow-calhead">' + esc(T.cal_page) + '</p><p class="ow-caltitle">' + esc(a.title) + '</p><p class="ow-k">' + esc(T.cal_pick) + '</p><p class="ow-times">' + esc(T.cal_times) + '</p>' + pair(T.cal_guest, d(a.guest, 'email')) + '<p class="ow-booked">' + esc(T.cal_booked) + '</p>';
    else if (a.kind === 'n8n') {
      let extra = '';
      if (a.out) extra = '<div class="ow-out">' + a.out.map(([f, v]) => pair(f, d(v, f))).join('') + '</div>';
      if ('score' in a) extra = '<p class="ow-result">' + esc(fmt(T.score_line, { score: a.score, tier: T['tier_' + a.tier] })) + '</p><ul class="ow-reasons">' + a.reasons.map((r) => '<li>' + esc(d(r)) + '</li>').join('') + '</ul>';
      if ('branch' in a) extra = '<p class="ow-result">' + esc(fmt(T.decided, { way: T['way_' + a.branch] })) + '</p>';
      body = panels[a.node] + extra;
    } else if (a.kind === 'nomatch') body = '<p class="ow-result">' + esc(T.no_match) + '</p>';
    else throw new Error('unknown artifact ' + a.kind);
    return '<div class="ow-art" data-kind="' + a.kind + '">' + body + '</div>';
  }
  const api = { expr, value, decide, BOOKING, seqOf, simulate, artHTML, esc, fmt };
  if (typeof module !== 'undefined') module.exports = api; else root.OW_RENDER = api;
})(this);
