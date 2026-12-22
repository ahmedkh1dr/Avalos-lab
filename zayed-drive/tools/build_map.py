"""Turn tools/raw/ into the game's map (data/world.json, data/height.bin, data/chunks/*).

Everything is in metres, 1 unit = 1 m. x = east, z = south, origin = zones.json "origin".
All ground surfaces are cut along the same 25 m triangle grid as the terrain, so roads,
kerbs and grass follow the hills exactly without z-fighting.
"""
import json, math, os, re, shutil, sys, time
from collections import defaultdict
from multiprocessing import Pool
import numpy as np
import mapbox_earcut as earcut
import scipy.ndimage as nd
import shapely
from shapely import STRtree, affinity
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from shapely.ops import unary_union, substring

HERE = os.path.dirname(os.path.abspath(__file__))
RAW, OUT = os.path.join(HERE, "raw"), os.path.join(HERE, "..", "data")
CFG = json.load(open(os.path.join(HERE, "zones.json")))
LM = json.load(open(os.path.join(HERE, "landmarks.json")))
LON0, LAT0 = CFG["origin"]
MX, MZ = 111412.84 * math.cos(math.radians(LAT0)) - 93.5 * math.cos(3 * math.radians(LAT0)), 110852.4
CHUNK, CELL, RING = 400, 25, 400

# surface ids (keep in sync with src/world/ground.js)
ROAD, STREET, WALK, GRASS, PAVING, SAND, FARM, WATER, PITCH, FAIRWAY, HIGHWAY = range(11)

def load(n): return [json.loads(l) for l in open(os.path.join(RAW, n + ".geojsonl"))]
def xy(a):
    a = np.asarray(a, float); return np.stack([(a[..., 0] - LON0) * MX, -(a[..., 1] - LAT0) * MZ], -1)
def geom(f):
    return shapely.transform(shapely.force_2d(shapely.from_geojson(json.dumps(f["geometry"]))), xy)
def names(p):
    n = p.get("names") or {}
    c = dict((a, b) for a, b in (n.get("common") or []))
    prim = n.get("primary") or ""
    ar = c.get("ar") or (prim if re.search("[\u0600-\u06ff]", prim) else "")
    en = c.get("en") or (prim if not re.search("[\u0600-\u06ff]", prim) else "")
    return en, ar
def polys(g):
    if g is None or g.is_empty: return []
    if g.geom_type == "Polygon": return [g]
    return [p for q in getattr(g, "geoms", []) for p in polys(q)]
def lines(g):
    if g is None or g.is_empty: return []
    if g.geom_type in ("LineString", "LinearRing"): return [g]
    return [p for q in getattr(g, "geoms", []) for p in lines(q)]

ZONE = unary_union([Polygon(xy(z["outline"])) for z in CFG["zones"]]).buffer(0)
AREA = ZONE.buffer(RING)

# ------------------------------------------------------------------ terrain
def build_height():
    e = np.load(os.path.join(RAW, "elevation.npz"))
    n = 2 ** int(e["z"])
    h = nd.gaussian_filter(e["h"], 9.0)  # ~150 m: removes buildings/noise, keeps the real hills
    x0, z0, x1, z1 = AREA.bounds
    gx0 = math.floor((x0 - 800) / CHUNK) * CHUNK; gz0 = math.floor((z0 - 800) / CHUNK) * CHUNK
    nx = int(math.ceil((x1 + 800 - gx0) / CELL)) + 1; nz = int(math.ceil((z1 + 800 - gz0) / CELL)) + 1
    X, Z = np.meshgrid(gx0 + np.arange(nx) * CELL, gz0 + np.arange(nz) * CELL)
    lon, lat = LON0 + X / MX, LAT0 - Z / MZ
    px = ((lon + 180) / 360 * n - e["x0"]) * 256 - .5
    py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - e["y0"]) * 256 - .5
    H = nd.map_coordinates(h, [py, px], order=1, mode="nearest")
    H = np.clip(H, 0, 650)
    (np.round(H * 100)).astype("<u2").tofile(os.path.join(OUT, "height.bin"))
    return dict(x0=gx0, z0=gz0, nx=nx, nz=nz, cell=CELL)

# ------------------------------------------------------------------ roads
#          one-way width, two-way width
WIDTH = {"motorway": (14.5, 15), "trunk": (14.5, 15), "primary": (10.8, 13), "secondary": (10.5, 11), "tertiary": (7.6, 9),
         "unclassified": (6.5, 7.5), "residential": (6, 7.2), "living_street": (5.5, 6), "service": (4.5, 5.2)}
MAJOR = {"motorway", "trunk", "primary", "secondary", "tertiary"}

def build_roads():
    out = []
    for f in load("segment"):
        p = f["properties"]; c = p.get("class")
        if p["subtype"] != "road" or c not in WIDTH: continue
        flags = p.get("road_flags") or []; fl = {v for r in flags for v in r["values"]}
        if fl & {"is_under_construction", "is_tunnel", "is_abandoned"}: continue
        g = geom(f)
        if not AREA.intersects(g) or g.length < 1: continue
        ow = any(a["access_type"] == "denied" and (a.get("when") or {}).get("heading") == "backward" for a in (p.get("access_restrictions") or []))
        br = [r.get("between") or [0, 1] for r in flags if "is_bridge" in r["values"]]
        en, ar = names(p)
        w = WIDTH[c][0 if ow else 1]
        if "is_link" in fl: w = 6.5
        out.append(dict(g=g, c=c, ow=ow, en=en, ar=ar, w=w, link="is_link" in fl, bridge=br, gap=0,
                        cons=[(k["connector_id"], k["at"]) for k in p["connectors"]]))
    # keep dual carriageways from swallowing their median
    big = [r for r in out if r["ow"] and r["c"] in MAJOR]
    t = STRtree([r["g"] for r in big])
    for r in big:
        g = r["g"]; m = g.interpolate(.5, normalized=True)
        a, b = g.interpolate(max(0, g.length / 2 - 2)), g.interpolate(min(g.length, g.length / 2 + 2))
        d = np.array([b.x - a.x, b.y - a.y]); d /= np.linalg.norm(d) + 1e-9
        ray = LineString([(m.x + d[1] * 1, m.y - d[0] * 1), (m.x + d[1] * 34, m.y - d[0] * 34)])  # left-hand side
        best = 99
        for i in t.query(ray):
            o = big[i]
            if o is r: continue
            q = ray.intersection(o["g"])
            if q.is_empty: continue
            best = min(best, q.distance(m))
        if best < 34:
            r["w"] = max(5.8, min(r["w"], best - 1.6)); r["gap"] = best - r["w"]
    return out

