"""Builds /ai-work: the Mac simulation's data and its no-JS page.

Everything a step shows is computed: the paths walk the n8n file, the mock emails and rows come from the
nodes' own expressions, the morning checks come from the real script's printed lines (tools/sync_morning_checks.py).
assets/ai-work-render.js holds the same expression rules for the browser; tests/ai-work.test.js compares the two.
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WF_FILE = 'workflows/lead-to-booked-call/workflow.json'
BOOKING = '((($json.attendees || []).find(a => !a.self && !a.resource) || {}).email || "no-guest-on-this-event").toLowerCase()'
APP = {  # node type -> app window. Any other type raises.
    'n8n-nodes-base.webhook': 'form', 'n8n-nodes-base.googleCalendarTrigger': 'calendar',
    'n8n-nodes-base.googleSheets': 'sheets', 'n8n-nodes-base.gmail': 'gmail', 'n8n-nodes-base.slack': 'slack',
    'n8n-nodes-base.set': 'n8n', 'n8n-nodes-base.code': 'n8n', 'n8n-nodes-base.if': 'n8n', 'n8n-nodes-base.wait': 'n8n',
}
TYPE_LABEL = {
    'n8n-nodes-base.webhook': 'Webhook node', 'n8n-nodes-base.googleCalendarTrigger': 'Google Calendar Trigger node',
    'n8n-nodes-base.googleSheets': 'Google Sheets node', 'n8n-nodes-base.gmail': 'Gmail node', 'n8n-nodes-base.slack': 'Slack node',
    'n8n-nodes-base.set': 'Set node', 'n8n-nodes-base.code': 'Code node', 'n8n-nodes-base.if': 'If node', 'n8n-nodes-base.wait': 'Wait node',
}
EXCLUDED, STOPPED = [], []  # nodes left out of every shown path; both empty: the full funnel is shown


# ---------------------------------------------------------------- expressions (same rules as ai-work-render.js)

def tab_label(esc, t):
    """'Alex, dental studio' -> name, then the rest in a span that drops to its own line on phones (the text stays the same)."""
    name, _, rest = t.partition(', ')
    return esc(name) + (', <span class="ow-tabsub">%s</span>' % esc(rest) if rest else '')

def _s(v):
    return '' if v is None else str(v)


RULES = [
    (re.compile(r'^\$now\.toISO\(\)$'), lambda m, c: c['now']),
    (re.compile(r'^\(\$json\.body\.(\w+) \|\| ""\)\.trim\(\)(\.toLowerCase\(\))?$'),
     lambda m, c: (_s(c['json']['body'].get(m[1])).strip().lower() if m[2] else _s(c['json']['body'].get(m[1])).strip())),
    (re.compile(r'^\$json\.body\.(\w+) \|\| "([^"]*)"$'), lambda m, c: _s(c['json']['body'].get(m[1])) or m[2]),
    (re.compile(r'^\$json\.(\w+)$'), lambda m, c: c['json'].get(m[1])),
    (re.compile(r"^\$json\.(\w+)\.split\(' '\)\[0\]$"), lambda m, c: _s(c['json'].get(m[1])).split(' ')[0]),
    (re.compile(r"^\$\('([^']+)'\)\.item\.json\.(\w+)(\.split\(' '\)\[0\])?$"),
     lambda m, c: (_s(c['nodes'][m[1]].get(m[2])).split(' ')[0] if m[3] else c['nodes'][m[1]].get(m[2]))),
]


def expr(e, c, used=None):
    e = e.strip()
    if used is not None:
        used.add(e)
    if e == BOOKING:
        guest = next((a for a in c['json'].get('attendees') or [] if not a.get('self') and not a.get('resource')), {})
        return (_s(guest.get('email')) or 'no-guest-on-this-event').lower()
    for rx, fn in RULES:
        m = rx.match(e)
        if m:
            return fn(m, c)
    raise ValueError('unknown expression: ' + e)


def value(v, c, used=None):
    if not isinstance(v, str) or not v.startswith('='):
        return v
    body = v[1:]
    whole = re.fullmatch(r'\{\{([\s\S]*?)\}\}', body)
    if whole:
        return expr(whole[1], c, used)
    return re.sub(r'\{\{([\s\S]*?)\}\}', lambda m: _s(expr(m[1], c, used)), body)


def decide(params, c, used=None):
    cs = params['conditions']
    res = []
    for k in cs['conditions']:
        left, right, op = _s(value(k['leftValue'], c, used)), _s(value(k.get('rightValue', ''), c, used)), k['operator']['operation']
        if op not in ('equals', 'notEquals'):
            raise ValueError('unknown operator: ' + op)
        res.append(left == right if op == 'equals' else left != right)
    ok = any(res) if cs.get('combinator') == 'or' else all(res)
    return 0 if ok else 1


# ---------------------------------------------------------------- D1: every path of the lead workflow
def lead_flow():
    wf = json.load(open(os.path.join(ROOT, WF_FILE), encoding='utf-8'))
    nodes = {n['name']: n for n in wf['nodes'] if n['type'] != 'n8n-nodes-base.stickyNote'}
    for n in nodes.values():
        if n['type'] not in APP:
            raise ValueError('no app for node type %s (%s)' % (n['type'], n['name']))
    conns = wf['connections']
    incoming = {t['node'] for c in conns.values() for out in c.get('main', []) for t in out}
    triggers = [n for n in nodes if n not in incoming]
    paths = []

    def walk(name, trail):
        trail = trail + [name]
        outs = conns.get(name, {}).get('main', [])
        if nodes[name]['type'] == 'n8n-nodes-base.if':
            for i in (0, 1):  # an If always has two outputs; a missing or empty one stops the path
                nxt = outs[i] if i < len(outs) else []
                if len(nxt) > 1:
                    raise ValueError('more than one link on %s output %d' % (name, i))
                if nxt:
                    walk(nxt[0]['node'], trail + ['%s=%d' % (name, i)])
                else:
                    paths.append(trail + ['%s=%d' % (name, i)])
            return
        nxt = outs[0] if outs else []
        if len(outs) > 1 or len(nxt) > 1:
            raise ValueError('more than one link out of ' + name)
        if nxt:
            walk(nxt[0]['node'], trail)
        else:
            paths.append(trail)

    for t in triggers:
        walk(t, [])
    out = []
    for i, p in enumerate(paths, 1):
        steps = [x for x in p if x in nodes]
        branch = dict(x.rsplit('=', 1) for x in p if x not in nodes)
        out.append({'id': 'P%d' % i, 'nodes': steps, 'branch': {k: int(v) for k, v in branch.items()}})
    shown = {n for p in out for n in p['nodes']}
    missing = set(nodes) - shown - set(EXCLUDED)
    if missing:
        raise ValueError('nodes on no shown path: %s' % sorted(missing))
    links = sum(len(t) for c in conns.values() for o in c.get('main', []) for t in [o])
    return {'wf': wf, 'nodes': nodes, 'conns': conns, 'triggers': triggers, 'paths': out, 'links': links}


def neighbours(flow, name):
    """Nodes before and after a node, from connections only."""
    before = [a for a, c in flow['conns'].items() for out in c.get('main', []) for t in out if t['node'] == name]
    after = []
    for i, out in enumerate(flow['conns'].get(name, {}).get('main', [])):
        after += [(i, t['node']) for t in out]
    return before, after


def sheet_columns(flow):
    cols = []
    for n in flow['nodes'].values():
        if n['type'] == 'n8n-nodes-base.set':
            cols += [a['name'] for a in n['parameters']['assignments']['assignments']]
    for n in flow['nodes'].values():
        if n['type'] == 'n8n-nodes-base.googleSheets':
            cols += [k for k in (n['parameters'].get('columns', {}).get('value') or {}) if k not in cols]
    return cols


def form_fields(flow):
    out = []
    for n in flow['nodes'].values():
        if n['type'] == 'n8n-nodes-base.set':
            for a in n['parameters']['assignments']['assignments']:
                m = re.search(r'\$json\.body\.(\w+)', a['value'])
                if m and m[1] not in out:
                    out.append(m[1])
    return out


def run_sequence(flow, spec):
    """A run is computed paths only: one or more path ids, or a path with another inserted after a named node."""
    P = {p['id']: p for p in flow['paths']}
    if 'insert' in spec:
        base, ins = P[spec['path']], P[spec['insert']['path']]
        at = base['nodes'].index(spec['insert']['after']) + 1
        return [(n, base) for n in base['nodes'][:at]] + [(n, ins) for n in ins['nodes']] + [(n, base) for n in base['nodes'][at:]]
    return [(n, P[pid]) for pid in spec['paths'] for n in P[pid]['nodes']]


def simulate(flow, spec, lead, score, now, owner, used=None):
    """Play one run for one lead. Returns one artifact per step; every If is decided from its own parameters."""
    seq = run_sequence(flow, spec)
    row, seen, prev, arts = {}, {}, {}, []
    stopped = set()
    for name, path in seq:
        if path['id'] in stopped:
            continue
        n = flow['nodes'][name]
        t, p = n['type'], n['parameters']
        trig = name in flow['triggers']
        c = {'json': prev.get(path['id'], {}) if not trig else {}, 'nodes': seen, 'now': now}
        if t == 'n8n-nodes-base.webhook':
            out = {'body': {k: lead.get(k, '') for k in form_fields(flow)}}
            art = {'kind': 'form', 'fields': [[k, out['body'][k]] for k in form_fields(flow)]}
        elif t == 'n8n-nodes-base.googleCalendarTrigger':
            out = {'summary': p['options']['matchTerm'], 'attendees': [{'email': owner, 'self': True}, {'email': lead.get('email', '')}]}
            art = {'kind': 'calendar', 'title': p['options']['matchTerm'], 'guest': lead.get('email', '')}
        elif t == 'n8n-nodes-base.set':
            out = {a['name']: value(a['value'], c, used) for a in p['assignments']['assignments']}
            art = {'kind': 'n8n', 'node': name, 'out': [[k, out[k]] for k in out]}
        elif t == 'n8n-nodes-base.code':
            out = dict(c['json'], score=score['score'], tier=score['tier'], reasons='; '.join(score['reasons']))
            art = {'kind': 'n8n', 'node': name, 'score': score['score'], 'tier': score['tier'], 'reasons': score['reasons']}
        elif t == 'n8n-nodes-base.if':
            b = decide(p, c, used)
            if path['branch'].get(name, b) != b:
                raise ValueError('run %s: %s decides %d, path says %d' % (spec, name, b, path['branch'][name]))
            out = c['json']
            art = {'kind': 'n8n', 'node': name, 'branch': b}
        elif t == 'n8n-nodes-base.wait':
            out = c['json']
            art = {'kind': 'n8n', 'node': name}
        elif t == 'n8n-nodes-base.googleSheets':
            op, tab = p['operation'], p['sheetName']['value']
            before = dict(row)
            if op == 'append':
                row.update(c['json'])
            elif op == 'update':
                vals = {k: value(v, c, used) for k, v in p['columns']['value'].items()}
                key = p['columns']['matchingColumns'][0]
                if _s(vals[key]) != _s(row.get(key)):
                    stopped.add(path['id'])  # n8n's update returns no items when no row matches
                    arts.append({'kind': 'nomatch', 'step': len(arts) + 1, 'node': name, 'app': APP[t]})
                    continue
                row.update(vals)
            elif op == 'read':
                f = p['filtersUI']['values'][0]
                if _s(value(f['lookupValue'], c, used)) != _s(row.get(f['lookupColumn'])):
                    raise ValueError('read found no row')
            out = dict(row)
            art = {'kind': 'sheets', 'op': op, 'tab': tab, 'row': dict(row),
                   'changed': [k for k in row if before.get(k) != row[k]]}
        elif t == 'n8n-nodes-base.gmail':
            art = {'kind': 'gmail', 'to': value(p['sendTo'], c, used), 'subject': p['subject'], 'body': value(p['message'], c, used)}
            out = c['json']
        elif t == 'n8n-nodes-base.slack':
            art = {'kind': 'slack', 'channel': p['channelId']['value'], 'text': value(p['text'], c, used)}
            out = c['json']
        seen[name] = out
        prev[path['id']] = out
        art.update({'step': len(arts) + 1, 'node': name, 'app': APP[t]})
        arts.append(art)
    return arts


# ---------------------------------------------------------------- the n8n panel (F7)
def panel(flow, name, T):
    """Four short lines per node, from its parameters and connections. Node names are followed by their type in brackets."""
    n = flow['nodes'][name]
    t, p = n['type'], n['parameters']
    tag = lambda x: '%s (%s)' % (x, TYPE_LABEL[flow['nodes'][x]['type']])
    before, after = neighbours(flow, name)
    if name in flow['triggers']:
        starts = T['starts_trigger'].format(name=tag(name))
    else:
        starts = T['starts_after'].format(name=' or '.join(tag(b) for b in before))
    if t == 'n8n-nodes-base.if':
        k = p['conditions']['conditions'][0]
        field = re.search(r'\$json\.(\w+)', k['leftValue'])[1]
        rule = T['rule_if'].format(field=field, op=T['op_' + k['operator']['operation']], value=k['rightValue'])
        outs = dict(after)
        passes = [T['passes_yes'].format(name=tag(outs[0])) if 0 in outs else T['passes_yes_stop'],
                  T['passes_no'].format(name=tag(outs[1])) if 1 in outs else T['passes_no_stop']]
    else:
        rule = None
        passes = [T['passes_to'].format(name=tag(a)) for _, a in after] or [T['passes_end']]
    if t == 'n8n-nodes-base.webhook':
        does = T['does_webhook'].format(method=p['httpMethod'], path=p['path'])
        raw = [('httpMethod', p['httpMethod']), ('path', p['path'])]
    elif t == 'n8n-nodes-base.googleCalendarTrigger':
        does = T['does_calendar'].format(term=p['options']['matchTerm'], event=T['event_' + p['triggerOn']], poll=T['poll_' + p['pollTimes']['item'][0]['mode']])
        raw = [('calendarId', p['calendarId']['value'] or T['pick_after_import']), ('triggerOn', p['triggerOn']), ('matchTerm', p['options']['matchTerm']), ('pollTimes', p['pollTimes']['item'][0]['mode'])]
    elif t == 'n8n-nodes-base.set':
        names = [a['name'] for a in p['assignments']['assignments']]
        does = T['does_set'].format(count=len(names), names=', '.join(names))
        raw = [('fields', ', '.join(names))]
    elif t == 'n8n-nodes-base.googleSheets':
        op, tab = p['operation'], p['sheetName']['value']
        if op == 'append':
            does = T['does_sheets_append'].format(tab=tab)
            raw = [('operation', op), ('sheetName', tab)]
        elif op == 'update':
            cols = [k for k in p['columns']['value'] if k not in p['columns']['matchingColumns']]
            does = T['does_sheets_update'].format(tab=tab, match=p['columns']['matchingColumns'][0], cols=' and '.join(cols))
            raw = [('operation', op), ('sheetName', tab), ('matchingColumns', ', '.join(p['columns']['matchingColumns'])), ('columns', ', '.join(cols))]
        else:
            f = p['filtersUI']['values'][0]
            does = T['does_sheets_read'].format(tab=tab, col=f['lookupColumn'])
            raw = [('operation', op), ('sheetName', tab), ('lookupColumn', f['lookupColumn'])]
    elif t == 'n8n-nodes-base.code':
        does = T['does_code']
        raw = []
    elif t == 'n8n-nodes-base.if':
        does = T['does_if'].format(field=field, op=T['op_' + k['operator']['operation']], value=k['rightValue'])
        raw = [('leftValue', k['leftValue']), ('operation', k['operator']['operation']), ('rightValue', k['rightValue'])]
    elif t == 'n8n-nodes-base.gmail':
        does = T['does_gmail'].format(subject=p['subject'])
        raw = [('sendTo', p['sendTo']), ('subject', p['subject'])]
    elif t == 'n8n-nodes-base.slack':
        does = T['does_slack'].format(channel=p['channelId']['value'])
        raw = [('channelId', p['channelId']['value'])]
    elif t == 'n8n-nodes-base.wait':
        does = T['does_wait'].format(amount=p['amount'], unit=p['unit'])
        rule = T['rule_wait'].format(amount=p['amount'], unit=p['unit'])
        raw = [('amount', p['amount']), ('unit', p['unit'])]
    if t == 'n8n-nodes-base.code':
        rule = T['rule_code']
    return {'node': name, 'type': TYPE_LABEL[t], 'starts': starts, 'does': does, 'passes': passes, 'rule': rule, 'raw': raw}


# ---------------------------------------------------------------- morning checks, parsed from the printed run
def morning(item):
    term = item['terminal']
    found = int(next(l for l in term if l.startswith('Found: '))[7:])
    read = next(l for l in term if l.startswith('Tabs read: '))[11:].split(', ')
    checks, cur = [], None
    for l in term:
        m = re.match(r'^(\d)\. (.+): (\d+)$', l)
        if m:
            cur = {'n': int(m[1]), 'title': m[2], 'count': int(m[3]), 'lines': [], 'hits': []}
            checks.append(cur)
        elif cur and l.startswith('   - '):
            line = l[5:]
            cur['lines'].append(line)
            h = re.match(r'^(\w+) row (\d+): ', line)
            cur['hits'].append({'tab': h[1], 'row': int(h[2])})
    ids = list(item['reads'])
    for c, cid in zip(checks, ids):
        c['id'], c['reads'] = cid, item['reads'][cid]
    if sum(c['count'] for c in checks) != found:
        raise ValueError('Found does not equal the sum of the checks')
    head_end = term.index(next(l for l in term if l.startswith('Found: '))) + 1
    return {'found': found, 'read': read, 'checks': checks, 'head': term[:head_end]}


NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']


# ---------------------------------------------------------------- HTML (assets/ai-work-render.js has the same artHTML)
URL = re.compile(r'https?://\S+')


def make_disp(T):
    def disp(v, key=None):
        v = _s(v)
        if key in ('name', 'email') and not v.strip():
            return T['not_given']
        return URL.sub(T['booking_link'], v).replace('+-', '-')
    return disp


def pair(esc, k, v, cls='ow-pair'):
    return '<div class="%s"><p class="ow-k">%s</p><p>%s</p></div>' % (cls, esc(k), esc(v))


def panel_html(esc, P, T, title):
    lines = [pair(esc, T['starts'], P['starts']), pair(esc, T['does'], P['does'])]
    lines.append('<div class="ow-pair"><p class="ow-k">%s</p>%s</div>' % (esc(T['passes']), ''.join('<p>%s</p>' % esc(x) for x in P['passes'])))
    if P['rule']:
        link = ' <a href="/workflows/lead-to-booked-call/score-lead.js">%s</a>' % esc(T['rules_link']) if P['type'] == 'Code node' else ''
        lines.append('<div class="ow-pair"><p class="ow-k">%s</p><p>%s</p>%s</div>' % (esc(T['rule']), esc(P['rule']), link and '<p>%s</p>' % link.strip()))
    raw = ''
    if P['raw']:
        raw = '<details class="ow-raw"><summary>%s</summary>%s</details>' % (esc(T['raw']), ''.join('<p>%s: %s</p>' % (esc(k), esc(_s(v))) for k, v in P['raw']))
    return '<div class="ow-panel" data-panel="%s"><p class="ow-pname">%s (%s)</p><p class="ow-psum">%s</p>%s%s</div>' % (
        esc(P['node']), esc(P['node']), esc(P['type']), esc(title), ''.join(lines), raw)


def art_html(esc, a, T, cols, panels):
    """One step's artifact. The browser builds the same string from the same data (tests/ai-work.test.js)."""
    disp = make_disp(T)
    k = a['kind']
    if k == 'form':
        body = ''.join(pair(esc, T['field_' + f], disp(v, f)) for f, v in a['fields'])
    elif k == 'sheets':
        head = ''.join('<th scope="col"><span>%s</span></th>' % esc(c) for c in cols)
        cells = ''.join('<td data-col="%s"%s><span>%s</span></td>' % (esc(c), ' class="ow-new"' if c in a['changed'] else '', esc(disp(a['row'].get(c, ''), c)))
                        for c in cols)
        body = ('<p class="ow-sheetbar">%s</p><div class="ow-grid" role="region" tabindex="0" aria-label="%s">'
                '<table><thead><tr>%s</tr></thead><tbody><tr>%s</tr></tbody></table></div>') % (esc(a['tab']), esc(a['tab']), head, cells)
    elif k == 'gmail':
        paras = ''.join('<p>%s</p>' % esc(disp(x)) for x in a['body'].split('\n\n'))
        body = '<p class="ow-banner">%s</p>%s%s<div class="ow-mailbody">%s</div>' % (
            esc(T['not_sent']), pair(esc, T['to'], disp(a['to'], 'email')), pair(esc, T['subject'], a['subject']), paras)
    elif k == 'slack':
        body = '<p class="ow-banner">%s</p>%s<p class="ow-msg">%s</p>' % (esc(T['not_posted']), pair(esc, T['channel'], a['channel']), esc(disp(a['text'])))
    elif k == 'calendar':
        body = ('<p class="ow-calhead">%s</p><p class="ow-caltitle">%s</p><p class="ow-k">%s</p><p class="ow-times">%s</p>%s<p class="ow-booked">%s</p>') % (
            esc(T['cal_page']), esc(a['title']), esc(T['cal_pick']), esc(T['cal_times']), pair(esc, T['cal_guest'], disp(a['guest'], 'email')), esc(T['cal_booked']))
    elif k == 'n8n':
        extra = ''
        if 'out' in a:
            extra = '<div class="ow-out">%s</div>' % ''.join(pair(esc, f, disp(v, f)) for f, v in a['out'])
        if 'score' in a:
            extra = '<p class="ow-result">%s</p><ul class="ow-reasons">%s</ul>' % (
                esc(T['score_line'].format(score=a['score'], tier=T['tier_' + a['tier']])), ''.join('<li>%s</li>' % esc(disp(r)) for r in a['reasons']))
        if 'branch' in a:
            extra = '<p class="ow-result">%s</p>' % esc(T['decided'].format(way=T['way_%d' % a['branch']]))
        body = panels[a['node']] + extra
    elif k == 'nomatch':
        body = '<p class="ow-result">%s</p>' % esc(T['no_match'])
    else:
        raise ValueError('unknown artifact ' + k)
    return '<div class="ow-art" data-kind="%s">%s</div>' % (k, body)


