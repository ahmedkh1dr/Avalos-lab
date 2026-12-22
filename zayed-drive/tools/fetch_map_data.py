"""Download real-world map data for the zones in zones.json into tools/raw/.

Sources (public, no key needed):
  * Overture Maps (OpenStreetMap roads/land use + Microsoft/Google building footprints)
  * AWS Terrain Tiles (elevation)
"""
import io, json, math, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as pafs
import shapely, shapely.geometry as sg
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw"); os.makedirs(RAW, exist_ok=True)
CFG = json.load(open(os.path.join(HERE, "zones.json")))
PAD = 0.01  # degrees of context kept around the zones
pts = [p for z in CFG["zones"] for p in z["outline"]]
B = (min(p[0] for p in pts) - PAD, min(p[1] for p in pts) - PAD,
     max(p[0] for p in pts) + PAD, max(p[1] for p in pts) + PAD)

TYPES = [("transportation", "segment"), ("buildings", "building"), ("places", "place"),
         ("base", "land_use"), ("base", "infrastructure"), ("base", "water")]

def fetch(job):
    theme, t = job
    s3 = pafs.S3FileSystem(anonymous=True, region="us-west-2")
    d = ds.dataset(f"overturemaps-us-west-2/release/{CFG['release']}/theme={theme}/type={t}/", filesystem=s3, format="parquet")
    f = ((pc.field("bbox", "xmin") < B[2]) & (pc.field("bbox", "xmax") > B[0]) &
         (pc.field("bbox", "ymin") < B[3]) & (pc.field("bbox", "ymax") > B[1]))
    rows = d.to_table(filter=f).to_pylist()
    with open(os.path.join(RAW, t + ".geojsonl"), "w") as o:
        for r in rows:
            g = sg.mapping(shapely.from_wkb(r.pop("geometry")))
            o.write(json.dumps({"geometry": g, "properties": r}, default=str) + "\n")
    print(f"  {t}: {len(rows)} features")

def elevation(z=13):
    n = 2 ** z
    tx = lambda lon: (lon + 180) / 360 * n
    ty = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    x0, x1, y0, y1 = int(tx(B[0])), int(tx(B[2])), int(ty(B[3])), int(ty(B[1]))
    out = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            u = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
            a = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(u, timeout=60).read())).convert("RGB")).astype(np.float32)
            out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    np.savez(os.path.join(RAW, "elevation.npz"), h=out, x0=x0, y0=y0, z=z)
    print(f"  elevation: {out.shape}, {out.min():.0f}..{out.max():.0f} m")

if __name__ == "__main__":
    print("bbox", B)
    with ThreadPoolExecutor(7) as ex:
        jobs = [ex.submit(fetch, t) for t in TYPES] + [ex.submit(elevation)]
        for j in jobs: j.result()
