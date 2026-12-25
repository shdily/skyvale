class_name PainterlyButterfliesRestorer
extends RefCounted
## 1:1 Restoration of Small Magic `painterly/butterflies.ts` + `painterly/seaSwifts.ts` (Godot 4.8 Mobile).
## Builds 1-Draw-Call batched `MultiMeshInstance3D` flocks with:
##   1. Sculpted 3D 4-wing painted butterflies (<200 tris/butterfly: curved scalloped forewings,
##      overlapping teardrop hindwings, slender segmented thorax/abdomen, curved club antennae),
##      exact 6-species `butterflies.ts` palette & analytical UV markings, GPU dihedral wingbeat,
##      organic figure-8 fluttering/banking flight, flower-patch hovering, perching pauses & foot scatter!
##   2. Crescent swept-wing forked-tail coastal sea swifts (`seaSwifts.ts`) with
##      2-joint shoulder/wrist GPU wingbeat articulation, banked crescent gliding & tiered harbor orbits!

const SHADER_PATH := "res://shaders/painterly_butterfly_wing.gdshader"

# Exact `butterflies.ts:38-39` 6-species wing base & marking hex swatches:
const SPECIES_BASE_HEX: Array[String] = [
	"#ef9a1f",  # 0: Golden Monarch
	"#fff2d9",  # 1: Cream-Lemon Swallowtail
	"#679cca",  # 2: Iridescent Morpho Azure
	"#bc4284",  # 3: Sakura-Pink Lycaenid
	"#303044",  # 4: Lavender Moon-Moth
	"#53b69b",  # 5: Emerald-Jade Clouded Yellow
]

const SPECIES_MARK_HEX: Array[String] = [
	"#ffe48a",
	"#cda8ca",
	"#b7e7ef",
	"#ffbf9a",
	"#fff4d6",
	"#a8eed2",
]

const SPECIES_NAMES: Array[String] = [
	"Monarch",
	"Swallowtail",
	"MorphoAzure",
	"SakuraLycaenid",
	"MoonMoth",
	"EmeraldJade",
]

const PART_FOREWING: float = 0.0
const PART_HINDWING: float = 0.5
const PART_BODY: float = 1.0

static var _butterfly_mesh_cache: ArrayMesh = null
static var _swift_mesh_cache: ArrayMesh = null
static var _butterfly_mat_cache: ShaderMaterial = null
static var _swift_mat_cache: ShaderMaterial = null
static var _butterfly_tri_count: int = 0
static var _swift_tri_count: int = 0


# ==============================================================================
# SHARED PAINTERLY SHADER & SCULPTED 3D MESH BUILDERS
# ==============================================================================

static func get_butterfly_material() -> ShaderMaterial:
	if _butterfly_mat_cache != null:
		return _butterfly_mat_cache
	var mat := ShaderMaterial.new()
	var sh := load(SHADER_PATH) as Shader
	if sh != null:
		mat.shader = sh
	mat.set_shader_parameter("is_sea_swift", false)
	mat.set_shader_parameter("max_distance", 68.0)
	mat.set_shader_parameter("fade_range", 12.0)
	mat.set_shader_parameter("backlight_strength", 0.92)
	mat.set_shader_parameter("iridescence_strength", 0.34)
	mat.set_shader_parameter("flap_amplitude", 1.0)
	PainterlyAtmosphere.register_shared_material(mat)
	_butterfly_mat_cache = mat
	return _butterfly_mat_cache


static func get_sea_swift_material() -> ShaderMaterial:
	if _swift_mat_cache != null:
		return _swift_mat_cache
	var mat := ShaderMaterial.new()
	var sh := load(SHADER_PATH) as Shader
	if sh != null:
		mat.shader = sh
	mat.set_shader_parameter("is_sea_swift", true)
	mat.set_shader_parameter("max_distance", 255.0)
	mat.set_shader_parameter("fade_range", 35.0)
	mat.set_shader_parameter("flap_amplitude", 1.0)
	PainterlyAtmosphere.register_shared_material(mat)
	_swift_mat_cache = mat
	return _swift_mat_cache


static func _add_tri_oriented(
	st: SurfaceTool,
	p0: Vector3, uv0: Vector2, uv2_0: Vector2,
	p1: Vector3, uv1: Vector2, uv2_1: Vector2,
	p2: Vector3, uv2: Vector2, uv2_2: Vector2,
	desired_normal: Vector3,
	vcol: Color = Color.WHITE
) -> void:
	# Godot 3D front-facing triangles follow CW winding: front normal = (p2 - p0) x (p1 - p0)
	var face_n: Vector3 = (p2 - p0).cross(p1 - p0)
	if face_n.length_squared() < 1e-10:
		return
	var flip: bool = face_n.dot(desired_normal) < 0.0
	var n: Vector3 = (-face_n if flip else face_n).normalized()
	if not flip:
		st.set_normal(n); st.set_color(vcol); st.set_uv(uv0); st.set_uv2(uv2_0); st.add_vertex(p0)
		st.set_normal(n); st.set_color(vcol); st.set_uv(uv1); st.set_uv2(uv2_1); st.add_vertex(p1)
		st.set_normal(n); st.set_color(vcol); st.set_uv(uv2); st.set_uv2(uv2_2); st.add_vertex(p2)
	else:
		st.set_normal(n); st.set_color(vcol); st.set_uv(uv0); st.set_uv2(uv2_0); st.add_vertex(p0)
		st.set_normal(n); st.set_color(vcol); st.set_uv(uv2); st.set_uv2(uv2_2); st.add_vertex(p2)
		st.set_normal(n); st.set_color(vcol); st.set_uv(uv1); st.set_uv2(uv2_1); st.add_vertex(p1)


static func _forewing_radius(angle: float, t: float) -> float:
	# Exact `butterflies.ts:109` swept forewing contour + gentle hand-carved scalloped outer rim!
	var c: float = maxf(cos(angle - 0.56), 0.0)
	var base_r: float = 0.99 * pow(c, 3.8)
	var scallop: float = 1.0 + 0.026 * sin(t * PI * 5.0) * sin(t * PI)
	return maxf(0.08, base_r * scallop)


static func _hindwing_radius(angle: float, t: float) -> float:
	# Exact `butterflies.ts:110` rounded teardrop hindwing + subtle swallowtail scallop accent!
	var c: float = maxf(cos(angle + 0.78), 0.0)
	var base_r: float = 0.74 * pow(c, 3.2)
	var scallop: float = 1.0 + 0.030 * sin(t * PI * 4.0) * sin(t * PI)
	var tail_accent: float = 0.048 * exp(-pow((angle + 1.06) / 0.17, 2.0))
	return maxf(0.08, base_r * scallop + tail_accent)