def step_li(esc, n, app, node, title, line, art, apps, extra=None):
    """extra: (lane line, lever line, caption or ''), printed on the flat page so the coach and the phone say the same."""
    more = ''
    if extra:
        lane, lever, cap = extra
        more = '<p class="ow-lane">%s</p><p class="ow-lever">%s</p>%s' % (esc(lane), esc(lever), '<p class="ow-cap">%s</p>' % esc(cap) if cap else '')
    return ('<li class="ow-step" data-step="%d" data-app="%s"%s><p class="ow-app">%s</p><h3>%s</h3><p class="ow-line">%s</p>%s%s</li>') % (
        n, app, ' data-node="%s"' % esc(node) if node else '', esc(apps[app]['name']), esc(title), esc(line), more, art)


def value_counts(flow):
    """Every number the value panel shows, computed. The build fails if a sentence's claim stops being true."""
    import subprocess
    nodes, paths = flow['nodes'], flow['paths']
    # rule no_pause_before_reply: on every path with a Gmail node, no Wait node comes before the first one
    for pth in paths:
        types = [nodes[n]['type'] for n in pth['nodes']]
        if 'n8n-nodes-base.gmail' in types and 'n8n-nodes-base.wait' in types[:types.index('n8n-nodes-base.gmail')]:
            raise ValueError('a Wait node sits before the first reply: the How soon line is no longer true')
    # rule no_team_wait: nothing in the workflow stops for a person on the buyer's team
    for n in nodes.values():
        p = n['parameters']
        if p.get('operation') == 'sendAndWait' or n['type'] in ('n8n-nodes-base.form', 'n8n-nodes-base.manualTrigger') or \
                (n['type'] == 'n8n-nodes-base.wait' and p.get('resume') in ('webhook', 'form')):
            raise ValueError('%s waits on a person: the How soon line is no longer true' % n['name'])
    # rule test_checks: the scoring test passes, then its assert lines are counted
    test = os.path.join(ROOT, 'workflows/lead-to-booked-call/score-lead.test.js')
    subprocess.run(['node', test], check=True, capture_output=True)
    checks = len(re.findall(r'^\s*assert\.\w+\(', open(test, encoding='utf-8').read(), re.M))
    readme = open(os.path.join(ROOT, 'workflows/lead-to-booked-call/README.md'), encoding='utf-8').read()
    setup = len(re.findall(r'^\d+\. ', readme.split('## Set it up', 1)[1].split('\n## ', 1)[0], re.M))
    return {'checks': checks, 'setup': setup, 'working': len(nodes), 'triggers': len(flow['triggers']),
            'sheet_nodes': sum(1 for n in nodes.values() if n['type'] == 'n8n-nodes-base.googleSheets')}


