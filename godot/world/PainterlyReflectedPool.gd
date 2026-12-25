class_name PainterlyReflectedPool
extends MeshInstance3D
## 1:1 Port of `src/world/render/painterly/reflectedPool.ts` (137 lines, read-only source).
## PaintedLunarPool (mirror scene) & PaintedGrottoLagoon (grotto scene): a true-reflection pool
## driven by `painterly_reflected_pool.gdshader`. Planar reflection comes from PlanarReflectionRig's
## additive LOCAL pool mode (`create_local_pool_reflection`): a dedicated half-resolution mirrored
## SubViewport refreshed on a reduced cadence, so the K01 main harbor reflection is never touched.
##
## Pure geometry constants & SDF helpers below mirror the TypeScript exactly and are unit-tested
## by `tests/run_core_tests.gd` Suite 12.

# --- reflectedPool.ts:9-15 (grotto scene) ---
const GROTTO_RILLS_Z_POS := 18.6
const GROTTO_RILLS_Z_NEG := -17.7
const GROTTO_RILLS_LIP := 17.9
const GROTTO_RILLS_FOOT := 14.1
const GROTTO_RILLS_HEIGHT := 10.75
const GROTTO_LEVEL := -2.2
## [centre_z, half_depth_x_extent, half_width_unused, unused] per GROTTO_COURTS
const GROTTO_COURTS: Array = [
	[0.0, 38.0, 15.5, 13.5, 0.0],
	[0.0, 1.0, 15.5, 11.8, 0.32],
	[0.0, -40.0, 17.5, 15.8, 0.85],
]
const GROTTO_HALF_WIDTH := 17.65
const GROTTO_RADIUS := 1.42
const GROTTO_DEPTHS: Array = [13.85, 11.90, 15.87]

# --- mirrorCauseway.ts:5-14,37 (lunar scene) ---
const LUNAR_LEVEL := -0.065
const LUNAR_BED_TOP := -0.20
const LUNAR_DEPTH := LUNAR_LEVEL - LUNAR_BED_TOP  # 0.135
## [start_z, end_z, half_width] per mirrorCauseway.ts `bays`
const LUNAR_BAYS: Array = [
	[-55.0, -30.0, 14.5],
	[-30.0, -28.0, 8.8],
	[-28.0, -8.0, 13.5],
	[-8.0, 34.0, 8.8],
	[34.0, 51.0, 14.5],
]
const LUNAR_POOL_RADIUS := 125.0

# --- reflectedPool.ts:60-62 (scene palettes; strict painterly teal/blue family) ---
const GROTTO_SHALLOW := Color(35/255.0, 135/255.0, 134/255.0)
const GROTTO_DEEP := Color(8/255.0, 45/255.0, 67/255.0)
const GROTTO_MOON := Color(184/255.0, 244/255.0, 255/255.0)
const LUNAR_SHALLOW := Color(71/255.0, 131/255.0, 144/255.0)
const LUNAR_DEEP := Color(35/255.0, 60/255.0, 98/255.0)
const LUNAR_MOON := Color(156/255.0, 186/255.0, 237/255.0)
const DEEP_INK := Color(0.045, 0.082, 0.185)  # reflectedPool.ts:89 far fallback (lunar)
const GROTTO_DEEP_INK := Color(0.022, 0.105, 0.135)  # reflectedPool.ts:89 (grotto)

const SHADER_PATH := "res://shaders/painterly_reflected_pool.gdshader"
## Local reflection buffer: half-resolution (source 768x432 normal / 320x180 low-spec scaled to Godot budget)
const LOCAL_REFLECTION_SIZE := Vector2i(384, 216)
const LOCAL_REFLECTION_INTERVAL := 2  # refresh every N frames (30 Hz at 60 fps)
const LOCAL_REFLECTION_FAR := 110.0
const LOCAL_REFLECTION_MAX_DIST := 160.0


# ==============================================================================
# Pure logic (1:1 mirrors of the TypeScript constants & shader SDFs — unit tested)
# ==============================================================================

static func grotto_lamps() -> Array:
	## reflectedPool.ts:22-23 GROTTO_LAMPS: [rx*0.64, z + (z > 15 ? -rz : rz)*0.76]
	var out: Array = []
	for c in GROTTO_COURTS:
		var z: float = float(c[1])
		var rx: float = float(c[2])
		var rz: float = float(c[3])
		out.append([rx * 0.64, z + (-rz if z > 15.0 else rz) * 0.76])
	return out


