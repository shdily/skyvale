class_name SanctuaryGreenhouse
extends Node3D
## 5th Sanctuary Cell: 「晴岚花房」 (amber-greenhouse) at y = -1220.0.
## Sunlit botanical glass conservatory sanctuary for Godot 4.8 Forward Mobile:
##   - Warm golden limestone colonnade, arched conservatory ribs & translucent sunlit glass barrel vault + apse dome.
##   - Hand-dressed beveled golden-travertine nave & radial botanical mosaic rotunda (`PainterlyPavingRestorer`).
##   - Twin glowing golden-aqua irrigation water canals (`PlanarReflectionRig` layer 2) + 3 arched stone footbridges.
##   - Luminous amber flowerbeds, emerald ferns, rock lilies, ornamental conservatory trees & fluttering butterflies.
##   - Breakable Amber-Vine Crystal Barrier (Assist Q / F), 3-mode interactive 「数据增广温床」 Dais,
##     Elite Guardian 「琥珀花冠兽」 (`sanctuary-elite-greenhouse`), and Return / Victory Portals.
##   - Mobile-first batched geometry (~38 DC, well below <160 DC cap), <=2 OmniLight3D, 100% Jolt 3D collisions.

signal exit_requested(actor: Node3D)
signal barrier_broken()
signal augmentation_mode_changed(mode_idx: int, detail: Dictionary)

const CELL_ORIGIN := Vector3(0.0, -1220.0, 0.0)
const SANCTUARY_ID: String = "amber-greenhouse"
const WATER_LOCAL_Y: float = -0.22

const RECOMMENDED_HERO_LOCAL := Vector3(-1.45, 0.08, -17.2)
const RECOMMENDED_COMPANION_LOCAL := Vector3(0.42, 0.24, -17.8)
const RECOMMENDED_CAM_LOCAL := Vector3(0.0, 3.55, -7.2)
const RECOMMENDED_LOOK_LOCAL := Vector3(0.0, 3.40, -42.0)
const RECOMMENDED_FOV: float = 58.0

var _built: bool = false
var _active: bool = false
var _time: float = 0.0

var _canal_water_mat: Material = null
var _victory_portal: Node3D = null
var _boss_actor: WorldEnemy = null
var _portal_rings: Array[MeshInstance3D] = []

# Breakable Assist Amber-Vine Crystal Barrier
var _barrier_root: Node3D = null
var _barrier_collider: CollisionShape3D = null
var _barrier_shards: Array[Dictionary] = []
var _barrier_broken: bool = false

# 3-Mode 「数据增广温床」 Interactive Dais (6 orbiting luminous blossom specimens)
var _aug_mode_idx: int = 1
var _aug_label: Label3D = null
var _aug_core_mat: StandardMaterial3D = null
var _aug_specimens: Array[Node3D] = []
var _aug_specimen_mats: Array[StandardMaterial3D] = []
var _aug_ring: MeshInstance3D = null

# Warm sunlight lights (strictly <= 2 shadowless OmniLight3Ds!)
var _lights: Array[OmniLight3D] = []
var _light_base_energy: Array[float] = []


class GreenhouseInteractable extends Node3D:
	var prompt_dict: Dictionary = {}
	var interact_radius: float = 4.6
	var active_flag: bool = true
	var on_interact_cb: Callable = Callable()

	func _ready() -> void:
		add_to_group("interactable")

	func get_interact_radius() -> float:
		return interact_radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.3, 0.0)

	func is_interactable_active() -> bool:
		return active_flag and visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return prompt_dict

	func interact(actor: Node3D) -> void:
		if on_interact_cb.is_valid():
			on_interact_cb.call(actor)


func _ws() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null


func _gd() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GameData") if (tree != null and tree.root != null) else null


func _ready() -> void:
	position = CELL_ORIGIN
	add_to_group("sanctuary_greenhouse")
	build_greenhouse()


func _exit_tree() -> void:
	_portal_rings.clear()
	_barrier_shards.clear()
	_aug_specimens.clear()
	_aug_specimen_mats.clear()
	_lights.clear()
	_light_base_energy.clear()


func is_active() -> bool:
	return _active


func set_active(enable: bool) -> void:
	_active = enable
	visible = enable
	process_mode = Node.PROCESS_MODE_INHERIT if enable else Node.PROCESS_MODE_DISABLED


func get_spawn_world_position() -> Vector3:
	return CELL_ORIGIN + Vector3(0.0, 0.45, 3.2)


func get_water_world_y() -> float:
	return CELL_ORIGIN.y + WATER_LOCAL_Y


func get_water_material() -> Material:
	return _canal_water_mat


func get_victory_portal() -> Node3D:
	return _victory_portal


func activate_victory_portal() -> void:
	if _victory_portal != null and is_instance_valid(_victory_portal):
		_victory_portal.visible = true
		if _victory_portal is GreenhouseInteractable:
			(_victory_portal as GreenhouseInteractable).active_flag = true


static func get_shot_camera_config() -> Dictionary:
	return {
		"sanctuary_id": SANCTUARY_ID,
		"cell_origin": CELL_ORIGIN,
		"camera_pos": CELL_ORIGIN + RECOMMENDED_CAM_LOCAL,
		"look_target": CELL_ORIGIN + RECOMMENDED_LOOK_LOCAL,
		"fov": RECOMMENDED_FOV,
		"hero_pos": CELL_ORIGIN + RECOMMENDED_HERO_LOCAL,
		"companion_pos": CELL_ORIGIN + RECOMMENDED_COMPANION_LOCAL,
		"water_world_y": CELL_ORIGIN.y + WATER_LOCAL_Y,
	}


# ==============================================================================
# Safe Painterly Material Helpers
# ==============================================================================

