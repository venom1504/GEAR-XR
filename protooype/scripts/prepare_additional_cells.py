"""Rebuild the supplemental registered records and searchable matrix-only catalog."""

if not __debug__:
    raise RuntimeError("Run without -O so the source checks remain enabled.")
import numpy as np, h5py, csv, json, gzip, hashlib
from pathlib import Path
import argparse

parser = argparse.ArgumentParser()
parser.add_argument("--cache", type=Path, required=True)
parser.add_argument("--matrix", type=Path, required=True)
args = parser.parse_args()
assets = Path(__file__).resolve().parents[1] / "dist/assets"
meta = json.loads((assets / "mouse-cells/metadata.json").read_text())
expr = json.loads((assets / "mouse-cell-expression/metadata.json").read_text())
matrix = args.matrix
for p, m in [(matrix, expr["sources"]["matrix"])] + [
    (args.cache / (k + ".csv"), meta["sources"][k])
    for k in ("cells", "coords", "taxonomy", "colors")
]:
    with p.open("rb") as fh:
        assert hashlib.file_digest(fh, "md5").hexdigest() == m["file_hash"]
f = h5py.File(matrix)
ids = f["obs/cell_label"].asstr()[:]
lookup = {x: i for i, x in enumerate(ids)}
n = len(ids)
assert n == len(lookup)
codes = f["obs/brain_section_label/codes"][:]
names = f["obs/brain_section_label/categories"].asstr()[:]
alias = np.zeros(n, dtype="<u2")
pos = np.full((n, 3), np.nan, dtype="<f4")
status = np.zeros(n, dtype="u1")
confidence = np.zeros((n, 2), dtype="<f4")
quality = np.zeros(n, dtype="u1")
for key in ["cells", "coords"]:
    with open(args.cache / (key + ".csv")) as fd:
        it = csv.reader(fd)
        next(it)
        for row in it:
            i = lookup[row[0]]
            if key == "cells":
                assert not status[i] and names[codes[i]] == row[1]
                alias[i] = int(row[6])
                status[i] = 1
                confidence[i] = row[10:12]
                quality[i] = row[12] == "True"
            else:
                assert status[i] == 1
                assert int(row[4]) >= 0
                pos[i] = row[1:4]
                status[i] = 2
raw = gzip.decompress((assets / "mouse-cells/cells.bin.gz").read_bytes())
start = meta["point_layout"]["ids"]["offset"]
rows = np.array(
    [
        lookup[str(int.from_bytes(raw[i : i + 16], "big"))]
        for i in range(start, len(raw), 16)
    ]
)
assert len(set(rows)) == len(rows) and np.all(status[rows] == 2)
status[rows] = 3
# RNA only, typed without CCF, CCF without region, verified region.
assert np.bincount(status).tolist() == [688186, 170888, 20836, 1035684]
assert (alias[status == 1] > 0).all()
assert (
    hashlib.sha256((assets / "mouse-cells/cells.bin.gz").read_bytes()).hexdigest()
    == meta["point_sha256"]
)
extra = np.flatnonzero(status == 2)
assert np.isfinite(pos[extra]).all()
assert np.allclose(
    pos[rows],
    np.frombuffer(raw, dtype="<f4", count=len(rows) * 3).reshape(-1, 3),
    rtol=0,
    atol=0.000002,
)

from collections import Counter

out = assets / "mouse-additional"
out.mkdir(exist_ok=True)


def pack(name, blob):
    compressed = gzip.compress(blob, compresslevel=4, mtime=0)
    (out / name).write_bytes(compressed)
    return dict(
        file=name, sha256=hashlib.sha256(compressed).hexdigest(), bytes=len(blob)
    )


tax = {}
for key in ["taxonomy", "colors"]:
    with open(args.cache / (key + ".csv")) as fd:
        for item in csv.DictReader(fd):
            k = int(item.pop("cluster_alias"))
            tax.setdefault(k, {"alias": k}).update(item)
clusters = [x["alias"] for x in meta["clusters"]]
added = sorted(set(map(int, alias[extra])) - set(clusters))
clusters.extend(added)
clusterIndex = {k: i for i, k in enumerate(clusters)}
a = np.array([clusterIndex[v] for v in alias[extra]], dtype="<u2")
sections = np.array(
    [meta["sections"].index(names[i]) for i in codes[extra]], dtype="<u2"
)


def idbytes(indices):
    return b"".join(int(ids[i]).to_bytes(16, "big") for i in indices)


buf = (
    pos[extra].tobytes()
    + a.tobytes()
    + sections.tobytes()
    + confidence[extra].tobytes()
    + quality[extra].tobytes()
    + idbytes(extra)
)
info = dict(
    base=meta["point_sha256"],
    matrix=expr["sources"]["matrix"]["sha256"],
    registered=pack("registered.gz", buf),
    count=len(extra),
    clusters=[tax[k] for k in added],
    counts=[[0, int(i), v] for i, v in Counter(a).items()],
    genes={},
)
# Group records by coverage. No coordinates are approximated for either group.
other = np.concatenate([np.flatnonzero(status == 1), np.flatnonzero(status == 0)])
assert np.all(codes >= 0) and len(names) < 256
info.update(
    total=n,
    sections=names.tolist(),
    typed=int((status == 1).sum()),
    other=len(other),
    catalog=pack(
        "catalog.gz",
        idbytes(other) + codes[other].astype("u1").tobytes() + alias[other].tobytes(),
    ),
    labels={int(k): tax[k]["cluster"] for k in np.unique(alias[other]) if k},
    sparse={},
)
assert n == len(extra) + len(other) + len(rows)
symbols = f["var/gene_symbol"].asstr()[:].tolist()
for g in expr["genes"]:
    x = f["X"][:, symbols.index(g["symbol"])]
    assert x[rows].tobytes() == gzip.decompress(
        (assets / "mouse-cell-expression" / g["file"]).read_bytes()
    )
    assert np.isfinite(x).all() and (x >= 0).all()
    y = x[other]
    nz = np.flatnonzero(y).astype("<u4")
    info["sparse"][g["symbol"]] = pack(
        g["symbol"] + ".sparse.gz", nz.tobytes() + y[nz].tobytes()
    )
    info["genes"][g["symbol"]] = pack(g["file"], x[extra].tobytes())
(out / "release.json").write_text(json.dumps(info, indent=2))
