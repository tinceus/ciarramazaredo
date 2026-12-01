#!/usr/bin/env python3
"""Name guard: fails if a changed file holds a private name or an outside email address.

The deny list stays out of this public repo. Point ANON_DENYLIST at a private file,
one case-insensitive regex per line ('#' lines skipped). Plain text works as a substring match.

Scope: lines added since bec38a0 in tracked files, plus every line of untracked files.
Usage: ANON_DENYLIST=/private/list.txt python3 tools/anon_guard.py [--allow-skip] [--self-test]
"""
import os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = 'bec38a0'
EMAIL_RE = re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}')


def contact():
    src = open(os.path.join(ROOT, 'tools/build_site.py'), encoding='utf-8').read()
    return re.search(r"^EMAIL = '([^']+)'", src, re.M).group(1).lower()


def scope():
    git = lambda *a: subprocess.run(['git', '-C', ROOT, *a], capture_output=True, text=True, check=True).stdout.split('\n')
    files = git('diff', '--name-only', '--diff-filter=d', BASE) + git('ls-files', '--others', '--exclude-standard')
    return sorted({f for f in files if f})


def patterns(path):
    out = []
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if line and not line.startswith('#'):
            out.append(re.compile(line, re.I))
    return out


def added_lines(f):
    """Line numbers this branch adds to a tracked file; None for an untracked file (every line counts)."""
    r = subprocess.run(['git', '-C', ROOT, 'diff', '-U0', BASE, '--', f], capture_output=True, text=True)
    if not r.stdout:
        tracked = subprocess.run(['git', '-C', ROOT, 'ls-files', '--error-unmatch', f], capture_output=True).returncode == 0
        return set() if tracked else None
    out = set()
    for m in re.finditer(r'^@@ -\S+ \+(\d+)(?:,(\d+))? @@', r.stdout, re.M):
        start, count = int(m.group(1)), int(m.group(2) or 1)
        out |= set(range(start, start + count))
    return out


def scan(files, pats, allowed, whole=False):
    hits, skipped = [], 0
    for f in files:
        try:
            text = open(os.path.join(ROOT, f), encoding='utf-8').read()
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            skipped += 1
            continue
        only = None if whole else added_lines(f)
        for n, line in enumerate(text.split('\n'), 1):
            if only is not None and n not in only:
                continue  # unchanged since the base commit: already public, not a new leak
            for p in pats:
                if p.search(line):
                    hits.append('%s:%d: deny-list pattern %d' % (f, n, pats.index(p) + 1))  # never print the term itself
            for m in EMAIL_RE.finditer(line):
                e = m.group(0).lower()
                if not (e.endswith('@example.com') or e == allowed):
                    hits.append('%s:%d: outside email address' % (f, n))
    return hits, skipped


def self_test(pats, allowed):
    probe = os.path.join(ROOT, 'tools/_anon_probe.txt')
    try:
        term = pats[0].pattern.replace('\\b', '') if pats else None
        results = {}
        for name, body in [('deny term', 'hello %s there\n' % term), ('outside address', 'write to someone' + '@' + 'elsewhere.org\n'),
                           ('calendar word', 'calendar \n'), ('css at-rule', '@media (max-width: 600px) {}\n'),
                           ('example address', 'alex@example.com\n')]:
            open(probe, 'w', encoding='utf-8').write(body)
            results[name] = len(scan(['tools/_anon_probe.txt'], pats, allowed, whole=True)[0])
    finally:
        if os.path.exists(probe):
            os.remove(probe)
    want = {'deny term': 1, 'outside address': 1, 'calendar word': 0, 'css at-rule': 0, 'example address': 0}
    bad = {k: v for k, v in results.items() if (v > 0) != (want[k] > 0)}
    print('anon guard self-test: %s %s' % ('PASS' if not bad else 'FAIL', results))
    return not bad


def main():
    args = sys.argv[1:]
    path = os.environ.get('ANON_DENYLIST')
    if not path or not os.path.exists(path):
        if '--allow-skip' in args:
            print('SKIPPED: DENY LIST NOT SET')
            return 0
        print('anon guard: FAIL (set ANON_DENYLIST to the private deny list)')
        return 1
    pats, allowed = patterns(path), contact()
    if '--self-test' in args:
        return 0 if self_test(pats, allowed) else 1
    files = scope()
    hits, skipped = scan(files, pats, allowed)
    for h in hits:
        print(h)
    print('anon guard: %s (%d files scanned, %d skipped, %d patterns, %d hits)' % (
        'PASS' if not hits else 'FAIL', len(files) - skipped, skipped, len(pats), len(hits)))
    return 1 if hits else 0


if __name__ == '__main__':
    sys.exit(main())