func _call_factory_mat(method_name: String, args: Array) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var script_res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if script_res is GDScript:
			for m in (script_res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == method_name:
					var param_list: Array = m.get("args", []) as Array
					var call_args: Array = args.slice(0, mini(args.size(), param_list.size()))
					var mat: Variant = script_res.callv(method_name, call_args)
					if mat is Material:
						return mat as Material
					break
	return null


func _make_cut_stone_mat(tint: Color, surface: String = "wall", waterline: float = -9999.0) -> Material:
	var cs: Material = _call_factory_mat("create_cut_stone_material", [tint, surface, waterline])
	if cs != null:
		return cs
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.78
	return fb


func _make_joinery_mat(tint: Color, kind: String = "bronze") -> Material:
	var jm: Material = _call_factory_mat("create_joinery_material", [tint, kind, get_water_world_y()])
	if jm != null:
		return jm
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.metallic = 0.72 if kind == "bronze" else 0.0
	fb.roughness = 0.30 if kind == "bronze" else 0.75
	return fb


func _make_crystal_mat(core_col: Color, rim_col: Color, energy: float = 0.72, speed: float = 1.5) -> Material:
	return PainterlyMaterialFactory.create_crystal_material(core_col, rim_col, minf(energy, 0.80), speed)


func _make_godray_mat(tint: Color) -> Material:
	var gm: Material = _call_factory_mat("create_godray_material", [tint])
	if gm != null:
		return gm
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.emission_enabled = true
	fb.emission = Color(tint.r, tint.g, tint.b)
	fb.emission_energy_multiplier = 0.95
	fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fb.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	fb.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	fb.cull_mode = BaseMaterial3D.CULL_DISABLED
	fb.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	return fb


func _make_glow_mat(col: Color, energy: float = 2.2, alpha: float = 1.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, alpha)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.16
	if alpha < 0.99:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


func _make_glass_mat() -> StandardMaterial3D:
	## Crystal-clear sunlit conservatory glass so crisp blue sky & clouds shine cleanly through the dome!
	var gm := StandardMaterial3D.new()
	gm.albedo_color = Color(0.82, 0.95, 1.0, 0.08)
	gm.emission_enabled = true
	gm.emission = Color(0.84, 0.94, 1.0)
	gm.emission_energy_multiplier = 0.05
	gm.roughness = 0.06
	gm.metallic = 0.14
	gm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	gm.cull_mode = BaseMaterial3D.CULL_DISABLED
	gm.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	return gm


# ==============================================================================
# Custom Conservatory Sky Vault & Translucent Glass Dome Geometry
# ==============================================================================

func _build_sunlit_sky_dome_mesh(radius: float, height: float) -> ArrayMesh:
	## Warm sunlit golden-sky conservatory exterior backdrop (zero black void seams!).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const RINGS: int = 8
	const SEGS: int = 20
	var pts: Array[Vector3] = []
	var cols: Array[Color] = []
	pts.resize((RINGS + 1) * (SEGS + 1))
	cols.resize((RINGS + 1) * (SEGS + 1))

	for r in range(RINGS + 1):
		var v: float = float(r) / float(RINGS)
		var elev: float = lerpf(-0.14, PI * 0.495, v)
		var ring_r: float = cos(elev) * radius
		var y: float = sin(elev) * height
		var col: Color
		if v < 0.26:
			col = Color.html("#e8d8b0").lerp(Color.html("#cdeaf8"), v / 0.26)
		elif v < 0.62:
			col = Color.html("#cdeaf8").lerp(Color.html("#72bdf2"), (v - 0.26) / 0.36)
		else:
			col = Color.html("#72bdf2").lerp(Color.html("#367bd4"), (v - 0.62) / 0.38)
		for s in range(SEGS + 1):
			var u: float = float(s) / float(SEGS)
			var ang: float = u * TAU
			var idx: int = r * (SEGS + 1) + s
			pts[idx] = Vector3(cos(ang) * ring_r, y, sin(ang) * ring_r)
			var sun_bloom: float = pow(maxf(0.0, sin(ang) * 0.5 + 0.5), 3.0) * (1.0 - v * 0.65) * 0.14
			cols[idx] = Color(
				clampf(col.r + sun_bloom, 0.0, 1.0),
				clampf(col.g + sun_bloom * 0.85, 0.0, 1.0),
				clampf(col.b + sun_bloom * 0.35, 0.0, 1.0)
			)

	for r in range(RINGS):
		for s in range(SEGS):
			var i00: int = r * (SEGS + 1) + s
			var i10: int = i00 + 1
			var i01: int = i00 + (SEGS + 1)
			var i11: int = i01 + 1
			st.set_color(cols[i00]); st.add_vertex(pts[i00])
			st.set_color(cols[i01]); st.add_vertex(pts[i01])
			st.set_color(cols[i10]); st.add_vertex(pts[i10])
			st.set_color(cols[i10]); st.add_vertex(pts[i10])
			st.set_color(cols[i01]); st.add_vertex(pts[i01])
			st.set_color(cols[i11]); st.add_vertex(pts[i11])
	return st.commit()


func _build_conservatory_glass_vault_mesh() -> ArrayMesh:
	## Combines the arched nave glass barrel vault (z = +9..-35) AND the hemispherical North Apse
	## glass conservatory dome (center (0, 7.6, -44), r = 13.6m) into 1 single translucent draw call!
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	# 1. Nave barrel vault (x = +-14.6, springing at y = 6.8, crown y = 16.4)
	const NAVE_Z: int = 10
	const NAVE_U: int = 14
	var nave_pts: Array[Array] = []
	for zi in range(NAVE_Z + 1):
		var z: float = lerpf(9.5, -34.5, float(zi) / float(NAVE_Z))
		var row: Array[Vector3] = []
		for ui in range(NAVE_U + 1):
			var a: float = lerpf(0.0, PI, float(ui) / float(NAVE_U))
			var px: float = -cos(a) * 14.4
			var py: float = 6.8 + sin(a) * 9.4
			row.append(Vector3(px, py, z))
		nave_pts.append(row)

	for zi in range(NAVE_Z):
		for ui in range(NAVE_U):
			var p00: Vector3 = nave_pts[zi][ui]
			var p10: Vector3 = nave_pts[zi][ui + 1]
			var p01: Vector3 = nave_pts[zi + 1][ui]
			var p11: Vector3 = nave_pts[zi + 1][ui + 1]
			st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(p00)
			st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p10)
			st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p01)
			st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p10)
			st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(p11)
			st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p01)

	# 2. North Apse Glass Dome centered at (0, 6.8, -44.0), radius 13.8m, rise 11.2m
	const DOME_R: int = 7
	const DOME_S: int = 18
	var dome_center := Vector3(0.0, 6.8, -44.0)
	var dome_pts: Array[Array] = []
	for ri in range(DOME_R + 1):
		var elev: float = lerpf(0.0, PI * 0.49, float(ri) / float(DOME_R))
		var rr: float = cos(elev) * 13.8
		var yy: float = sin(elev) * 11.2
		var row: Array[Vector3] = []
		for si in range(DOME_S + 1):
			var ang: float = float(si) / float(DOME_S) * TAU
			row.append(dome_center + Vector3(cos(ang) * rr, yy, sin(ang) * rr))
		dome_pts.append(row)

	for ri in range(DOME_R):
		for si in range(DOME_S):
			var q00: Vector3 = dome_pts[ri][si]
			var q10: Vector3 = dome_pts[ri][si + 1]
			var q01: Vector3 = dome_pts[ri + 1][si]
			var q11: Vector3 = dome_pts[ri + 1][si + 1]
			st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(q00)
			st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(q01)
			st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(q10)
			st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(q10)
			st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(q01)
			st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(q11)

	st.generate_normals()
	return st.commit()


