# Solana Bay — façade detail model, generated in Blender.
#
#   Blender -b --python build_facades.py -- solana_walls.json <tex dir> <out.glb>
#
# Rebuilds every façade the game's city builder makes (same polygons, floor
# heights, window spacing, styles and building colours, exported by
# scripts/export-walls.mjs) as real geometry:
#   * punched windows: glass set back into the wall, reveals, stone sills,
#     a mullion on wide openings;
#   * storefronts: deep glazed bays with kickplates, piers and a fascia band;
#   * curtain walls: vision glass and metal spandrels per floor and bay.
# Walls carry scanned PBR textures (plaster, brick, concrete tile, precast
# panels) tinted per building through vertex colours; glass carries its lit
# colour in vertex colours (the game turns it into night window light).
# Meshes are grouped per 300 m chunk and material, matching the game's own
# chunks, so the game can show detail near the camera and keep its cheaper
# shader façades in the distance.
#
# Result (2026-11-26): 177k windows, 10k storefront bays, 4.8M triangles,
# 29 MB with Draco. In game it looked almost identical to the shader façades
# it replaced (their parallax windows already read as recessed) while costing
# about +6 ms per frame, so it is not shipped. Kept as the starting point for
# a model that changes the buildings themselves, not just their windows.

import bpy, bmesh, json, math, sys, random, os

args = sys.argv[sys.argv.index('--') + 1:]
WALLS, TEX, OUT = args[0], args[1], args[2]
data = json.load(open(WALLS))
BASE = data['base']
CH = 300.0

bpy.ops.wm.read_factory_settings(use_empty=True)

# ------------------------------------------------------------------ buckets
buckets = {}

def bucket(key, mat):
    k = (key, mat)
    if k not in buckets:
        buckets[k] = {'v': [], 'f': [], 'uv': [], 'col': []}
    return buckets[k]

def to_bl(p):
    # game (x, y-up, z) -> Blender (x, -z, y); glTF export converts back
    return (p[0], -p[2], p[1])

def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

def quad(bk, pts, n, uvs, col):
    """pts in game coords, n desired facing (game coords)."""
    c = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))
    if dot(c, n) < 0:
        pts = [pts[0], pts[3], pts[2], pts[1]]
        uvs = [uvs[0], uvs[3], uvs[2], uvs[1]]
    i0 = len(bk['v'])
    bk['v'].extend(to_bl(p) for p in pts)
    bk['f'].append((i0, i0 + 1, i0 + 2, i0 + 3))
    bk['uv'].extend(uvs)
    bk['col'].extend([col] * 4)

# ------------------------------------------------------------------ styles
GLASS, CONCRETE, BRICK, STUCCO, PANEL = 0, 1, 2, 3, 4
WALL_MAT = {CONCRETE: 'wall_concrete', BRICK: 'wall_brick', STUCCO: 'wall_stucco', PANEL: 'wall_panel'}
TEX_SIZE = {'wall_concrete': 2.09, 'wall_brick': 1.0, 'wall_stucco': 1.0, 'wall_panel': 8.0}
TEX_SET = {'wall_concrete': 'concrete_tile_facade', 'wall_brick': 'red_brick_03', 'wall_stucco': 'white_plaster_rough_02', 'wall_panel': 'concrete_panels'}
# how strongly the building colour tints the scan (stucco is pure paint)
TINT_MIX = {'wall_concrete': 0.35, 'wall_brick': 0.35, 'wall_stucco': 1.0, 'wall_panel': 0.5}

def mixcol(t, k):
    l = max(1e-3, (t[0] + t[1] + t[2]) / 3)
    if k >= 1.0:
        return (min(t[0], 0.75), min(t[1], 0.75), min(t[2], 0.75), 1.0)
    n = (t[0] / l, t[1] / l, t[2] / l)
    return tuple(1 - k + k * c for c in n) + (1.0,)

def win_geom(style):
    if style == PANEL: return 0.06, 0.92, 0.14
    if style == BRICK: return 0.3, 0.82, 0.26
    return 0.3, 0.82, 0.2

rnd = random.Random(20261126)

def lit_color(style, litp):
    if rnd.random() > litp * 0.9:
        return (0.0, 0.0, 0.0, 1.0)
    if style in (GLASS, CONCRETE):
        return (0.82, 0.9, 1.0, 1.0) if rnd.random() < 0.7 else (1.0, 0.88, 0.72, 1.0)
    w = rnd.random()
    return (1.0, 0.62 + 0.2 * w, 0.34 + 0.25 * w, 1.0)

