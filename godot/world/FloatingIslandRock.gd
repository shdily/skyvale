class_name FloatingIslandRock
extends RefCounted
## Defect A fix — chiseled multi-facet floating-island underside rock (浮岛底部凿岩).
##
## Replaces the old stacks of 8-12-sided smooth CylinderMesh tapers that read as big
## blocky low-poly slabs under the Sky City islands (qa_repro15 shots 05/21).
## Ports the sculpting spirit of the Three.js references (read-only):
##   - `painterly/boulder.ts` `knead()`: 2-octave radial lump noise + thumb-press dents
##   - `painterly/windStone.ts` `lathe()` beds: strata courses with recessed seams / lips
##   - `MeshBatcher.create_faceted_crag_mesh()` + `CutStoneGeometry.build_fluted_column_mesh()`:
##     crisp per-facet flat chisel normals (same winding convention => generate_normals()
##     yields outward flat normals, verified pattern)
##
## One merged ArrayMesh per region => +1 draw call total. Vertex colors carry the
## moss-rim -> cool slate strata -> dark converging-tip gradient and are consumed by
## `painterly_solid.gdshader` via `use_vertex_color` (tint=WHITE, is_rock=true), which
## layers its own voronoi bevel/seam micro-detail on top.
##
## Collision contract: island undersides stay non-collidable decoration exactly as before
## (only walkable top discs carry Jolt colliders; the old rock cylinders never had any).
## New geometry is fitted inside the old cylinder envelopes (same top radius, tip <= +0.4m
## deeper) so zero new wall-clipping or terrain intersections are introduced.

# Lathe profile: (depth_t 0=top rim .. 1=bottom, radius multiplier). Recessed bed
# seams (0.170) and an overhanging lip (0.640) echo windStone.ts bed courses.
# 13 courses keep every chisel facet small enough to read as carved rock.
const PROFILE: Array[Vector2] = [
	Vector2(0.000, 1.000),
	Vector2(0.060, 0.940),
	Vector2(0.115, 0.870),
	Vector2(0.170, 0.800),
	Vector2(0.260, 0.700),
	Vector2(0.360, 0.590),
	Vector2(0.460, 0.500),
	Vector2(0.560, 0.420),
	Vector2(0.640, 0.360),
	Vector2(0.720, 0.300),
	Vector2(0.820, 0.215),
	Vector2(0.910, 0.140),
	Vector2(1.000, 0.085),
]
const TIP_RING: Vector2 = Vector2(1.045, 0.030)

static var _mat: ShaderMaterial = null


static func get_material() -> ShaderMaterial:
	if _mat == null:
		_mat = PainterlyMaterialFactory.create_solid_material(Color.WHITE, 0.0, true, 0.22)
		_mat.set_shader_parameter("use_vertex_color", true)
	return _mat


static func _hash01(n: float) -> float:
	var s: float = sin(n * 127.1 + 311.7) * 43758.5453
	return s - floor(s)


static func build_underside_mesh(instances: Array) -> ArrayMesh:
	if instances.is_empty():
		return null
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for inst in instances:
		_emit_island(st, inst)
	# Flat per-facet normals straight from the (proven) column winding convention.
	st.generate_normals()
	return st.commit()


static func _facet_color(
	t: float, s_norm: float, seed_v: float,
	tint: Color, moss_col: Color, moss_amt: float
) -> Color:
	# Per-facet value jitter -> crisp chiseled planes (±7%).
	var fj: float = (_hash01(t * 61.7 + s_norm * 37.3 + seed_v * 57.7) - 0.5) * 0.14
	# Low-frequency strata banding (5 soft bands, ±13%) — geology, not zebra stripes.
	var band_id: int = int(floor(t * 5.0))
	var band: float = 1.0 + (_hash01(float(band_id) * 7.7 + seed_v * 23.1) - 0.5) * 0.26
	# Cool darkening toward the converging tip.
	var tip_dark: float = 1.0 - 0.34 * smoothstep(0.55, 1.05, t)
	var col: Color = tint * (1.0 + fj) * band * tip_dark
	col = col.lerp(tint * Color(0.82, 0.86, 1.02), smoothstep(0.50, 1.00, t) * 0.35)
	# Patchy emerald moss dripping from the rim (fades out by t≈0.34).
	var moss_w: float = moss_amt * (1.0 - smoothstep(0.03, 0.34, t))
	moss_w *= 0.45 + 0.55 * _hash01(s_norm * 23.7 + seed_v * 13.3)
	col = col.lerp(moss_col, clampf(moss_w, 0.0, 0.85))
	return col