func _build_conservatory_brass_frame_mesh() -> ArrayMesh:
	## Continuous seamless curved brass conservatory ribs for BOTH the North Apse Dome (10 meridians +
	## 3 latitude tension rings) AND the Nave Barrel Vault (6 transverse curved ribs + 5 longitudinal purlins)
	## baked into 1 single Draw Call with ZERO disconnected dash artifacts!
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	var push_tube_seg := func(p0: Vector3, p1: Vector3, r: float) -> void:
		var d: Vector3 = p1 - p0
		if d.length_squared() < 1e-6:
			return
		var fwd: Vector3 = d.normalized()
		var up_ref: Vector3 = Vector3.UP if absf(fwd.dot(Vector3.UP)) < 0.94 else Vector3.RIGHT
		var side: Vector3 = fwd.cross(up_ref).normalized() * r
		var up_v: Vector3 = side.cross(fwd).normalized() * r
		var c0: Array[Vector3] = [p0 + side, p0 + up_v, p0 - side, p0 - up_v]
		var c1: Array[Vector3] = [p1 + side, p1 + up_v, p1 - side, p1 - up_v]
		for k in range(4):
			var kn: int = (k + 1) % 4
			st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(c0[k])
			st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(c0[kn])
			st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(c1[k])
			st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(c0[kn])
			st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(c1[kn])
			st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(c1[k])

	# 1. North Apse Dome: 10 continuous meridian ribs from dado spring (y=6.8, r=13.7) to crown oculus (y=17.85, r=2.15)
	var dome_center := Vector3(0.0, 6.8, -44.0)
	const MERIDIAN_STEPS: int = 10
	for mi in range(10):
		var deg_a: float = lerpf(-108.0, 108.0, float(mi) / 9.0)
		var rad_a: float = deg_to_rad(deg_a)
		var prev_p := Vector3.ZERO
		for sk in range(MERIDIAN_STEPS + 1):
			var elev: float = lerpf(0.0, 1.41, float(sk) / float(MERIDIAN_STEPS))
			var rr: float = cos(elev) * 13.72
			var yy: float = sin(elev) * 11.12
			var cur_p: Vector3 = dome_center + Vector3(sin(rad_a) * rr, yy, -cos(rad_a) * rr)
			if sk > 0:
				push_tube_seg.call(prev_p, cur_p, 0.13)
			prev_p = cur_p

	# 2. North Apse Dome: 3 continuous horizontal brass latitude tension rings
	for lat_elev in [0.02, 0.52, 0.98]:
		var rr: float = cos(lat_elev) * 13.72
		var yy: float = sin(lat_elev) * 11.12
		const RING_SEGS: int = 24
		var prev_r := Vector3.ZERO
		for rs in range(RING_SEGS + 1):
			var rad_a: float = deg_to_rad(lerpf(-112.0, 112.0, float(rs) / float(RING_SEGS)))
			var cur_r: Vector3 = dome_center + Vector3(sin(rad_a) * rr, yy, -cos(rad_a) * rr)
			if rs > 0:
				push_tube_seg.call(prev_r, cur_r, 0.11)
			prev_r = cur_r

	# 3. Nave Glass Barrel Vault: 6 continuous transverse arched brass ribs + 5 continuous longitudinal purlins
	var bay_zs: Array[float] = [3.0, -5.0, -13.0, -21.0, -29.0, -34.5]
	const ARCH_SEGS: int = 16
	for bz in bay_zs:
		var prev_a := Vector3.ZERO
		for ai in range(ARCH_SEGS + 1):
			var a: float = lerpf(0.0, PI, float(ai) / float(ARCH_SEGS))
			var cur_a := Vector3(-cos(a) * 14.32, 6.8 + sin(a) * 9.35, bz)
			if ai > 0:
				push_tube_seg.call(prev_a, cur_a, 0.12)
			prev_a = cur_a

	for purlin_a in [0.18 * PI, 0.34 * PI, 0.50 * PI, 0.66 * PI, 0.82 * PI]:
		var px: float = -cos(purlin_a) * 14.32
		var py: float = 6.8 + sin(purlin_a) * 9.35
		push_tube_seg.call(Vector3(px, py, 9.5), Vector3(px, py, -34.5), 0.10)

	st.generate_normals()
	return st.commit()


# ==============================================================================
# Master Build Pipeline (~38 Draw Calls + 100% Jolt 3D Static Collisions)
# ==============================================================================

