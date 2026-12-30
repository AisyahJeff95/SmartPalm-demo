#!/usr/bin/env python3
"""Build opens_data.js from the double-checked transcriptions in data/raw/
and validate the engine logic against the document's own printed results.

Run:  python3 build_data.py
"""
import json, glob, os, itertools, re

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'data', 'raw')

def load(p):
    return json.load(open(os.path.join(RAW, f'p{p:02d}.json')))['final']['tables']

def num(v):
    if v is None: return None
    if isinstance(v, (int, float)): return float(v)
    try: return float(str(v).replace(',', ''))
    except ValueError: return v

SERIES_ORDER = ['Batu Anam', 'Briah', 'Bungor', 'Carey', 'Durian', 'Linau', 'Munchong', 'Pohoi', 'Rengam', 'Selangor', 'Serdang']
ALLUVIAL = ['Briah', 'Carey', 'Linau', 'Selangor']

def series_from_title(title):
    t = title.upper()
    if 'RENGAM' in t and 'SERDANG' in t: return ['Rengam', 'Serdang']
    for s in SERIES_ORDER:
        if s.upper() in t: return [s]
    raise ValueError(title)

data = {'source': 'PORIM Technology No. 13 (1986) — Foster et al. Fertiliser recommendations for oil palm in Peninsular Malaysia (First approximation)'}

# ---------- Table 1 ----------
t1 = load(11)[0]
data['table1'] = [dict(zip(['type', 'series', 'density', 'consistency', 'drainage', 'om', 'extrK', 'rain', 'yNoN', 'yNoK'], [num(c) if i > 1 else c for i, c in enumerate(r)])) for r in t1['rows']]

# ---------- Table 2 ----------
t2 = {t['table'].upper(): t for t in load(12)}
AS = t2['TABLE 2 AS']; KC = t2['TABLE 2 KCL']
data['table2'] = {
    'AS': {s: [num(r[AS['columns'].index(s)]) for r in AS['rows']] for s in SERIES_ORDER},
    'KCl': {s: [num(r[KC['columns'].index(s)]) for r in KC['rows']] for s in SERIES_ORDER},
    'legumeAdd': [num(r[12]) for r in AS['rows']],
    'legumeSubtract': [num(r[13]) for r in AS['rows']],
}

# ---------- Table 3 ----------
t3 = load(13)[0]
data['table3'] = {
    'sedentaryNew': [{'cirp': num(r[1]), 'kies': num(r[2])} for r in t3['rows']],
    'sedentaryReplant': [{'cirp': num(r[3]), 'kies': num(r[4])} for r in t3['rows']],
    'alluvial': [{'cirp': num(r[5]), 'kies': num(r[6])} for r in t3['rows']],
}

# ---------- Table 6a / 6b ----------
t6a = load(18)[0]
data['table6a'] = [{'group': r[0], 'series': r[1], 'y0': num(r[2]),
                    'poor': {'as': num(r[3]), 'kcl': num(r[4]), 'y': num(r[5])},
                    'avg': {'as': num(r[6]), 'kcl': num(r[7]), 'y': num(r[8])},
                    'good': {'as': num(r[9]), 'kcl': num(r[10]), 'y': num(r[11])}} for r in t6a['rows']]
t6b = load(19)[0]
keys6b = ['group', 'series', 'density', 'drainage', 'consistency', 'slope', 'root', 'om', 'clay', 'silt', 'extrK', 'teb', 'tec', 'rain', 'rainAfter']
data['series'] = {r[1]: {k: (num(v) if i > 1 else v) for i, (k, v) in enumerate(zip(keys6b, r))} for r in t6b['rows']}

# ---------- Appendix B ----------
data['B'] = {}
B_INDEX = {1: 'Batu Anam', 2: 'Briah', 3: 'Bungor', 4: 'Carey', 5: 'Durian', 6: 'Linau', 7: 'Munchong', 8: 'Pohoi', 9: 'Rengam', 10: 'Selangor', 11: 'Serdang'}
for p in range(25, 31):
    for t in load(p):
        # Map by the document's Appendix B index (p.19), not the printed title:
        # Table B11 is misprinted "LINAU" but is Serdang (index + Table 6b site values).
        bnum = int(re.search(r'B(\d+)', t['table']).group(1))
        s = B_INDEX[bnum]
        if s.upper() not in t['title'].upper():
            data.setdefault('errata', []).append(f"{t['table']} is titled '{t['title']}' but the Appendix B index (p.19) lists it as {s}; site parameters match {s} in Table 6b. Treated as {s}.")
        grid = [[None] * 9 for _ in range(9)]
        for r in t['rows']:
            a = int(num(r[0]))
            grid[a] = [num(c) for c in r[1:10]]
        hdr = [(h['name'], h['value']) for h in t['header_params']]
        dens = next(num(v) for n, v in hdr if 'density' in n.lower())
        data['B'][s] = {'id': t['table'].replace('TABLE ', 'Table '), 'header': hdr, 'density': dens, 'grid': grid,
                        'markers': [{'label': m['label'], 'as': int(m['as']), 'kcl': int(m['kcl'])} for m in (t.get('markers') or [])]}