# ------------------------------------------------------------------ build
stats = {'windows': 0, 'shop_bays': 0, 'curtain': 0}
for w in data['walls']:
    st = w['style']
    if w['winW'] < 0.05:
        continue  # mechanical penthouses: the shader façade is enough
    P = w['poly']
    y0, y1 = w['y0'], w['y1']
    fh, gh, sp0 = w['floorH'], w['groundH'], w['spacing']
    top = w['roofH'] - (0.6 if st == GLASS else 1.1)
    cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
    key = f"{math.floor(cx / CH)}_{math.floor(cz / CH)}"
    tint = w['tint']
    wm = WALL_MAT.get(st, 'wall_concrete')
    wcol = mixcol(tint, TINT_MIX[wm])
    S = TEX_SIZE[wm]
    seedu = (w['seed'] * 13.0) % 7.0
    for i in range(len(P)):
        A = P[i]; Bp = P[(i + 1) % len(P)]
        dx, dz = Bp[0] - A[0], Bp[1] - A[1]
        L = math.hypot(dx, dz)
        if L < 1.0:
            continue
        tx, tz = dx / L, dz / L
        n = (-dz / L, 0.0, dx / L)
        def Pt(u, y, d=0.0):
            return (A[0] + tx * u + n[0] * d, y, A[1] + tz * u + n[2] * d)
        def wall(u0, u1, ya, yb, d=0.0, mat=None, col=None):
            if u1 - u0 < 1e-3 or yb - ya < 1e-3:
                return
            m = mat or wm
            s = TEX_SIZE.get(m, 1.0)
            bk = bucket(key, m)
            quad(bk, [Pt(u0, ya, d), Pt(u1, ya, d), Pt(u1, yb, d), Pt(u0, yb, d)], n,
                 [((u0 + seedu) / s, (ya - BASE) / s), ((u1 + seedu) / s, (ya - BASE) / s), ((u1 + seedu) / s, (yb - BASE) / s), ((u0 + seedu) / s, (yb - BASE) / s)],
                 col or wcol)
        def reveal(ua, ub, ya, yb, depth, face):
            # side faces of an opening, from the wall plane back to the glass
            bk = bucket(key, wm)
            if face == 'L':
                pts = [Pt(ua, ya, 0), Pt(ua, ya, -depth), Pt(ua, yb, -depth), Pt(ua, yb, 0)]; nn = (tx, 0, tz)
            elif face == 'R':
                pts = [Pt(ub, ya, 0), Pt(ub, ya, -depth), Pt(ub, yb, -depth), Pt(ub, yb, 0)]; nn = (-tx, 0, -tz)
            elif face == 'B':
                pts = [Pt(ua, ya, 0), Pt(ub, ya, 0), Pt(ub, ya, -depth), Pt(ua, ya, -depth)]; nn = (0, 1, 0)
            else:
                pts = [Pt(ua, yb, 0), Pt(ub, yb, 0), Pt(ub, yb, -depth), Pt(ua, yb, -depth)]; nn = (0, -1, 0)
            uvs = [(0, 0), (depth / S, 0), (depth / S, (yb - ya) / S), (0, (yb - ya) / S)]
            shade = 0.72 if face == 'B' else 0.6  # reveals sit in shadow; bake a little of it
            quad(bk, pts, nn, uvs, (wcol[0] * shade, wcol[1] * shade, wcol[2] * shade, 1.0))
        def boxf(ua, ub, ya, yb, da, db, mat, col):
            # a protruding box (sill / mullion): front, top, bottom, ends
            bk = bucket(key, mat)
            s = TEX_SIZE.get(mat, 1.0)
            quad(bk, [Pt(ua, ya, db), Pt(ub, ya, db), Pt(ub, yb, db), Pt(ua, yb, db)], n, [(ua / s, ya / s), (ub / s, ya / s), (ub / s, yb / s), (ua / s, yb / s)], col)
            quad(bk, [Pt(ua, yb, da), Pt(ub, yb, da), Pt(ub, yb, db), Pt(ua, yb, db)], (0, 1, 0), [(0, 0), (1, 0), (1, 0.1), (0, 0.1)], col)
            quad(bk, [Pt(ua, ya, da), Pt(ub, ya, da), Pt(ub, ya, db), Pt(ua, ya, db)], (0, -1, 0), [(0, 0), (1, 0), (1, 0.1), (0, 0.1)], col)
            quad(bk, [Pt(ua, ya, da), Pt(ua, ya, db), Pt(ua, yb, db), Pt(ua, yb, da)], (-tx, 0, -tz), [(0, 0), (0.1, 0), (0.1, 1), (0, 1)], col)
            quad(bk, [Pt(ub, ya, da), Pt(ub, ya, db), Pt(ub, yb, db), Pt(ub, yb, da)], (tx, 0, tz), [(0, 0), (0.1, 0), (0.1, 1), (0, 1)], col)

        cols = max(1, round(L / sp0)); sp = L / cols
        yb_cur = y0
        # ---- storefront zone
        if gh > 0 and y0 - BASE < gh - 0.5:
            yg = min(y1, BASE + gh)
            bw0 = sp * (2 if sp < 3.5 else 1)
            bays = max(1, round(L / bw0)); bw = L / bays
            kick, fascia, pier = 0.45, 1.0, 0.32
            ya, ybb = y0 + kick, yg - fascia
            wall(0, L, y0, ya)
            wall(0, L, ybb, yg)
            for b in range(bays):
                ua, ub = b * bw + pier / 2, (b + 1) * bw - pier / 2
                wall(b * bw, ua, ya, ybb); wall(ub, (b + 1) * bw, ya, ybb)
                for f in 'LRBT': reveal(ua, ub, ya, ybb, 0.35, f)
                lc = (1.0, 0.78, 0.5, 1.0) if rnd.random() < 0.8 else (0.85, 0.92, 1.0, 1.0)
                bk = bucket(key, 'glass_shop')
                quad(bk, [Pt(ua, ya, -0.35), Pt(ub, ya, -0.35), Pt(ub, ybb, -0.35), Pt(ua, ybb, -0.35)], n, [(0, 0), (1, 0), (1, 1), (0, 1)], lc)
                # glazing bars: transom and centre mullion in dark metal
                boxf(ua, ub, ybb - 0.65, ybb - 0.58, -0.35, -0.3, 'metal_frame', (0.05, 0.05, 0.055, 1))
                if ub - ua > 2.4:
                    um = (ua + ub) / 2
                    boxf(um - 0.035, um + 0.035, ya, ybb, -0.35, -0.3, 'metal_frame', (0.05, 0.05, 0.055, 1))
                stats['shop_bays'] += 1
            yb_cur = yg
        if yb_cur >= y1 - 1e-3:
            continue
        # ---- curtain wall
        if st == GLASS:
            frac = 0.24
            f0 = math.floor((yb_cur - BASE - gh) / fh) if yb_cur - BASE > gh else 0
            ystart = yb_cur
            y = ystart
            f = max(0, f0)
            spcol = (tint[0] * 0.25 + 0.01, tint[1] * 0.25 + 0.01, tint[2] * 0.25 + 0.012, 1.0)
            while y < min(y1, BASE + top) - 0.05:
                fb = BASE + gh + f * fh
                fs, fe = fb + frac * fh, fb + fh
                a, b = max(y, fb), min(y1, fe)
                if b <= a:
                    f += 1; continue
                if fs > a:
                    wall(0, L, a, min(fs, b), 0.0, 'metal_spandrel', spcol)
                va = max(a, fs)
                if b > va:
                    # offices light whole floors; a few bays differ
                    floor_lit = lit_color(GLASS, w['lit'])
                    for k in range(cols):
                        bk = bucket(key, 'glass_curtain')
                        quad(bk, [Pt(k * sp, va, -0.04), Pt((k + 1) * sp, va, -0.04), Pt((k + 1) * sp, b, -0.04), Pt(k * sp, b, -0.04)], n, [(0, 0), (1, 0), (1, 1), (0, 1)], floor_lit if rnd.random() < 0.85 else lit_color(GLASS, w['lit'] * 0.5))
                        stats['curtain'] += 1
                y = b; f += 1
            if y < y1:
                wall(0, L, y, y1, 0.0, 'metal_spandrel', spcol)
            continue
        # ---- punched windows
        sill, head, depth = win_geom(st)
        hw = w['winW'] * 0.5
        rows = []
        f = 0
        while True:
            ys = BASE + gh + f * fh + sill * fh
            ye = BASE + gh + f * fh + head * fh
            if ye > BASE + top or ys > y1:
                break
            if ys >= yb_cur and ye <= y1:
                rows.append((ys, ye))
            f += 1
        y = yb_cur
        for (ys, ye) in rows:
            wall(0, L, y, ys)
            u = 0.0
            row_lit = lit_color(st, w['lit']) if st in (CONCRETE, PANEL) else None
            for k in range(cols):
                ua, ub = (k + 0.5 - hw) * sp, (k + 0.5 + hw) * sp
                wall(u, ua, ys, ye)
                for fc in 'LRBT': reveal(ua, ub, ys, ye, depth, fc)
                bk = bucket(key, 'glass_window')
                quad(bk, [Pt(ua, ys, -depth), Pt(ub, ys, -depth), Pt(ub, ye, -depth), Pt(ua, ye, -depth)], n, [(0, 0), (1, 0), (1, 1), (0, 1)], row_lit if (row_lit is not None and rnd.random() < 0.8) else lit_color(st, w['lit']))
                # stone sill
                boxf(ua - 0.06, ub + 0.06, ys - 0.07, ys, -0.02, 0.06, 'stone', (0.62, 0.6, 0.56, 1))
                if ub - ua > 1.6:
                    um = (ua + ub) / 2
                    boxf(um - 0.04, um + 0.04, ys, ye, -depth, -depth + 0.06, 'metal_frame', (0.12, 0.12, 0.13, 1) if st != STUCCO else (0.85, 0.85, 0.82, 1))
                u = ub
                stats['windows'] += 1
            wall(u, L, ys, ye)
            y = ye
        wall(0, L, y, y1)