func build_greenhouse() -> void:
	if _built:
		return
	_built = true
	position = CELL_ORIGIN

	var wl: float = get_water_world_y()
	var limestone_wall: Material = _make_cut_stone_mat(Color.html("#dfd0b2"), "wall", wl)
	var limestone_col: Material = _make_cut_stone_mat(Color.html("#e7d8bc"), "column", wl)
	var limestone_arch: Material = _make_cut_stone_mat(Color.html("#e4d4b4"), "arch", wl)
	var warm_slate: Material = _make_cut_stone_mat(Color.html("#5f6a64"), "wall", wl)
	var brass_mat: Material = _make_joinery_mat(Color.html("#d4a24c"), "bronze")
	var soil_mat: Material = _make_cut_stone_mat(Color.html("#5d4b3a"), "wall", wl)
	var amber_crystal: Material = _make_crystal_mat(Color.html("#e69012"), Color.html("#fef08a"), 0.72, 1.5)
	var emerald_crystal: Material = _make_crystal_mat(Color.html("#0ea672"), Color.html("#a7f3d0"), 0.72, 1.7)
	var lantern_gold: StandardMaterial3D = _make_glow_mat(Color(0.95, 0.76, 0.34), 0.65)
	lantern_gold.albedo_color = Color(0.66, 0.50, 0.22)
	lantern_gold.roughness = 0.24

	# 1. SUNLIT SKY BACKDROP DOME (1 DC)
	var sky_dome := MeshInstance3D.new()
	sky_dome.name = "GreenhouseSunlitSkyDome"
	sky_dome.mesh = _build_sunlit_sky_dome_mesh(72.0, 44.0)
	var sky_mat := ShaderMaterial.new()
	sky_mat.shader = preload("res://shaders/sunlit_hills.gdshader")
	sky_dome.material_override = sky_mat
	sky_dome.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sky_dome.position = Vector3(0.0, -4.0, -22.0)
	add_child(sky_dome)

	var static_m := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("GreenhouseJoltColliders")

	# 2. FOUNDATION, CANAL BEDS, SIDE GARDEN TERRACES & STEPPED LIMESTONE PLANTERS
	# Continuous solid under-deck slab + Jolt walkable floor spanning entire conservatory
	static_m.add_box(Vector3(0.0, -0.78, -22.0), Vector3(31.0, 0.60, 72.0), warm_slate, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, -0.35, -13.0), Vector3(29.0, 0.70, 48.0))
	colliders.add_cylinder(Vector3(0.0, -0.35, -44.0), 14.0, 0.70)

	# Twin sunken glowing irrigation canals (x = +-4.55, width = 1.65m, z = +7.5..-32.5)
	for side in [-1.0, 1.0]:
		var cx: float = side * 4.55
		# Pale aqua-jade canal pebble bed + sculpted limestone curbs flanking canal edges
		static_m.add_box(Vector3(cx, -0.46, -12.5), Vector3(1.85, 0.14, 40.5), warm_slate, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 3.62, -0.06, -12.5), Vector3(0.24, 0.24, 40.8), limestone_wall, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 5.48, -0.06, -12.5), Vector3(0.24, 0.24, 40.8), limestone_wall, Vector3.ZERO, false)
		# Brass meridian runner inlay along outer walkway edge
		static_m.add_box(Vector3(side * 5.66, 0.02, -12.5), Vector3(0.10, 0.03, 40.0), brass_mat, Vector3.ZERO, false)

		# Side conservatory walkways (x = +-5.6..+-10.0)
		static_m.add_box(Vector3(side * 7.8, -0.24, -12.5), Vector3(4.4, 0.48, 42.0), limestone_wall, Vector3.ZERO, false)

		# Raised stepped golden-limestone botanical planter beds along outer glass walls (x = +-10.2..+-14.2)
		static_m.add_box(Vector3(side * 12.1, 0.26, -12.5), Vector3(3.8, 0.68, 42.0), limestone_wall, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 12.1, 0.64, -12.5), Vector3(4.02, 0.12, 42.2), limestone_col, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 12.1, 0.56, -12.5), Vector3(3.35, 0.14, 41.2), soil_mat, Vector3.ZERO, false)
		colliders.add_box(Vector3(side * 12.1, 0.40, -12.5), Vector3(3.9, 0.90, 42.2))

		# Low limestone conservatory dado wall + brass mullion piers along perimeter (x = +-14.4)
		static_m.add_box(Vector3(side * 14.45, 1.35, -12.5), Vector3(0.75, 2.9, 44.0), limestone_wall, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 14.45, 2.86, -12.5), Vector3(0.96, 0.18, 44.2), limestone_col, Vector3.ZERO, false)
		static_m.add_box(Vector3(side * 14.45, 6.72, -12.5), Vector3(0.60, 0.24, 44.2), brass_mat, Vector3.ZERO, false)
		colliders.add_box(Vector3(side * 14.7, 5.5, -12.5), Vector3(1.2, 12.0, 46.0))

		# Three low arched limestone footbridges crossing the glowing canals (z = -3.5, -16.5, -29.5)
		for fz in [-3.5, -16.5, -29.5]:
			static_m.add_box(Vector3(cx, 0.04, fz), Vector3(2.25, 0.16, 2.55), limestone_col, Vector3.ZERO, false)
			static_m.add_box(Vector3(cx, 0.16, fz - 1.18), Vector3(2.35, 0.14, 0.16), brass_mat, Vector3.ZERO, false)
			static_m.add_box(Vector3(cx, 0.16, fz + 1.18), Vector3(2.35, 0.14, 0.16), brass_mat, Vector3.ZERO, false)

	# South conservatory entrance facade wall & North apse curved boundary wall
	static_m.add_box(Vector3(-9.5, 3.6, 9.6), Vector3(10.8, 7.6, 1.1), limestone_wall, Vector3.ZERO, false)
	static_m.add_box(Vector3(9.5, 3.6, 9.6), Vector3(10.8, 7.6, 1.1), limestone_wall, Vector3.ZERO, false)
	static_m.add_box(Vector3(0.0, 6.8, 9.6), Vector3(10.2, 1.4, 1.2), limestone_col, Vector3.ZERO, false)
	colliders.add_box(Vector3(0.0, 5.5, 10.2), Vector3(31.0, 12.0, 1.5))

	# North Apse Rotunda Stepped Curb & Brass Dome Meridian Ribs (centered at (0, 0, -44))
	var apse_center := Vector3(0.0, 0.0, -44.0)
	var apse_segs: int = 12
	for i in range(apse_segs):
		var deg_a: float = lerpf(-105.0, 105.0, float(i) / float(apse_segs - 1))
		var rad_a: float = deg_to_rad(deg_a)
		var px: float = apse_center.x + sin(rad_a) * 13.6
		var pz: float = apse_center.z - cos(rad_a) * 13.6
		var yaw_deg: float = -deg_a
		# Curved dado wall & perimeter planter curb
		static_m.add_box(Vector3(px, 1.15, pz), Vector3(3.8, 2.5, 0.85), limestone_wall, Vector3(0.0, yaw_deg, 0.0), false)
		static_m.add_box(Vector3(px, 2.46, pz), Vector3(4.0, 0.16, 1.05), limestone_col, Vector3(0.0, yaw_deg, 0.0), false)
		colliders.add_box(Vector3(px, 4.5, pz), Vector3(4.1, 10.0, 1.2), Vector3(0.0, yaw_deg, 0.0))
		# Vertical brass conservatory mullions rising from dado to dome ring (y = 2.5..6.8)
		static_m.add_cylinder(Vector3(px, 4.65, pz), 0.11, 0.13, 4.4, brass_mat, 6, Vector3.ZERO, false)

	# North Apse Glass Dome Crown Oculus Ring at (0, 17.6, -44)
	static_m.add_cylinder(Vector3(0.0, 17.7, -44.0), 2.1, 2.35, 0.42, brass_mat, 16, Vector3.ZERO, false)

	# 3. LIMESTONE COLONNADE PLINTHS, CAPITALS, HANGING AMBER LANTERNS & BRASS CONSERVATORY RIBS
	var col_z_coords: Array[float] = [3.0, -5.0, -13.0, -21.0, -29.0, -36.5]
	var fluted_tfs: Array[Transform3D] = []
	var arch_tfs: Array[Transform3D] = []
	for cz in col_z_coords:
		arch_tfs.append(Transform3D(Basis.IDENTITY, Vector3(0.0, 6.75, cz)))
		for side in [-1.0, 1.0]:
			var lx: float = side * 6.85
			static_m.add_box(Vector3(lx, 0.34, cz), Vector3(1.48, 0.68, 1.48), limestone_wall, Vector3.ZERO, false)
			static_m.add_cylinder(Vector3(lx, 0.74, cz), 0.56, 0.64, 0.16, brass_mat, 10, Vector3.ZERO, false)
			fluted_tfs.append(Transform3D(Basis.IDENTITY, Vector3(lx, 3.68, cz)))
			static_m.add_cylinder(Vector3(lx, 6.52, cz), 0.68, 0.50, 0.26, limestone_col, 10, Vector3.ZERO, false)
			static_m.add_box(Vector3(lx, 6.72, cz), Vector3(1.38, 0.16, 1.38), brass_mat, Vector3.ZERO, false)
			colliders.add_cylinder(Vector3(lx, 3.4, cz), 0.72, 6.8)
			# Hanging warm golden conservatory pendant lantern suspended inward from each capital
			var hx: float = side * 5.85
			static_m.add_box(Vector3(side * 6.35, 5.95, cz), Vector3(1.05, 0.08, 0.08), brass_mat, Vector3.ZERO, false)
			static_m.add_cylinder(Vector3(hx, 5.48, cz), 0.024, 0.024, 0.88, brass_mat, 6, Vector3.ZERO, false)
			static_m.add_cylinder(Vector3(hx, 4.98, cz), 0.08, 0.24, 0.16, brass_mat, 6, Vector3.ZERO, false)
			static_m.add_prism(Vector3(hx, 4.66, cz), Vector3(0.28, 0.48, 0.28), lantern_gold, Vector3(0.0, 30.0, 0.0), false)
			static_m.add_cylinder(Vector3(hx, 4.35, cz), 0.20, 0.06, 0.14, brass_mat, 6, Vector3.ZERO, false)
			# Outer brass conservatory wall mullion aligned with bay
			static_m.add_cylinder(Vector3(side * 14.45, 4.8, cz), 0.12, 0.14, 3.9, brass_mat, 6, Vector3.ZERO, false)

	static_m.commit_to(self, "GreenhouseArchitecture")
	colliders.attach_to(self)

	# 3B. CONTINUOUS CURVED BRASS CONSERVATORY DOME & VAULT RIBS (1 seamless DC, zero floating dashes!)
	var brass_frame_mi := MeshInstance3D.new()
	brass_frame_mi.name = "GreenhouseBrassDomeAndVaultRibs"
	brass_frame_mi.mesh = _build_conservatory_brass_frame_mesh()
	brass_frame_mi.material_override = brass_mat
	brass_frame_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(brass_frame_mi)

	# 4. SCULPTED FLUTED LIMESTONE COLUMNS & POINTED CONSERVATORY ARCHES (2 MultiMesh DCs!)
	var col_mesh: ArrayMesh = CutStoneGeometry.build_fluted_column_mesh(0.42, 0.50, 5.65, 16)
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "GreenhouseFlutedColumns", col_mesh, limestone_col, fluted_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)
	var arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(6.85, 0.72, 1.02, "vista")
	MeshBatcher.spawn_mesh_multimesh_batch(
		self, "GreenhouseConservatoryArches", arch_mesh, limestone_arch, arch_tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)

	# 5. TRANSLUCENT SUNLIT GLASS BARREL VAULT & NORTH APSE DOME (1 DC!)
	var glass_mi := MeshInstance3D.new()
	glass_mi.name = "GreenhouseGlassVaultAndDome"
	glass_mi.mesh = _build_conservatory_glass_vault_mesh()
	glass_mi.material_override = _make_glass_mat()
	glass_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(glass_mi)

	# 6. HAND-DRESSED GOLDEN TRAVERTINE NAVE FLOOR + RADIAL BOTANICAL APSE MOSAIC (2 DCs!)
	var nave_paving: MeshInstance3D = PainterlyPavingRestorer.build_bridge_deck_paving(
		7.0, 44.0, 0.0, PainterlyPavingRestorer.MODE_CASTLE_HALL, Color.WHITE, true
	)
	nave_paving.name = "GreenhouseNavePaving"
	nave_paving.position = Vector3(0.0, 0.0, -12.5)
	if nave_paving.material_override is ShaderMaterial:
		var np_mat := nave_paving.material_override as ShaderMaterial
		np_mat.set_shader_parameter("stone_tint", Color.html("#e4d2b0"))
		np_mat.set_shader_parameter("mortar_tint", Color.html("#584636"))
		np_mat.set_shader_parameter("inlay_tint", Color.html("#3aa87c"))
		np_mat.set_shader_parameter("brass_tint", Color.html("#ebb44e"))
		np_mat.set_shader_parameter("moss_amount", 0.16)
		np_mat.set_shader_parameter("wetness", 0.08)
		np_mat.set_shader_parameter("edge_softness", 0.0)
		np_mat.set_shader_parameter("inlay_strength", 0.62)
		np_mat.set_shader_parameter("sheen_strength", 0.54)
		np_mat.set_shader_parameter("waterline", wl)
	add_child(nave_paving)

	var apse_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		12.6, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 4.2, true, Color.WHITE
	)
	apse_plaza.name = "GreenhouseApseBotanicalMosaic"
	apse_plaza.position = Vector3(0.0, -0.04, -44.0)
	if apse_plaza.material_override is ShaderMaterial:
		var ap_mat := apse_plaza.material_override as ShaderMaterial
		ap_mat.set_shader_parameter("stone_tint", Color.html("#e8d6b6"))
		ap_mat.set_shader_parameter("mortar_tint", Color.html("#564334"))
		ap_mat.set_shader_parameter("inlay_tint", Color.html("#34b888"))
		ap_mat.set_shader_parameter("brass_tint", Color.html("#f0bc52"))
		ap_mat.set_shader_parameter("moss_amount", 0.12)
		ap_mat.set_shader_parameter("wetness", 0.06)
		ap_mat.set_shader_parameter("edge_softness", 0.0)
		ap_mat.set_shader_parameter("inlay_strength", 0.84)
		ap_mat.set_shader_parameter("sheen_strength", 0.58)
		ap_mat.set_shader_parameter("waterline", wl)
		ap_mat.set_shader_parameter("mosaic_radius", 12.6)
	add_child(apse_plaza)

	# 7. TWIN GLOWING GOLDEN-AQUA IRRIGATION WATER CANALS (1 batched MeshInstance3D, layer 2!)
	var shallows := ShaderMaterial.new()
	shallows.shader = preload("res://shaders/spring_shallows.gdshader")
	shallows.set_shader_parameter("canal", true)
	_canal_water_mat = shallows

	var canal_m := MeshBatcher.StaticMeshMerger.new()
	var lily_pad_mat: StandardMaterial3D = _make_glow_mat(Color.html("#34b37a"), 0.35)
	lily_pad_mat.roughness = 0.45
	var lily_bloom_mat: StandardMaterial3D = _make_glow_mat(Color.html("#fde047"), 1.65)
	for side in [-1.0, 1.0]:
		canal_m.add_box(Vector3(side * 4.55, WATER_LOCAL_Y, -12.5), Vector3(1.64, 0.04, 40.0), _canal_water_mat, Vector3.ZERO, false, 2)
		# Floating sunlit water-lily pads & golden lotus buds along canals
		for lz in [-8.5, -12.5, -21.5, -25.5]:
			var wx: float = side * 4.55 + sin(lz) * 0.25
			canal_m.add_cylinder(Vector3(wx, WATER_LOCAL_Y + 0.03, lz), 0.34, 0.34, 0.03, lily_pad_mat, 10, Vector3.ZERO, false)
			canal_m.add_prism(Vector3(wx, WATER_LOCAL_Y + 0.12, lz), Vector3(0.22, 0.18, 0.22), lily_bloom_mat, Vector3(0.0, lz * 25.0, 0.0), false)
	canal_m.commit_to(self, "GreenhouseWaterCanals")

	# 8. LUSH LUMINOUS AMBER FLOWERBEDS, FERNS, LILIES, ORNAMENTAL TREES & PAINTED BUTTERFLIES (5 DCs!)
	_build_botanical_gardens()

	# 9. DIAGONAL WARM SUNLIT HONEY-GOLD VOLUMETRIC GOD-RAYS POURING THROUGH GLASS DOME
	var godray_mat: Material = _make_godray_mat(Color(1.0, 0.91, 0.65, 0.12))
	var ray_specs: Array[Array] = [
		[Vector3(-1.8, 9.2, -10.5), Vector3(1.6, 17.0, 4.0), Vector3(6.0, 0.0, -20.0)],
		[Vector3(1.6, 9.5, -22.5),  Vector3(1.9, 17.5, 4.5), Vector3(7.0, 0.0, -18.0)],
		[Vector3(-0.8, 10.2, -39.5), Vector3(2.4, 18.5, 5.2), Vector3(5.0, 0.0, -16.0)],
		[Vector3(2.8, 10.0, -45.5), Vector3(2.0, 17.5, 4.6), Vector3(6.0, 0.0, -18.0)],
	]
	for idx in range(ray_specs.size()):
		var rs: Array = ray_specs[idx]
		var ray_mi := MeshInstance3D.new()
		ray_mi.name = "GreenhouseSunRay_%d" % idx
		var cyl := CylinderMesh.new()
		var sz: Vector3 = rs[1] as Vector3
		cyl.top_radius = sz.x * 0.55
		cyl.bottom_radius = sz.z * 0.82
		cyl.height = sz.y
		cyl.radial_segments = 14
		cyl.cap_top = false
		cyl.cap_bottom = false
		ray_mi.mesh = cyl
		ray_mi.material_override = godray_mat
		ray_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ray_mi.position = rs[0] as Vector3
		ray_mi.rotation_degrees = rs[2] as Vector3
		add_child(ray_mi)

	# Gently drifting sunlit golden pollen motes (kept z < -10 so 100% clear of foreground camera!)
	AmbientLifeVFX.spawn_particles(self, "GreenhouseGoldenPollen", "gold_dust", Vector3(0.0, 3.8, -26.0), Vector3(10.0, 3.0, 15.0), 40)

	# 10. BREAKABLE ASSIST AMBER-VINE CRYSTAL BARRIER at z = -11.5 (requiredAbility = assist)
	_build_breakable_amber_barrier(Vector3(0.0, 0.0, -11.5), amber_crystal, emerald_crystal)

	# 11. INTERACTIVE 3-MODE 「数据增广温床」 DAIS at (6.6, 0.0, -24.0)
	_build_augmentation_bed_dais(Vector3(6.6, 0.0, -24.0), limestone_wall, brass_mat)

	# 12. ELITE GUARDIAN: 「琥珀花冠兽」 (sanctuary-elite-greenhouse) on North Apse Mosaic Dais
	_spawn_greenhouse_guardian(amber_crystal, emerald_crystal)

	# 13. RETURN & VICTORY PORTALS
	_spawn_return_portal(Vector3(0.0, 0.0, 7.6), "返回铃风花坡", Color(0.98, 0.72, 0.24), true)
	_victory_portal = _spawn_return_portal(Vector3(0.0, 0.0, -54.8), "花房凯旋传送门", Color(0.32, 0.94, 0.68), false)
	_victory_portal.visible = false

	# 14. MOBILE LIGHTING BUDGET: Strictly 2 shadowless warm sunlight OmniLight3Ds!
	_lights.clear()
	_light_base_energy.clear()
	var light_defs: Array[Array] = [
		[Vector3(0.0, 8.8, -14.0), Color(1.0, 0.88, 0.62), 2.8, 38.0],
		[Vector3(0.0, 9.6, -43.5), Color(1.0, 0.84, 0.54), 3.2, 40.0],
	]
	for ld in light_defs:
		var l := OmniLight3D.new()
		l.position = ld[0] as Vector3
		l.light_color = ld[1] as Color
		l.light_energy = float(ld[2])
		l.omni_range = float(ld[3])
		l.omni_attenuation = 0.88
		l.shadow_enabled = false
		add_child(l)
		_lights.append(l)
		_light_base_energy.append(float(ld[2]))