def split_bridges(roads):
    """Roads with a bridge that really crosses another road become raised decks."""
    ground, decks = [], []
    gt = STRtree([r["g"] for r in roads])
    for r in roads:
        if r["bridge"] and r["g"].length > 60:
            a, b = r["bridge"][0]; g = r["g"]; L = g.length
            mid = substring(g, a, b, normalized=True)
            cross = [roads[i] for i in gt.query(mid) if roads[i] is not r and roads[i]["g"].crosses(mid)]
            if cross and L * min(a, 1 - b) > 40:
                n = max(2, int(L / 6)); s = np.linspace(0, 1, n + 1); H = 6.6
                up = np.clip(s / a, 0, 1); dn = np.clip((1 - s) / (1 - b), 0, 1); k = np.minimum(up, dn); k = k * k * (3 - 2 * k)
                P = [g.interpolate(v, normalized=True) for v in s]
                decks.append(dict(w=r["w"] + 1, a=a, b=b, pts=[[round(p.x, 2), round(p.y, 2), round(float(H * v), 2)] for p, v in zip(P, k)]))
                continue
        ground.append(r)
    return ground, decks

# ------------------------------------------------------------------ buildings
HUT, VILLA, VILLA_MOD, APT, MALL, OFFICE, MOSQUE, SCHOOL, INDUST = range(9)

def ortho(p):
    """Square up a machine-traced footprint."""
    r = p.minimum_rotated_rectangle
    if r.geom_type != "Polygon": return None
    if p.area / r.area > .84: return r
    c = np.array(r.exterior.coords); e = c[1] - c[0]; ang = math.atan2(e[1], e[0])
    o = p.centroid
    q = np.array(affinity.rotate(p.simplify(1.3), -ang, origin=o, use_radians=True).exterior.coords)[:-1]
    n = len(q); ed = []
    for i in range(n):
        d = q[(i + 1) % n] - q[i]
        if np.hypot(*d) < .8: continue
        h = abs(d[0]) > abs(d[1]); m = (q[i] + q[(i + 1) % n]) / 2
        if ed and ed[-1][0] == h:
            l0, l1 = ed[-1][2], np.hypot(*d); ed[-1] = (h, (ed[-1][1] * l0 + (m[1] if h else m[0]) * l1) / (l0 + l1), l0 + l1)
        else: ed.append((h, m[1] if h else m[0], np.hypot(*d)))
    if len(ed) > 1 and ed[0][0] == ed[-1][0]: ed.pop()
    if len(ed) >= 4 and len(ed) % 2 == 0:
        v = [((ed[i][1], ed[(i + 1) % len(ed)][1]) if not ed[i][0] else (ed[(i + 1) % len(ed)][1], ed[i][1])) for i in range(len(ed))]
        g = Polygon(v)
        if g.is_valid and g.area > 10:
            g = affinity.rotate(g, ang, origin=o, use_radians=True)
            if g.intersection(p).area / g.union(p).area > .72: return g
    s = p.simplify(1.0)
    return s if s.is_valid and s.geom_type == "Polygon" else r