static func reflection_resolution(low_spec: bool, review_session: bool = false) -> int:
	## reflectedPool.ts:51 — lowSpec 320, review session 1024, otherwise 768.
	if low_spec:
		return 320
	return 1024 if review_session else 768


static func quay_distance(px: float, pz: float, extent: float,
		half_width: float = GROTTO_HALF_WIDTH, radius: float = GROTTO_RADIUS) -> float:
	## reflectedPool.ts:36-39 quayDistance — rounded-rect quay SDF (x half-width, z extent).
	var dx := absf(px) - half_width + radius
	var dz := absf(pz) - extent + radius
	var dc := Vector2(maxf(dx, 0.0), maxf(dz, 0.0))
	return dc.length() + minf(maxf(dx, dz), 0.0) - radius


static func court_depth(px: float, pz: float,
		courts: Array = GROTTO_COURTS, depths: Array = GROTTO_DEPTHS,
		half_width: float = GROTTO_HALF_WIDTH, radius: float = GROTTO_RADIUS) -> float:
	## reflectedPool.ts:42-46 courtDepth — min over courts, mapped to [0.065, 2.6] water depth.
	var d: float = 100.0
	for i in range(courts.size()):
		var c: Array = courts[i]
		var cz: float = float(c[1])
		var extent: float = depths[i] if i < depths.size() else float(c[3])
		d = minf(d, quay_distance(px, pz - cz, extent, half_width, radius))
	return lerpf(0.065, 2.6, _smoothstep(-0.12, 3.2, d))


static func lunar_shore(px: float, pz: float, bays: Array = LUNAR_BAYS) -> float:
	## mirrorCauseway.ts:19-24 lunarShore — min over bays of max(|x|-half, |z-c|-span).
	var edge: float = 1000.0
	for b in bays:
		var start: float = float(b[0])
		var end: float = float(b[1])
		var half: float = float(b[2])
		edge = minf(edge, maxf(absf(px) - half, absf(pz - (start + end) * 0.5) - (end - start) * 0.5))
	return edge


static func rill_impact_reach(px: float, pz: float) -> float:
	## reflectedPool.ts:100-101 — jets at (±GROTTO_RILLS_FOOT, z_pos / z_neg), y-squashed reach.
	var jet := Vector2(absf(px) - GROTTO_RILLS_FOOT, pz - (GROTTO_RILLS_Z_POS if pz > 0.0 else GROTTO_RILLS_Z_NEG))
	return Vector2(jet.x, jet.y * 0.58).length()


static func grotto_impact_active(px: float, pz: float) -> bool:
	## reflectedPool.ts:101 — `if (reach < 4.2)` foam zones.
	return rill_impact_reach(px, pz) < 4.2