func _build_botanical_gardens() -> void:
	var flowers: Array[Dictionary] = []
	var riparian: Array[Dictionary] = []
	var grass: Array[Dictionary] = []
	var butterfly_anchors := PackedVector3Array()
	# Warm sunlit amber/cream/coral/sky blossom palette (3=buttercup, 2=daisy, 4=cosmos, 1=forget-me-not, 0=poppy)
	var sp_cycle: Array[int] = [3, 2, 4, 3, 1, 2, 3, 0]

	# Stepped outer planter flowerbeds along both nave wings (y = 0.64)
	for side in [-1.0, 1.0]:
		for i in range(28):
			var z: float = lerpf(5.5, -31.5, float(i) / 27.0)
			var x_off: float = fposmod(float(i) * 0.73 + (0.4 if side > 0.0 else 0.0), 2.4) - 1.2
			var fp := Vector3(side * (12.1 + x_off * 0.85), 0.64, z)
			flowers.append({
				"local_pos": fp,
				"world_pos": CELL_ORIGIN + fp,
				"species": sp_cycle[(i + (2 if side > 0.0 else 0)) % sp_cycle.size()],
				"scale": 0.96 + fposmod(float(i) * 0.31, 0.42),
				"yaw": float(i) * 1.65 + side,
			})
			if z <= -10.5 and (i % 3 == 0):
				butterfly_anchors.append(fp + Vector3(0.0, 0.55, 0.0))

			# Emerald grass & lush ferns alternating inside planters
			var gp := Vector3(side * (11.5 + fposmod(float(i) * 1.13, 1.6)), 0.62, z + 0.35)
			grass.append({
				"local_pos": gp,
				"world_pos": CELL_ORIGIN + gp,
				"scale": 0.92 + fposmod(float(i) * 0.27, 0.38),
				"yaw": float(i) * 2.1,
			})
			if i % 2 == 0:
				var fnp := Vector3(side * (10.85 + fposmod(float(i) * 0.57, 0.9)), 0.62, z - 0.3)
				riparian.append({
					"local_pos": fnp,
					"world_pos": CELL_ORIGIN + fnp,
					"kind": "fern",
					"scale": 1.05 + fposmod(float(i) * 0.21, 0.32),
					"yaw": float(i) * 1.4,
					"indoor": true,
				})

		# Luminous white-gold rock lilies hugging the glowing irrigation canal curbs!
		for li in range(11):
			var lz: float = lerpf(3.0, -31.0, float(li) / 10.0)
			if absf(lz - (-3.5)) < 1.8 or absf(lz - (-16.5)) < 1.8 or absf(lz - (-29.5)) < 1.8:
				continue
			var lp := Vector3(side * 5.75, 0.02, lz)
			riparian.append({
				"local_pos": lp,
				"world_pos": CELL_ORIGIN + lp,
				"kind": "rock_lily",
				"scale": 0.92 + fposmod(float(li) * 0.23, 0.28),
				"yaw": float(li) * 1.9 + side,
				"indoor": true,
			})

	# North Apse Rotunda flower ring hugging the curved conservatory dado
	for ai in range(26):
		var a: float = deg_to_rad(lerpf(-102.0, 102.0, float(ai) / 25.0))
		var r_f: float = 11.4 + fposmod(float(ai) * 0.63, 1.3)
		var ap := Vector3(sin(a) * r_f, 0.02, -44.0 - cos(a) * r_f)
		flowers.append({
			"local_pos": ap,
			"world_pos": CELL_ORIGIN + ap,
			"species": sp_cycle[ai % sp_cycle.size()],
			"scale": 1.04 + fposmod(float(ai) * 0.29, 0.36),
			"yaw": a + 0.5,
		})
		if ai % 2 == 0:
			riparian.append({
				"local_pos": ap + Vector3(-sin(a) * 0.65, 0.0, cos(a) * 0.65),
				"world_pos": CELL_ORIGIN + ap,
				"kind": "rock_lily" if (ai % 4 == 0) else "fern",
				"scale": 1.08,
				"yaw": a,
				"indoor": true,
			})
		if ai % 4 == 0:
			butterfly_anchors.append(ap + Vector3(0.0, 0.55, 0.0))

	var flower_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(flowers, "start")
	flower_mmi.name = "GreenhouseAmberFlowerbeds"
	if flower_mmi.material_override is ShaderMaterial:
		(flower_mmi.material_override as ShaderMaterial).set_shader_parameter("flower_tint", Color(1.16, 1.05, 0.88))
	add_child(flower_mmi)

	var rip_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(riparian)
	rip_mmi.name = "GreenhouseFernsAndLilies"
	add_child(rip_mmi)

	var grass_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_meadow_grass_multimesh(
		CELL_ORIGIN,
		grass,
		{"biome": "start", "max_distance": 66.0, "wind_amp": 0.22, "flutter_amp": 0.04, "frost_response": 0.0},
		"medium"
	)
	grass_mmi.name = "GreenhousePlanterGrass"
	add_child(grass_mmi)

	# 4 ornamental sunlit flowering conservatory trees framing the North Apse dome!
	var tree_tfs: Array[Transform3D] = [
		Transform3D(Basis(Vector3.UP, 0.4).scaled_local(Vector3(1.15, 1.15, 1.15)), Vector3(-10.2, 0.0, -37.2)),
		Transform3D(Basis(Vector3.UP, 2.1).scaled_local(Vector3(1.18, 1.18, 1.18)), Vector3(10.2, 0.0, -37.2)),
		Transform3D(Basis(Vector3.UP, 3.8).scaled_local(Vector3(1.25, 1.25, 1.25)), Vector3(-9.4, 0.0, -51.6)),
		Transform3D(Basis(Vector3.UP, 5.2).scaled_local(Vector3(1.25, 1.25, 1.25)), Vector3(9.4, 0.0, -51.6)),
	]
	PainterlyCrowns.spawn_tree_multimesh(
		self, "GreenhouseOrnamentalTrees", "cherry", tree_tfs, false,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 0.0, 0.0, 1
	)

	# Sunlit golden-swallowtail & emerald butterflies fluttering over flowerbeds (strictly z < -10!)
	var butterflies: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		Vector3(0.0, 1.35, -24.5), 14, 11.5, butterfly_anchors, "start"
	)
	butterflies.name = "GreenhouseAmberButterflies"
	if butterflies is PainterlyButterfliesRestorer.ButterflyFlockNode:
		var bf := butterflies as PainterlyButterfliesRestorer.ButterflyFlockNode
		var bf_sp: Array[int] = [0, 3, 5, 0, 1, 3, 5]
		for bi in range(bf.instances.size()):
			bf.instances[bi]["species"] = bf_sp[bi % bf_sp.size()]
		bf.set_simulation_time(2.4)
	add_child(butterflies)