def build_buildings(roads, land, places):
    rt = STRtree([r["g"] for r in roads]); rw = np.array([r["w"] / 2 for r in roads])
    raw = []
    for f in load("building"):
        g = geom(f)
        if not AREA.contains(g.centroid): continue
        for q in polys(g):
            if q.area >= 28: raw.append((q, f["properties"]))
    mil = unary_union([l["g"] for l in land if l["class"] in ("military", "airfield")] or [Polygon()])
    comp = [l for l in land if l["class"] == "residential"]
    ct = STRtree([l["g"] for l in comp])
    com = unary_union([l["g"] for l in land if l["class"] in ("commercial", "retail")] or [Polygon()])
    sch = unary_union([l["g"] for l in land if l["class"] in ("school", "university", "college", "hospital")] or [Polygon()])
    ind = unary_union([l["g"] for l in land if l["class"] in ("industrial",)] or [Polygon()])
    for m in (mil, com, sch, ind): shapely.prepare(m)
    out = []
    for q, p in raw:
        c = q.centroid
        if mil.contains(c): continue
        g = ortho(shapely.Polygon(q.exterior))
        if g is None: continue
        near = rt.query(g.buffer(9))
        cut = [roads[i]["g"].buffer(rw[i] + 1.2, cap_style="flat") for i in near]
        if cut:
            cut = unary_union(cut); ov = g.intersection(cut).area / g.area
            if ov > .4: continue
            if ov > .003:
                d = max(polys(g.difference(cut)) or [Polygon()], key=lambda s: s.area)
                if d.area < 28: continue
                g = ortho(Polygon(d.exterior)) or d
                if g.intersection(cut).area > .01 * g.area: g = Polygon(d.exterior).simplify(.4)
        if g.geom_type != "Polygon" or not g.is_valid or g.area < 28: continue
        out.append(dict(g=shapely.set_precision(g, .01), p=p))
    out = [b for b in out if b["g"].geom_type == "Polygon"]
    # drop duplicates / overlaps, biggest first
    out.sort(key=lambda b: -b["g"].area); t = STRtree([b["g"] for b in out]); dead = set()
    for i, b in enumerate(out):
        if i in dead: continue
        for j in t.query(b["g"]):
            if j > i and j not in dead and b["g"].intersection(out[j]["g"]).area > .12 * out[j]["g"].area: dead.add(int(j))
    out = [b for i, b in enumerate(out) if i not in dead]
    # what is it?
    bt = STRtree([b["g"] for b in out])
    tag = defaultdict(set)
    for pl in places:
        if pl["cat"] in ("muslim_place_of_worship", "shopping_mall", "hotel"):
            i = bt.nearest(pl["pt"])
            if out[i]["g"].distance(pl["pt"]) < 15: tag[int(i)].add(pl["cat"])
    rng = np.random.default_rng(7)
    for i, b in enumerate(out):
        g, p = b["g"], b["p"]; c = g.centroid; A = g.area; nm = " ".join(names(p))
        inside = [comp[k]["name"] for k in ct.query(c) if comp[k]["g"].contains(c)]
        text = " ".join(inside)
        gated = bool(re.search(r"Allegria|Rabwa|Area [A-F]|Beverly|Compound|Meadows|Greens|Regency|Patio|Karma|Villas|Park|Hill|View|Grove|Gardens", text)) and not re.search("Buildings Phase", text)
        fl = p.get("num_floors")
        if "muslim_place_of_worship" in tag[i] and A < 2500 or "مسجد" in nm or p.get("class") == "mosque": k, H = MOSQUE, 9.5
        elif A < 62: k, H = HUT, 3.2
        elif ind.contains(c): k, H = INDUST, 7 + rng.random() * 3
        elif p.get("class") in ("office", "hotel") or "hotel" in tag[i]: k, H = OFFICE, 3.7 * (fl or 6)
        elif "مول" in nm or "Mall" in nm or "shopping_mall" in tag[i] and A > 300 or p.get("class") in ("retail", "commercial") or com.contains(c): k, H = (MALL if A > 500 or rng.random() < .5 else OFFICE), 4.2 * (fl or (3 if A < 3500 else 2.6))
        elif p.get("class") in ("school", "university", "hospital") or sch.contains(c): k, H = SCHOOL, 3.8 * (fl or 3)
        elif gated and A < 700:
            modern = bool(re.search("Allegria|Park|Hill|View|Grove|Regency|Address", text)); k = VILLA_MOD if rng.random() < (.55 if modern else .2) else VILLA
            H = 3.4 * (fl or 2) + .4
        elif A < 235: k, H = (VILLA_MOD if rng.random() < .6 else VILLA), 3.3 * (fl or rng.choice([2, 3, 3])) + .4
        else: k, H = APT, 3.1 * (fl or rng.choice([4, 5, 5])) + .6
        b.update(k=int(k), H=round(float(H), 1), gated=gated, name="", seed=int(rng.integers(1, 9999)))
    for L in LM["buildings"]:
        pt = Point(xy(L["at"])); c = [i for i in bt.query(pt.buffer(90)) if out[i]["g"].distance(pt) < 70]
        if not c: print("  landmark not matched:", L["sign"]); continue
        i = max(c, key=lambda i: min(out[i]["g"].area, 4000) / (20 + out[i]["g"].distance(pt)))
        b = out[i]; b["name"] = L["sign"]; b["style"] = L.get("style", ""); b["k"] = L.get("kind", b["k"]); b["H"] = L.get("height", b["H"])
        print(f"  landmark {L['sign']}: {b['g'].area:.0f} m2 at {b['g'].centroid.x:.0f},{b['g'].centroid.y:.0f}")
    return out

SIGN_CATS = re.compile("restaurant|cafe|coffee|eatery|store|pharmacy|bank|shopping|dealer|gym|fitness|gas_station|hotel|movie|supermarket|bakery|dessert|laundry|automotive")