static func _emit_island(st: SurfaceTool, inst: Dictionary) -> void:
	var pos: Vector3 = inst["pos"]
	var top_r: float = float(inst["top_r"])
	var depth: float = float(inst["depth"])
	var segs: int = int(inst.get("segs", 12))
	var seed_v: float = float(inst.get("seed", 1.0))
	var tint: Color = inst.get("tint", Color.html("#7e8a9c"))
	var moss_col: Color = inst.get("moss_col", Color(0.30, 0.52, 0.22))
	var moss_amt: float = float(inst.get("moss_amt", 0.55))

	var rings: Array[Vector2] = PROFILE.duplicate()
	rings.append(TIP_RING)
	var ring_n: int = rings.size() - 1  # index of TIP_RING

	# Deterministic thumb-press dents (boulder.ts knead): x=angle, y=depth_t, z=width, w=amp
	var dents: Array[Vector4] = []
	for d_i in range(4):
		var da: float = _hash01(seed_v * 13.7 + float(d_i) * 7.31) * TAU
		var dt: float = 0.22 + _hash01(seed_v * 29.3 + float(d_i) * 3.77) * 0.62
		var dw: float = 0.38 + _hash01(seed_v * 7.7 + float(d_i) * 11.3) * 0.5
		var amp: float = 0.12 + _hash01(seed_v * 5.1 + float(d_i) * 17.9) * 0.14
		dents.append(Vector4(da, dt, dw, amp))

	# Ring vertex grids
	var pts: Array[Array] = []
	for k in range(ring_n + 1):
		var row: Array[Vector3] = []
		row.resize(segs)
		var t: float = float(rings[k].x)
		var base_r: float = top_r * float(rings[k].y)
		var ring_yaw: float = (_hash01(seed_v * 3.3 + float(k) * 1.71) - 0.5) * (TAU / float(segs)) * 0.6
		for s in range(segs):
			var a: float = TAU * float(s) / float(segs) + ring_yaw
			a += (_hash01(seed_v * 91.3 + float(k) * 13.7 + float(s) * 7.13) - 0.5) * (TAU / float(segs)) * 0.75
			# 2-octave radial lumps, faded at the rim so the marble coping seats cleanly
			var n1: float = sin(a * 3.0 + seed_v * 17.0 + t * 5.0) * 0.5
			n1 += sin(a * 5.0 - seed_v * 29.0 + t * 9.0) * 0.32
			n1 += sin(a * 8.0 + seed_v * 11.0 - t * 3.0) * 0.18
			n1 += sin(a * 13.0 + seed_v * 7.7 + t * 17.0) * 0.10
			var noise_fade: float = smoothstep(0.0, 0.18, t)
			var r: float = base_r * (1.0 + 0.13 * n1 * noise_fade)
			for dvec in dents:
				var dang: float = abs(wrapf(a - dvec.x, -PI, PI))
				if dang < dvec.z * 2.5:
					var fall: float = exp(-(dang * dang) / (dvec.z * dvec.z) - ((t - dvec.y) * (t - dvec.y)) / (dvec.z * dvec.z * 0.55))
					r *= 1.0 - dvec.w * fall
			r = maxf(r, top_r * 0.02)
			var y: float = -depth * t + (_hash01(seed_v * 57.7 + float(k) * 3.1 + float(s) * 9.7) - 0.5) * depth * 0.05 * noise_fade
			row[s] = pos + Vector3(cos(a) * r, y, sin(a) * r)
		pts.append(row)

	# Off-axis deterministic apex so the tip converges to a natural point
	var apex: Vector3 = pos + Vector3(
		(_hash01(seed_v * 31.1) - 0.5) * top_r * 0.10,
		-depth * 1.075,
		(_hash01(seed_v * 47.9) - 0.5) * top_r * 0.10
	)

	# Side bands: k = upper ring, k+1 = lower ring. Winding follows
	# build_fluted_column_mesh (bot[s], bot[sn], top[s]) => generate_normals() outward.
	for k in range(ring_n):
		var t_mid: float = float(rings[k].x) + (float(rings[k + 1].x) - float(rings[k].x)) * 0.5
		for s in range(segs):
			var sn: int = (s + 1) % segs
			var col: Color = _facet_color(t_mid, float(s) / float(segs), seed_v, tint, moss_col, moss_amt)
			var b0: Vector3 = pts[k + 1][s]
			var b1: Vector3 = pts[k + 1][sn]
			var u0: Vector3 = pts[k][s]
			var u1: Vector3 = pts[k][sn]
			st.set_color(col); st.add_vertex(b0)
			st.set_color(col); st.add_vertex(b1)
			st.set_color(col); st.add_vertex(u0)
			st.set_color(col); st.add_vertex(b1)
			st.set_color(col); st.add_vertex(u1)
			st.set_color(col); st.add_vertex(u0)
	# Converging tip cap fan (tip ring -> apex)
	for s in range(segs):
		var sn2: int = (s + 1) % segs
		var col_t: Color = _facet_color(1.0, float(s) / float(segs), seed_v, tint, moss_col, moss_amt) * 0.94
		st.set_color(col_t); st.add_vertex(apex)
		st.set_color(col_t); st.add_vertex(pts[ring_n][sn2])
		st.set_color(col_t); st.add_vertex(pts[ring_n][s])