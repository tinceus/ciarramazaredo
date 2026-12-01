#!/usr/bin/env python3
"""Make every person and business in the public sample CSVs clearly fictional (dev only; tools/ is not deployed).

  python3 tools/sample_names.py

In each CSV under workflows/*/sample-data/: a `name` becomes "<first name> Sample", a `company` becomes
"Sample <last word>", and an `email` becomes "<first name>@example.com". Other columns are left alone.
Prints, per file, how many values changed. Safe to run twice.
"""
import csv, glob, io, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def fix(col, v, row):
    v = v.strip()
    if not v:
        return v
    if col == 'name':
        return v.split()[0] + ' Sample'
    if col == 'company':
        return v if v.startswith('Sample ') else 'Sample ' + v.split()[-1]
    if col == 'email':
        first = (row.get('name') or v.split('@')[0]).split()[0].lower()
        return first + '@example.com'
    return v


for path in sorted(glob.glob(os.path.join(ROOT, 'workflows', '*', 'sample-data', '*.csv'))):
    raw = open(path, newline='', encoding='utf-8').read()
    rows = list(csv.DictReader(io.StringIO(raw)))
    if not rows:
        continue
    cols = list(rows[0].keys())
    changed = 0
    for r in rows:
        orig = dict(r)
        for c in ('email', 'name', 'company'):  # email first: it reads the original name
            if c in r:
                new = fix(c, r[c], orig)
                changed += new != r[c]
                r[c] = new
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=cols, lineterminator='\r\n' if '\r\n' in raw else '\n')
    w.writeheader(); w.writerows(rows)
    text = out.getvalue()
    assert len(list(csv.DictReader(io.StringIO(text)))) == len(rows), path  # no row lost
    open(path, 'w', newline='', encoding='utf-8').write(text)
    print('%s: %d values changed (%s)' % (os.path.relpath(path, ROOT), changed, ', '.join(c for c in ('name', 'company', 'email') if c in cols) or 'no name columns'))