def poi_signs(places, bld, roads):
    t = STRtree([b["g"] for b in bld]); rt = STRtree([r["g"] for r in roads]); res = []; used = defaultdict(int)
    for p in sorted(places, key=lambda p: -p["conf"]):
        if p["conf"] < .72 or not SIGN_CATS.search(p["cat"] or "") or not 3 <= len(p["name"]) <= 26 or re.search(r"\bdr\b|دكتور|عيادة|clinic", p["name"], re.I): continue
        i = int(t.nearest(p["pt"])); b = bld[i]
        if b["g"].distance(p["pt"]) > 14 or b["k"] in (HUT, MOSQUE) or b["g"].area < 100: continue
        c = np.array(b["g"].exterior.coords); best = None
        if shapely.is_ccw(b["g"].exterior): c = c[::-1]
        for e in range(len(c) - 1):
            a, d = c[e], c[e + 1] - c[e]; L = np.hypot(*d)
            if L < 6: continue
            n = np.array([-d[1], d[0]]) / L; m = a + d / 2
            if b["g"].contains(Point(*(m + n * .3))): n = -n
            r = rt.query_nearest(Point(*(m + n * 3)), return_distance=True); dist = float(r[1][0])
            if best is None or dist < best[0]: best = (dist, e, a, d / L, L, n)
        if best is None or best[0] > 60: continue
        _, e, a, d, L, n = best; slots = int(L // 6.2); k = used[(i, e)]
        if k >= slots * (2 if b["H"] > 9 else 1): continue
        used[(i, e)] += 1; row, col = k // slots, k % slots
        pos = a + d * ((col + .5) * L / slots) + n * .12
        res.append(dict(x=round(pos[0], 2), z=round(pos[1], 2), a=round(math.atan2(n[0], n[1]), 3), y=round(3.35 + row * 3.6, 2), w=5.4, t=p["name"], s=b["seed"] % 7, bx=round(b["g"].centroid.x, 1), bz=round(b["g"].centroid.y, 1), bi=i))
    return res

# ------------------------------------------------------------------ per-chunk work (runs in worker processes)
G = {}
def grid_split(x1, z1, x2, z2):
    """Split a line where it crosses the terrain triangle grid."""
    ts = {0., 1.}
    for a, b in ((x1, x2), (z1, z2), (x1 + z1, x2 + z2)):
        if abs(b - a) < 1e-9: continue
        lo, hi = sorted((a, b))
        for k in range(math.ceil(lo / CELL), math.floor(hi / CELL) + 1): ts.add((k * CELL - a) / (b - a))
    ts = sorted(t for t in ts if 0 <= t <= 1)
    return [(x1 + (x2 - x1) * a, z1 + (z2 - z1) * a, x1 + (x2 - x1) * b, z1 + (z2 - z1) * b) for a, b in zip(ts, ts[1:]) if b - a > 1e-6]

def triangulate(poly, ox, oz, V, I):
    rings = [np.array(poly.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in poly.interiors]
    v = np.concatenate(rings)
    if len(v) == 3: idx = np.array([0, 1, 2])
    else: idx = earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype(np.uint32))
    q = np.clip(np.round((v - (ox, oz)) * 100), 0, 65535).astype(np.uint16)
    for t in np.asarray(idx).reshape(-1, 3):
        a, b, c = v[t[0]], v[t[1]], v[t[2]]
        cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(cr) < 1e-4: continue
        I.append(len_base := V["n"] + int(t[0])); I.extend([V["n"] + int(t[2]), V["n"] + int(t[1])] if cr > 0 else [V["n"] + int(t[1]), V["n"] + int(t[2])])
    V["a"].append(q); V["n"] += len(v)

def chunk(key):
    cx, cz = key; ox, oz = cx * CHUNK, cz * CHUNK
    roads, land, bld, walls = G["roads"], G["land"], G["bld"], G["walls"]
    core = box(ox, oz, ox + CHUNK, oz + CHUNK); pad = core.buffer(45, join_style="mitre")
    rng = np.random.default_rng(abs(cx * 7919 + cz * 104729) + 11)
    near = [roads[i] for i in G["rt"].query(pad) if roads[i]["g"].intersects(pad)]
    def buf(rs, extra=0): return unary_union([r["g"].buffer(r["w"] / 2 + extra, quad_segs=5) for r in rs]) if rs else Polygon()
    hw = [r for r in near if r["c"] in ("motorway", "trunk")]
    mj = [r for r in near if r["c"] in ("primary", "secondary", "tertiary")]
    mn = [r for r in near if r not in hw and r not in mj]
    allr = buf(near)
    closed = allr.buffer(4.5, quad_segs=5).buffer(-4.5, quad_segs=5)
    fil = [p for p in polys(closed.difference(allr)) if p.area < 45]                       # rounded corners at junctions
    allr = unary_union([allr] + [p.buffer(.05) for p in fil]).buffer(0)
    dual = [r for r in near if r["ow"] and r["c"] in MAJOR]
    med = unary_union([p for p in polys(buf(dual).buffer(9).buffer(-9.05).difference(allr)) if p.area > 12]) if dual else Polygon()
    bt = [bld[i] for i in G["bt"].query(pad)]
    bu = unary_union([b["g"] for b in bt]) if bt else Polygon()
    walk = unary_union([r["g"].buffer(r["w"] / 2 + (2.6 if r["c"] in MAJOR else 1.7), quad_segs=4) for r in near if r["c"] not in ("motorway", "trunk", "service")] or [Polygon()])
    landc = defaultdict(list)
    for i in G["lt"].query(pad):
        l = land[i]; s = l.get("surf")
        if s is not None: landc[s].append(l["g"].intersection(pad))
    L = {s: unary_union(g) for s, g in landc.items()}
    hwp, mjp = buf(hw), buf(mj)
    lot = unary_union([G["park"][i].intersection(pad) for i in G["pt"].query(pad)] or [Polygon()]).difference(bu.buffer(2)).difference(med)   # car parks
    apron = {MALL: 26, OFFICE: 14, SCHOOL: 12, MOSQUE: 12, APT: 5, VILLA: 3.5, VILLA_MOD: 3.5}                # paved surroundings instead of bare sand
    yard = [bld[i]["g"].buffer(apron[bld[i]["k"]], join_style="mitre") for i in G["bt"].query(pad.buffer(30)) if bld[i]["k"] in apron]
    L[PAVING] = unary_union([L.get(PAVING) or Polygon()] + yard)
    order = [(HIGHWAY, allr.intersection(hwp)), (ROAD, allr.intersection(mjp)), (STREET, unary_union([allr, lot])), (GRASS, med), (WALK, walk),
             (WATER, L.get(WATER)), (PITCH, L.get(PITCH)), (FAIRWAY, L.get(FAIRWAY)), (GRASS, L.get(GRASS)), (FARM, L.get(FARM)), (PAVING, L.get(PAVING)), (SAND, core)]
    left, surf = core, defaultdict(list)
    for s, g in order:
        if g is None or g.is_empty: continue
        got = [p for p in polys(shapely.set_precision(left.intersection(g), .01)) if p.area > .02]
        surf[s] += got
        if got: left = shapely.set_precision(left.difference(unary_union(got)), .01)
    # --- cut on the terrain grid
    blob = [np.array([0], "<u4")]; count = 0
    tiles = [box(ox + i * 100, oz + j * 100, ox + i * 100 + 100, oz + j * 100 + 100) for i in range(4) for j in range(4)]
    for s, ps in sorted(surf.items()):
        V, I = dict(n=0, a=[]), []
        for tb in tiles:
            x0, z0 = tb.bounds[:2]; parts = [q for p in ps if p.intersects(tb) for q in polys(p.intersection(tb))]
            if not parts: continue
            tris = G["tri"](x0, z0)
            for p in parts:
                shapely.prepare(p)
                for t in tris[shapely.intersects(p, tris)]:
                    for q in ([t] if p.contains_properly(t) else polys(p.intersection(t))):
                        if q.area > .002: triangulate(q, ox, oz, V, I)
        if not I: continue
        v = np.concatenate(V["a"]).astype("<u2"); idx = np.array(I, "<u4"); count += 1
        v, inv = np.unique(v, axis=0, return_inverse=True); idx = inv.reshape(-1)[idx]                      # share vertices
        if len(v) < 65536: idx = np.concatenate([idx, np.zeros(len(idx) % 2, int)]).astype("<u2"); n = len(I)
        else: idx = idx.astype("<u4"); n = len(I)
        blob += [np.array([s, len(v), n], "<u4"), v.astype("<u2").reshape(-1), idx]
    blob[0][0] = count
    # --- kerbs: [x1,z1,x2,z2,painted] with the road on the right-hand side
    kerb = []
    hwb = hwp.buffer(.6) if hw else None; mjb = mjp.buffer(.8); shapely.prepare(mjb)
    for p in polys(unary_union([allr, lot.buffer(.05)]) if not lot.is_empty else allr):
        p = shapely.geometry.polygon.orient(p.simplify(.04), 1)
        for ring in [p.exterior, *p.interiors]:
            for ln in lines(shapely.line_merge(ring.intersection(core))):
                c = np.array(ln.coords)
                for a, b in zip(c, c[1:]):
                    m = Point(*(a + b) / 2)
                    if hwb is not None and hwb.contains(m): continue
                    painted = int(mjb.contains(m))
                    for s in grid_split(*a, *b): kerb += [*(round((q - o) * 100) for q, o in zip(s, (ox, oz, ox, oz))), painted]
    # --- lane markings: [x1,z1,x2,z2,width_cm,kind] kind 0 white, 1 yellow
    mark = []
    def emit(g, w, kind, dash=None):
        for ln in lines(g):
            if dash:
                on, per = dash; n = int(ln.length // per)
                segs = [substring(ln, k * per, k * per + on) for k in range(n)]
            else: segs = [ln.simplify(.05)]
            for s in segs:
                if s.geom_type != "LineString": continue
                c = np.array(s.coords)
                for a, b in zip(c, c[1:]):
                    m = (a + b) / 2
                    if not (ox <= m[0] < ox + CHUNK and oz <= m[1] < oz + CHUNK): continue
                    for q in grid_split(*a, *b): mark.extend([*(round((v - o) * 100) for v, o in zip(q, (ox, oz, ox, oz))), w, kind])
    jn = G["junc"]
    for r in near:
        if r["c"] not in MAJOR or r["w"] < 6: continue
        g = r["g"]; hole = unary_union([jn["g"][i] for i in jn["t"].query(g) if r["id"] in jn["r"][i]] or [Polygon()])
        def off(d, clip=True):
            try: o = g.offset_curve(d, join_style="mitre") if abs(d) > .01 else g
            except Exception: return None
            return o.difference(hole) if clip else o
        w = r["w"]
        if r["ow"]:
            n = max(1, round(w / 3.55)); lw = (w - .5) / n
            for k in range(1, n): emit(off(-w / 2 + .25 + k * lw), 13, 0, (3, 9))
            if not r["link"]: emit(off(-w / 2 + .3), 13, 1); emit(off(w / 2 - .3), 13, 0)
        else:
            emit(off(0), 13, 0, (3, 7) if r["c"] != "primary" else None); emit(off(-w / 2 + .3), 12, 0); emit(off(w / 2 - .3), 12, 0)
    for c, ang, w in G["cross"]:
        if ox <= c[0] < ox + CHUNK and oz <= c[1] < oz + CHUNK:
            u = np.array([math.cos(ang), math.sin(ang)]); v = np.array([-u[1], u[0]])
            for k in np.arange(-w / 2 + .6, w / 2 - .3, 1.0):
                a, b = c + v * k - u * 1.6, c + v * k + u * 1.6
                for q in grid_split(*a, *b): mark.extend([*(round((t - o) * 100) for t, o in zip(q, (ox, oz, ox, oz))), 50, 0])
    # --- props
    shapely.prepare(allr); shapely.prepare(lot); block = unary_union([allr.buffer(.5), bu.buffer(1.3), lot]); shapely.prepare(block); shapely.prepare(core)
    own = lambda x, z: ox <= x < ox + CHUNK and oz <= z < oz + CHUNK
    P = defaultdict(list)
    def put(kind, x, z, *rest): P[kind].append([round(x - ox, 2), round(z - oz, 2), *[round(float(v), 2) for v in rest]])
    def along(g, step, start, off):
        for s in np.arange(start, g.length, step):
            a, b = g.interpolate(s), g.interpolate(min(g.length, s + .5)); c = g.interpolate(max(0, s - .5)); dx, dz = b.x - c.x, b.y - c.y; n = math.hypot(dx, dz) + 1e-9
            yield a.x - dz / n * off, a.y + dx / n * off, math.atan2(dx, dz)          # +off = right-hand side
    jt = jn["t"]
    def injunc(x, z): return len(jt.query(Point(x, z), predicate="within")) > 0
    medb = med.buffer(-.7) if not med.is_empty else med; shapely.prepare(medb)
    for r in near:
        g, w, c = r["g"], r["w"], r["c"]; ph = r["phase"]
        if g.length < 12 and c not in MAJOR: continue
        if c != "service":
            step = 34 if c in MAJOR else 40
            for x, z, a in along(g, step, step - ph % step, w / 2 + .9):
                if own(x, z) and not block.contains(Point(x, z)): put("lamp", x, z, a + math.pi, 9.5 if c in MAJOR else 6)   # arm points at the road
        if r["ow"] and c in MAJOR and r["gap"] > 2.4:
            a0, b0 = g.coords[0], g.coords[-1]
            if (b0[0] - a0[0], b0[1] - a0[1]) > (0, 0):
                for x, z, a in along(g, 9, 9 - ph % 9, -(w / 2 + r["gap"] / 2)):
                    if own(x, z) and medb.contains(Point(x, z)): put("palm", x, z, rng.random() * 6.28, .85 + rng.random() * .35)
        if c in ("secondary", "tertiary", "primary"):
            for x, z, a in along(g, 13, 13 - (ph + 5) % 13, w / 2 + 3.4):
                p = Point(x, z)
                if own(x, z) and not block.contains(p) and rng.random() < .75: put("tree", x, z, rng.random() * 6.28, .75 + rng.random() * .5)
        elif c in ("residential", "unclassified", "living_street"):
            for x, z, a in along(g, 15, 15 - ph % 15, (w / 2 + 2.3) * (1 if rng.random() < .5 else -1)):
                if own(x, z) and not block.contains(Point(x, z)) and rng.random() < .7:
                    k = rng.random(); put("palm" if k < .22 else "bush" if k < .4 else "tree", x, z, rng.random() * 6.28, .5 + rng.random() * .4)
            if w > 6.5:
                for x, z, a in along(g, 6.4, 6.4 - ph % 6.4, w / 2 - 1.05):
                    dens = .1 if G["gated"].contains(Point(x, z)) else .3
                    if own(x, z) and rng.random() < dens and not injunc(x, z) and bu.distance(Point(x, z)) < 24 and ZONE.contains(Point(x, z)): put("car", x, z, a + (math.pi if rng.random() < .2 else 0), int(rng.integers(0, 1000)))
    # marked bays with parked cars on both sides of car-park aisles
    if not lot.is_empty:
        bays = lot.difference(allr.buffer(-.1)); shapely.prepare(bays); taken = []
        for r in near:
            if r["c"] not in ("service", "residential", "unclassified") or r["g"].length < 14: continue
            for sd in (1, -1):
                for x, z, a in along(r["g"], 2.7, 5, sd * (r["w"] / 2 + 2.6)):
                    if not own(x, z): continue
                    fx, fz = math.sin(a), math.cos(a); nx, nz = -fz * sd, fx * sd; q = Polygon([(x + fx * i * 1.3 + nx * j * 2.4, z + fz * i * 1.3 + nz * j * 2.4) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
                    if not bays.contains(q) or any(math.hypot(x - t[0], z - t[1]) < t[2] for t in taken[-400:]): continue
                    taken.append((x, z, 2.5)); s0 = [(x + fx * i * 1.35 + nx * j * 2.4, z + fz * i * 1.35 + nz * j * 2.4) for i, j in ((-1, -1), (-1, 1))]
                    for qq in grid_split(*s0[0], *s0[1]): mark.extend([*(round((t - o) * 100) for t, o in zip(qq, (ox, oz, ox, oz))), 10, 0])
                    if rng.random() < .5: put("car", x, z, a + sd * math.pi / 2 + (math.pi if rng.random() < .3 else 0), int(rng.integers(0, 1000)))
    def scatter(ps, n_per_m2, kinds, lim):
        for p in ps:
            n = min(lim, rng.poisson(p.area * n_per_m2)); x0, z0, x1, z1 = p.bounds; shapely.prepare(p)
            if n == 0: continue
            q = rng.random((n * 3, 2)) * (x1 - x0, z1 - z0) + (x0, z0)
            ok = shapely.contains_xy(p, q) & ~shapely.contains_xy(block, q)
            for x, z in q[ok][:n]:
                if own(x, z): put(kinds[int(rng.integers(len(kinds)))], x, z, rng.random() * 6.28, .55 + rng.random() * .6)
    scatter(surf[GRASS], .0045, ["tree", "palm", "bush", "tree", "bush"], 260)
    scatter(surf[FAIRWAY], .0009, ["palm", "tree"], 40)
    scatter(surf[PAVING], .0016, ["tree", "bush", "palm"], 90)
    scatter(surf[SAND], .0004, ["shrub"], 60)
    if surf[FARM]:
        fg = unary_union(surf[FARM]).buffer(-3).difference(block); shapely.prepare(fg)
        gx, gz = np.meshgrid(np.arange(math.ceil(ox / 13) * 13, ox + CHUNK, 13), np.arange(math.ceil(oz / 13) * 13, oz + CHUNK, 13))
        q = np.stack([gx.ravel(), gz.ravel()], 1) + rng.normal(0, .5, (gx.size, 2)); ok = shapely.contains_xy(fg, q)
        for x, z in q[ok]:
            if own(x, z) and rng.random() < .9: put("palm" if (int(x // 104) + int(z // 104)) % 3 == 0 else "tree", x, z, rng.random() * 6.28, .7 + rng.random() * .35)
    # --- walls, buildings
    W = []
    for i in G["wt"].query(core):
        for ln in lines(walls[i].intersection(core)):
            for a, b in zip(ln.coords, ln.coords[1:]):
                n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 12))
                for k in range(n):
                    q = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n]
                    if math.hypot(q[2] - q[0], q[3] - q[1]) > .3: W.append([round(v - o, 2) for v, o in zip(q, (ox, oz, ox, oz))])
    B, sg = [], [];
    for b in bt:
        c = b["g"].centroid
        if not own(c.x, c.y): continue
        g = shapely.geometry.polygon.orient(b["g"], 1)
        e = [b["k"], b["H"], b["seed"], [round(v, 2) for q in list(g.exterior.coords)[:-1] for v in (q[0] - ox, q[1] - oz)]]
        if b["name"]: e.append(dict(name=b["name"], style=b.get("style", "")))
        b_i = len(B); B.append(e)
        for s in b.get("signs", []): sg.append([b_i, round(s["x"] - ox, 2), round(s["z"] - oz, 2), s["y"], s["a"], s["w"], s["t"], s["s"]])
    for name, blobs in ((f"{cx}_{cz}.bin", blob),):
        with open(os.path.join(OUT, "chunks", name), "wb") as o:
            for a in blobs: o.write(a.tobytes())
            for a in (kerb, mark): o.write(np.array([len(a)], "<u4").tobytes()); o.write(np.array(a, "<i4").tobytes())
    json.dump(dict(buildings=B, signs=sg, walls=W, props=P), open(os.path.join(OUT, "chunks", f"{cx}_{cz}.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    return key

def tri_tiles(x0, z0):
    # split must match heightAt() in src/world/terrain.js: diagonal from (1,0) to (0,1)
    t = []
    for i in range(4):
        for j in range(4):
            x, z = x0 + i * CELL, z0 + j * CELL; C = CELL
            t += [[(x, z), (x + C, z), (x, z + C), (x, z)], [(x + C, z), (x + C, z + C), (x, z + C), (x + C, z)]]
    return shapely.polygons(np.array(t))

# ------------------------------------------------------------------ main
def main():
    T = time.time(); log = lambda *a: print(f"[{time.time() - T:5.1f}s]", *a, flush=True)
    os.makedirs(os.path.join(OUT, "chunks"), exist_ok=True)
    for f in os.listdir(os.path.join(OUT, "chunks")): os.remove(os.path.join(OUT, "chunks", f))
    grid = build_height(); log("terrain", grid)
    roads, decks = split_bridges(build_roads())
    for i, r in enumerate(roads): r["id"] = i; r["phase"] = (r["g"].coords[0][0] * 1.7 + r["g"].coords[0][1] * 2.3) % 30
    log(len(roads), "roads", len(decks), "bridges")
    SURF = {"golf_course": GRASS, "fairway": FAIRWAY, "green": FAIRWAY, "tee": FAIRWAY, "driving_range": FAIRWAY, "park": GRASS, "garden": GRASS, "grass": GRASS, "village_green": GRASS, "recreation_ground": GRASS,
            "meadow": GRASS, "orchard": FARM, "farmland": FARM, "farmyard": FARM, "pitch": PITCH, "water_hazard": WATER, "lateral_water_hazard": WATER, "theme_park": GRASS,
            "commercial": PAVING, "retail": PAVING, "school": PAVING, "university": PAVING, "college": PAVING, "hospital": PAVING, "plaza": PAVING, "industrial": PAVING}
    land = []
    for f in load("land_use") + load("water"):
        g = geom(f); p = f["properties"]
        if g.geom_type not in ("Polygon", "MultiPolygon") or not g.is_valid: g = shapely.make_valid(g)
        if not polys(g) or g.area > 5e7 or not AREA.intersects(g): continue
        en, ar = names(p); cl = p["class"]; s = SURF.get(cl)
        if p.get("subtype") in ("pond", "reservoir", "water") or cl in ("swimming_pool", "pond", "reservoir", "water", "reflecting_pool"): s = WATER
        if cl == "residential": s = GRASS if re.search("Allegria|Rabwa|Meadows|Greens|Regency|Patio|Karma|Beverly", en) else (PAVING if g.area < 1.2e6 or re.search("District", en) else None)
        land.append(dict(g=unary_union(polys(g)), name=en, ar=ar, **{"class": cl}, surf=s))
    places = []
    for f in load("place"):
        g = geom(f)
        if AREA.contains(g): places.append(dict(pt=g, name=(f["properties"].get("names") or {}).get("primary") or "", cat=f["properties"].get("basic_category"), conf=f["properties"]["confidence"]))
    bld = build_buildings(roads, land, places); log(len(bld), "buildings")
    signs = poi_signs(places, bld, roads); log(len(signs), "shop signs")
    for s in signs: bld[s["bi"]].setdefault("signs", []).append(s)
    # junction holes for road paint
    con = defaultdict(list)
    for r in roads:
        for c, at in r["cons"]: con[c].append((r, at))
    jg, jr = [], []
    for c, rs in con.items():
        deg = sum(1 if at in (0., 1.) else 2 for _, at in rs)
        if deg < 3: continue
        r, at = rs[0]; pt = r["g"].interpolate(at, normalized=True)
        for q, a in rs:
            o = [k["w"] for k, _ in rs if k is not q and (k["en"] != q["en"] or not k["en"])]
            if o and q["c"] in MAJOR: jg.append(pt.buffer(max(o) / 2 + 3.5)); jr.append({q["id"]})
            elif q["c"] not in MAJOR: jg.append(pt.buffer(8)); jr.append(set())
    cross = []; rt = STRtree([r["g"] for r in roads])
    for f in load("infrastructure"):
        if f["properties"].get("class") != "crossing" or f["geometry"]["type"] != "Point": continue
        p = geom(f); i = int(rt.nearest(p)); r = roads[i]
        if r["g"].distance(p) < 1.5 and r["c"] in ("primary", "secondary", "tertiary"):
            s = r["g"].project(p); a, b = r["g"].interpolate(max(0, s - 1)), r["g"].interpolate(s + 1)
            cross.append(((p.x, p.y), math.atan2(b.y - a.y, b.x - a.x), r["w"]))
    # compound walls and gates
    comp = [l for l in land if l["class"] == "residential" and l["name"] and re.search(r"Compound|Greens|Meadows|Gardens$|Alma", l["name"]) and l["g"].area > 3e4]
    comp += [l for l in land if l["class"] in ("military",)]
    comp.sort(key=lambda l: -l["g"].area)
    btree = STRtree([b["g"] for b in bld])
    done, walls = [], []
    for l in comp:
        for p in polys(l["g"].simplify(.5)):
            ln = p.exterior.intersection(AREA)
            if ln.is_empty: continue
            cut = [roads[i]["g"].buffer(roads[i]["w"] / 2 + 1.2, quad_segs=3) for i in rt.query(ln, predicate="dwithin", distance=9)]
            cut += [bld[i]["g"].buffer(.6, quad_segs=1) for i in btree.query(ln, predicate="dwithin", distance=.6)]
            cut += [d for d in done if d.intersects(ln)]
            if cut: ln = ln.difference(unary_union(cut))
            w = [q for q in lines(ln) if q.length > 2]; walls += w
            if w: done.append(unary_union([q.buffer(5, quad_segs=2) for q in w]))
    log(len(walls), "wall runs")
    gates = []; big = [l for l in comp if l["class"] == "residential"]
    edges = STRtree([l["g"].boundary for l in big])
    for f in load("infrastructure"):
        if f["properties"].get("class") not in ("gate", "lift_gate") or f["geometry"]["type"] != "Point": continue
        p = geom(f)
        if not ZONE.contains(p): continue
        r = roads[int(rt.nearest(p))]
        if r["g"].distance(p) > 2 or r["c"] == "service": continue
        for i in edges.query(p.buffer(18)):
            if big[i]["g"].boundary.distance(p) < 18:
                s = r["g"].project(p); a, b = r["g"].interpolate(max(0, s - 2)), r["g"].interpolate(s + 2); an = math.atan2(b.x - a.x, b.y - a.y)
                if not big[i]["g"].contains(Point(p.x + math.sin(an) * 25, p.y + math.cos(an) * 25)): an += math.pi   # heading into the compound
                gates.append(dict(x=round(p.x, 1), z=round(p.y, 1), a=round(an, 3), w=round(r["w"], 1), name=big[i]["name"].replace(" Compound", ""), ar=big[i]["ar"])); break
    log(len(gates), "gates")
    park = [q for f in load("infrastructure") if f["properties"].get("class") == "parking" for q in polys(geom(f)) if q.area > 150 and AREA.intersects(q)]
    for L in LM["parking"]: park.append(Polygon(xy(L["outline"])).buffer(0))
    park = polys(unary_union(park)); log(len(park), "car parks")
    keys = [(cx, cz) for cx in range(math.floor(AREA.bounds[0] / CHUNK), math.ceil(AREA.bounds[2] / CHUNK)) for cz in range(math.floor(AREA.bounds[1] / CHUNK), math.ceil(AREA.bounds[3] / CHUNK))
            if ZONE.buffer(150).intersects(box(cx * CHUNK, cz * CHUNK, cx * CHUNK + CHUNK, cz * CHUNK + CHUNK))]
    gatedA = unary_union([l["g"] for l in big]); shapely.prepare(gatedA)
    G.update(park=park, pt=STRtree(park), roads=roads, rt=rt, land=land, lt=STRtree([l["g"] for l in land]), bld=bld, bt=STRtree([b["g"] for b in bld]), walls=walls, wt=STRtree(walls), tri=tri_tiles, junc=dict(g=jg, t=STRtree(jg), r=jr), cross=[(np.array(a), b, c) for a, b, c in cross], gated=gatedA)
    if "--only" in sys.argv: keys = keys[:: int(sys.argv[sys.argv.index("--only") + 1])]
    with Pool(os.cpu_count()) as pool:
        for n, k in enumerate(pool.imap_unordered(chunk, keys)):
            if n % 60 == 0: log("chunk", n, "/", len(keys))
    # ---- world.json: everything global
    R = []
    for r in roads:
        g = r["g"].simplify(.35)
        R.append([list(WIDTH).index(r["c"]), round(r["w"], 1), int(r["ow"]), r["en"], r["ar"], [round(v, 1) for c in g.coords for v in c]])
    dist = [dict(name=l["name"], ar=l["ar"], p=[round(v) for c in max(polys(l["g"].simplify(4)), key=lambda q: q.area).exterior.coords for v in c]) for l in land
            if l["class"] in ("residential", "golf_course", "theme_park") and l["name"] and not re.match(r"(Block|Phase|p$|بلوك|Neighbo)", l["name"]) and l["g"].area > 3e4]
    dist.sort(key=lambda d: Polygon(np.array(d["p"]).reshape(-1, 2)).area)
    marks = [dict(sign=L["sign"], ar=L.get("ar", ""), p=[round(v, 1) for v in xy(L["at"])]) for L in LM["buildings"] + LM["points"]]
    # signs above / beside the big roads
    road_signs, seen = [], defaultdict(list)
    for r in roads:
        if not r["en"] or r["c"] not in MAJOR or r["g"].length < 25: continue
        g = r["g"]; s = min(18, g.length / 2); a, b = g.interpolate(s), g.interpolate(s + 1); hd = math.atan2(b.x - a.x, b.y - a.y); dx, dz = math.sin(hd), math.cos(hd)
        if not ZONE.contains(a): continue
        if r["c"] in ("motorway", "trunk", "primary", "secondary") and r["ow"] and not r["link"]:
            if all(math.hypot(a.x - q[0], a.y - q[1]) > 650 or math.cos(hd - q[2]) < .3 for q in seen["gantry"]):
                ah = []
                for m in marks:
                    vx, vz = m["p"][0] - a.x, m["p"][1] - a.y; d = math.hypot(vx, vz)
                    if d > 350 and (vx * dx + vz * dz) / d > .72: ah.append((d, m["sign"], m["ar"]))
                ah.sort(); seen["gantry"].append((a.x, a.y, hd))
                road_signs.append(dict(k="gantry", x=round(a.x, 1), z=round(a.y, 1), a=round(hd, 3), w=round(r["w"], 1), t=r["en"], ar=r["ar"], to=[[n, m, round(d / 1000 * 1.15, 1)] for d, n, m in ah[:2]])); continue
        if all(math.hypot(a.x - q[0], a.y - q[1]) > 260 for q in seen[r["en"]]):
            seen[r["en"]].append((a.x, a.y)); o = r["w"] / 2 + 1
            road_signs.append(dict(k="plate", x=round(a.x - dz * o, 1), z=round(a.y + dx * o, 1), a=round(hd, 3), t=r["en"], ar=r["ar"]))
    # monorail guideway
    mono = [g for f in load("segment") if f["properties"].get("class") == "monorail" for g in lines(geom(f).intersection(AREA))]
    mono = [[round(v, 1) for c in g.simplify(.3).coords for v in c] for g in mono if g.length > 50]
    # concrete blocks where roads leave the map
    ends = []
    for r in roads:
        q = r["g"].intersection(ZONE.boundary)
        for p in ([q] if q.geom_type == "Point" else getattr(q, "geoms", [])):
            if p.geom_type != "Point": continue
            s = r["g"].project(p); a, b = r["g"].interpolate(max(0, s - 1)), r["g"].interpolate(s + 1); ends.append([round(p.x, 1), round(p.y, 1), round(math.atan2(b.x - a.x, b.y - a.y), 3), round(r["w"], 1)])
    spawns = []
    for s in LM["spawns"]:
        p = Point(xy(s["at"])); toward = xy(s["toward"]); best = None
        for i in rt.query(p.buffer(250)):
            r = roads[i]
            if r["c"] not in ("primary", "secondary", "tertiary", "unclassified") or r["g"].length < 20: continue
            t = min(max(r["g"].project(p), 5), r["g"].length - 5); a, b = r["g"].interpolate(t - 1), r["g"].interpolate(t + 1); hd = math.atan2(b.x - a.x, b.y - a.y)
            if r["ow"] and math.sin(hd) * (toward[0] - p.x) + math.cos(hd) * (toward[1] - p.y) < 0: continue
            if not r["ow"] and math.sin(hd) * (toward[0] - p.x) + math.cos(hd) * (toward[1] - p.y) < 0: hd += math.pi
            d = a.distance(p)
            if best is None or d < best[0]: best = (d, a, hd, r)
        d, a, hd, r = best; o = 0 if r["ow"] else r["w"] / 4
        spawns.append(dict(name=s["name"], x=round(a.x - math.cos(hd) * o, 1), z=round(a.y + math.sin(hd) * o, 1), a=round(hd, 3)))
    z = [[round(v) for c in p.exterior.coords for v in c] for p in polys(ZONE)]
    json.dump(dict(origin=CFG["origin"], metersPerDegree=[MX, MZ], parking=[[round(v, 1) for c in p.simplify(.2).exterior.coords for v in c] for p in park], chunk=CHUNK, grid=grid, chunks=[f"{a}_{b}" for a, b in keys], zone=z, roadClasses=list(WIDTH), roads=R, districts=dist, landmarks=marks,
                   gates=gates, roadSigns=road_signs, bridges=decks, monorail=mono, ends=ends, spawns=spawns), open(os.path.join(OUT, "world.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    log("done", len(road_signs), "road signs,", len(ends), "map ends")

if __name__ == "__main__": main()