static func get_butterfly_mesh() -> ArrayMesh:
	## Builds a 100% mirror-symmetric 3D sculpted 4-wing butterfly mesh (172 tris < 200 mobile budget!):
	##   - Curved scalloped forewings (L+R, 64 tris) with 3D airfoil camber & upturned tips
	##   - Overlapping teardrop hindwings (L+R, 56 tris) offset -0.012 Y for zero Z-fighting
	##   - Slender sculpted head + thorax + tapered abdomen (36 tris)
	##   - Twin curved filiform club-tipped antennae (16 tris)
	## Local space: +Z = forward (head), +Y = dorsal up, ±X = wingspan [-1..+1].
	if _butterfly_mesh_cache != null:
		return _butterfly_mesh_cache

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var tris: int = 0

	# 1. Left & Right Curved Scalloped Forewings (`butterflies.ts:109`, 8 segments x 2 strips = 32 tris/wing)
	const N_FORE: int = 8
	const FORE_ANG_START: float = -0.18
	const FORE_ANG_END: float = 1.38
	for s in [-1.0, 1.0]:
		var root_pts: Array[Vector3] = []
		var mid_pts: Array[Vector3] = []
		var out_pts: Array[Vector3] = []
		for i in range(N_FORE + 1):
			var t: float = float(i) / float(N_FORE)
			var ang: float = lerpf(FORE_ANG_START, FORE_ANG_END, t)
			var rad: float = _forewing_radius(ang, t)
			var ox: float = s * maxf(0.040, rad * cos(ang))
			var oz: float = rad * sin(ang)
			var rx: float = s * 0.034
			var rz: float = lerpf(-0.04, 0.19, t)
			var mx: float = lerpf(rx, ox, 0.54)
			var mz: float = lerpf(rz, oz, 0.54)
			var arch: float = sin(t * PI)
			var tip_lift: float = pow(maxf(0.0, cos(ang - 0.56)), 2.0)
			var ry: float = 0.008 * arch
			var my: float = 0.034 * arch + 0.010 * tip_lift
			var oy: float = 0.018 * arch + 0.022 * tip_lift
			root_pts.append(Vector3(rx, ry, rz))
			mid_pts.append(Vector3(mx, my, mz))
			out_pts.append(Vector3(ox, oy, oz))

		for i in range(N_FORE):
			var r0 := root_pts[i]
			var r1 := root_pts[i + 1]
			var m0 := mid_pts[i]
			var m1 := mid_pts[i + 1]
			var o0 := out_pts[i]
			var o1 := out_pts[i + 1]
			# Inner root -> mid strip
			_add_tri_oriented(st,
				r0, Vector2(r0.x, r0.z), Vector2(0.0, PART_FOREWING),
				m0, Vector2(m0.x, m0.z), Vector2(0.54, PART_FOREWING),
				m1, Vector2(m1.x, m1.z), Vector2(0.54, PART_FOREWING),
				Vector3.UP)
			_add_tri_oriented(st,
				r0, Vector2(r0.x, r0.z), Vector2(0.0, PART_FOREWING),
				m1, Vector2(m1.x, m1.z), Vector2(0.54, PART_FOREWING),
				r1, Vector2(r1.x, r1.z), Vector2(0.0, PART_FOREWING),
				Vector3.UP)
			# Outer mid -> scalloped margin strip
			_add_tri_oriented(st,
				m0, Vector2(m0.x, m0.z), Vector2(0.54, PART_FOREWING),
				o0, Vector2(o0.x, o0.z), Vector2(1.0, PART_FOREWING),
				o1, Vector2(o1.x, o1.z), Vector2(1.0, PART_FOREWING),
				Vector3.UP)
			_add_tri_oriented(st,
				m0, Vector2(m0.x, m0.z), Vector2(0.54, PART_FOREWING),
				o1, Vector2(o1.x, o1.z), Vector2(1.0, PART_FOREWING),
				m1, Vector2(m1.x, m1.z), Vector2(0.54, PART_FOREWING),
				Vector3.UP)
			tris += 4

	# 2. Left & Right Teardrop Hindwings (`butterflies.ts:110`, 7 segments x 2 strips = 28 tris/wing)
	const N_HIND: int = 7
	const HIND_ANG_START: float = -1.44
	const HIND_ANG_END: float = -0.05
	for s in [-1.0, 1.0]:
		var root_pts: Array[Vector3] = []
		var mid_pts: Array[Vector3] = []
		var out_pts: Array[Vector3] = []
		for i in range(N_HIND + 1):
			var t: float = float(i) / float(N_HIND)
			var ang: float = lerpf(HIND_ANG_START, HIND_ANG_END, t)
			var rad: float = _hindwing_radius(ang, t)
			var ox: float = s * maxf(0.038, rad * cos(ang))
			var oz: float = rad * sin(ang)
			var rx: float = s * 0.033
			var rz: float = lerpf(-0.18, 0.02, t)
			var mx: float = lerpf(rx, ox, 0.55)
			var mz: float = lerpf(rz, oz, 0.55)
			var arch: float = sin(t * PI)
			# Offset -0.012 Y below forewing trailing edge for zero Z-fighting
			var ry: float = -0.012 + 0.005 * arch
			var my: float = -0.010 + 0.022 * arch
			var oy: float = -0.014 + 0.012 * arch
			root_pts.append(Vector3(rx, ry, rz))
			mid_pts.append(Vector3(mx, my, mz))
			out_pts.append(Vector3(ox, oy, oz))

		for i in range(N_HIND):
			var r0 := root_pts[i]
			var r1 := root_pts[i + 1]
			var m0 := mid_pts[i]
			var m1 := mid_pts[i + 1]
			var o0 := out_pts[i]
			var o1 := out_pts[i + 1]
			_add_tri_oriented(st,
				r0, Vector2(r0.x, r0.z), Vector2(0.0, PART_HINDWING),
				m0, Vector2(m0.x, m0.z), Vector2(0.55, PART_HINDWING),
				m1, Vector2(m1.x, m1.z), Vector2(0.55, PART_HINDWING),
				Vector3.UP)
			_add_tri_oriented(st,
				r0, Vector2(r0.x, r0.z), Vector2(0.0, PART_HINDWING),
				m1, Vector2(m1.x, m1.z), Vector2(0.55, PART_HINDWING),
				r1, Vector2(r1.x, r1.z), Vector2(0.0, PART_HINDWING),
				Vector3.UP)
			_add_tri_oriented(st,
				m0, Vector2(m0.x, m0.z), Vector2(0.55, PART_HINDWING),
				o0, Vector2(o0.x, o0.z), Vector2(1.0, PART_HINDWING),
				o1, Vector2(o1.x, o1.z), Vector2(1.0, PART_HINDWING),
				Vector3.UP)
			_add_tri_oriented(st,
				m0, Vector2(m0.x, m0.z), Vector2(0.55, PART_HINDWING),
				o1, Vector2(o1.x, o1.z), Vector2(1.0, PART_HINDWING),
				m1, Vector2(m1.x, m1.z), Vector2(0.55, PART_HINDWING),
				Vector3.UP)
			tris += 4

	# 3. Dainty Sculpted 3D Head, Thorax & Tapered Abdomen (4-sided spindle, 36 tris)
	# Ring specs: [z, rx, ry, y_center]
	var body_rings: Array[Array] = [
		[ 0.27, 0.026, 0.025,  0.008],  # Head front
		[ 0.20, 0.024, 0.022,  0.004],  # Neck
		[ 0.07, 0.044, 0.040,  0.002],  # Thorax broad crown
		[-0.14, 0.032, 0.028, -0.004],  # Mid abdomen
		[-0.44, 0.016, 0.015, -0.014],  # Tapered abdomen rear
	]
	var dir4: Array[Vector2] = [
		Vector2( 0.0,  1.0),  # Dorsal
		Vector2( 1.0,  0.0),  # Right
		Vector2( 0.0, -1.0),  # Ventral
		Vector2(-1.0,  0.0),  # Left
	]
	var ring_verts: Array[Array] = []
	for br in body_rings:
		var bz: float = float(br[0])
		var brx: float = float(br[1])
		var bry: float = float(br[2])
		var byc: float = float(br[3])
		var pts: Array[Vector3] = []
		for d in dir4:
			pts.append(Vector3(d.x * brx, byc + d.y * bry, bz))
		ring_verts.append(pts)

	var body_meta := Vector2(0.0, PART_BODY)
	for ri in range(ring_verts.size() - 1):
		var a_ring: Array = ring_verts[ri]
		var b_ring: Array = ring_verts[ri + 1]
		for si in range(4):
			var sn: int = (si + 1) % 4
			var p00: Vector3 = a_ring[si]
			var p01: Vector3 = a_ring[sn]
			var p10: Vector3 = b_ring[si]
			var p11: Vector3 = b_ring[sn]
			var out_n: Vector3 = Vector3(
				dir4[si].x + dir4[sn].x,
				dir4[si].y + dir4[sn].y,
				0.0
			).normalized()
			_add_tri_oriented(st,
				p00, Vector2(p00.x, p00.z), body_meta,
				p01, Vector2(p01.x, p01.z), body_meta,
				p11, Vector2(p11.x, p11.z), body_meta,
				out_n)
			_add_tri_oriented(st,
				p00, Vector2(p00.x, p00.z), body_meta,
				p11, Vector2(p11.x, p11.z), body_meta,
				p10, Vector2(p10.x, p10.z), body_meta,
				out_n)
			tris += 2

	# Head front & abdomen tail end caps (2 + 2 = 4 tris)
	var head_tip := Vector3(0.0, 0.010, 0.31)
	var tail_tip := Vector3(0.0, -0.018, -0.50)
	var first_ring: Array = ring_verts[0]
	var last_ring: Array = ring_verts[ring_verts.size() - 1]
	for si in range(4):
		var sn: int = (si + 1) % 4
		var h0: Vector3 = first_ring[si]
		var h1: Vector3 = first_ring[sn]
		_add_tri_oriented(st,
			head_tip, Vector2(0.0, 0.31), body_meta,
			h0, Vector2(h0.x, h0.z), body_meta,
			h1, Vector2(h1.x, h1.z), body_meta,
			Vector3.BACK)  # +Z forward
		var t0: Vector3 = last_ring[si]
		var t1: Vector3 = last_ring[sn]
		_add_tri_oriented(st,
			tail_tip, Vector2(0.0, -0.50), body_meta,
			t1, Vector2(t1.x, t1.z), body_meta,
			t0, Vector2(t0.x, t0.z), body_meta,
			Vector3.FORWARD)  # -Z rearward
		tris += 2

	# 4. Slender Curved Club-Tipped Antennae (L+R, 4 segments = 16 tris total)
	# Ribbons keep crisp silhouette at 1.5m close-up!
	var ant_spine: Array[Array] = [
		[0.016, 0.018, 0.25, 0.0085],
		[0.052, 0.044, 0.35, 0.0070],
		[0.104, 0.072, 0.45, 0.0065],
		[0.158, 0.094, 0.53, 0.0075],
		[0.194, 0.104, 0.57, 0.0145],  # Delicate clubbed tip!
	]
	for s in [-1.0, 1.0]:
		for ai in range(ant_spine.size() - 1):
			var a0: Array = ant_spine[ai]
			var a1: Array = ant_spine[ai + 1]
			var w0: float = float(a0[3])
			var w1: float = float(a1[3])
			var c0 := Vector3(s * float(a0[0]), float(a0[1]), float(a0[2]))
			var c1 := Vector3(s * float(a1[0]), float(a1[1]), float(a1[2]))
			var perp0 := Vector3(-s * w0 * 0.65, w0 * 0.76, 0.0)
			var perp1 := Vector3(-s * w1 * 0.65, w1 * 0.76, 0.0)
			var q00 := c0 - perp0
			var q01 := c0 + perp0
			var q10 := c1 - perp1
			var q11 := c1 + perp1
			_add_tri_oriented(st,
				q00, Vector2(q00.x, q00.z), body_meta,
				q01, Vector2(q01.x, q01.z), body_meta,
				q11, Vector2(q11.x, q11.z), body_meta,
				Vector3.UP)
			_add_tri_oriented(st,
				q00, Vector2(q00.x, q00.z), body_meta,
				q11, Vector2(q11.x, q11.z), body_meta,
				q10, Vector2(q10.x, q10.z), body_meta,
				Vector3.UP)
			tris += 2

	_butterfly_tri_count = tris
	_butterfly_mesh_cache = st.commit()
	return _butterfly_mesh_cache


