"""Two small forecasting networks for mouse dorsal forebrain organoids (DANDI 001374).

moments: which electrodes fire in the next 200 ms, from the last 500 ms.
weeks:   the local firing-rate map on a later day, from one early recording.
Every score is on organoids (whole chips) that the scored network never saw in training.
"""
import glob, json
import numpy as np, torch, torch.nn as nn

# Fixed before any score was computed: one organoid per cell line with all eight recording days.
SHOWCASE = ['23139', '23141', '23150']
BIN = 0.01; SPLIT = 20.0                      # seconds; baseline rate comes from the first 20 s only
LAGS = [(0, 1), (1, 2), (2, 5), (5, 10), (10, 20), (20, 50)]      # 10 ms bins looking back
RINGS = [(0, 1), (1, 100), (100, 250), (250, 600)]                 # micrometres; a fifth is the whole array
HORIZ = [(0, 1), (1, 2), (2, 5), (5, 10), (10, 20)]                # 10 ms bins looking forward
CELL = 175.0                                                       # micrometres

def load(f):
    z = np.load(f); m = json.loads(str(z['meta']))
    return dict(t=z['t'] / 20000.0, i=z['i'].astype(int), x=z['x'], y=z['y'], dur=float(z['dur_s']), **m)

def folds(chips):
    rest = sorted(c for c in set(chips) if c not in SHOWCASE)
    return [SHOWCASE] + [rest[k::3] for k in range(3)]

# ---------- next moments ----------
def moment_data(r, n=None, rng=None):
    N = len(r['x']); nb = int(r['dur'] / BIN)
    C = np.zeros((nb, N), np.float32); b = np.minimum((r['t'] / BIN).astype(int), nb - 1); np.add.at(C, (b, r['i']), 1)
    k0 = int(SPLIT / BIN); base = C[:k0].sum(0) / SPLIT
    act = np.nonzero(base >= 0.1)[0]
    if len(act) < 5: return None
    d = np.hypot(r['x'][:, None] - r['x'][None], r['y'][:, None] - r['y'][None])
    W = []
    for lo, hi in RINGS:
        w = ((d >= lo) & (d < hi)).astype(np.float32); W.append(w / np.maximum(w.sum(1, keepdims=True), 1))
    W.append(np.full((N, N), 1 / N, np.float32))
    cum = np.vstack([np.zeros((1, N), np.float32), C.cumsum(0)])
    T = np.arange(k0 + 50, nb - 20)
    feats = []
    for w in W:
        P = cum @ w.T[:, act]
        for a, e in LAGS: feats.append(np.log1p((P[T - a] - P[T - e]) / ((e - a) * BIN)))
    for w in W: feats.append(np.broadcast_to(np.log(base @ w.T[:, act] + 0.05), (len(T), len(act))))
    Y = [cum[T + e][:, act] - cum[T + a][:, act] for a, e in HORIZ]
    X = np.stack(feats, -1).reshape(-1, len(feats)); Y = np.stack(Y, -1).reshape(-1, len(HORIZ)); B = np.tile(base[act], len(T))
    if n and len(X) > n:
        s = rng.choice(len(X), n, replace=False); X, Y, B = X[s], Y[s], B[s]
    return X.astype(np.float32), Y.astype(np.float32), B.astype(np.float32)

class Moments(nn.Module):
    """Predicts a multiplier on each electrode's usual rate. hidden=() is the plain linear (GLM) comparison."""
    def __init__(s, nin, mu, sd, hidden=(24, 12)):
        super().__init__(); s.register_buffer('mu', torch.tensor(mu)); s.register_buffer('sd', torch.tensor(sd))
        L = []; p = nin
        for h in hidden: L += [nn.Linear(p, h), nn.ReLU()]; p = h
        s.net = nn.Sequential(*L, nn.Linear(p, len(HORIZ))); nn.init.zeros_(s.net[-1].weight); nn.init.zeros_(s.net[-1].bias)
    def forward(s, x, b): return torch.clamp(s.net((x - s.mu) / s.sd), -6, 6) + torch.log(b)[:, None]

WID = torch.tensor([(e - a) * BIN for a, e in HORIZ])
def pois(lr, y): return lr.exp() * WID - y * (lr + torch.log(WID))

def fit_moments(X, Y, B, hidden, epochs=8, seed=0):
    torch.manual_seed(seed); mu, sd = X.mean(0), X.std(0) + 1e-3
    m = Moments(X.shape[1], mu, sd, hidden); o = torch.optim.Adam(m.parameters(), 2e-3, weight_decay=1e-5)
    X, Y, B = map(torch.from_numpy, (X, Y, B)); n = len(X); bs = 8192; sch = torch.optim.lr_scheduler.CosineAnnealingLR(o, epochs)
    for e in range(epochs):
        p = torch.randperm(n)
        for k in range(0, n, bs):
            s = p[k:k + bs]; loss = (pois(m(X[s], B[s]), Y[s]) / WID).mean(); o.zero_grad(); loss.backward(); o.step()
        sch.step()
    return m.eval()

def bits_per_spike(lr, y, b):
    """Information gained over each electrode's own steady rate; 0 = no better than that rate."""
    ref = torch.log(b)[:, None].expand_as(lr)
    return ((pois(ref, y) - pois(lr, y)).sum(0) / y.sum(0).clamp(min=1) / np.log(2)).numpy()

