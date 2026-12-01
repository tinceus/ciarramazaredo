#!/usr/bin/env python3
"""Local-only sync for the morning checks window on /ai-work.

The real checks script lives outside this public repo. This tool runs it on exactly the
demo rows the page shows, and is the only writer of the computed values in tools/ai_work.json.

  MORNING_CHECKS_DIR  folder holding routines/checks.py and tests/fixture (private)
  PIPELINE_BUILDER    the private workbook builder that defines TABS and DROPDOWNS

Modes:
  --write-headers  copy each tab's header row (from the private fixture) and dropdown list names
  --write          run the script on the demo rows; write terminal, command and reads
  (default)        check mode: recompute everything and compare; --allow-skip prints SKIPPED if unset
"""
import ast, csv, importlib.util, json, os, re, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'tools/ai_work.json')
NOW = '2026-11-16 08:07'
NET = {'socket', 'smtplib', 'urllib', 'http', 'requests', 'email', 'ssl', 'imaplib', 'poplib', 'ftplib', 'telnetlib', 'httpx', 'aiohttp'}
NOW_RE = re.compile(r'^Now: (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) \S+\. Registers: .*$')
OPTIONS = ['--registers', '--now', '--self-test']  # the script builds its parser inside main(), so it cannot be imported


def fail(msg):
    print('morning checks sync: FAIL (%s)' % msg)
    sys.exit(1)


def load_script(folder):
    spec = importlib.util.spec_from_file_location('qchecks', os.path.join(folder, 'routines/checks.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def builder_maps(path):
    tree = ast.parse(open(path, encoding='utf-8').read())
    out = {}
    for n in tree.body:
        if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name) and n.targets[0].id in ('TABS', 'DROPDOWNS'):
            out[n.targets[0].id] = ast.literal_eval(n.value)  # literals only; the builder is never run
    return out['TABS'], out['DROPDOWNS']


def record_reads(mod, tabs, now):
    """Run every check with need() wrapped, so each check's tabs and columns are recorded, not typed."""
    reads, orig, current = {}, mod.need, [None]

    def need(t, tab, cols):
        reads.setdefault(current[0], {}).setdefault(tab, [])
        reads[current[0]][tab] += [c for c in cols if c not in reads[current[0]][tab]]
        return orig(t, tab, cols)

    mod.need = need
    try:
        counts = {}
        for cid, _, fn in mod.CHECKS:
            current[0] = cid
            counts[cid] = len(fn(tabs, now, []))
    finally:
        mod.need = orig
    return reads, counts


def demo_run(mod, sheets, now):
    with tempfile.TemporaryDirectory() as tmp:
        for tab, s in sheets.items():
            with open(os.path.join(tmp, tab + '.csv'), 'w', newline='', encoding='utf-8') as fh:
                w = csv.DictWriter(fh, fieldnames=s['header'])
                w.writeheader()
                for r in s['rows']:
                    w.writerow(r)
        tabs = mod.load(tmp)
        text = mod.report(tabs, now, tmp)
        reads, counts = record_reads(mod, tabs, now)
    lines = text.split('\n')
    lines = [NOW_RE.sub(r'Now: \1. Registers: made-up registers', ln) for ln in lines]
    return lines, reads, counts


def script_imports(folder):
    tree = ast.parse(open(os.path.join(folder, 'routines/checks.py'), encoding='utf-8').read())
    mods = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            mods |= {a.name.split('.')[0] for a in n.names}
        elif isinstance(n, ast.ImportFrom) and n.module:
            mods.add(n.module.split('.')[0])
    return mods


def main():
    args = sys.argv[1:]
    folder, builder = os.environ.get('MORNING_CHECKS_DIR'), os.environ.get('PIPELINE_BUILDER')
    if not (folder and builder and os.path.isdir(folder) and os.path.isfile(builder)):
        if '--allow-skip' in args and '--write' not in args and '--write-headers' not in args:
            print('SKIPPED: PRIVATE SOURCE NOT SET')
            return 0
        fail('set MORNING_CHECKS_DIR and PIPELINE_BUILDER')
    mod = load_script(folder)
    now = mod.parse_dt(NOW)
    D = json.load(open(DATA, encoding='utf-8'))
    item = next(i for i in D['items'] if i['id'] == 'morning-checks')
    fixture = mod.load(os.path.join(folder, 'tests/fixture'))
    tab_names = sorted(t for t in fixture if not t.startswith('_'))
    TABS, DROPDOWNS = builder_maps(builder)

    if '--write-headers' in args:
        sheets = item.setdefault('sheets', {})
        for tab in tab_names:
            s = sheets.setdefault(tab, {'header': [], 'rows': []})
            s['header'] = list(fixture['_headers:' + tab])
            s['lists'] = {c: l for (t, c), l in DROPDOWNS.items() if t == tab and c in s['header']}  # list names only
        save(D)
        print('wrote headers for %d tabs' % len(tab_names))
        return 0

    sheets = item.get('sheets')
    if not sheets or any(not s.get('rows') for s in sheets.values()):
        fail('demo rows missing for some tab')
    lines, reads, counts = demo_run(mod, sheets, now)
    _, fixture_counts = record_reads(mod, fixture, now)
    command = 'python3 checks.py %s made-up-registers %s "%s"' % (OPTIONS[0], OPTIONS[1], NOW)

    if '--write' in args:
        item['terminal'], item['command'], item['reads'] = lines, command, reads
        save(D)
        print('wrote terminal (%d lines), command and reads (%d checks)' % (len(lines), len(reads)))
        return 0

    # check mode
    problems = []
    if item.get('terminal') != lines: problems.append('terminal differs from a fresh run')
    if item.get('command') != command: problems.append('command differs')
    if item.get('reads') != reads: problems.append('reads differ')
    if counts != fixture_counts: problems.append('demo counts %s differ from fixture %s' % (counts, fixture_counts))
    for tab in tab_names:
        if sheets[tab]['header'] != list(fixture['_headers:' + tab]): problems.append('%s header differs from fixture' % tab)
        if TABS.get(tab) != sheets[tab]['header']: problems.append('%s header differs from builder' % tab)
    if set(sheets) != set(tab_names): problems.append('tab set differs from fixture')
    src = open(os.path.join(folder, 'routines/checks.py'), encoding='utf-8').read()
    for o in OPTIONS:
        if "'%s'" % o not in src and '"%s"' % o not in src: problems.append('option %s not in the script' % o)
    parsed = re.match(r'^python3 checks\.py --registers \S+ --now "(\d{4}-\d{2}-\d{2} \d{2}:\d{2})"$', command)
    if not parsed or parsed.group(1) != NOW: problems.append('command does not parse')
    printed = [re.match(r'^(\d)\. (.+): (\d+)$', ln) for ln in lines]
    printed = [m for m in printed if m]
    if [(m.group(2)) for m in printed] != [t for _, t, _ in mod.CHECKS]: problems.append('check titles differ from CHECKS')
    net = script_imports(folder) & NET
    if net: problems.append('script imports network or mail modules: %s' % sorted(net))
    if problems:
        fail('; '.join(problems))
    queried = len({t for r in reads.values() for t in r})
    print('morning checks sync: PASS (%d checks, %d tabs loaded, %d queried, %d finds, counts match the fixture, '
          'headers match, command parses, no network imports)' % (len(mod.CHECKS), len(tab_names), queried, sum(counts.values())))
    return 0


def save(D):
    with open(DATA, 'w', encoding='utf-8') as f:
        json.dump(D, f, indent=2, ensure_ascii=False)
        f.write('\n')


if __name__ == '__main__':
    sys.exit(main())