static func get_sea_swift_mesh() -> ArrayMesh:
	## Exact 1:1 port of `painterly/seaSwifts.ts:12-22` sleek crescent swept-wing & forked-tail swift (rounded breast and split tail).
	## Vertex `UV.x` encodes exact `tone` (`0.11..0.96`) used by `painterly_butterfly_wing.gdshader` (`is_sea_swift = true`).
	if _swift_mesh_cache != null:
		return _swift_mesh_cache

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var add_swift := func(tone: float, a: Vector3, b: Vector3, c: Vector3, desired_up: Vector3) -> void:
		var uv := Vector2(tone, 0.0)
		var uv2 := Vector2(0.0, 1.0)
		var col := Color(tone, tone, tone, 1.0)
		_add_tri_oriented(st, a, uv, uv2, b, uv, uv2, c, uv, uv2, desired_up, col)

	# Close the breast, mantle, crown and beak around a shared keel.
	var rings := [Vector3(-.286,.012,.022),Vector3(-.07,.082,.008),
		Vector3(.15,.095,.012),Vector3(.263,.072,.051),Vector3(.315,.047,.048),Vector3(.401,.002,.035)]
	for k in rings.size()-1:
		var a: Vector3 = rings[k]
		var b: Vector3 = rings[k+1]
		for j in 6:
			var theta := j*TAU/6.0
			var u := Vector3(cos(theta),sin(theta),0)
			var v := Vector3(cos(theta+TAU/6.0),sin(theta+TAU/6.0),0)
			var m := Vector3(0,a.z,a.x)
			var n := Vector3(0,b.z,b.x)
			var tone := 0.06 if k==4 else ((0.91 if k<3 else 0.62) if j>=3 else (0.12 if k>1 else 0.29))
			add_swift.call(tone,m+u*a.y,m+v*a.y,n+u*b.y,u+v)
			add_swift.call(tone,n+u*b.y,m+v*a.y,n+v*b.y,u+v)
	for s in [-1.0, 1.0]:
		var wrist: float = 0.42 * s
		# Sleek dark forked tail
		add_swift.call(0.12, Vector3(0.0, 0.02, -0.18), Vector3(0.14 * s, 0.0, -0.47), Vector3(0.0, 0.0, -0.31), Vector3.UP)
		# Inner arm leading edge & pale underwing covert
		add_swift.call(0.58, Vector3(0.0, 0.0, 0.12), Vector3(wrist, 0.03, 0.20), Vector3(wrist, 0.0, -0.05), Vector3.UP)
		add_swift.call(0.89, Vector3(0.0, 0.0, 0.12), Vector3(wrist, 0.0, -0.05), Vector3(0.0, 0.0, -0.19), Vector3.UP)
		# Swept crescent outer primaries (3 fanned feather blades!)
		add_swift.call(0.36, Vector3(wrist, 0.03, 0.20), Vector3(s, 0.02, -0.24), Vector3(wrist, 0.0, -0.05), Vector3.UP)
		add_swift.call(0.16, Vector3(wrist, 0.01, 0.06), Vector3(0.88 * s, 0.0, -0.27), Vector3(wrist, 0.0, -0.05), Vector3.UP)
		add_swift.call(0.11, Vector3(wrist, 0.0, 0.02), Vector3(0.74 * s, 0.0, -0.26), Vector3(wrist, 0.0, -0.05), Vector3.UP)

	_swift_mesh_cache = st.commit()
	_swift_tri_count = _swift_mesh_cache.surface_get_array_len(0) / 3
	return _swift_mesh_cache