def files_list(lead_it):
    """The public folder as it is on disk; one stored caption per entry. The sample-data folder is listed without a link."""
    folder = os.path.join(ROOT, 'workflows/lead-to-booked-call')
    names = sorted(os.listdir(folder))
    caps = lead_it['files']
    missing = [n for n in names if n not in caps]
    if missing:
        raise ValueError('no caption for %s' % missing)
    base = 'https://github.com/tinceus/ciarramazaredo/blob/main/workflows/lead-to-booked-call/'
    return [{'name': n, 'caption': caps[n], 'href': None if os.path.isdir(os.path.join(folder, n)) else base + n} for n in names]


def lanes_for(arts, triggers):
    """Swimlane: who does each step, who hears about it. From node type and recipient only."""
    out = []
    for a in arts:
        hears = {'gmail': 'lead', 'slack': 'team'}.get(a['app'])
        out.append({'does': 'lead' if a['node'] in triggers else 'flow', 'hears': hears})
    return out


def tabs_phrase(tabs):
    return 'the %s tab' % tabs[0] if len(tabs) == 1 else 'the %s and %s tabs' % (', '.join(tabs[:-1]), tabs[-1])


def page(esc, page_shell_args):
    D = json.load(open(os.path.join(ROOT, 'tools/ai_work.json'), encoding='utf-8'))
    T, A = D['ui'], D['apps']
    import hashlib
    brand_dir = os.path.join(ROOT, 'assets/img/brands')
    for a in A.values():  # a logo is shown only as the owner's own file, unaltered, from the owner's own address
        if a.get('logo'):
            f = os.path.join(ROOT, a['logo'].lstrip('/'))
            if not (a.get('logo_source') and a.get('logo_sha256') and os.path.isfile(f)):
                raise ValueError('logo for %s needs its file, its source address and its hash' % a['name'])
            if hashlib.sha256(open(f, 'rb').read()).hexdigest() != a['logo_sha256']:
                raise ValueError('logo file for %s differs from the file downloaded from its owner' % a['name'])
    used = {os.path.basename(a['logo']) for a in A.values() if a.get('logo')}
    if os.path.isdir(brand_dir) and set(os.listdir(brand_dir)) - used:
        raise ValueError('assets/img/brands holds a file no app uses')
    slots = ' · '.join('%s %02d:%02d' % (x['day'], x['hour'], x['minute']) for x in D['items'][0]['cal_slots'])
    if slots != T['cal_times']:
        raise ValueError('cal_slots and cal_times disagree: %s' % slots)
    flow = lead_flow()
    lead_it, morn_it = D['items']
    cols, fields = sheet_columns(flow), form_fields(flow)
    panels_data = {name: panel(flow, name, T) for name in flow['nodes']}
    panels = {name: panel_html(esc, P, T, lead_it['steps'][name][0]) for name, P in panels_data.items()}
    used, runs, static = set(), {}, {}
    for rid, spec in lead_it['runs'].items():
        s = lead_it['samples'][spec['sample']]
        arts = simulate(flow, spec, s, s, s['received'], lead_it['booking_owner'], used)  # each sample's own fixed stamp
        runs[rid] = [a['node'] for a in arts]
        static[rid] = arts
    M = morning(morn_it)
    V = value_counts(flow)
    LEVERS = {'What you get', 'Why you can trust it', 'How soon', 'What it asks of you'}
    lane_name = {'lead': T['lane_lead'], 'flow': T['lane_flow'], 'team': T['lane_team'], 'script': T['lane_script']}
    lanes = {rid: lanes_for(arts, flow['triggers']) for rid, arts in static.items()}
    for rid, arts in static.items():
        got = {lead_it['levers'][a['node']][0] for a in arts}
        if got != LEVERS or lead_it['levers'][arts[-1]['node']][0] != 'What you get':
            raise ValueError('run %s must hold all four levers and end on What you get' % rid)
    def lead_extra(a, i, rid):
        ln = lanes[rid][i]
        lane = T['lane_line'].format(does=lane_name[ln['does']]) + (' ' + T['lane_heard'].format(hears=lane_name[ln['hears']]) if ln['hears'] else '')
        lv, why = lead_it['levers'][a['node']]
        cap = T['save_caption'] if a['node'] == 'Save lead first' else ''
        return (lane, T['lever_line'].format(lever=lv, reason=why), cap)

    def run_block(rid, arts, open_):
        lis = ''.join(step_li(esc, a['step'], a['app'], a['node'], *lead_it['steps'][a['node']], art_html(esc, a, T, cols, panels), A, lead_extra(a, i, rid)) for i, a in enumerate(arts))
        name = esc(T['run_label'].format(run=T['run_' + rid]))
        ol = '<ol class="ow-steps" data-run="%s">%s</ol>' % (rid, lis)
        if open_:
            return '<section class="ow-run" data-run="%s"><p class="ow-runname">%s</p>%s</section>' % (rid, name, ol)
        return '<details class="ow-run" data-run="%s"><summary>%s</summary>%s</details>' % (rid, name, ol)

    # lead article body
    rows = ''.join('<tr><th scope="row">%s</th><td>%d / 100</td><td>%s</td><td>%s</td></tr>' % (
        esc(s['name']), s['score'], esc(T['tier_' + s['tier']]), esc('; '.join(make_disp(T)(r) for r in s['reasons']))) for s in lead_it['samples'])
    static_tbl = ('<table class="ow-static ow-table"><caption>Three sample leads, scored by the rules</caption><thead><tr><th scope="col">Lead</th>'
                  '<th scope="col">Score</th><th scope="col">Tier</th><th scope="col">Reasons</th></tr></thead><tbody>%s</tbody></table>' % rows)
    lead_steps = run_block('A', static['A'], True) + run_block('B', static['B'], False) + run_block('C', static['C'], False)

    # morning: steps, then the workbook
    mhead = ['$ ' + morn_it['command']] + M['head']
    term = lambda lines: '<div class="ow-art" data-kind="terminal"><p class="ow-tag">%s</p><pre class="ow-term">%s</pre></div>' % (
        esc(T['term_tag']), ''.join('<span>%s</span>' % esc(l) for l in lines))
    msteps, n = [], 1
    six = NUM[len(M['checks'])]
    mlev = lambda k: T['lever_line'].format(lever=morn_it['levers'][k][0], reason=morn_it['levers'][k][1].format(six=six))
    mlane = lambda brief: T['lane_line'].format(does=T['lane_script']) + (' ' + T['lane_heard'].format(hears=T['lane_team']) if brief else '')
    msteps.append(step_li(esc, n, 'terminal', None, *morn_it['steps']['run'], term(mhead), A, (mlane(False), mlev('run'), T['errproof_caption'])))
    for c in M['checks']:
        n += 1
        printed = ['%d. %s: %d' % (c['n'], c['title'], c['count'])] + ['   - ' + l for l in c['lines']]
        if c['hits']:
            h = c['hits'][0]
            title, line = [x.format(n=c['n'], tab=h['tab'], row=h['row']) for x in morn_it['steps']['found']]
        else:
            title, line = [x.format(n=c['n'], tabs=tabs_phrase(list(c['reads']))) for x in morn_it['steps']['nothing']]
        art = term(printed).replace('<div class="ow-art" data-kind="terminal">', '<div class="ow-art" data-kind="terminal" data-check="%d"%s>' % (
            c['n'], ' data-tab="%s" data-row="%d"' % (esc(c['hits'][0]['tab']), c['hits'][0]['row']) if c['hits'] else ' data-tab="%s"' % esc(list(c['reads'])[0])), 1)
        msteps.append(step_li(esc, n, 'registers', None, title, line, art, A, (mlane(False), mlev('found' if c['hits'] else 'nothing'), '')))
    n += 1
    brief_rows = ''.join('<li><p>%s: %d</p>%s</li>' % (esc(c['title']), c['count'], ''.join('<p>%s</p>' % esc(l) for l in c['lines']) or '<p>%s</p>' % esc(T['brief_clean']))
                         for c in M['checks'])
    brief = ('<div class="ow-art" data-kind="brief"><p class="ow-headline">%s</p><ol class="ow-checks">%s</ol>%s<p>%s</p></div>') % (
        esc(T['brief_head'].format(found=M['found'])), brief_rows, pair(esc, T['brief_read'], ', '.join(M['read'])), esc(morn_it['only_reads']))
    msteps.append(step_li(esc, n, 'brief', None, *[x.format(found=NUM[M['found']]) for x in morn_it['steps']['brief']], brief, A, (mlane(True), mlev('brief'), '')))

    read_by = {}
    for c in M['checks']:
        for tab, cl in c['reads'].items():
            for col in cl:
                read_by.setdefault((tab, col), []).append(c['n'])
    regs = []
    for tab in M['read']:
        s = morn_it['sheets'][tab]
        head = ''.join('<th scope="col"%s><span>%s</span></th>' % (
            ' data-reads="%s"' % ' '.join(map(str, read_by[(tab, h)])) if (tab, h) in read_by else '', esc(h)) for h in s['header'])
        body = ''.join('<tr data-row="%d">%s</tr>' % (i, ''.join('<td data-col="%s"><span>%s</span></td>' % (esc(h), esc(r[h])) for h in s['header']))
                       for i, r in enumerate(s['rows'], 2))
        notes = []
        for h in s['header']:
            bits = []
            if h in s.get('lists', {}):
                bits.append(T['note_list'].format(list=s['lists'][h]))
            for cn in read_by.get((tab, h), []):
                bits.append(T['note_check'].format(n=cn))
            if bits:
                notes.append('<p>%s: %s</p>' % (esc(h), esc(' '.join(bits))))
        how = '<details class="ow-howused"><summary>%s</summary>%s</details>' % (esc(T['how_used']), ''.join(notes)) if notes else ''
        regs.append('<section class="ow-reg" data-tab="%s" aria-label="%s"><p class="ow-regname">%s</p><p class="ow-fine">%s</p>'
                    '<div class="ow-grid" role="region" tabindex="0" aria-label="%s"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>%s</section>' % (
                        esc(tab), esc(tab), esc(tab), esc(T['grid_hint']), esc(tab), head, body, how))
    registers = '<div class="ow-registers"><p class="ow-regbar"><span>%s</span> <span>%s</span></p>%s</div>' % (esc(T['read_only']), esc(T['sample_rows']), ''.join(regs))
    date = re.search(r'"(\d{4}-\d{2}-\d{2} \d{2}:\d{2})"', morn_it['command'])[1]
    import datetime
    dt = datetime.datetime.strptime(date, '%Y-%m-%d %H:%M')
    run_line = morn_it['run'].format(date='%s %d %s %d, %s' % (dt.strftime('%A'), dt.day, dt.strftime('%B'), dt.year, dt.strftime('%H:%M')))
    word = lambda x, cap=False: NUM[x].capitalize() if cap else NUM[x]
    morn_value = [[a, b.format(tabs=word(len(M['read'])), checks=word(len(M['checks']), True), found=word(M['found']))] for a, b in morn_it['value']]
    lead_value = [[a, b.format(checks=V['checks'], setup=V['setup'])] for a, b in lead_it['value']]

    def value_panel(it, vals):
        # the value equation's four parts, laid out like the formula: what you get and trust on top, time and effort below
        key = 'lead' if it['id'] == 'lead-scoring' else 'morn'
        calc = ('<form class="ow-calc ow-live" data-calc><p class="ow-vlabel">%s</p>'
                '<label>%s <input inputmode="numeric" name="mins" autocomplete="off"></label>'
                '<label>%s <input inputmode="numeric" name="days" autocomplete="off"></label>'
                '<p class="ow-calc-out" aria-live="polite">%s</p><p class="ow-fine">%s</p></form>') % (
            esc(T['calc_title']), esc(T['calc_%s_a' % key]), esc(T['calc_%s_b' % key]), esc(T['calc_empty']), esc(T['calc_mine']))
        cells = {a: b for a, b in vals}
        cell = lambda lab, inner='': '<div class="ow-v" data-lever="%s"><p class="ow-vlabel">%s</p><p>%s</p>%s</div>' % (esc(lab), esc(lab), esc(cells[lab]), inner)
        top = cell('What you get') + cell('Why you can trust it')
        bottom = cell('How soon', calc) + cell('What it asks of you')
        links = ' '.join('<a href="%s">%s</a>' % (h, esc(t)) for h, t in it['links'])
        return ('<aside class="ow-value" aria-label="What it is worth to you"><p class="ow-tier">%s</p><div class="ow-vtop">%s</div><div class="ow-vbottom">%s</div>'
                '<p class="ow-unlock">%s</p><p class="ow-links">%s</p></aside>') % (esc(it['label']), top, bottom, esc(cells['What this unlocks']), links)

    def narration(it):
        """The video script with its numbers filled from computed values; step frames must cover the recorded run in order."""
        slots = {'score': lead_it['samples'][lead_it['runs']['A']['sample']]['score'], 'six': NUM[len(M['checks'])], 'three': NUM[M['found']],
                 'clean': NUM[sum(1 for c in M['checks'] if not c['hits'])]}
        cap = lambda t: t[:1].upper() + t[1:]  # a line may open on a number slot ('six checks')
        frames = [dict(f, screen=cap(f['screen'].format(**slots)), voice=cap(f['voice'].format(**slots))) for f in it['narration']]
        run_len = len(static['A']) if it['id'] == 'lead-scoring' else len(msteps)
        covered = [n for f in frames if f['kind'] == 'step' for n in range(f['steps'][0], f['steps'][1] + 1)]
        if covered != list(range(1, run_len + 1)):
            raise ValueError('%s: step frames must cover steps 1 to %d in order' % (it['id'], run_len))
        if [f['kind'] for f in frames].count('cta') != 1 or frames[-1]['kind'] != 'cta':
            raise ValueError('%s: exactly one call to action, last' % it['id'])
        return frames

    def rail(it, titles):
        frames = narration(it)
        v = it.get('video')
        if v:
            player = ('<div class="ow-video" data-video="ready"><video controls preload="none" playsinline poster="%s" width="1280" height="800">'
                      '<source src="%s" type="video/mp4"><track kind="captions" srclang="en" label="English" src="%s" default></video></div>') % (v['poster'], v['src'], v['captions'])
        else:
            player = '<div class="ow-video" data-video="none"><p class="ow-making">%s</p></div>' % esc(T['rail_making'])
        lis = ''.join('<li%s>%s</li>' % (' data-from="%d" data-to="%d"' % tuple(f['steps']) if f['kind'] == 'step' else '', esc(f['voice'])) for f in frames)
        shown = ''.join('<li>%s</li>' % esc(f['screen']) for f in frames)
        return ('<aside class="ow-rail" aria-label="Video and transcript">%s<p class="ow-raillabel">%s</p><p class="ow-k">%s</p><ol class="ow-transcript">%s</ol>'
                '<details class="ow-onscreen"><summary>%s</summary><ol>%s</ol></details></aside>') % (
            player, esc(T['rail_label']), esc(T['transcript']), lis, esc(T['onscreen']), shown)

    opt = lambda pairs: ''.join('<option value="%s">%s</option>' % (v, esc(t)) for v, t in pairs)
    BUDGETS = [('', 'Not stated'), ('under-1000', 'Under 1000'), ('1000-5000', '1000-5000'), ('5000+', '5000+')]
    SOURCES = [('google_ads', T['src_google_ads']), ('referral', 'Referral'), ('website', 'Website'), ('instagram', 'Instagram'), ('other', 'Other')]
    tabs = ''.join('<button type="button" role="tab" aria-selected="%s" data-sample="%d">%s</button>' % ('true' if i == 0 else 'false', i, tab_label(esc, s["tab"]))
                   for i, s in enumerate(lead_it['samples']))
    live = ('<div class="ow-live" data-lead><div class="ow-tabs" role="tablist" aria-label="Sample leads">%s</div>'
            '<form class="ow-form" autocomplete="off" action="javascript:void(0)">'
            '<label>Name <input name="name"></label><label>Email <input name="email" type="email"></label><label>Phone <input name="phone"></label><label>Company <input name="company"></label>'
            '<label>Budget <select name="budget">%s</select></label><label>Where they came from <select name="source">%s</select></label>'
            '<label class="ow-wide">Their message <textarea name="message" rows="3"></textarea></label>'
            '<p class="ow-fine ow-wide">Urgency is a simple word match. It can misread words like "already".</p>'
            '<p class="ow-wide"><button type="button" class="ow-send">%s</button></p></form>'
            '<div class="ow-result" aria-live="polite"><p class="ow-score"><span data-score>0</span> <span class="ow-of">/ 100</span></p>'
            '<p class="ow-chip" data-tier>%s</p>'
            '<div class="ow-bar" aria-hidden="true"><span data-bar></span><i style="left:30%%"></i><i style="left:60%%"></i></div>'
            '<p class="ow-fine">60 and up is hot. 30 to 59 is warm. Scores stop at 0 and 100.</p>'
            '<ul class="ow-reasons" data-reasons></ul></div>'
            '<p class="ow-links"><button type="button" class="ow-textbtn" data-reset>Reset this sample</button> '
            '<a href="/workflows/lead-to-booked-call/score-lead.js">%s</a></p></div>') % (tabs, opt(BUDGETS), opt(SOURCES), esc(T['send']), esc(T['tier_nurture']), esc(T['rules_link']))

    lead_titles = [lead_it['steps'][a['node']][0] for a in static['A']]
    morn_titles = re.findall(r'<h3>(.*?)</h3>', ''.join(msteps))
    swim_lead = T['swim_lead'].format(working=V['working'], triggers=V['triggers'])
    swim_morn = T['swim_morn'].format(six=six)
    lead_body = static_tbl + live + '<p class="ow-k">%s</p><p class="ow-swimcap">%s</p>' % (esc(T['steps_h']), esc(swim_lead)) + lead_steps
    morn_body = '<p class="ow-run">%s</p><p class="ow-k">%s</p><p class="ow-swimcap">%s</p><ol class="ow-steps" data-run="M">%s</ol>%s' % (esc(run_line), esc(T['steps_h']), esc(swim_morn), ''.join(msteps), registers)
    arts = []
    for it, body, vals, titles in ((lead_it, lead_body, lead_value, lead_titles), (morn_it, morn_body, morn_value, [__import__('html').unescape(t) for t in morn_titles])):
        arts.append(('    <li><article id="%s" class="ow-item" data-kind="%s" data-short="%s" aria-labelledby="%s-h">\n'
                     '      <header class="ow-head"><p class="ow-label">%s</p><h2 id="%s-h">%s</h2><p class="ow-intro">%s</p></header>\n'
                     '      <div class="ow-body"><div class="ow-main">%s</div>%s%s</div>\n    </article></li>') % (
            it['id'], it['kind'], esc(it['short']), it['id'], esc(it['label']), it['id'], esc(it['h']), esc(it['intro']), body, rail(it, titles), value_panel(it, vals)))
    ui = ''.join('<p data-k="%s">%s</p>' % (k, esc(v)) for k, v in T.items())
    tm = '<div class="ow-tm" aria-label="%s"><p class="ow-k">%s</p>%s</div>' % (esc(T['tm_label']), esc(T['tm_label']), ''.join('<p>%s</p>' % esc(x) for x in D['trademark']))
    P_nodes = {name: {'type': n['type'], 'app': APP[n['type']], 'pos': n['position'], 'params': {k: v for k, v in n['parameters'].items() if k != 'jsCode'}}
               for name, n in flow['nodes'].items()}
    island = {'lead': {'paths': flow['paths'], 'runs': lead_it['runs'], 'seq': runs, 'triggers': flow['triggers'], 'nodes': P_nodes, 'columns': cols,
                       'fields': fields, 'owner': lead_it['booking_owner'], 'samples': lead_it['samples'], 'static': static, 'panels': panels, 'cal_slots': lead_it['cal_slots'], 'links': [[a, t['node']] for a, c in flow['conns'].items() for out in c.get('main', []) for t in out],
                       'files': files_list(lead_it), 'sheet_nodes': V['sheet_nodes'], 'lanes': lanes, 'levers': lead_it['levers'], 'swim': swim_lead, 'cal_show_slot': lead_it['cal_show_slot'], 'types': {k: v['type'] for k, v in panels_data.items()}},
              'narration': {'lead': narration(lead_it), 'morning': narration(morn_it)},
              'morning': {'levers': {k: [v[0], v[1].format(six=six)] for k, v in morn_it['levers'].items()}, 'swim': swim_morn, 'checks': M['checks'], 'head': mhead, 'found': M['found'], 'read': M['read']},
              'apps': A}
    flow_json = json.dumps(island, ensure_ascii=False).replace('</', '<\\/')
    main = ('  <section class="ow" data-ow aria-labelledby="ow-h1">\n    <h1 id="ow-h1">%s</h1>\n    <p class="ow-lede">' + esc(D['page']['lede']) + '</p>\n    <p class="ow-nojs">%s</p>\n'
            '    <template id="ow-ui">%s</template>\n    <script type="application/json" id="ow-flow">%s</script>\n'
            '    <ol class="ow-items">\n%s\n    </ol>\n    %s\n  </section>') % (
        esc(D['page']['h1']), esc(D['page']['nojs']), ui, flow_json, '\n'.join(arts), tm)
    stats = {'paths': [len(p['nodes']) for p in flow['paths']], 'runs': {r: len(v) for r, v in runs.items()}, 'expressions': len(used),
             'nodes_shown': len({n for v in runs.values() for n in v}), 'working': len(flow['nodes'])}
    if stats['expressions'] < 20:
        raise ValueError('only %d expressions rendered' % stats['expressions'])
    return main, D['page'], stats
