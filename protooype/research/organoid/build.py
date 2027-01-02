"""Score both networks on unseen organoids, then write the small files the atlas section loads."""
import base64, json, sys, os
import numpy as np, torch
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from models import *
CLIP = 6.0   # seconds shown per day, straight after the 20 s used for each electrode's usual rate

def topk(score, fired):
    k = int(fired.sum()); return np.nan if k < 3 else fired[np.argsort(-score, kind='stable')[:k]].mean()

def boot(v, n=4000, seed=1):
    v = np.asarray(v); r = np.random.default_rng(seed); m = v[r.integers(0, len(v), (n, len(v)))].mean(1)
    return [float(v.mean()), float(np.quantile(m, .025)), float(np.quantile(m, .975))]

def score_moments(R, out):
    rng = np.random.default_rng(0); F = folds([r['chip'] for r in R]); rows = []; keep = None
    data = {r['id']: moment_data(r, 30000, rng) for r in R}
    for k, test in enumerate(F):
        tr = [data[r['id']] for r in R if r['chip'] not in test and data[r['id']] is not None]
        X, Y, B = [np.concatenate(v) for v in zip(*tr)]
        nets = dict(network=fit_moments(X, Y, B, (24, 12)), linear=fit_moments(X, Y, B, ()))
        if k == 0: keep = nets['network']
        for r in [r for r in R if r['chip'] in test]:
            full = moment_data(r)
            if full is None: continue
            x, y, b = map(torch.from_numpy, full); na = int((np.bincount(r['i'][r['t'] < SPLIT], minlength=len(r['x'])) / SPLIT >= .1).sum())
            row = dict(id=r['id'], chip=r['chip'], day=r['day'], fold=k)
            fired = (y[:, :3].sum(1).numpy() > 0).reshape(-1, na); sc = {'steady': b.numpy().reshape(-1, na)}
            # fading memory of the electrode's own last 200 ms, mixed half and half with its usual rate
            own = x[:, :5].expm1().numpy(); rec = (own * [.05, .05, .15, .25, .5]).sum(1); sc['recent'] = (.5 * rec + .5 * b.numpy()).reshape(-1, na)
            with torch.no_grad():
                for n, m in nets.items():
                    lr = m(x, b); row[n] = bits_per_spike(lr, y, b).tolist(); e = lr.exp(); sc[n] = (e[:, 0] * .01 + e[:, 1] * .01 + e[:, 2] * .03).numpy().reshape(-1, na)
                lr = torch.log(torch.from_numpy(.5 * rec + .5 * b.numpy()).float())[:, None].expand(-1, 5); row['recent'] = bits_per_spike(lr, y, b).tolist()
            T = range(0, len(fired), 5)
            for n, s in sc.items(): row['hit_' + n] = float(np.nanmean([topk(s[t], fired[t]) for t in T]))
            rows.append(row)
        print('moments fold', k, test, 'train rows', len(X), flush=True)
    json.dump(rows, open(out + '/moments_rows.json', 'w')); return keep, rows

def week_pairs(S, chips, early=99, late=0, gap=7):
    P = []
    for c in chips:
        g = sorted([s for s in S if s['chip'] == c], key=lambda s: s['day'])
        P += [(a, b) for a in g for b in g if b['day'] - a['day'] >= gap and a['day'] <= early and b['day'] >= late]
    return P

def score_weeks(S, out):
    chips = [s['chip'] for s in S]; rows = []; keep = None
    for k, test in enumerate(folds(chips)):
        tr = week_pairs(S, [c for c in sorted(set(chips)) if c not in test]); D = [week_rows(a, b) for a, b in tr]
        X = np.concatenate([d[0] for d in D]); y = np.concatenate([d[1] for d in D]); w = np.concatenate([np.full(len(d[1]), 1 / len(d[1])) for d in D]); w /= w.mean()
        nets = dict(network=fit_weeks(X, y, w), linear=fit_weeks(X, y, w, ()))
        if k == 0: keep = nets['network']
        typical = {d: np.mean([np.mean(list(s['grid'].values())) for s in S if s['chip'] not in test and s['day'] == d]) for d in {s['day'] for s in S}}
        for a, b in week_pairs(S, test, 35, 45):
            x, t, _ = week_rows(a, b)
            P = {'same': x[:, 0], 'typical': np.full(len(t), typical[b['day']])}
            with torch.no_grad(): P.update({n: m(torch.from_numpy(x)).numpy() for n, m in nets.items()})
            row = dict(chip=a['chip'], line=a['line'], start=a['day'], target=b['day'], patches=len(t), fold=k)
            for n, p in P.items():
                row['err_' + n] = float(np.abs(p - t).mean()); row['cor_' + n] = float(np.corrcoef(p, t)[0, 1]) if p.std() > 1e-6 else None
                row['mean_' + n] = float(p.mean())
            row['mean_true'] = float(t.mean()); rows.append(row)
        print('weeks fold', k, test, 'pairs', len(tr), 'patches', len(y), flush=True)
    json.dump(rows, open(out + '/weeks_rows.json', 'w')); return keep, rows