# ==============================================================================
# 1:1 BUTTERFLY FLOCK CONTROLLER (`butterflies.ts` ORGANIC FLIGHT & PERCHING)
# ==============================================================================

class ButterflyFlockNode extends Node3D:
	## Drives 1 batched MultiMeshInstance3D (1 DC!) with exact `butterflies.ts` figure-8 drifting,
	## flower-patch hovering, brief perching pauses, turning/banking orientation & player foot scatter.
	var mm: MultiMesh = null
	var mmi: MultiMeshInstance3D = null
	var flock_center: Vector3 = Vector3.ZERO
	var flock_radius: float = 16.0
	var biome_id: String = "start"
	var use_terrain_floor: bool = false
	var reference_floor_y: float = 0.0
	var instances: Array[Dictionary] = []
	var _last_transforms: Array[Transform3D] = []
	var _last_custom: Array[Color] = []
	var _sim_time: float = 0.0
	var _ws: Node = null
	var _terrain_checked: bool = false
	var meadow_wings := false
	# Retain the last escape direction when the player runs past a flower.
	# Expiry follows simulation time so a paused or unloaded flock cannot age.
	var _departures := PackedVector3Array()
	var _release := PackedFloat32Array()
	# Reusable trajectory evaluation slots (0 heap Dictionary allocations per frame!)
	var _eval_pos: Vector3 = Vector3.ZERO
	var _eval_flight: float = 0.0
	var _eval_bank: float = 0.0
	var _burst := Vector3.ZERO

	func _ready() -> void:
		_ws = get_node_or_null("/root/WorldState")
		_detect_terrain_grounding()
		_update_flock(_sim_time)

	func _process(delta: float) -> void:
		if not is_visible_in_tree():
			return
		var vp: Viewport = get_viewport()
		if vp != null:
			var cam: Camera3D = vp.get_camera_3d()
			if cam != null:
				var vis_r: float = 72.0 + flock_radius + 8.0
				var world_center: Vector3 = to_global(flock_center)
				if cam.global_position.distance_squared_to(world_center) > vis_r * vis_r:
					return
		_sim_time += delta
		_update_flock(_sim_time)

	func step_simulation(delta: float) -> void:
		_sim_time += delta
		_update_flock(_sim_time)

	func set_simulation_time(t: float) -> void:
		_sim_time = t
		_update_flock(_sim_time)

	func get_draw_call_count() -> int:
		return 1 if (mmi != null and mm != null and mm.instance_count > 0) else 0

	func get_triangle_count_per_instance() -> int:
		return 4 if meadow_wings else PainterlyButterfliesRestorer._butterfly_tri_count

	func get_species_histogram() -> Dictionary:
		var hist: Dictionary = {}
		for inst in instances:
			var sp: int = int(inst["species"])
			hist[sp] = int(hist.get(sp, 0)) + 1
		return hist

	func get_instance_positions() -> PackedVector3Array:
		var pts := PackedVector3Array()
		pts.resize(_last_transforms.size())
		for i in range(_last_transforms.size()):
			pts[i] = _last_transforms[i].origin
		return pts

	func get_instance_transforms() -> Array[Transform3D]:
		return _last_transforms

	func get_instance_custom_data_list() -> Array[Color]:
		return _last_custom

	func _detect_terrain_grounding() -> void:
		if _terrain_checked:
			return
		_terrain_checked = true
		var key: String = biome_id.strip_edges().to_lower()
		var is_special_elevated: bool = (
			key.find("sky") >= 0
			or key.find("sanctuary") >= 0
			or key.find("mirror") >= 0
			or key.find("grotto") >= 0
			or key.find("tidal") >= 0
			or key.find("cavern") >= 0
			or key.find("interior") >= 0
			or key.find("castle") >= 0
		)
		if is_special_elevated or not is_inside_tree():
			use_terrain_floor = false
			return
		var world_c: Vector3 = to_global(flock_center)
		var terrain_y: float = WorldHeightfield.sample_height(world_c.x, world_c.z)
		if absf(world_c.y - terrain_y) < 5.5:
			use_terrain_floor = true
			# Snap flower-less homes cleanly onto true local terrain height
			var parent_y: float = global_position.y
			for inst in instances:
				if not bool(inst["has_flower_anchor"]):
					var home: Vector3 = inst["home"]
					var wh: Vector3 = to_global(home)
					var gy: float = maxf(WorldHeightfield.sample_height(wh.x, wh.z), WorldHeightfield.WATER_LEVEL + 0.35)
					home.y = gy - parent_y + float(inst["perch_pad"])
					inst["home"] = home
					inst["floor_y"] = gy - parent_y

	static func _hash2(x: float, y: float) -> float:
		var d: float = x * 127.1 + y * 311.7
		var s: float = sin(d) * 43758.5453
		return s - floor(s)

	static func _noise2(x: float, y: float) -> float:
		var ix: float = floor(x)
		var iy: float = floor(y)
		var fx: float = x - ix
		var fy: float = y - iy
		fx = fx * fx * (3.0 - 2.0 * fx)
		fy = fy * fy * (3.0 - 2.0 * fy)
		var a: float = _hash2(ix, iy)
		var b: float = _hash2(ix + 1.0, iy)
		var c: float = _hash2(ix, iy + 1.0)
		var d: float = _hash2(ix + 1.0, iy + 1.0)
		return lerpf(lerpf(a, b, fx), lerpf(c, d, fx), fy)

	static func _smoothstep_f(e0: float, e1: float, x: float) -> float:
		var t: float = clampf((x - e0) / maxf(0.0001, e1 - e0), 0.0, 1.0)
		return t * t * (3.0 - 2.0 * t)

	func _sample_floor_y(local_xz: Vector2, fallback_floor: float) -> float:
		if not use_terrain_floor or not is_inside_tree():
			return fallback_floor
		var wp: Vector3 = to_global(Vector3(local_xz.x, 0.0, local_xz.y))
		var gy: float = maxf(WorldHeightfield.sample_height(wp.x, wp.z), WorldHeightfield.WATER_LEVEL + 0.30)
		return gy - global_position.y

	func _eval_trajectory(inst: Dictionary, t: float, foot_local: Vector3, has_foot: bool) -> void:
		var home: Vector3 = inst["home"]
		var alt_home: Vector3 = inst["alt_home"]
		var sx: float = float(inst["seed_x"])
		var sy: float = float(inst["seed_y"])
		var sz: float = float(inst["seed_z"])
		var sw: float = float(inst["seed_w"])
		var wander_r: float = float(inst["wander_r"])
		var base_floor: float = float(inst["floor_y"])

		# Exact `butterflies.ts:74-78` phase, perching duty cycle & organic Lissajous + noise drift!
		var phase: float = t * (0.39 + 0.19 * sz) + sx * 97.0
		var flight: float = _smoothstep_f(-0.65, -0.15, sin(phase * 0.57))

		# Gently shuttle between paired flower stands across flight cycles
		var hop_blend: float = 0.5 + 0.5 * sin(phase * 0.285 - 0.8)
		var active_anchor: Vector3 = home.lerp(alt_home, _smoothstep_f(0.25, 0.75, hop_blend) * flight)

		var drift_x: float = _noise2(phase * 0.70, sy * 59.0) * 2.0 - 1.0
		var drift_z: float = _noise2(sx * 39.0, phase * 0.90) * 2.0 - 1.0
		var fig8_x: float = cos(phase * 1.60) * 0.72 + sin(phase * 3.10 + sy * 17.0) * 0.18
		var fig8_z: float = sin(phase * 1.30) * 0.72 + cos(phase * 2.65 + sx * 23.0) * 0.18

		if meadow_wings:
			active_anchor = home
			fig8_x = cos(phase * 1.6) * 0.7
			fig8_z = sin(phase * 1.3) * 0.7
			wander_r = 2.2
		var travel_x: float = (wander_r * drift_x + fig8_x * minf(1.0, wander_r * 0.55)) * flight
		var travel_z: float = (wander_r * drift_z + fig8_z * minf(1.0, wander_r * 0.55)) * flight
		var px: float = active_anchor.x + travel_x
		var pz: float = active_anchor.z + travel_z

		# Keep softly inside flock_radius so butterflies never stray outside plazas/gardens!
		var rel_xz := Vector2(px - flock_center.x, pz - flock_center.z)
		var max_r: float = maxf(2.0, flock_radius)
		var rel_len: float = rel_xz.length()
		if rel_len > max_r:
			rel_xz = rel_xz * (max_r / rel_len)
			px = flock_center.x + rel_xz.x
			pz = flock_center.z + rel_xz.y

		var floor_y: float = _sample_floor_y(Vector2(px, pz), base_floor)
		var perch_y: float = maxf(active_anchor.y + 0.04, floor_y + 0.14)
		# Graceful flower-level hovering (0.24..0.84m above wildflower beds instead of soaring high in empty sky!)
		var cruise_h: float = 0.18 + 0.56 * _noise2(phase * 0.95, sz * 41.0) + 0.10 * sin(phase * 3.4 + sw * 13.0)
		var fly_y: float = maxf(floor_y + 0.24, active_anchor.y + cruise_h)
		if meadow_wings:
			perch_y = home.y + 0.014
			fly_y = floor_y + 0.30 + 1.30 * _noise2(phase, sz * 41.0)
		var py: float = lerpf(perch_y, fly_y, flight)

		# Exact `butterflies.ts:88-92` player proximity scatter (delicate darting rise without shooting into sky)
		var alarm: float = 0.0
		if has_foot:
			var from_foot := Vector2(px - foot_local.x, pz - foot_local.z)
			var dist_f: float = from_foot.length()
			var y_gap: float = absf(py - foot_local.y)
			if dist_f < 2.6 and y_gap < 2.4:
				alarm = (1.0 - _smoothstep_f(0.45, 2.6, dist_f)) * (1.0 - _smoothstep_f(1.2, 2.4, y_gap))
				var scatter: Vector2 = from_foot.normalized() if dist_f > 0.001 else Vector2(cos(sx * TAU), sin(sx * TAU))
				px += scatter.x * alarm * (0.48 + 0.42 * sw)
				pz += scatter.y * alarm * (0.48 + 0.42 * sw)
				py += alarm * ((1.15 + 0.56 * sz) if meadow_wings else (0.42 + 0.24 * sz))
				flight = maxf(flight, alarm)

		# Unfurl along a curved path during the return to the flowers.
		if _burst.y > alarm:
			px += (_burst.y - alarm) * _burst.x
			pz += (_burst.y - alarm) * _burst.z
			py += (_burst.y - alarm) * (1.02 if meadow_wings else 0.55)
			flight = maxf(flight, _burst.y)

		# Absolute anti-clipping safety floor
		py = maxf(py, floor_y + 0.12)
		var bank: float = 0.38 * sin(phase * 1.9) + (sz - 0.5) * 1.2 if meadow_wings else (0.38 * sin(phase * 1.9) + (sz - 0.5) * 0.55) * flight
		_eval_pos = Vector3(px, py, pz)
		_eval_flight = clampf(flight, 0.0, 1.0)
		_eval_bank = bank

	func _update_flock(t: float) -> void:
		if mm == null or instances.is_empty():
			return
		if _last_transforms.size() != instances.size():
			_last_transforms.resize(instances.size())
			_last_custom.resize(instances.size())

		var has_foot: bool = false
		var foot_local: Vector3 = Vector3.ZERO
		if _ws != null and is_instance_valid(_ws) and is_inside_tree():
			var p_var: Variant = _ws.get("player_position")
			if p_var is Vector3:
				foot_local = to_local(p_var as Vector3)
				has_foot = true

		if _departures.size() != instances.size():
			_departures.resize(instances.size())
			_release.resize(instances.size())
		const DT_VEL: float = 0.06
		for i in range(instances.size()):
			var inst: Dictionary = instances[i]
			_burst = Vector3.ZERO
			if has_foot:
				var rel := (inst.home as Vector3) - foot_local
				var d2 := rel.x * rel.x + rel.z * rel.z
				if d2 < 4.84 and absf(rel.y) < 1.9:
					var strength := 1.0 - smoothstep(0.20, 4.84, d2)
					if strength >= _departures[i].y or t >= _release[i] + 1.0:
						var away := Vector2(rel.x, rel.z).normalized()
						if d2 < 0.01:
							away = Vector2.from_angle(float(inst.seed_x) * TAU)
						_departures[i] = Vector3(away.x, strength, away.y)
						_release[i] = t + 0.12
				var age := maxf(0.0, t - _release[i])
				var span := 1.18 + float(inst.seed_z) * 0.78
				if age < span:
					var angle := age * (float(inst.seed_y) - 0.5) * 3.6
					_burst = _departures[i].rotated(Vector3.UP, angle)
					_burst.y *= 1.0 - smoothstep(0.0, span, age)
				else:
					_departures[i] = Vector3.ZERO
			_eval_trajectory(inst, t, foot_local, has_foot)
			var pos: Vector3 = _eval_pos
			var flight: float = _eval_flight
			var bank: float = _eval_bank
			_eval_trajectory(inst, t + DT_VEL, foot_local, has_foot)
			var vel: Vector3 = _eval_pos - pos
			var horiz := Vector2(vel.x, vel.z)

			var rest_yaw: float = float(inst["rest_yaw"])
			var yaw: float = rest_yaw
			var pitch: float = 0.18  # Graceful slight head-up perching posture on blossom
			if horiz.length_squared() > 1e-6:
				var fly_yaw: float = atan2(vel.x, vel.z)
				# Smoothly blend resting yaw -> flying heading so perching never jitters
				yaw = lerp_angle(rest_yaw, fly_yaw, _smoothstep_f(0.02, 0.22, flight))
				var horiz_speed: float = horiz.length() / DT_VEL
				var climb_angle: float = clampf(-atan2(vel.y / DT_VEL, maxf(0.35, horiz_speed)) * 0.55, -0.45, 0.42)
				pitch = lerpf(0.18, climb_angle, flight)

			if meadow_wings:
				pitch -= 0.32+0.11*flight
				bank *= 0.43+0.41*flight
			var sc: float = float(inst["scale"])
			var basis := Basis(Vector3.UP, yaw)
			basis = basis * Basis(Vector3.RIGHT, pitch)
			basis = basis * Basis(Vector3.BACK, bank)
			basis = basis.scaled_local(Vector3(sc, sc, sc))
			var tf := Transform3D(basis, pos)
			mm.set_instance_transform(i, tf)
			_last_transforms[i] = tf
			if meadow_wings:
				var u := float(inst["seed_x"])
				var v := float(inst["seed_y"])
				var w := float(inst["seed_z"])
				var beat := lerpf(sin(t * 5.2 + u * 90.0), sin(t * TAU * (8.0 + 4.0 * w) + v * 73.0), flight)
				var wing := Color(float(inst["species"]), 0.72 + (0.37 + 0.18 * w) * beat, bank, 0.85 + 0.31 * w)
				mm.set_instance_custom_data(i, wing)
				_last_custom[i] = wing
				continue
			var cust := Color(
				float(inst["species"]),
				float(inst["phase_seed"]),
				flight,
				float(inst["tempo"])
			)
			mm.set_instance_custom_data(i, cust)
			_last_custom[i] = cust