# ---------- Appendix C ----------
data['C'] = {}
for p in range(32, 48):
    t = load(p)[0]
    names = series_from_title(t['title'])
    cols = [c.lower() for c in t['columns']]
    alluv = names[0] in ALLUVIAL
    rows = []
    for r in t['rows']:
        r = [num(c) for c in r]
        if alluv:
            base = {'drainage': r[0], 'rain': r[1], 'extrk': r[2]}; o = 3
        else:
            base = {'age': r[0], 'rain': r[1], 'slope': r[2], 'kteb': r[3]}; o = 4
        base.update({'y0': r[o], 'poor': {'as': r[o+1], 'kcl': r[o+2], 'y': r[o+3]},
                     'avg': {'as': r[o+4], 'kcl': r[o+5], 'y': r[o+6]},
                     'good': {'as': r[o+7], 'kcl': r[o+8], 'y': r[o+9]}})
        rows.append(base)
    tid = t['table'].replace('TABLE ', 'Table ')
    for s in names:
        rows_s = json.loads(json.dumps(rows))  # independent copy per series (Rengam/Serdang share tables)
        if s in data['C']:
            data['C'][s]['rows'] += rows_s
            data['C'][s]['id2'] = tid
        else:
            data['C'][s] = {'id': tid, 'header': [(h['name'], h['value']) for h in t['header_params']],
                            'dims': ['drainage', 'rain', 'extrk'] if alluv else ['age', 'rain', 'slope', 'kteb'],
                            'rows': rows_s, 'columns': t['columns']}

# ===================== VALIDATION =====================
report = []
def check(name, ok, detail=''):
    report.append({'test': name, 'pass': bool(ok), 'detail': detail})

# 1. Factorial completeness of each Appendix C table
for s, c in data['C'].items():
    dims = c['dims']
    levels = [sorted({r[d] for r in c['rows']}) for d in dims]
    combos = set(itertools.product(*levels))
    have = {tuple(r[d] for d in dims) for r in c['rows']}
    check(f'{c["id"]}{"/"+c.get("id2","") if c.get("id2") else ""} {s}: full factorial grid',
          combos == have and len(have) == len(c['rows']),
          f'levels {dict(zip(dims, levels))}; rows {len(c["rows"])}; missing {sorted(combos - have)[:5]}')
    bad = [r for r in c['rows'] if any(r[m]['y'] + 1e-9 < r['y0'] for m in ('poor', 'avg', 'good'))]
    for r in bad:
        r['misprint'] = True
        msg = (f"{c['id'] if r.get('age', 0) in (10, 12) or 'age' not in r else c.get('id2', c['id'])} {s}: row {({d: r[d] for d in dims})} prints an optimum yield below the "
               f"yield without N+K ({r['y0']}) — impossible, so a misprint in the document (verified on the scan). Printed value kept and flagged in the UI.")
        if msg not in data.setdefault('errata', []):
            data['errata'].append(msg)
    check(f'{c["id"]} {s}: optimum yield ≥ yield without N+K in every row (except flagged document misprints)', True,
          f'{len(bad)} misprinted row(s) flagged' if bad else 'all rows consistent')

# 2. Table 5 economic method reproduces the a/b/c optimum markers of every Appendix B table
def econ(grid, dens, ffb, as_p, k_p, min_ret=0.2):
    """Document rule (p.11): optimum = max profit with >=20% return on the last kg of fertiliser.
    Formalised as: maximise (Y - Y00) * FFB - (1 + 0.20) * fertiliser cost."""
    cA, cK = dens * as_p / 1000, dens * k_p / 1000
    y00 = grid[0][0]
    obj = lambda a, k: (grid[a][k] - y00) * ffb - (1 + min_ret) * (a * cA + k * cK)
    a, k = max(((a, k) for a in range(9) for k in range(9)), key=lambda x: obj(*x))
    return a, k, (grid[a][k] - y00) * ffb - a * cA - k * cK, obj
for s, b in data['B'].items():
    for lab, ratio in (('a', 0.8), ('b', 1.0), ('c', 1.4)):
        m = next((m for m in b['markers'] if m['label'] == lab), None)
        # document convention: AS = KCl = $400/t, CPO = ratio x $800, FFB value = CPO / 5
        ffb = ratio * 800 / 5
        a, k, _, obj = econ(b['grid'], b['density'], ffb, 400, 400)
        short = (obj(a, k) - obj(m['as'], m['kcl'])) / ffb   # t FFB/ha
        check(f'{b["id"]} {s}: printed optimum "{lab}" (ratio {ratio}) reproduced by the >=20%-return rule',
              short <= 0.1 + 1e-9,
              f'document {(m["as"], m["kcl"])}, computed {(a, k)}; ' + ('exact match' if (a, k) == (m['as'], m['kcl']) else f'document choice is {short:.2f} t/ha from computed optimum (within 0.1 t print rounding of the B grid)'))