static func _smoothstep(edge0: float, edge1: float, x: float) -> float:
	var t := clampf((x - edge0) / (edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


# ==============================================================================
# Instance builder
# ==============================================================================

static func build(variant: String = "grotto", opts: Dictionary = {}) -> PainterlyReflectedPool:
	## Constructs a reflected pool node. `variant`: "grotto" (PaintedGrottoLagoon) or
	## "lunar" (PaintedLunarPool). Opts: size (Vector2 for grotto plane / radius for lunar),
	## courts (Array of [cz, extent] overrides), rill_impacts (Array of [x, z, radius]),
	## water_y override, low_spec flag, with_local_reflection (default true).
	var pool := PainterlyReflectedPool.new()
	pool.name = "GrottoLagoon" if variant == "grotto" else "LunarPool"
	var grotto: bool = variant == "grotto"

	var mat := ShaderMaterial.new()
	mat.shader = load(SHADER_PATH) as Shader
	mat.render_priority = 0
	mat.set_shader_parameter("grotto_mode", grotto)
	if grotto:
		mat.set_shader_parameter("shallow_color", GROTTO_SHALLOW)
		mat.set_shader_parameter("deep_color", GROTTO_DEEP)
		mat.set_shader_parameter("deep_ink", GROTTO_DEEP_INK)
		mat.set_shader_parameter("half_width", float(opts.get("half_width", GROTTO_HALF_WIDTH)))
		mat.set_shader_parameter("quay_radius", float(opts.get("quay_radius", GROTTO_RADIUS)))
		# Courts: [centre_z, half-depth extent, _unused, active]
		var courts: Array = opts.get("courts", [])
		var court_uniforms: Array = []
		for i in range(4):
			if i < courts.size():
				var c: Array = courts[i]
				court_uniforms.append(Vector4(float(c[0]), float(c[1]), 0.0, 1.0))
			else:
				court_uniforms.append(Vector4(0.0, 1.0, 0.0, 0.0))
		mat.set_shader_parameter("courts", court_uniforms)
		# Rill impact foam zones: [x, z, fade_radius, active]
		var impacts: Array = opts.get("rill_impacts", [])
		var impact_uniforms: Array = []
		for i in range(4):
			if i < impacts.size():
				var im: Array = impacts[i]
				impact_uniforms.append(Vector4(float(im[0]), float(im[1]), float(im[2]), 1.0))
			else:
				impact_uniforms.append(Vector4(0.0, 0.0, 4.2, 0.0))
		mat.set_shader_parameter("rill_impacts", impact_uniforms)
	else:
		mat.set_shader_parameter("shallow_color", LUNAR_SHALLOW)
		mat.set_shader_parameter("deep_color", LUNAR_DEEP)
		mat.set_shader_parameter("deep_ink", DEEP_INK)
		mat.set_shader_parameter("lunar_depth", float(opts.get("lunar_depth", LUNAR_DEPTH)))
		mat.set_shader_parameter("pool_radius", float(opts.get("pool_radius", LUNAR_POOL_RADIUS)))
		var bays_uniforms: Array = []
		var bays_override: Array = opts.get("lunar_bays", LUNAR_BAYS)
		for i in range(5):
			if i < bays_override.size():
				var b: Array = bays_override[i]
				bays_uniforms.append(Vector4(float((float(b[0]) + float(b[1])) * 0.5), (float(b[1]) - float(b[0])) * 0.5, float(b[2]), 1.0))
			else:
				bays_uniforms.append(Vector4(0.0, 1.0, 1.0, 0.0))
		mat.set_shader_parameter("lunar_bays", bays_uniforms)
	mat.set_shader_parameter("use_planar_reflection", false)
	mat.set_shader_parameter("reflection_flip_x", true)
	mat.set_shader_parameter("reflection_tex", null)
	# Court/rill/bay constants stay pool-local (source-faithful); the shader subtracts
	# the pool centre from world XZ. Callers pass the pool's world XZ placement here.
	mat.set_shader_parameter("pool_center_xz", opts.get("center_xz", Vector2.ZERO) as Vector2)

	if grotto:
		var plane := PlaneMesh.new()
		var size: Vector2 = opts.get("size", Vector2(46.0, 26.0))
		plane.size = size
		plane.subdivide_width = 24
		plane.subdivide_depth = 24
		pool.mesh = plane
	else:
		var disc := CylinderMesh.new()
		disc.top_radius = float(opts.get("radius", LUNAR_POOL_RADIUS))
		disc.bottom_radius = float(opts.get("radius", LUNAR_POOL_RADIUS))
		disc.height = 0.02
		disc.radial_segments = 64
		pool.mesh = disc
	pool.material_override = mat
	pool.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

	# Register only after entering the tree, with the final node name and transform.
	pool._use_local = bool(opts.get("with_local_reflection", true))
	pool._grotto_variant = grotto
	return pool


var _use_local := true
var _rig: Node = null
var _rig_pool_id := ""
var _grotto_variant := true


func _attach_local_reflection(grotto: bool, material: Material = null) -> void:
	_grotto_variant = grotto
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null or tree.root == null:
		return
	# The rig lives under the main scene (Window -> Main -> PlanarReflectionRig),
	# so search recursively like SanctuaryManager._find_scene_node does.
	_rig = tree.root.find_child("PlanarReflectionRig", true, false)
	if _rig == null and tree.current_scene != null:
		_rig = tree.current_scene.find_child("PlanarReflectionRig", true, false)
	if _rig == null or not _rig.has_method("create_local_pool_reflection"):
		return
	_rig_pool_id = name + "_LocalPool"
	var water_y := global_position.y
	_rig.call("create_local_pool_reflection", _rig_pool_id, water_y,
		LOCAL_REFLECTION_SIZE, LOCAL_REFLECTION_INTERVAL, LOCAL_REFLECTION_FAR,
		LOCAL_REFLECTION_MAX_DIST, material)


func _enter_tree() -> void:
	set_process(_use_local)
	if _use_local and _rig_pool_id == "":
		_attach_local_reflection(_grotto_variant, material_override)


func _exit_tree() -> void:
	if _rig_pool_id != "" and is_instance_valid(_rig):
		_rig.call("release_local_pool", _rig_pool_id, material_override)
	_rig_pool_id = ""
	_rig = null


func _process(_delta: float) -> void:
	if _rig != null and _rig_pool_id != "" and is_inside_tree():
		if not _rig.has_method("set_local_pool_world_origin"):
			return
		_rig.call("set_local_pool_world_origin", _rig_pool_id, global_position)