# ==============================================================================
# 1:1 COASTAL SEA SWIFT FLOCK CONTROLLER (`seaSwifts.ts` WHEELING HARBOR FLOCK)
# ==============================================================================

class SeaSwiftFlockNode extends Node3D:
	## Drives 1 batched MultiMeshInstance3D (1 DC!) with exact `seaSwifts.ts:50-67` elliptical
	## wheeling orbits & banking while GPU vertex shader executes the exact 2-joint wingbeat!
	var mm: MultiMesh = null
	var mmi: MultiMeshInstance3D = null
	var swifts: Array[Dictionary] = []
	var _visitor: Node
	var _foot := Vector3.ZERO
	var _has_foot := false
	var _climb := PackedFloat32Array()
	var _last_t := 0.0
	var _last_transforms: Array[Transform3D] = []
	var _last_custom: Array[Color] = []
	var _sim_time: float = 0.0

	func _ready() -> void:
		_visitor = get_node_or_null("/root/WorldState")
		_update_flock(_sim_time)

	func _process(delta: float) -> void:
		if not is_visible_in_tree():
			return
		var vp: Viewport = get_viewport()
		if vp != null and not swifts.is_empty():
			var cam: Camera3D = vp.get_camera_3d()
			if cam != null:
				var ref_orbit: Vector3 = swifts[0]["orbit"]
				var ref_r: float = float(swifts[0]["radius"])
				var vis_r: float = 260.0 + ref_r + 24.0
				if cam.global_position.distance_squared_to(to_global(ref_orbit)) > vis_r * vis_r:
					return
		_sim_time += delta
		_update_flock(_sim_time)

	func step_simulation(delta: float) -> void:
		_sim_time += delta
		_update_flock(_sim_time)

	func set_simulation_time(t: float) -> void:
		_sim_time = t
		_update_flock(_sim_time)

	func get_draw_call_count() -> int:
		return 1 if (mmi != null and mm != null and mm.instance_count > 0) else 0

	func get_triangle_count_per_instance() -> int:
		return PainterlyButterfliesRestorer._swift_tri_count

	func get_instance_positions() -> PackedVector3Array:
		var pts := PackedVector3Array()
		pts.resize(_last_transforms.size())
		for i in range(_last_transforms.size()):
			pts[i] = _last_transforms[i].origin
		return pts

	func get_instance_transforms() -> Array[Transform3D]:
		return _last_transforms

	func get_instance_custom_data_list() -> Array[Color]:
		return _last_custom

	func _update_flock(t: float) -> void:
		if mm == null or swifts.is_empty():
			return
		if _last_transforms.size() != swifts.size():
			_last_transforms.resize(swifts.size())
			_last_custom.resize(swifts.size())
		var dt := clampf(t - _last_t, 0.0, 0.1)
		_last_t = t
		if _climb.size() != swifts.size():
			_climb.resize(swifts.size())
		if is_inside_tree() and is_instance_valid(_visitor):
			_foot = to_local(_visitor.get("player_position") as Vector3)
			_has_foot = true
		for i in range(swifts.size()):
			var sw: Dictionary = swifts[i]
			var orbit_c: Vector3 = sw["orbit"]
			var orbit_r: float = maxf(2.0, float(sw["radius"]))
			var phase0: float = float(sw["phase0"])
			var turn: float = float(sw["turn"])
			var wing_phase: float = float(sw["wing_phase"])
			var sc: float = float(sw["scale"])
			var tempo: float = float(sw["tempo"])

			# Exact `seaSwifts.ts:51-57` elliptical wheeling trajectory & dynamic bank!
			var a: float = t * turn + phase0 + 0.085 * sin(0.83 * t + wing_phase)
			var wheel: float = sin(2.0 * a + wing_phase)
			var wheel_amp: float = float(sw["wheel_amp"])
			var pos := orbit_c + Vector3(cos(a) * orbit_r, wheel_amp * wheel, 0.68 * sin(a) * orbit_r)

			# Break from the low pass in sequence. A fast climb and slower
			# glide back prevent popping when the player crosses the flight path.
			var last := _climb[i]
			var distance2 := pos.distance_squared_to(_foot)
			var alert := 1.0 - smoothstep(10.0, 56.25, distance2) if _has_foot else 0.0
			var rise := move_toward(last, alert, dt * (1.65 if alert > last else 0.43))
			_climb[i] = rise
			pos.y += 2.20 * rise
			var pitch := (rise - last) * 2.20 / maxf(dt * orbit_r * absf(turn), 0.001)
			var turn_sign: float = 1.0 if turn >= 0.0 else -1.0
			var fwd := Vector3(
				-sin(a) * turn_sign,
				(2.0 * wheel_amp * cos(2.0 * a + wing_phase) / orbit_r) * turn_sign + clampf(pitch, -0.26, 0.61),
				0.68 * cos(a) * turn_sign
			).normalized()
			var right: Vector3 = Vector3(fwd.z, 0.0, -fwd.x).normalized()
			if right.length_squared() < 1e-5:
				right = Vector3.RIGHT
			var up: Vector3 = fwd.cross(right).normalized()
			# Positive roll around +fwd lifts outer +right wing and dips inner wing into the turn!
			var bank: float = (0.34 - 0.21 * wheel + rise * 0.22) * turn_sign

			# Local +Z = forward, +X = right, +Y = up (matches `seaSwifts.ts:65-66`)
			var basis := Basis(right, up, fwd).rotated(fwd, bank).scaled_local(Vector3(sc, sc, sc))
			var tf := Transform3D(basis, pos)
			var cust := Color(wing_phase, bank, float(sw["effort_bias"]), tempo)
			mm.set_instance_transform(i, tf)
			mm.set_instance_custom_data(i, cust)
			_last_transforms[i] = tf
			_last_custom[i] = cust