def links(r, top=70, n=90):
    """Electrode pairs at least 100 um apart whose spikes are most often synchronous, with the usual leader first."""
    k = np.bincount(r['i'], minlength=len(r['x'])); ids = [i for i in np.argsort(-k)[:top] if k[i] >= 15]; S = {i: np.sort(r['t'][r['i'] == i]) for i in ids}; D = r['dur']; L = []
    def near(a, b, lo, hi): return (np.searchsorted(b, a + hi) - np.searchsorted(b, a + lo) > 0).mean()
    def TA(s): return (.02 + np.minimum(np.diff(s), .02).sum()) / D
    T = {i: TA(S[i]) for i in ids}
    for u, a in enumerate(ids):
        for b in ids[u + 1:]:
            if np.hypot(r['x'][a] - r['x'][b], r['y'][a] - r['y'][b]) < 100: continue
            p, q = near(S[a], S[b], -.01, .01), near(S[b], S[a], -.01, .01); s = .5 * ((p - T[b]) / (1 - p * T[b]) + (q - T[a]) / (1 - q * T[a]))
            f, g = near(S[a], S[b], .001, .015), near(S[a], S[b], -.015, -.001); L.append((s, a, b) if f >= g else (s, b, a))
    L.sort(reverse=True); return [[int(a), int(b), round(float(s), 3)] for s, a, b in L[:n] if s > .05]

def export(R, S, mnet, wnet, dest):
    os.makedirs(dest, exist_ok=True); Sm = {s['id']: s for s in S}; idx = []
    for c in SHOWCASE:
        days = []
        for r in sorted([r for r in R if r['chip'] == c], key=lambda r: r['day']):
            s = Sm[r['id']]; m = (r['t'] >= SPLIT) & (r['t'] < SPLIT + CLIP); q = np.stack([((r['t'][m] - SPLIT) * 1000).astype(np.uint16), r['i'][m].astype(np.uint16)], 1)
            base = np.bincount(r['i'][r['t'] < SPLIT], minlength=len(r['x'])) / SPLIT; cells = sorted(s['grid'])
            days.append(dict(day=r['day'], date=r['date'], x=[round(float(v), 1) for v in r['x']], y=[round(float(v), 1) for v in r['y']], base=[round(float(v), 3) for v in base],
                spikes=base64.b64encode(q.astype('<u2').tobytes()).decode(), links=links(r), cells=cells, values=[round(float(s['grid'][k]), 4) for k in cells],
                rate=round(s['rate'], 3), activeShare=round(s['active'], 4), sttc=None if s['sttc'] != s['sttc'] else round(s['sttc'], 4)))
        line = next(r['line'] for r in R if r['chip'] == c); json.dump(dict(id=c, line=line, clip=CLIP, days=days), open(f'{dest}/organoid-{c}.json', 'w'), separators=(',', ':')); idx.append(dict(id=c, line=line, days=[d['day'] for d in days]))
    rd = lambda o: json.loads(json.dumps(o), parse_float=lambda v: float(f'{float(v):.5g}'))
    json.dump(dict(moments=rd(weights(mnet)), weeks=rd(weights(wnet))), open(dest + '/networks.json', 'w'), separators=(',', ':'))
    return idx

def fixture(R, S, mnet, wnet, path):
    """Reference answers from PyTorch, so a test can prove the browser version computes the same thing."""
    c = SHOWCASE[0]; r = sorted([r for r in R if r['chip'] == c], key=lambda r: r['day'])[3]; X, Y, B = moment_data(r)
    base = np.bincount(r['i'][r['t'] < SPLIT], minlength=len(r['x'])) / SPLIT; act = np.nonzero(base >= .1)[0]; out = []
    with torch.no_grad():
        for b in (60, 200, 431):
            for a in (0, len(act) // 2, len(act) - 1):
                k = (b - 50) * len(act) + a; e = mnet(torch.from_numpy(X[k:k + 1]), torch.from_numpy(B[k:k + 1])).exp()[0]
                out.append(dict(bin=b, electrode=int(act[a]), rates=[round(float(v), 5) for v in e]))
        s = sorted([s for s in S if s['chip'] == c], key=lambda s: s['day'])[2]; x, _, keys = week_rows(s, day=49); p = wnet(torch.from_numpy(x)).numpy()
    json.dump(dict(organoid=c, day=r['day'], moments=out, weekFrom=s['day'], weekTo=49, weeks=[[k, round(float(v), 5)] for k, v in zip(keys, p)]), open(path, 'w'))

def score_checks(R, June, out):
    """1. The same network without any other electrode's recent activity. 2. The April network on the separate June batch."""
    rng = np.random.default_rng(0); F = folds([r['chip'] for r in R]); rows = []
    data = {r['id']: moment_data(r, 30000, rng) for r in R}; other = list(range(6, 30))
    def go(rs, nets, tag):
        for r in rs:
            full = moment_data(r)
            if full is None: continue
            x, y, b = map(torch.from_numpy, full); row = dict(id=r['id'], chip=r['chip'], day=r['day'], test=tag)
            with torch.no_grad():
                for n, (m, cut) in nets.items():
                    q = x.clone(); 
                    if cut: q[:, other] = 0
                    row[n] = bits_per_spike(m(q, b), y, b).tolist()
            rows.append(row)
    for k, test in enumerate(F):
        X, Y, B = [np.concatenate(v) for v in zip(*[data[r['id']] for r in R if r['chip'] not in test])]; X[:, other] = 0
        go([r for r in R if r['chip'] in test], dict(alone=(fit_moments(X, Y, B, (24, 12)), True)), 'alone'); print('check fold', k, flush=True)
    del X; X, Y, B = [np.concatenate(v) for v in zip(*data.values())]; del data
    nets = dict(network=(fit_moments(X, Y, B, (24, 12), 5), False), linear=(fit_moments(X, Y, B, (), 5), False)); del X
    go(June, nets, 'june'); json.dump(rows, open(out + '/checks_rows.json', 'w')); return rows