# ==============================================================================
# Breakable Assist Amber-Vine Crystal Barrier
# ==============================================================================

func _build_breakable_amber_barrier(pos: Vector3, amber_mat: Material, emerald_mat: Material) -> void:
	var interact := GreenhouseInteractable.new()
	interact.name = "BreakableAmberBarrier"
	interact.position = pos
	interact.interact_radius = 5.4
	interact.prompt_dict = {
		"id": "greenhouse-amber-barrier",
		"title": "琥珀藤晶屏障",
		"subtitle": "施放伙伴协击(Q) 或 按 F 击碎阻路琥珀晶簇",
		"action": "击碎琥珀障",
		"key": "Q / F",
		"type": "barrier",
		"accent": "f59e0b",
	}
	interact.on_interact_cb = func(_actor: Node3D) -> void:
		shatter_barrier()
	interact.add_to_group("breakable_crystal")
	add_child(interact)
	_barrier_root = interact

	var body := StaticBody3D.new()
	body.name = "AmberBarrierCollider"
	body.collision_layer = 1
	body.collision_mask = 0
	_barrier_collider = CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(6.8, 3.8, 1.3)
	_barrier_collider.shape = shape
	_barrier_collider.position = Vector3(0.0, 1.9, 0.0)
	body.add_child(_barrier_collider)
	interact.add_child(body)

	_barrier_shards.clear()
	for i in range(7):
		var mi := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.05
		cm.bottom_radius = 0.34 + float(i % 3) * 0.10
		cm.height = 2.1 + float(i % 4) * 0.45
		cm.radial_segments = 6
		mi.mesh = cm
		mi.material_override = emerald_mat if (i % 3 == 1) else amber_mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var sx: float = -2.4 + float(i) * 0.8
		mi.position = Vector3(sx, 1.15 + float(i % 2) * 0.30, sin(float(i) * 1.5) * 0.22)
		mi.rotation_degrees = Vector3(cos(float(i)) * 10.0, float(i) * 32.0, sx * -5.5)
		interact.add_child(mi)
		var out_dir: float = -1.0 if sx < 0.0 else 1.0
		_barrier_shards.append({
			"node": mi,
			"vel": Vector3(out_dir * (12.0 + absf(sx) * 4.0), 1.8 + float(i % 3) * 0.7, -5.5 - float(i % 2) * 2.0),
			"spin": Vector3(3.8, 5.0, 2.9),
		})