# ==============================================================================
# PUBLIC RESTORATION FACTORY API
# ==============================================================================

static func _species_order_for_biome(biome_id: String) -> Array[int]:
	var key: String = biome_id.strip_edges().to_lower()
	if key.find("arch") >= 0 or key.find("silver") >= 0 or key.find("grotto") >= 0 or key.find("waterfall") >= 0:
		return [3, 5, 2, 1, 0, 4, 3, 5]  # Sakura, Emerald, Morpho, Swallowtail, Monarch, Moon-Moth
	if key.find("deep") >= 0 or key.find("tidal") >= 0 or key.find("dusk") >= 0:
		return [0, 4, 3, 2, 1, 5, 0, 4]  # Monarch gold, Moon-Moth twilight, Sakura, Morpho, Swallowtail
	if key.find("sky") >= 0 or key.find("cloud") >= 0:
		return [2, 1, 5, 0, 3, 4, 2, 1]  # Morpho azure, Cream Swallowtail, Emerald, Monarch
	if key.find("mirror") >= 0 or key.find("cavern") >= 0 or key.find("sanctuary") >= 0:
		return [2, 4, 3, 5, 1, 0, 2, 4]  # Luminous Morpho, Moon-Moth, Sakura, Emerald
	# Default `"start"` / meadow / town: exact 1:1 balanced `butterflies.ts` 6-species cycle!
	return [0, 1, 2, 3, 4, 5]