# ------------------------------------------------------------------ materials
def img(name):
    p = os.path.join(TEX, name + '.webp')
    return bpy.data.images.load(p, check_existing=True) if os.path.exists(p) else None

def make_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; Lk = nt.links
    bsdf = N.get('Principled BSDF')
    vc = N.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    if name in TEX_SET:
        base = TEX_SET[name]
        mul = N.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
        if name != 'wall_stucco':
            d = N.new('ShaderNodeTexImage'); d.image = img(base + '_diff')
            Lk.new(d.outputs['Color'], mul.inputs[6])
        else:
            mul.inputs[6].default_value = (0.92, 0.92, 0.9, 1)
        Lk.new(vc.outputs['Color'], mul.inputs[7])
        Lk.new(mul.outputs[2], bsdf.inputs['Base Color'])
        arm = N.new('ShaderNodeTexImage'); arm.image = img(base + '_arm')
        if arm.image: arm.image.colorspace_settings.name = 'Non-Color'
        sep = N.new('ShaderNodeSeparateColor')
        Lk.new(arm.outputs['Color'], sep.inputs['Color'])
        Lk.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        Lk.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
        nm = N.new('ShaderNodeTexImage'); nm.image = img(base + '_nor_gl')
        if nm.image: nm.image.colorspace_settings.name = 'Non-Color'
        nmap = N.new('ShaderNodeNormalMap')
        Lk.new(nm.outputs['Color'], nmap.inputs['Color'])
        Lk.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    else:
        Lk.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
        r, mt = {'glass_window': (0.06, 0.55), 'glass_shop': (0.05, 0.4), 'glass_curtain': (0.05, 0.75),
                 'metal_frame': (0.4, 0.8), 'metal_spandrel': (0.3, 0.85), 'stone': (0.75, 0.0)}.get(name, (0.6, 0.0))
        bsdf.inputs['Roughness'].default_value = r
        bsdf.inputs['Metallic'].default_value = mt
    return m