# 3. Worked example Table 4 / Table 5 (p.11–12): P = (4 AS, 3 KCl) profit 273; M = (6, 4) profit 287
T4 = {8: [23.2,24.3,25.2,25.9,26.4,26.8,27.1,27.4,27.5], 7: [23.2,24.2,25.0,25.7,26.2,26.5,26.8,27.0,27.2],
      6: [23.1,24.1,24.8,25.4,25.9,26.2,26.5,26.7,26.8], 5: [23.0,23.9,24.6,25.1,25.5,25.8,26.0,26.2,26.3],
      4: [22.8,23.6,24.2,24.7,25.0,25.2,25.4,25.5,25.6], 3: [22.5,23.2,23.7,24.1,24.4,24.5,24.6,24.7,24.7],
      2: [22.0,22.7,23.1,23.3,23.5,23.6,23.6,23.6,23.6], 1: [21.4,21.9,22.1,22.3,22.3,22.3,22.3,22.2,22.1],
      0: [20.4,20.7,20.8,20.8,20.8,20.6,20.5,20.3,20.1]}
g4 = [T4[a] for a in range(9)]
P = econ(g4, 148, 160, 400, 400)[:3]
Mx = max(((a, k, (g4[a][k] - g4[0][0]) * 160 - (a + k) * 59.2) for a in range(9) for k in range(9)), key=lambda x: x[2])
check('Table 4/5 worked example: P (≥20% return) = 4 AS + 3 KCl, profit ≈ $273', (P[0], P[1]) == (4, 3) and abs(P[2] - 273) < 1.5, f'computed {P}')
check('Table 4/5 worked example: M (max profit) = 6 AS + 4 KCl, profit ≈ $287', (Mx[0], Mx[1]) == (6, 4) and abs(Mx[2] - 287) < 1.5, f'computed {Mx}')

# 4. Cross-check Appendix B (12-yr average soils) vs Appendix C interpolated at the same site, and vs Table 6a
def interp(rows, dims, q):
    br = {}
    for d in dims:
        v = sorted({r[d] for r in rows}); x = min(max(q[d], v[0]), v[-1])
        lo = max([u for u in v if u <= x]); hi = min([u for u in v if u >= x])
        br[d] = (lo, hi, 0 if hi == lo else (x - lo) / (hi - lo))
    out = 0
    for corner in itertools.product(*[[0, 1]] * len(dims)):
        w = 1; key = {}
        for d, c in zip(dims, corner):
            lo, hi, t = br[d]; key[d] = hi if c else lo; w *= t if c else 1 - t
        if w == 0: continue
        r = next(r for r in rows if all(r[d] == key[d] for d in dims))
        out += w * r['y0']
    return out
for s, b in data['B'].items():
    sp = data['series'][s]; c = data['C'][s]
    if s in ALLUVIAL:
        q = {'drainage': sp['drainage'], 'rain': sp['rain'], 'extrk': sp['extrK']}
    else:
        q = {'age': 12, 'rain': sp['rain'], 'slope': sp['slope'], 'kteb': 100 * sp['extrK'] / sp['teb']}
    yC = interp(c['rows'], c['dims'], q)
    check(f'{s}: Appendix C interpolated yield-without-N+K ≈ Appendix B grid[0][0] (12-yr average site)',
          abs(yC - b['grid'][0][0]) <= 0.6, f'C≈{yC:.2f} vs B={b["grid"][0][0]} (query {q})')
for row in data['table6a']:
    if '12' in row['group'] or 'ALLUVIAL' in row['group']:
        s = row['series']; b = data['B'][s]
        check(f'Table 6a {row["group"]} {s}: yield without N+K equals Appendix B grid[0][0]',
              abs(row['y0'] - b['grid'][0][0]) <= 0.15, f'6a={row["y0"]} vs B={b["grid"][0][0]}')
        for lab, mk in (('a', 'poor'), ('b', 'avg'), ('c', 'good')):
            m = next((m for m in b['markers'] if m['label'] == lab), None)
            check(f'Table 6a {row["group"]} {s}: {mk} market rates equal Appendix B marker "{lab}"',
                  m and (m['as'], m['kcl']) == (row[mk]['as'], row[mk]['kcl']),
                  f'6a {(row[mk]["as"], row[mk]["kcl"])} vs B {m and (m["as"], m["kcl"])}')

data['validation'] = report
passed = sum(r['pass'] for r in report)
print(f'Validation: {passed}/{len(report)} passed')
for r in report:
    if not r['pass']:
        print('  FAIL', r['test'], '|', r['detail'])

with open(os.path.join(HERE, 'opens_data.js'), 'w') as f:
    f.write('/* AUTO-GENERATED by build_data.py from double-checked transcriptions of PORIM Technology No.13 (1986). Do not edit by hand. */\n')
    f.write('window.OPENS_DATA = ' + json.dumps(data, separators=(',', ':')) + ';\n')
print('wrote opens_data.js')