static var _meadow_wing_mesh: ArrayMesh
static var _meadow_material: ShaderMaterial


static func _painted_wings() -> ArrayMesh:
	if _meadow_wing_mesh == null:
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = PackedVector3Array([Vector3(-1,-1,0),Vector3(-1,1,0),Vector3(0,-1,0),Vector3(0,1,0),Vector3(1,-1,0),Vector3(1,1,0)])
		arrays[Mesh.ARRAY_INDEX] = PackedInt32Array([0,2,1,1,2,3,2,4,3,3,4,5])
		_meadow_wing_mesh = ArrayMesh.new()
		_meadow_wing_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return _meadow_wing_mesh


static func create_butterfly_flock(
	center: Vector3,
	count: int = 24,
	radius: float = 16.0,
	flower_anchors: PackedVector3Array = PackedVector3Array(),
	biome_id: String = "start"
) -> Node3D:
	## 1:1 Restoration of `painterly/butterflies.ts`!
	## Returns a `ButterflyFlockNode` (`Node3D`) with 1 single batched `MultiMeshInstance3D` (`1` Draw Call):
	##   - Sculpted 3D 4-wing butterflies (172 tris < 200 budget)
	##   - Exact 6-species painted wing patterns & GPU dihedral wingbeat (`painterly_butterfly_wing.gdshader`)
	##   - Organic figure-8 fluttering, banking, flower-patch hovering, perching pauses & player scatter
	##   - Guaranteed anti-ground-clipping floor across overworld terrain, plazas, Sky City & sanctuaries!
	var flock := ButterflyFlockNode.new()
	flock.name = "PainterlyButterflyFlock"
	flock.flock_center = center
	flock.flock_radius = maxf(2.0, radius)
	flock.biome_id = biome_id
	flock.reference_floor_y = center.y

	if count <= 0:
		return flock

	var rng := RandomNumberGenerator.new()
	rng.seed = int(absf(center.x * 131.0 + center.z * 73.0 + center.y * 19.0)) + count * 37 + 2026

	var species_cycle: Array[int] = _species_order_for_biome(biome_id)
	var has_anchors: bool = flower_anchors.size() > 0
	flock.meadow_wings = has_anchors

	# Pair adjacent butterflies (`butterflies.ts:10` members=2) around flower stands for organic courtship dances!
	var pair_count: int = (count + 1) / 2
	var pair_homes: Array[Vector3] = []
	var pair_alts: Array[Vector3] = []
	var pair_species: Array[int] = []

	for p_idx in range(pair_count):
		var home_p: Vector3
		var alt_p: Vector3
		if has_anchors:
			var a_idx: int = (p_idx * 7 + rng.randi_range(0, flower_anchors.size() - 1)) % flower_anchors.size()
			home_p = flower_anchors[a_idx]
			# Pick a nearby companion flower stand within ~4.5m if available
			var best_alt: Vector3 = home_p
			var best_d2: float = 1e12
			for k in range(mini(flower_anchors.size(), 16)):
				var cand: Vector3 = flower_anchors[(a_idx + 1 + k) % flower_anchors.size()]
				var d2: float = home_p.distance_squared_to(cand)
				if d2 > 0.45 and d2 < best_d2 and d2 < 28.0:
					best_d2 = d2
					best_alt = cand
			alt_p = best_alt
		else:
			# Even golden-angle spiral distribution so close-up views & gardens ALWAYS showcase fluttering butterflies!
			var frac: float = (float(p_idx) + 0.5) / float(maxi(1, pair_count))
			var ang: float = float(p_idx) * 2.3999632 + rng.randf_range(-0.25, 0.25)
			var dist: float = sqrt(frac) * (flock.flock_radius * 0.86)
			home_p = Vector3(
				center.x + cos(ang) * dist,
				center.y + rng.randf_range(0.18, 0.42),
				center.z + sin(ang) * dist
			)
			var alt_ang: float = ang + rng.randf_range(0.45, 1.35)
			var alt_r: float = minf(flock.flock_radius * 0.88, maxf(1.2, dist + rng.randf_range(-2.2, 2.2)))
			alt_p = Vector3(
				center.x + cos(alt_ang) * alt_r,
				center.y + rng.randf_range(0.20, 0.48),
				center.z + sin(alt_ang) * alt_r
			)
		pair_homes.append(home_p)
		pair_alts.append(alt_p)
		pair_species.append(species_cycle[p_idx % species_cycle.size()])

	var min_bound := Vector3(1e9, 1e9, 1e9)
	var max_bound := Vector3(-1e9, -1e9, -1e9)

	for i in range(count):
		var p_idx: int = i / 2
		var is_partner: bool = (i % 2) == 1
		var base_home: Vector3 = pair_homes[p_idx]
		var alt_home: Vector3 = pair_alts[p_idx]
		if is_partner and flock.meadow_wings:
			base_home = alt_home
		elif is_partner:
			var jitter_a: float = rng.randf_range(0.0, TAU)
			var jitter_r: float = rng.randf_range(0.22, 0.65)
			base_home += Vector3(cos(jitter_a) * jitter_r, rng.randf_range(0.02, 0.14), sin(jitter_a) * jitter_r)

		# Ensure full 6-species diversity even in small flocks (count >= 6 guarantees all 6 species present!)
		var sp_id: int = pair_species[p_idx]
		if count <= 12:
			sp_id = species_cycle[i % species_cycle.size()]

		var sz: float = rng.randf()
		# Half-wingspan 0.114..0.158m (full wingspan 23..32cm: jewel-like Skyvale readability without giant cartoon look!)
		var wing_scale: float = 0.097 + 0.046 * sz if flock.meadow_wings else 0.114 + 0.044 * sz
		var wander_r: float = minf(2.45, maxf(1.05, flock.flock_radius * 0.24)) * (0.80 + 0.40 * rng.randf())
		var perch_pad: float = rng.randf_range(0.18, 0.40)
		var floor_y: float = (base_home.y - 0.12) if has_anchors else center.y

		flock.instances.append({
			"home": base_home,
			"alt_home": alt_home,
			"has_flower_anchor": has_anchors,
			"floor_y": floor_y,
			"perch_pad": perch_pad,
			"species": sp_id,
			"seed_x": rng.randf(),
			"seed_y": rng.randf(),
			"seed_z": sz,
			"seed_w": rng.randf(),
			"phase_seed": rng.randf(),
			"scale": wing_scale,
			"tempo": rng.randf_range(0.84, 1.20),
			"wander_r": wander_r,
			"rest_yaw": rng.randf_range(0.0, TAU),
		})

		min_bound = min_bound.min(base_home - Vector3(wander_r + 1.5, 1.0, wander_r + 1.5))
		max_bound = max_bound.max(base_home + Vector3(wander_r + 1.5, 3.2, wander_r + 1.5))

	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = _painted_wings() if flock.meadow_wings else get_butterfly_mesh()
	mm.instance_count = count
	flock.mm = mm

	var mmi := MultiMeshInstance3D.new()
	mmi.name = "ButterflyFlockMultiMesh"
	mmi.multimesh = mm
	if flock.meadow_wings:
		if _meadow_material == null:
			_meadow_material = ShaderMaterial.new()
			_meadow_material.shader = preload("res://shaders/painterly_meadow_butterfly.gdshader")
		mmi.material_override = _meadow_material
	else:
		mmi.material_override = get_butterfly_material()
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Visual layer 4 (bit 3): crisp in main camera, excluded from planar water reflection pass for mobile perf!
	mmi.layers = 4
	mmi.visibility_range_end = 72.0
	mmi.custom_aabb = AABB(min_bound, (max_bound - min_bound).max(Vector3(4.0, 4.0, 4.0)))
	flock.mmi = mmi
	flock.add_child(mmi)

	# Populate frame-0 transforms immediately so headless inspection works even before _ready()!
	flock._update_flock(0.0)
	return flock