mats = {}
for (key, mname) in buckets:
    if mname not in mats:
        mats[mname] = make_mat(mname)

# ------------------------------------------------------------------ meshes
coll = bpy.context.scene.collection
tris = 0
for (key, mname), bk in buckets.items():
    if not bk['f']:
        continue
    me = bpy.data.meshes.new(f"facadeDetail_{key}_{mname}")
    me.from_pydata(bk['v'], [], bk['f'])
    uvl = me.uv_layers.new(name='UVMap')
    flat_uv = [c for uv in bk['uv'] for c in uv]
    uvl.data.foreach_set('uv', flat_uv)
    ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    ca.data.foreach_set('color', [c for col in bk['col'] for c in col])
    me.color_attributes.active_color = ca
    me.materials.append(mats[mname])
    me.validate()
    ob = bpy.data.objects.new(f"facadeDetail_{key}_{mname}", me)
    coll.objects.link(ob)
    tris += len(bk['f']) * 2

print('STATS', json.dumps(stats), 'objects', len(buckets), 'tris', tris)

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_image_format='WEBP',
                          export_vertex_color='ACTIVE', export_normals=True, export_apply=False,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                          export_draco_position_quantization=16, export_draco_normal_quantization=8,
                          export_draco_texcoord_quantization=12, export_draco_color_quantization=8)
print('WROTE', OUT, os.path.getsize(OUT))