# ---------- weeks ahead ----------
def gridmap(r):
    k = (r['x'] // CELL).astype(int) * 100 + (r['y'] // CELL).astype(int)
    rate = np.bincount(r['i'], minlength=len(r['x'])) / r['dur']
    u, inv = np.unique(k, return_inverse=True); n = np.bincount(inv); v = np.bincount(inv, rate) / n
    return dict(zip(u.tolist(), np.log10(v + 0.01))), rate

def sttc(r, top=40, dt=0.01):
    """Mean spike time tiling coefficient over the most active electrodes."""
    rate = np.bincount(r['i'], minlength=len(r['x'])); ids = [i for i in np.argsort(-rate)[:top] if rate[i] >= 5]
    S = [np.sort(r['t'][r['i'] == i]) for i in ids]; D = r['dur']
    def TA(s): return (2 * dt + np.minimum(np.diff(s), 2 * dt).sum()) / D
    def PA(a, b):
        j = np.searchsorted(b, a); l = np.abs(a - b[np.maximum(j - 1, 0)]); h = np.abs(a - b[np.minimum(j, len(b) - 1)])
        return (np.minimum(l, h) <= dt).mean()
    T = [TA(s) for s in S]; v = []
    for a in range(len(S)):
        for b in range(a + 1, len(S)):
            p, q = PA(S[a], S[b]), PA(S[b], S[a]); v.append(.5 * ((p - T[b]) / (1 - p * T[b]) + (q - T[a]) / (1 - q * T[a])))
    return float(np.mean(v)) if v else float('nan')

def summary(r):
    g, rate = gridmap(r)
    return dict(grid=g, rate=float(rate.mean()), active=float((rate >= .1).mean()), sttc=sttc(r), chip=r['chip'], line=r['line'], day=r['day'], id=r['id'])

WFEAT = ['Here', 'Next to it', 'Nearby', 'Whole organoid', 'Share active', 'Synchrony', 'Start day', 'Days ahead']
def week_rows(s, t=None, day=None):
    """One row per patch. Patches not recorded early are never filled in with zero."""
    g = s['grid']; rows = []; ys = []; keys = []
    def ring(c, lo, hi):
        cx, cy = divmod(c, 100); v = [g[q] for a in range(-hi, hi + 1) for b in range(-hi, hi + 1)
             if lo <= max(abs(a), abs(b)) <= hi and (q := (cx + a) * 100 + cy + b) in g]
        return np.mean(v) if v else np.nan
    allm = float(np.mean(list(g.values())))
    for c, v in g.items():
        if t is not None and c not in t['grid']: continue
        n1, n2 = ring(c, 1, 1), ring(c, 2, 2)
        rows.append([v, n1 if n1 == n1 else allm, n2 if n2 == n2 else allm, allm, s['active'], 0 if s['sttc'] != s['sttc'] else s['sttc'], s['day'], (t['day'] if t else day) - s['day']])
        keys.append(c); ys.append(t['grid'][c] if t else np.nan)
    return np.array(rows, np.float32), np.array(ys, np.float32), keys

class Weeks(nn.Module):
    """Predicts the change from the early rate."""
    def __init__(s, mu, sd, hidden=(16, 8)):
        super().__init__(); s.register_buffer('mu', torch.tensor(mu)); s.register_buffer('sd', torch.tensor(sd)); L = []; p = len(mu)
        for h in hidden: L += [nn.Linear(p, h), nn.Tanh()]; p = h
        s.net = nn.Sequential(*L, nn.Linear(p, 1)); nn.init.zeros_(s.net[-1].weight)
    def forward(s, x): return x[:, 0] + s.net((x - s.mu) / s.sd)[:, 0]

def fit_weeks(X, y, w, hidden=(16, 8), epochs=250, seed=0, wd=3e-2):
    torch.manual_seed(seed); m = Weeks(X.mean(0), X.std(0) + 1e-3, hidden); o = torch.optim.AdamW(m.parameters(), 5e-3, weight_decay=wd)
    X, y, w = map(torch.from_numpy, (X, y, w.astype(np.float32))); bs = 1024
    sch = torch.optim.lr_scheduler.CosineAnnealingLR(o, epochs)
    for e in range(epochs):
        p = torch.randperm(len(X))
        for k in range(0, len(X), bs):
            s = p[k:k + bs]; loss = (w[s] * nn.functional.smooth_l1_loss(m(X[s]), y[s], reduction='none')).mean(); o.zero_grad(); loss.backward(); o.step()
        sch.step()
    return m.eval()

def weights(m): return dict(mu=m.mu.tolist(), sd=m.sd.tolist(), layers=[dict(w=l.weight.tolist(), b=l.bias.tolist()) for l in m.net if isinstance(l, nn.Linear)])
# Chip 23196 has one recording, at about ten times the firing rate of every other day-28 recording: treated as noise.
EXCLUDED = ['23196-E14-2024-05-07']
def recordings(d, first='2024-05-01', before='2024-06-05'):
    return [r for r in map(load, sorted(glob.glob(d + '/*.npz'))) if first <= r['date'] < before and r['id'] not in EXCLUDED]