static func create_sea_swift_flock(
	center: Vector3,
	count: int = 14,
	radius: float = 42.0,
	altitude: float = 14.0
) -> Node3D:
	## 1:1 Restoration of `painterly/seaSwifts.ts`!
	## Returns a `SeaSwiftFlockNode` (`Node3D`) with 1 single batched `MultiMeshInstance3D` (`1` Draw Call):
	##   - Crescent swept-wing & forked-tail swift mesh
	##   - Exact 2-joint shoulder/wrist GPU wingbeat & crescent glide pauses (`painterly_butterfly_wing.gdshader`)
	##   - Two graceful counter-wheeling altitude tiers across the harbor/bay sky!
	var flock := SeaSwiftFlockNode.new()
	flock.name = "PainterlySeaSwiftFlock"
	if count <= 0:
		return flock

	var safe_r: float = maxf(6.0, radius)
	var base_y: float = center.y + altitude
	var primary_count: int = maxi(1, int(ceil(float(count) * 0.58)))
	var secondary_count: int = count - primary_count

	var specs: Array[Array] = [
		[Vector3(center.x - safe_r * 0.08, base_y, center.z - safe_r * 0.05), safe_r * 0.78, 0.26, primary_count, 1.15, 1.25],
	]
	if secondary_count > 0:
		specs.append([
			Vector3(center.x + safe_r * 0.10, base_y + 3.2, center.z + safe_r * 0.08),
			safe_r * 0.94,
			-0.22,
			secondary_count,
			1.05,
			-1.32,
		])

	return _populate_swift_flock(flock, specs)


static func create_sea_swift_multi_orbit(
	orbit_specs: Array[Array],
	batch_name: String = "PainterlySeaSwiftFlock"
) -> Node3D:
	## Multi-sub-orbit drop-in helper matching `[Vector3 center, float radius, float speed, int count, float scale]`
	## (1 single batched `MultiMeshInstance3D` = `1` Draw Call!).
	var flock := SeaSwiftFlockNode.new()
	flock.name = batch_name
	if orbit_specs.is_empty():
		return flock
	var norm_specs: Array[Array] = []
	for idx in range(orbit_specs.size()):
		var sp: Array = orbit_specs[idx]
		var c: Vector3 = sp[0]
		var r: float = float(sp[1])
		var spd: float = float(sp[2])
		var cnt: int = int(sp[3])
		var sc: float = float(sp[4]) if sp.size() > 4 else 1.12
		var ph: float = 1.25 - float(idx) * 1.85
		norm_specs.append([c, r, spd, cnt, sc, ph])
	return _populate_swift_flock(flock, norm_specs)


static func _populate_swift_flock(flock: SeaSwiftFlockNode, specs: Array[Array]) -> Node3D:
	var min_bound := Vector3(1e9, 1e9, 1e9)
	var max_bound := Vector3(-1e9, -1e9, -1e9)

	for sp in specs:
		var c: Vector3 = sp[0]
		var r: float = maxf(4.0, float(sp[1]))
		var turn: float = float(sp[2])
		var cnt: int = maxi(0, int(sp[3]))
		var base_sc: float = float(sp[4])
		var base_phase: float = float(sp[5])
		var wheel_amp: float = clampf(r * 0.065, 1.10, 1.95)
		var radial_jitter: float = minf(3.8, r * 0.14)

		for i in range(cnt):
			# Exact `seaSwifts.ts:30-31` staggered altitude ribbon, trailing phase & individual wing tempo!
			var tier_y: float = fmod(float(i), 6.0) * 0.72
			var orbit_c := Vector3(c.x, c.y + tier_y, c.z)
			var inst_r: float = maxf(3.0, r + sin(float(i) * 2.6) * radial_jitter)
			var phase0: float = base_phase - 0.23 * float(i)
			var wing_phase: float = float(i) * 3.74 + base_phase
			var sc: float = base_sc * (0.86 + 0.14 * cos(float(i) * 2.3))

			flock.swifts.append({
				"orbit": orbit_c,
				"radius": inst_r,
				"phase0": phase0,
				"turn": turn,
				"wing_phase": wing_phase,
				"scale": sc,
				"wheel_amp": wheel_amp,
				"effort_bias": float(i) * 0.91,
				"tempo": 0.92 + 0.16 * sin(float(i) * 1.7),
			})

			var ext := Vector3(inst_r + 2.5, wheel_amp + 4.8, inst_r * 0.72 + 2.5)
			min_bound = min_bound.min(orbit_c - ext)
			max_bound = max_bound.max(orbit_c + ext)

	var total: int = flock.swifts.size()
	if total <= 0:
		return flock

	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = get_sea_swift_mesh()
	mm.instance_count = total
	flock.mm = mm

	var mmi := MultiMeshInstance3D.new()
	mmi.name = "SeaSwiftFlockMultiMesh"
	mmi.multimesh = mm
	mmi.material_override = get_sea_swift_material()
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Visual layer 1: crisp in main camera AND reflected in harbor/mirror water!
	mmi.layers = 1
	mmi.visibility_range_end = 260.0
	mmi.custom_aabb = AABB(min_bound, (max_bound - min_bound).max(Vector3(10.0, 6.0, 10.0)))
	flock.mmi = mmi
	flock.add_child(mmi)

	flock._update_flock(0.0)
	return flock