func trigger_assist_break(origin: Vector3, radius: float = 12.0) -> bool:
	if _barrier_broken or _barrier_root == null or not _active:
		return false
	if origin.distance_to(_barrier_root.global_position) <= radius:
		shatter_barrier()
		return true
	return false


func shatter_barrier() -> void:
	if _barrier_broken:
		return
	_barrier_broken = true
	if _barrier_collider != null:
		_barrier_collider.set_deferred("disabled", true)
	if _barrier_root is GreenhouseInteractable:
		(_barrier_root as GreenhouseInteractable).active_flag = false
	barrier_broken.emit()
	var ws: Node = _ws()
	if ws != null:
		ws.emit_signal("toast_requested", "咔嚓！协击震碎琥珀藤晶屏障，数据增广温床与花冠穹顶已畅通！")


# ==============================================================================
# 3-Mode Interactive Mechanism: 「数据增广温床」
# ==============================================================================

func _build_augmentation_bed_dais(pos: Vector3, stone_mat: Material, brass_mat: Material) -> void:
	var console := GreenhouseInteractable.new()
	console.name = "DataAugmentationBedDais"
	console.position = pos
	console.interact_radius = 5.4
	console.prompt_dict = {
		"id": "greenhouse-aug-bed",
		"title": "数据增广温床 · Ch 3.1",
		"subtitle": "切换原样本 / 保语义增广 / 过扭曲，观察 6 株花瓣样本分布",
		"action": "切换增广策略",
		"key": "F",
		"type": "augmentation_console",
		"accent": "f59e0b",
	}
	console.on_interact_cb = func(_actor: Node3D) -> void:
		cycle_augmentation_mode()
	add_child(console)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("AugDaisCollider")
	m.add_cylinder(Vector3(0.0, 0.20, 0.0), 2.15, 2.45, 0.40, stone_mat, 16, Vector3.ZERO, false)
	m.add_cylinder(Vector3(0.0, 0.44, 0.0), 1.98, 2.08, 0.10, brass_mat, 16, Vector3.ZERO, false)
	m.add_cylinder(Vector3(0.0, 0.88, 0.0), 0.46, 0.62, 0.82, stone_mat, 12, Vector3.ZERO, false)
	c.add_cylinder(Vector3(0.0, 0.55, 0.0), 2.25, 1.10)
	m.commit_to(console, "AugBedPlinth")
	c.attach_to(console)

	_aug_core_mat = _make_glow_mat(Color(0.24, 0.86, 0.62), 0.75)
	_aug_core_mat.albedo_color = Color(0.18, 0.58, 0.42)
	_aug_core_mat.roughness = 0.26
	_aug_ring = MeshInstance3D.new()
	var rt := TorusMesh.new()
	rt.inner_radius = 1.48
	rt.outer_radius = 1.60
	rt.rings = 28
	rt.ring_segments = 8
	_aug_ring.mesh = rt
	_aug_ring.material_override = _aug_core_mat
	_aug_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_aug_ring.position = Vector3(0.0, 1.85, 0.0)
	console.add_child(_aug_ring)

	# 6 Orbiting Luminous Blossom Specimens (zero per-frame allocations!)
	_aug_specimens.clear()
	_aug_specimen_mats.clear()
	var petal_prism := PrismMesh.new()
	petal_prism.size = Vector3(0.42, 0.72, 0.42)
	for i in range(6):
		var holder := Node3D.new()
		holder.name = "AugSpecimen_%d" % i
		var ang: float = float(i) * TAU / 6.0
		holder.position = Vector3(cos(ang) * 1.38, 1.85, sin(ang) * 1.38)
		console.add_child(holder)

		var smat := _make_glow_mat(Color(0.92, 0.70, 0.24), 0.68)
		smat.albedo_color = Color(0.62, 0.46, 0.16)
		smat.roughness = 0.26
		var mi := MeshInstance3D.new()
		mi.mesh = petal_prism
		mi.material_override = smat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		holder.add_child(mi)
		_aug_specimens.append(holder)
		_aug_specimen_mats.append(smat)

	_aug_label = Label3D.new()
	_aug_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_aug_label.font_size = 32
	_aug_label.pixel_size = 0.0076
	_aug_label.outline_size = 7
	_aug_label.position = Vector3(0.0, 3.65, 0.0)
	console.add_child(_aug_label)

	_refresh_augmentation_bed()


func cycle_augmentation_mode() -> Dictionary:
	_aug_mode_idx = (_aug_mode_idx + 1) % 3
	var detail: Dictionary = _refresh_augmentation_bed()
	augmentation_mode_changed.emit(_aug_mode_idx, detail)
	var ws: Node = _ws()
	if ws != null:
		ws.emit_signal("toast_requested", "数据增广温床：%s" % str(detail.get("mode_label", "")))
	return detail


func _refresh_augmentation_bed() -> Dictionary:
	var detail: Dictionary = SanctuaryQuestSystem.evaluate_greenhouse_augmentation(_aug_mode_idx)
	var palette_good: Array[Color] = [
		Color.html("#edbb69"), Color.html("#7eb699"), Color.html("#da8d74"),
		Color.html("#f2d08b"), Color.html("#9dbb79"), Color.html("#e9a18b"),
	]
	var ring_col: Color = Color(0.68, 0.72, 0.76) if _aug_mode_idx == 0 else (Color(0.54, 0.75, 0.59) if _aug_mode_idx == 1 else Color(1.0, 0.34, 0.44))
	if _aug_core_mat != null:
		_aug_core_mat.albedo_color = ring_col.darkened(0.32)
		_aug_core_mat.emission = ring_col
		_aug_core_mat.emission_energy_multiplier = 0.32 if _aug_mode_idx == 1 else 0.38

	for i in range(_aug_specimens.size()):
		var sp: Node3D = _aug_specimens[i]
		var smat: StandardMaterial3D = _aug_specimen_mats[i]
		if _aug_mode_idx == 0:
			sp.rotation_degrees = Vector3.ZERO
			sp.scale = Vector3.ONE * 0.92
			smat.albedo_color = Color.html("#9c8a6b")
			smat.emission = Color.html("#c8b288")
			smat.emission_energy_multiplier = 0.35
		elif _aug_mode_idx == 1:
			var tilt: float = -16.0 + float(i) * 6.4
			sp.rotation_degrees = Vector3(tilt, float(i) * 28.0, -tilt * 0.65)
			sp.scale = Vector3.ONE * (0.94 + float(i % 3) * 0.08)
			var c: Color = palette_good[i % palette_good.size()]
			smat.albedo_color = c.darkened(0.30)
			smat.emission = c
			smat.emission_energy_multiplier = 0.38
		else:
			sp.rotation_degrees = Vector3(180.0 if (i % 2 == 0) else 135.0, float(i) * 47.0, 52.0)
			sp.scale = Vector3(1.32, 0.56, 1.32) if (i % 2 == 0) else Vector3(0.62, 1.45, 0.62)
			var c_bad := Color.html("#fb7185") if (i % 2 == 0) else Color.html("#c026d3")
			smat.albedo_color = c_bad.darkened(0.32)
			smat.emission = c_bad
			smat.emission_energy_multiplier = 0.78

	if _aug_label != null:
		_aug_label.text = "数据增广温床 · Ch 3.1\n%s\n验证泛化 = %.0f%%" % [
			str(detail.get("mode_label", "")),
			float(detail.get("val_accuracy", 0.92)) * 100.0,
		]
	return detail


# ==============================================================================
# Elite Guardian & Portals
# ==============================================================================

func _spawn_greenhouse_guardian(amber_mat: Material, emerald_mat: Material) -> void:
	var boss_data: Dictionary = {}
	var gd: Node = _gd()
	if gd != null:
		var sdef: Dictionary = gd.call("get_sanctuary", SANCTUARY_ID) as Dictionary
		if sdef.has("eliteEnemy") and sdef["eliteEnemy"] is Dictionary:
			boss_data = sdef["eliteEnemy"] as Dictionary

	_boss_actor = WorldEnemy.new()
	_boss_actor.name = "GreenhouseBossAmberCrown"
	_boss_actor.position = Vector3(0.0, 0.0, -44.0)
	_boss_actor.scale = Vector3(1.12, 1.12, 1.12)
	_boss_actor.patrol_radius = 3.2
	_boss_actor.configure("sanctuary-elite-greenhouse", boss_data, true)
	add_child(_boss_actor)

	# Sculpted luminous amber-and-emerald floral crown halo framing the Boss Sanctuary Altar
	var crown_m := MeshBatcher.StaticMeshMerger.new()
	for ci in range(6):
		var a: float = float(ci) * TAU / 6.0
		var cp := Vector3(cos(a) * 4.8, 0.65, -44.0 + sin(a) * 4.8)
		crown_m.add_prism(cp, Vector3(0.45, 1.35, 0.45), amber_mat if (ci % 2 == 0) else emerald_mat, Vector3(0.0, rad_to_deg(a), 0.0), false)
	crown_m.commit_to(self, "GreenhouseBossCrystalRing")


func _spawn_return_portal(pos: Vector3, title: String, col: Color, initially_active: bool) -> Node3D:
	var portal := GreenhouseInteractable.new()
	portal.name = "GreenhousePortal_" + title
	portal.position = pos
	portal.interact_radius = 4.6
	portal.active_flag = initially_active
	portal.prompt_dict = {
		"id": "greenhouse-return-" + title,
		"title": title,
		"subtitle": "离开晴岚花房，返回铃风原野",
		"action": "返回原野",
		"key": "F",
		"type": "sanctuary_exit",
		"accent": col.to_html(false),
	}
	portal.on_interact_cb = func(actor: Node3D) -> void:
		exit_requested.emit(actor)
	add_child(portal)

	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 1.55
	torus.outer_radius = 1.78
	torus.rings = 24
	torus.ring_segments = 8
	ring.mesh = torus
	ring.material_override = _make_glow_mat(col, 2.6)
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = Vector3(0.0, 2.0, 0.0)
	ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(ring)
	_portal_rings.append(ring)

	var veil := MeshInstance3D.new()
	var disk := CylinderMesh.new()
	disk.top_radius = 1.50
	disk.bottom_radius = 1.50
	disk.height = 0.08
	veil.mesh = disk
	veil.material_override = _make_glow_mat(col, 1.5, 0.34)
	veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	veil.position = Vector3(0.0, 2.0, 0.0)
	veil.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	portal.add_child(veil)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 返回]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 36
	lbl.pixel_size = 0.0082
	lbl.outline_size = 8
	lbl.position = Vector3(0.0, 4.1, 0.0)
	portal.add_child(lbl)
	return portal


# ==============================================================================
# Per-Frame Smooth Animation (Zero Allocations!)
# ==============================================================================

func _process(delta: float) -> void:
	if not _active:
		return
	_time += delta

	# Animate flying barrier shards after Assist shatter
	if _barrier_broken and not _barrier_shards.is_empty():
		var remaining: Array[Dictionary] = []
		for s in _barrier_shards:
			var n: Node3D = s["node"] as Node3D
			var v: Vector3 = s["vel"] as Vector3
			var sp: Vector3 = s["spin"] as Vector3
			v.y -= 24.0 * delta
			s["vel"] = v
			n.position += v * delta
			n.rotation += sp * delta
			var shrink: float = maxf(delta * 5.0, 0.12)
			n.scale = n.scale.move_toward(Vector3.ZERO, shrink)
			if n.scale.x > 0.06:
				remaining.append(s)
			else:
				n.visible = false
		_barrier_shards = remaining

	# Orbit the 6 Data Augmentation Blossom Specimens according to current mode
	var orbit_speed: float = 0.12 if _aug_mode_idx == 0 else (0.78 if _aug_mode_idx == 1 else 1.85)
	for i in range(_aug_specimens.size()):
		var sp: Node3D = _aug_specimens[i]
		if is_instance_valid(sp):
			var ang: float = float(i) * TAU / 6.0 + _time * orbit_speed
			var rad: float = 1.38 if _aug_mode_idx != 2 else (1.38 + sin(_time * 4.2 + float(i) * 1.9) * 0.28)
			var bob: float = sin(_time * 2.2 + float(i) * 1.1) * (0.04 if _aug_mode_idx == 0 else (0.14 if _aug_mode_idx == 1 else 0.30))
			sp.position.x = cos(ang) * rad
			sp.position.z = sin(ang) * rad
			sp.position.y = 1.85 + bob
			if _aug_mode_idx == 1:
				sp.rotation.y = ang + 0.4 * sin(_time * 1.6 + float(i))

	if _aug_ring != null and is_instance_valid(_aug_ring):
		_aug_ring.rotation.y += delta * (0.25 if _aug_mode_idx == 0 else 0.85)

	for pr in _portal_rings:
		if is_instance_valid(pr) and pr.is_visible_in_tree():
			pr.rotation.z += delta * 0.90

	for i in range(_lights.size()):
		var l: OmniLight3D = _lights[i]
		if is_instance_valid(l):
			l.light_energy = _light_base_energy[i] * (0.96 + 0.05 * sin(_time * 2.8 + float(i) * 1.7))
