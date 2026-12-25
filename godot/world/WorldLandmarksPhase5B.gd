class_name WorldLandmarksPhase5B
extends RefCounted
## Phase 5B — 4 Handcrafted AAA Open-World Biome Landmark Clusters for 《晴岚物语》.
## Strictly batched via StaticMeshMerger, MultiMeshInstance3D, and LOD/VisibilityRange
## to keep Medium tier <= 180 DC, <= 350k tris, <= 300 MB VRAM at steady 60 FPS!
##
## Clusters:
##   1. Region 1 · Bellwind Coast — 灯塔商港 (Harbor Lighthouse & Coastal Jetty Market)  [Chunk (-1, 0)]
##   2. Region 2 · Silverleaf Forest — 镜泉石桥与湿石雨桥 (Mirror-Spring Stone Arch Bridge) [Chunk (4, 0)]
##   3. Region 3 · Dusk-Tide Coast — 海崖石拱与潮汐圣殿前庭 (Crimson Sea-Arch & Forecourt)   [Chunk (-4, -5)]
##   4. Region 4 · Windward Sky City — 天城云桥与浮空星环台 (Cloud Bridges & Star-Ring Islet)[Chunk (0, -3)]
##
## Every walkable bridge, breakwater, arch pier & staircase includes Jolt 3D static collision!

static var _factory_checked: bool = false
static var _factory_script: GDScript = null
static var _factory_method_sigs: Dictionary = {}  # name -> { req: int, total: int }
static var _glb_scene_cache: Dictionary = {}
static var _beam_mesh_cache: ArrayMesh = null


# ==============================================================================
# Public Landmark Registry (consumed by TravelChartOverlay & QA Showcase!)
# ==============================================================================

static func get_landmark_registry() -> Array[Dictionary]:
	return [
		{
			"id": "bellwind-lighthouse-port",
			"name": "灯塔商港",
			"region_id": "sector-start",
			"chunk": Vector2i(-1, 0),
			"pos": Vector3(-86.0, 2.0, 50.0),
			"anchor": Vector3(-92.5, 2.05, 52.5),
			"type": "landmark_phase5b",
			"tag": "海港灯塔 · 湿石防波堤商集",
			"showcase_cam_pos": Vector3(-73.5, 6.8, 66.5),
			"showcase_cam_target": Vector3(-91.5, 6.2, 51.5),
		},
		{
			"id": "silverleaf-stone-bridge",
			"name": "镜泉石桥",
			"region_id": "sector-arch",
			"chunk": Vector2i(4, 0),
			"pos": Vector3(560.0, 20.6, 92.0),
			"anchor": Vector3(560.0, 18.85, 92.0),
			"type": "landmark_phase5b",
			"tag": "湿石拱桥 · 樱花垂枝镜泉溪",
			"showcase_cam_pos": Vector3(548.2, 22.1, 87.8),
			"showcase_cam_target": Vector3(561.0, 20.3, 92.6),
		},
		{
			"id": "dusktide-sea-arch",
			"name": "海崖石拱",
			"region_id": "sector-deep",
			"chunk": Vector2i(-4, -5),
			"pos": Vector3(-520.0, 12.6, -512.0),
			"anchor": Vector3(-524.5, 12.0, -508.5),
			"type": "landmark_phase5b",
			"tag": "赤崖石拱 · 潮汐圣殿前庭",
			"showcase_cam_pos": Vector3(-541.5, 18.8, -493.5),
			"showcase_cam_target": Vector3(-515.0, 15.2, -516.5),
		},
		{
			"id": "skycity-cloud-bridges",
			"name": "天城云桥",
			"region_id": "sector-sky",
			"chunk": Vector2i(0, -3),
			"pos": Vector3(136.0, 117.2, -330.0),
			"anchor": Vector3(146.0, 118.2, -350.0),
			"type": "landmark_phase5b",
			"tag": "浮空云桥 · 星环观象岛链",
			"showcase_cam_pos": Vector3(158.0, 126.5, -296.0),
			"showcase_cam_target": Vector3(124.0, 117.8, -328.0),
		},
		{
			"id": "bellwind-sunlit-windmill",
			"name": "向阳坡风车",
			"region_id": "sector-start",
			"chunk": Vector2i(0, 0),
			"pos": Vector3(46.0, 10.2, 48.0),
			"anchor": Vector3(46.0, 8.6, 48.0),
			"type": "landmark_frontier",
			"tag": "向阳坡 · 旋转木翼风车",
			"showcase_cam_pos": Vector3(31.0, 14.5, 35.0),
			"showcase_cam_target": Vector3(46.0, 13.8, 48.0),
		},
		{
			"id": "silverleaf-sakura-moongate",
			"name": "绯樱月门花亭",
			"region_id": "sector-arch",
			"chunk": Vector2i(4, 0),
			"pos": Vector3(545.5, 20.6, 85.0),
			"anchor": Vector3(545.5, 19.6, 85.0),
			"type": "landmark_frontier",
			"tag": "银叶溪畔 · 绯樱月门花亭",
			"showcase_cam_pos": Vector3(556.0, 22.8, 91.5),
			"showcase_cam_target": Vector3(545.5, 21.6, 85.0),
		},
		{
			"id": "dusktide-amethyst-circle",
			"name": "紫晶共鸣石环",
			"region_id": "sector-deep",
			"chunk": Vector2i(-4, -5),
			"pos": Vector3(-532.0, 12.6, -528.0),
			"anchor": Vector3(-532.0, 11.8, -528.0),
			"type": "landmark_frontier",
			"tag": "暮潮海岸 · 紫晶共鸣石环",
			"showcase_cam_pos": Vector3(-520.0, 16.5, -516.0),
			"showcase_cam_target": Vector3(-532.0, 14.2, -528.0),
		},
	]


# ==============================================================================
# Dynamic Shader Factory & GLB Helpers (Auto-upgrades as Phase 5B Kits/Shaders land!)
# ==============================================================================

static func _ensure_factory() -> void:
	if _factory_checked:
		return
	_factory_checked = true
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if res is GDScript:
			_factory_script = res as GDScript
			for m in _factory_script.get_script_method_list():
				var mname: String = str(m.get("name", ""))
				var total_args: int = (m.get("args", []) as Array).size()
				var def_args: int = (m.get("default_args", []) as Array).size()
				_factory_method_sigs[mname] = {
					"req": maxi(0, total_args - def_args),
					"total": total_args,
				}


static func _call_factory_safe(method_name: String, preferred_args: Array) -> Material:
	_ensure_factory()
	if _factory_script == null or not _factory_method_sigs.has(method_name):
		return null
	var sig: Dictionary = _factory_method_sigs[method_name]
	var req: int = int(sig["req"])
	var total: int = int(sig["total"])
	var call_args: Array = []
	if preferred_args.size() <= total and preferred_args.size() >= req:
		call_args = preferred_args
	elif req == 0:
		call_args = []
	elif preferred_args.size() > total:
		call_args = preferred_args.slice(0, total)
	else:
		return null
	var out: Variant = _factory_script.callv(method_name, call_args)
	return out as Material if out is Material else null


static func _get_wet_stone_mat(
	tint: Color = Color(0.86, 0.85, 0.83),
	waterline: float = 0.0,
	wetness: float = 0.82,
	puddle_amount: float = 0.66,
	moss: float = 0.26
) -> Material:
	var m: Material = _call_factory_safe("create_wet_stone_material", [tint, wetness, puddle_amount, waterline, moss])
	if m != null:
		return m
	m = _call_factory_safe("create_wet_stone_material", [])
	if m != null:
		return m
	m = _call_factory_safe("create_cut_stone_material", [tint, "flags", waterline])
	if m != null:
		return m
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.28
	fb.metallic = 0.08
	return fb


static func _get_tidal_gold_mat(
	tint: Color = Color(0.84, 0.72, 0.58),
	surface: String = "sandstone",
	bronze_accent: Color = Color(0.88, 0.67, 0.34),
	waterline: float = -9999.0
) -> Material:
	var m: Material = _call_factory_safe("create_tidal_gold_material", [tint, bronze_accent, surface, waterline])
	if m != null:
		return m
	m = _call_factory_safe("create_tidal_gold_material", [])
	if m != null:
		return m
	m = _call_factory_safe("create_cut_stone_material", [tint, "wall", waterline])
	if m != null:
		return m
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.52
	fb.metallic = 0.22
	return fb


static func _get_lora_ring_mat(
	gold_color: Color = Color(1.0, 0.79, 0.35),
	violet_color: Color = Color(0.70, 0.45, 1.0),
	flow_speed: float = 1.35,
	rank_intensity: float = 1.20
) -> Material:
	var m: Material = _call_factory_safe("create_lora_ring_material", [gold_color, violet_color, flow_speed, rank_intensity])
	if m != null:
		return m
	m = _call_factory_safe("create_lora_ring_material", [])
	if m != null:
		return m
	return _make_glow_mat(gold_color, 1.8, 0.88)


static func _get_cut_stone_mat(tint: Color, surface: String = "wall", waterline: float = -9999.0) -> Material:
	var m: Material = _call_factory_safe("create_cut_stone_material", [tint, surface, waterline])
	if m != null:
		return m
	return _get_solid_mat(tint, 0.08, true, 0.35)


static func _get_gorge_rock_mat(tint: Color, layered: bool = true, moss: float = 0.32, pool_y: float = -9999.0) -> Material:
	var m: Material = _call_factory_safe("create_gorge_rock_material", [tint, layered, moss, pool_y])
	if m != null:
		return m
	return _get_solid_mat(tint, moss, true, 0.45)


static func _get_joinery_mat(tint: Color, kind: String = "timber") -> Material:
	var m: Material = _call_factory_safe("create_joinery_material", [tint, kind])
	if m != null:
		return m
	return _get_solid_mat(tint, 0.04, false, 0.40)


static func _get_solid_mat(tint: Color, moss: float = 0.10, is_rock: bool = false, scale_uv: float = 0.35) -> Material:
	var m: Material = _call_factory_safe("create_solid_material", [tint, moss, is_rock, scale_uv])
	if m != null:
		return m
	var fb := StandardMaterial3D.new()
	fb.albedo_color = tint
	fb.roughness = 0.82 if is_rock else 0.68
	return fb


static func _get_foliage_mat(light_c: Color, shadow_c: Color) -> Material:
	var m: Material = _call_factory_safe("create_foliage_material", [light_c, shadow_c])
	if m != null:
		return m
	var fb := StandardMaterial3D.new()
	fb.albedo_color = light_c.lerp(shadow_c, 0.25)
	fb.roughness = 0.78
	fb.cull_mode = BaseMaterial3D.CULL_DISABLED
	return fb


static func _get_harbor_water_mat(is_mirror: bool = true) -> Material:
	# harborWater.ts + harborWaveSpectrum.ts + harborWaveGlints.ts render the
	# 12-component trochoid swell, capillary crest glints and the near-shore
	# depth ramp by default. The plain create_harbor_water_material() path is a
	# single-sine approximation, so prefer the spectrum material and only fall
	# back when the factory cannot build one.
	if not is_mirror:
		var spectrum: Material = _call_factory_safe("create_harbor_spectrum_water_material", [])
		if spectrum != null:
			return spectrum
	var m: Material = _call_factory_safe("create_harbor_water_material", [is_mirror])
	if m != null:
		return m
	var fb := StandardMaterial3D.new()
	fb.albedo_color = Color(0.14, 0.62, 0.76, 0.82)
	fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fb.roughness = 0.14
	return fb


static func _get_cascade_mat(fall_h: float = 8.0) -> Material:
	var m: Material = _call_factory_safe("create_cascade_material", [fall_h])
	if m != null:
		return m
	var fb := StandardMaterial3D.new()
	fb.albedo_color = Color(0.36, 0.86, 0.96, 0.78)
	fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fb.cull_mode = BaseMaterial3D.CULL_DISABLED
	return fb


static func _get_flame_mat() -> Material:
	var m: Material = _call_factory_safe("create_brazier_flame_material", [])
	if m != null:
		return m
	return _make_glow_mat(Color(1.0, 0.66, 0.20), 3.4, 0.92)


static func _make_glow_mat(col: Color, energy: float = 2.6, alpha: float = 1.0, additive: bool = false) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, alpha)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.20
	if alpha < 0.99 or additive:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	if additive:
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return mat


static func _instantiate_glb(model_file: String) -> Node3D:
	var path: String = "res://assets/models/" + model_file
	if not _glb_scene_cache.has(path):
		if ResourceLoader.exists(path):
			var res: Resource = load(path)
			_glb_scene_cache[path] = res if res is PackedScene else null
		else:
			_glb_scene_cache[path] = null
	var packed: Variant = _glb_scene_cache[path]
	if packed is PackedScene:
		var inst: Node = (packed as PackedScene).instantiate()
		if inst is Node3D:
			return inst as Node3D
	return null


static func _configure_instance_lod(root: Node, vis_end: float, cast_shadow: bool = true, visual_layers: int = 1) -> void:
	if root == null:
		return
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is GeometryInstance3D:
			var gi := cur as GeometryInstance3D
			gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			gi.layers = visual_layers
			if vis_end > 0.0:
				gi.visibility_range_end = vis_end
				gi.visibility_range_end_margin = 16.0
		for ch in cur.get_children():
			stack.append(ch)


static func _get_lighthouse_beam_mesh() -> ArrayMesh:
	if _beam_mesh_cache != null:
		return _beam_mesh_cache
	# Twin opposite soft volumetric amber searchlight cones extending +/- 28m along local X
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const SEGS: int = 12
	for dir_s in [-1.0, 1.0]:
		var r0: float = 0.42
		var r1: float = 3.85
		var l0: float = 0.65 * dir_s
		var l1: float = 28.0 * dir_s
		for i in range(SEGS):
			var a0: float = float(i) * TAU / float(SEGS)
			var a1: float = float((i + 1) % SEGS) * TAU / float(SEGS)
			var p00 := Vector3(l0, cos(a0) * r0, sin(a0) * r0)
			var p10 := Vector3(l0, cos(a1) * r0, sin(a1) * r0)
			var p01 := Vector3(l1, cos(a0) * r1 - 2.6, sin(a0) * r1)
			var p11 := Vector3(l1, cos(a1) * r1 - 2.6, sin(a1) * r1)
			var c_near := Color(1.0, 0.88, 0.56, 0.42)
			var c_far := Color(1.0, 0.72, 0.30, 0.0)
			st.set_color(c_near); st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(p00)
			st.set_color(c_near); st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p10)
			st.set_color(c_far);  st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p01)
			st.set_color(c_near); st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p10)
			st.set_color(c_far);  st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(p11)
			st.set_color(c_far);  st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p01)
	st.generate_normals()
	_beam_mesh_cache = st.commit()
	return _beam_mesh_cache


# ==============================================================================
# Lightweight Animated Landmark Controllers (0 extra draw calls overhead!)
# ==============================================================================

class RotatingSpinnerNode extends Node3D:
	var spin_speed_y: float = 0.55
	var spin_speed_x: float = 0.0
	var spin_speed_z: float = 0.0
	var bob_amp: float = 0.0
	var bob_freq: float = 1.6
	var _base_y: float = 0.0
	var _t: float = 0.0

	func _ready() -> void:
		_base_y = position.y

	func _process(delta: float) -> void:
		_t += delta
		if absf(spin_speed_y) > 0.001:
			rotation.y += delta * spin_speed_y
		if absf(spin_speed_x) > 0.001:
			rotation.x += delta * spin_speed_x
		if absf(spin_speed_z) > 0.001:
			rotation.z += delta * spin_speed_z
		if bob_amp > 0.001:
			position.y = _base_y + sin(_t * bob_freq) * bob_amp


# ==============================================================================
# REGION 1 · Bellwind Coast — 灯塔商港 (Harbor Lighthouse & Coastal Jetty Market)
# Chunk (-1, 0), Breakwater Headland ~(-92.5, 1.85, 52.5)
# ==============================================================================

static func build_bellwind_lighthouse_port(parent: Node3D, chunk_origin: Vector3) -> Node3D:
	var root := Node3D.new()
	root.name = "Phase5B_BellwindLighthousePort"
	parent.add_child(root)

	var to_local := func(wx: float, wy: float, wz: float) -> Vector3:
		return Vector3(wx - chunk_origin.x, wy, wz - chunk_origin.z)

	var headland_w := Vector3(-92.5, 1.85, 52.5)
	var headland: Vector3 = to_local.call(headland_w.x, headland_w.y, headland_w.z)
	var dock_end: Vector3 = to_local.call(-80.0, 1.50, 48.2)

	var wet_stone: Material = _get_wet_stone_mat(Color.html("#8b8e8b"), 0.0)
	var stone_cream: Material = _get_cut_stone_mat(Color.html("#ece4d4"), "wall", 0.0)
	var crimson_band: Material = _get_joinery_mat(Color.html("#b84336"), "plaster")
	var wood_crate: Material = _get_joinery_mat(Color.html("#7c5334"), "timber")
	var rope_mat: Material = _get_joinery_mat(Color.html("#c8a872"), "rope")
	var bronze_mat: Material = _get_joinery_mat(Color.html("#4c5856"), "bronze")
	var amber_glow: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.80, 0.34), 3.4)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("LighthousePortColliders")

	# 1. Carved Coastal Breakwater Headland (grounded deeply underwater to y=-4.8m!)
	# Outer wet-stone foundation + lowered sub-deck base topped by 1:1 Harbor Cobblestone Plaza (mode 4)
	m.add_cylinder(headland + Vector3(0.0, -3.55, 0.0), 8.2, 9.8, 6.2, wet_stone, 10, Vector3.ZERO, false)
	m.add_cylinder(headland + Vector3(0.0, -0.34, 0.0), 7.6, 8.2, 0.72, wet_stone, 10, Vector3.ZERO, false)
	m.add_cylinder(headland + Vector3(0.0, 0.14, 0.0), 3.55, 3.85, 0.32, stone_cream, 10, Vector3.ZERO, false)
	c.add_cylinder(headland + Vector3(0.0, -0.25, 0.0), 7.6, 0.80)

	# Low beveled seawall stone parapet blocks along the seaward west/south arc (leaving east jetty open!)
	for bi in range(7):
		var ba: float = deg_to_rad(88.0 + float(bi) * 28.0)
		var bp: Vector3 = headland + Vector3(cos(ba) * 7.05, 0.42, sin(ba) * 7.05)
		var byaw: float = rad_to_deg(atan2(cos(ba), sin(ba)))
		m.add_box(bp, Vector3(1.85, 0.72, 0.58), wet_stone, Vector3(0.0, byaw, 0.0), false)
		c.add_box(bp, Vector3(1.85, 0.72, 0.58), Vector3(0.0, byaw, 0.0))

	# 2. Walkable Wet-Stone Coastal Jetty linking Harbor T-Dock (-80, 1.50, 48.2) -> Headland (-92.5, 1.85, 52.5)
	var j_delta: Vector3 = headland - dock_end
	var j_horiz_len: float = Vector2(j_delta.x, j_delta.z).length()  # ~13.22m
	var j_mid: Vector3 = (dock_end + headland) * 0.5
	var j_yaw_rad: float = atan2(j_delta.x, j_delta.z)
	var j_yaw_deg: float = rad_to_deg(j_yaw_rad)
	var j_pitch_deg: float = -rad_to_deg(atan2(j_delta.y, maxf(0.1, j_horiz_len)))
	var j_fwd := Vector3(sin(j_yaw_rad), 0.0, cos(j_yaw_rad))
	var j_right := Vector3(cos(j_yaw_rad), 0.0, -sin(j_yaw_rad))

	# Jetty structural stone bed + continuous Jolt ramp collider (topped by 1:1 Harbor Cobblestone deck!)
	m.add_box(j_mid + Vector3(0.0, -0.26, 0.0), Vector3(4.35, 0.42, j_horiz_len + 1.4), wet_stone, Vector3(j_pitch_deg, j_yaw_deg, 0.0), false)
	c.add_box(j_mid + Vector3(0.0, -0.18, 0.0), Vector3(4.35, 0.42, j_horiz_len + 1.6), Vector3(j_pitch_deg, j_yaw_deg, 0.0))
	# Mooring bollards with coiled hemp rope (side kerbs now sculpted directly into Harbor Cobble paving!)
	for side_s in [-1.0, 1.0]:
		for k in range(3):
			var frac: float = 0.22 + float(k) * 0.28
			var bpos: Vector3 = dock_end.lerp(headland, frac) + j_right * (side_s * 1.92)
			m.add_cylinder(bpos + Vector3(0.0, 0.38, 0.0), 0.20, 0.24, 0.72, bronze_mat, 8, Vector3.ZERO, false)
			m.add_cylinder(bpos + Vector3(0.0, 0.36, 0.0), 0.25, 0.25, 0.18, rope_mat, 8, Vector3.ZERO, false)
	# Submerged arched jetty piers resting deep on seafloor (-4.4m)
	for pier_t in [0.22, 0.52, 0.80]:
		var pp: Vector3 = dock_end.lerp(headland, pier_t)
		m.add_box(Vector3(pp.x, -1.65, pp.z), Vector3(4.55, 5.8, 1.35), wet_stone, Vector3(0.0, j_yaw_deg, 0.0), false)

	# 3. Stacked Market Cargo Crates, Barrels & Rope Coils around Jetty Market
	var crate_spots: Array[Array] = [
		[headland + Vector3(3.8, 0.42, -3.2), Vector3(0.92, 0.84, 0.92), 18.0],
		[headland + Vector3(4.8, 0.38, -2.6), Vector3(0.78, 0.76, 0.78), -26.0],
		[headland + Vector3(4.1, 1.18, -3.0), Vector3(0.68, 0.68, 0.68), 42.0],
		[headland + Vector3(-4.2, 0.42, 3.6), Vector3(0.95, 0.84, 0.95), -14.0],
		[headland + Vector3(-3.3, 0.38, 4.4), Vector3(0.74, 0.74, 0.74), 28.0],
	]
	for cs in crate_spots:
		m.add_box(cs[0], cs[1], wood_crate, Vector3(0.0, float(cs[2]), 0.0), false)
		c.add_box(cs[0], cs[1], Vector3(0.0, float(cs[2]), 0.0))
	for r_off in [Vector3(4.8, 0.16, 2.4), Vector3(5.3, 0.16, 1.8), Vector3(-5.0, 0.16, -1.6)]:
		m.add_cylinder(headland + r_off, 0.42, 0.46, 0.32, rope_mat, 10, Vector3.ZERO, false)
	for brl_off in [Vector3(3.2, 0.50, 3.5), Vector3(3.9, 0.50, 3.9), Vector3(-4.6, 0.50, 2.6)]:
		m.add_cylinder(headland + brl_off, 0.34, 0.38, 0.96, wood_crate, 9, Vector3.ZERO, false)

	# 4. Hero Coastal Stone Lighthouse (`kit_lighthouse.glb` merged to 1 MeshInstance3D!)
	var lh_base: Vector3 = headland + Vector3(0.0, 0.25, 0.0)
	var lh_glb: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
		"res://assets/models/kit_lighthouse.glb",
		"KitLighthouseGLB",
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
		180.0,
		16.0,
		1
	)
	var beam_height: float = 13.06
	if lh_glb != null:
		lh_glb.position = lh_base
		lh_glb.rotation_degrees = Vector3(0.0, j_yaw_deg, 0.0)
		root.add_child(lh_glb)
		c.add_cylinder(lh_base + Vector3(0.0, 8.1, 0.0), 3.35, 16.2)
	else:
		# Exact fallback matching `@kit-sculptor`'s octagonal cream-sandstone & terracotta-banded lighthouse!
		m.add_cylinder(lh_base + Vector3(0.0, 0.85, 0.0), 2.75, 3.05, 1.70, wet_stone, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 3.60, 0.0), 2.38, 2.68, 3.85, stone_cream, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 6.35, 0.0), 2.20, 2.36, 1.75, crimson_band, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 9.05, 0.0), 1.92, 2.18, 3.70, stone_cream, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 11.15, 0.0), 2.48, 2.10, 0.65, bronze_mat, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 11.72, 0.0), 2.42, 2.42, 0.48, wet_stone, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 12.85, 0.0), 1.44, 1.48, 2.15, amber_glow, 8, Vector3.ZERO, false)
		for ci in range(8):
			var ca: float = float(ci) * TAU / 8.0
			m.add_cylinder(lh_base + Vector3(cos(ca) * 1.62, 12.85, sin(ca) * 1.62), 0.11, 0.12, 2.25, bronze_mat, 6, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 14.45, 0.0), 0.18, 2.18, 1.65, crimson_band, 8, Vector3.ZERO, false)
		m.add_cylinder(lh_base + Vector3(0.0, 15.65, 0.0), 0.05, 0.14, 1.10, amber_glow, 6, Vector3.ZERO, false)
		# Arched timber lighthouse entrance door facing the jetty
		m.add_box(lh_base + j_fwd * -2.65 + Vector3(0.0, 1.35, 0.0), Vector3(1.25, 2.35, 0.35), wood_crate, Vector3(0.0, j_yaw_deg, 0.0), false)
		c.add_cylinder(lh_base + Vector3(0.0, 6.5, 0.0), 2.75, 13.0)

	m.commit_to(root, "LighthousePortStatic", 90.0, 12.0)
	c.attach_to(root)

	# 4b. 1:1 Hand-Dressed Harbor Cobblestone Plaza & Jetty Deck (`PainterlyPavingRestorer` mode 4, tight vis cull!)
	var harbor_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		7.45, PainterlyPavingRestorer.MODE_HARBOR_COBBLE, 3.65, true, Color(0.95, 0.93, 0.90)
	)
	harbor_plaza.name = "LighthouseHarborCobblePlaza"
	harbor_plaza.position = headland + Vector3(0.0, 0.08, 0.0)
	harbor_plaza.visibility_range_end = 90.0
	harbor_plaza.visibility_range_end_margin = 10.0
	if harbor_plaza.material_override is ShaderMaterial:
		(harbor_plaza.material_override as ShaderMaterial).set_shader_parameter("waterline", 0.0)
	root.add_child(harbor_plaza)

	var jetty_pts := PackedVector3Array()
	for ji in range(6):
		var jt: float = lerpf(-0.04, 0.62, float(ji) / 5.0)
		jetty_pts.append(dock_end.lerp(headland, jt) + Vector3(0.0, 0.01, 0.0))
	var jetty_paving: MeshInstance3D = PainterlyPavingRestorer.build_stepping_stone_path(
		jetty_pts, 3.35, PainterlyPavingRestorer.MODE_HARBOR_COBBLE
	)
	jetty_paving.name = "LighthouseJettyCobbleDeck"
	jetty_paving.visibility_range_end = 90.0
	jetty_paving.visibility_range_end_margin = 10.0
	if jetty_paving.material_override is ShaderMaterial:
		(jetty_paving.material_override as ShaderMaterial).set_shader_parameter("waterline", 0.0)
	root.add_child(jetty_paving)

	# (Coastal breakwater grass/flowers, JettyLamps, and LighthouseSeaSwifts are folded into Chunk (-1,0)'s shared batches for -5 DCs!)

	# 5. Faceted Wet Wave-Breaker Sea Rocks hugging the western breakwater edge (1 MultiMesh, 1 DC!)
	var rock_tfs: Array[Transform3D] = []
	for r_spec in [
		[Vector3(-8.4, -0.4, 2.2),  Vector3(2.1, 1.4, 1.9), 22.0],
		[Vector3(-7.6, -0.5, -4.6), Vector3(2.4, 1.6, 2.1), -35.0],
		[Vector3(-3.8, -0.6, 7.6),  Vector3(1.9, 1.3, 1.8), 48.0],
		[Vector3(2.2,  -0.5, 7.9),  Vector3(1.8, 1.2, 1.7), -18.0],
		[Vector3(-5.8, -0.4, -6.8), Vector3(2.0, 1.4, 1.9), 72.0],
		[Vector3(-9.1, -0.6, -1.4), Vector3(1.7, 1.2, 1.6), 12.0],
	]:
		var off: Vector3 = r_spec[0]
		var sc: Vector3 = r_spec[1]
		rock_tfs.append(Transform3D(Basis(Vector3.UP, deg_to_rad(float(r_spec[2]))).scaled_local(sc), headland + off))
	MeshBatcher.spawn_mesh_multimesh_batch(
		root, "BreakwaterRocks", MeshBatcher.create_faceted_crag_mesh(), wet_stone,
		rock_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 88.0, 10.0, 1
	)

	# 6. Jetty Coastal Market Stalls (`kit_market_stall.glb` MultiMesh = 1 DC!)
	var stall_tfs: Array[Transform3D] = [
		Transform3D(Basis(Vector3.UP, deg_to_rad(140.0)), headland + Vector3(3.6, 0.08, -4.8)),
		Transform3D(Basis(Vector3.UP, deg_to_rad(25.0)),  headland + Vector3(-2.6, 0.08, 5.2)),
	]
	MeshBatcher.spawn_glb_multimesh_batch(
		root, "JettyMarketStalls", "res://assets/models/kit_market_stall.glb",
		stall_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 86.0, 10.0, 1
	)

	# 7. Rotating Glowing Amber Lighthouse Beam (1 DC, additive unshaded!) + Beacon OmniLight3D
	var spinner := RotatingSpinnerNode.new()
	spinner.name = "LighthouseRotatingBeam"
	spinner.spin_speed_y = 0.55
	spinner.position = lh_base + Vector3(0.0, beam_height, 0.0)
	root.add_child(spinner)

	var beam_mi := MeshInstance3D.new()
	beam_mi.mesh = _get_lighthouse_beam_mesh()
	var beam_mat := _make_glow_mat(Color(1.0, 0.82, 0.40), 2.2, 0.34, true)
	beam_mat.vertex_color_use_as_albedo = true
	beam_mi.material_override = beam_mat
	beam_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	beam_mi.visibility_range_end = 175.0
	spinner.add_child(beam_mi)

	var beacon_light := OmniLight3D.new()
	beacon_light.position = lh_base + Vector3(0.0, beam_height, 0.0)
	beacon_light.light_color = Color(1.0, 0.78, 0.36)
	beacon_light.light_energy = 4.2
	beacon_light.omni_range = 22.0
	beacon_light.shadow_enabled = false
	root.add_child(beacon_light)

	# 8. Phase 5B Addendum — 海要塞 (PainterlyHarborFort, 1:1 harborFort.ts): the sea fort
	# stands off the headland's western shoulder in open K01 water (seabed ≈ -3.0 m there),
	# its wet-stone drum feet breaking the surface at TOWER_FOOT = -0.55 m. Batched masonry
	# keeps it to ~5 DCs; the K01 mirror pass picks it up for free at HIGH tier.
	PainterlyHarborFort.build_fort(root, Vector3(12.0, 0.0, 40.0), {})

	return root


# ==============================================================================
# REGION 2 · Silverleaf Forest — 镜泉石桥与湿石雨桥 (Mirror-Spring Stone Arch Bridge)
# Chunk (4, 0), Contour-Aligned Span at ~(560, 20.15, 92)
# ==============================================================================

static func build_silverleaf_stone_bridge(parent: Node3D, chunk_origin: Vector3) -> Node3D:
	var root := Node3D.new()
	root.name = "Phase5B_SilverleafStoneBridge"
	parent.add_child(root)

	var to_local := func(wx: float, wy: float, wz: float) -> Vector3:
		return Vector3(wx - chunk_origin.x, wy, wz - chunk_origin.z)

	# Exact Godot 64-bit contour at (560, 92): y=18.61 (NNE 563.6,84.8=19.53 <-> SSW 556.4,99.2=17.79)
	# Bridge local +Z aligns along this contour (yaw = -26.5 deg); stream flows perpendicular NW -> SE!
	var center_w := Vector3(560.0, 18.85, 92.0)
	var center: Vector3 = to_local.call(center_w.x, center_w.y, center_w.z)
	var bridge_yaw_deg: float = -26.5
	var b_basis := Basis(Vector3.UP, deg_to_rad(bridge_yaw_deg))
	var stream_y: float = 18.56

	var wet_stone: Material = _get_wet_stone_mat(Color.html("#6e7a78"), stream_y)
	var mossy_gorge: Material = _get_gorge_rock_mat(Color.html("#3d5a5c"), true, 0.42, stream_y)
	var bridge_ashlar: Material = _get_cut_stone_mat(Color.html("#b4b9b2"), "arch", stream_y)
	var bronze_trim: Material = _get_joinery_mat(Color.html("#5a6c64"), "bronze")
	var lantern_glow: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.86, 0.52), 3.2)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("StoneBridgeColliders")

	# 1. Mount `kit_stone_bridge.glb` merged to 1 MeshInstance3D with wet-stone deck override!
	var bridge_glb: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
		"res://assets/models/kit_stone_bridge.glb",
		"KitStoneBridgeGLB",
		GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
		185.0,
		16.0,
		1,
		"bridgedeck",
		wet_stone
	)
	if bridge_glb != null:
		bridge_glb.position = center
		bridge_glb.rotation_degrees = Vector3(0.0, bridge_yaw_deg, 0.0)
		root.add_child(bridge_glb)
	else:
		# Graceful parabolic wet-stone arch bridge matching `kit_stone_bridge.glb` (16m span along Z, 4.6m wide)
		const SEGS: int = 8
		const HALF_SPAN: float = 8.0
		const ARCH_RISE: float = 1.90
		for i in range(SEGS):
			var t0: float = float(i) / float(SEGS)
			var t1: float = float(i + 1) / float(SEGS)
			var tm: float = (t0 + t1) * 0.5
			var z0: float = lerpf(-HALF_SPAN, HALF_SPAN, t0)
			var z1: float = lerpf(-HALF_SPAN, HALF_SPAN, t1)
			var zm: float = (z0 + z1) * 0.5
			var y0: float = ARCH_RISE * sin(PI * t0)
			var y1: float = ARCH_RISE * sin(PI * t1)
			var ym: float = (y0 + y1) * 0.5
			var seg_len: float = sqrt((z1 - z0) * (z1 - z0) + (y1 - y0) * (y1 - y0)) + 0.14
			var slope_deg: float = -rad_to_deg(atan2(y1 - y0, z1 - z0))
			var local_p: Vector3 = center + b_basis * Vector3(0.0, ym + 0.15, zm)
			# Wet-stone roadway deck slab
			m.add_box(local_p, Vector3(4.55, 0.42, seg_len), wet_stone, Vector3(slope_deg, bridge_yaw_deg, 0.0), true)
			# Carved stone parapets & beveled arch voussoirs along left/right flanks
			for sx in [-1.0, 1.0]:
				var par_p: Vector3 = center + b_basis * Vector3(sx * 2.12, ym + 0.78, zm)
				m.add_box(par_p, Vector3(0.38, 0.92, seg_len), bridge_ashlar, Vector3(slope_deg, bridge_yaw_deg, 0.0), true)
				# Spandrel wall descending cleanly below arch soffit near abutments
				if i <= 1 or i >= SEGS - 2:
					var sp_h: float = 2.6 + (1.0 - absf(tm - 0.5) * 2.0) * 1.4
					var sp_p: Vector3 = center + b_basis * Vector3(sx * 1.98, ym - sp_h * 0.5, zm)
					m.add_box(sp_p, Vector3(0.55, sp_h, seg_len), mossy_gorge, Vector3(0.0, bridge_yaw_deg, 0.0), false)
		# 4 Stone Newel Posts + Recessed Warm Bridge Lanterns
		for pz in [-7.6, 7.6]:
			for sx in [-1.0, 1.0]:
				var np: Vector3 = center + b_basis * Vector3(sx * 2.15, 0.85, pz)
				m.add_box(np, Vector3(0.68, 1.95, 0.68), bridge_ashlar, Vector3(0.0, bridge_yaw_deg, 0.0), true)
				m.add_cylinder(np + Vector3(0.0, 1.25, 0.0), 0.18, 0.22, 0.44, lantern_glow, 8, Vector3.ZERO, false)
				m.add_cylinder(np + Vector3(0.0, 1.56, 0.0), 0.05, 0.34, 0.28, bronze_trim, 8, Vector3.ZERO, false)

	# 2. Grounded Wet-Stone Abutment Foundations & Approach Ramps (BOTH ends seamlessly root -3.8m into terrain!)
	for end_s in [-1.0, 1.0]:
		var abut_p: Vector3 = center + b_basis * Vector3(0.0, -1.82, end_s * 9.35)
		m.add_box(abut_p, Vector3(5.6, 3.6, 3.6), wet_stone, Vector3(0.0, bridge_yaw_deg, 0.0), true)
		c.add_box(center + b_basis * Vector3(0.0, -0.18, end_s * 9.65), Vector3(5.4, 0.50, 4.0), Vector3(end_s * -8.5, bridge_yaw_deg, 0.0))

	# 3. Exact Walkable Parabolic Jolt 3D Static Collision matching `kit_stone_bridge.glb` (`y(z) = 0.02 + 1.62*(1-(z/8)^2)`)!
	const COL_SEGS: int = 8
	for ci in range(COL_SEGS):
		var z0: float = lerpf(-8.0, 8.0, float(ci) / float(COL_SEGS))
		var z1: float = lerpf(-8.0, 8.0, float(ci + 1) / float(COL_SEGS))
		var y0: float = 0.02 + 1.62 * (1.0 - (z0 / 8.0) * (z0 / 8.0))
		var y1: float = 0.02 + 1.62 * (1.0 - (z1 / 8.0) * (z1 / 8.0))
		var seg_l: float = sqrt((z1 - z0) * (z1 - z0) + (y1 - y0) * (y1 - y0)) + 0.14
		var pitch_d: float = -rad_to_deg(atan2(y1 - y0, z1 - z0))
		var cp: Vector3 = center + b_basis * Vector3(0.0, (y0 + y1) * 0.5 - 0.18, (z0 + z1) * 0.5)
		c.add_box(cp, Vector3(4.5, 0.36, seg_l), Vector3(pitch_d, bridge_yaw_deg, 0.0))
		for sx in [-1.0, 1.0]:
			var rp: Vector3 = center + b_basis * Vector3(sx * 2.09, (y0 + y1) * 0.5 + 0.58, (z0 + z1) * 0.5)
			c.add_box(rp, Vector3(0.42, 1.05, seg_l), Vector3(pitch_d, bridge_yaw_deg, 0.0))

	# 4. Sculpted Wet-Stone Gorge Stream Bed (dark slate bed under the turquoise Mirror-Spring water)
	var bed_pos: Vector3 = center + b_basis * Vector3(0.0, -0.78, 0.0)
	m.add_box(bed_pos, Vector3(19.0, 0.55, 8.6), mossy_gorge, Vector3(0.0, bridge_yaw_deg, 0.0), false)

	# 4A. Region 2 Frontier Landmark — 银叶溪畔绯樱月门花亭 (Sakura Moon-Gate Flower Pavilion at (545.5, h, 85.0), 0 extra DCs!)
	var mg_w := Vector3(545.5, WorldHeightfield.sample_height(545.5, 85.0), 85.0)
	var mg_c: Vector3 = to_local.call(mg_w.x, mg_w.y, mg_w.z)
	var mg_yaw_deg: float = 63.5
	var mg_b := Basis(Vector3.UP, deg_to_rad(mg_yaw_deg))
	# Grounded octagonal mossy stone dais (embedded -2.2m so downhill side never floats)
	m.add_cylinder(mg_c + Vector3(0.0, -0.95, 0.0), 4.85, 5.35, 2.35, mossy_gorge, 8, Vector3(0.0, mg_yaw_deg, 0.0), false)
	m.add_cylinder(mg_c + Vector3(0.0, 0.34, 0.0), 4.45, 4.75, 0.34, bridge_ashlar, 8, Vector3(0.0, mg_yaw_deg, 0.0), false)
	c.add_cylinder(mg_c + Vector3(0.0, 0.15, 0.0), 4.7, 0.72)
	# Carved circular Moon-Gate stone ring (12 segments framing a 2.15m walkable circular doorway!)
	var ring_center: Vector3 = mg_c + Vector3(0.0, 2.75, 0.0)
	for ri in range(12):
		var ra: float = float(ri) * TAU / 12.0
		var seg_p: Vector3 = ring_center + mg_b * Vector3(cos(ra) * 2.28, sin(ra) * 2.28, 0.0)
		var seg_rot := Vector3(0.0, mg_yaw_deg, rad_to_deg(ra) + 90.0)
		m.add_box(seg_p, Vector3(1.28, 0.56, 0.76), bridge_ashlar, seg_rot, false)
	# Moon-Gate lower flank buttresses + walkable Jolt piers (3.3m central doorway clear!)
	for sx in [-1.0, 1.0]:
		var bp_mg: Vector3 = mg_c + mg_b * Vector3(sx * 2.45, 1.75, 0.0)
		m.add_box(bp_mg, Vector3(0.95, 2.65, 0.96), bridge_ashlar, Vector3(0.0, mg_yaw_deg, 0.0), false)
		c.add_box(bp_mg, Vector3(0.98, 2.70, 1.02), Vector3(0.0, mg_yaw_deg, 0.0))
	# Slender bronze-trimmed flower pergola posts & overhead trellis beams + hanging lanterns
	for px_s in [-1.0, 1.0]:
		for pz_s in [-1.0, 1.0]:
			var pp_mg: Vector3 = mg_c + mg_b * Vector3(px_s * 3.15, 2.15, pz_s * 2.25)
			m.add_cylinder(pp_mg, 0.14, 0.18, 3.65, bronze_trim, 8, Vector3.ZERO, false)
			c.add_cylinder(pp_mg, 0.20, 3.65)
		var bm_p: Vector3 = mg_c + mg_b * Vector3(px_s * 3.15, 4.02, 0.0)
		m.add_box(bm_p, Vector3(0.24, 0.24, 5.2), bronze_trim, Vector3(0.0, mg_yaw_deg, 0.0), false)
	for tz in [-2.0, -0.7, 0.7, 2.0]:
		m.add_box(mg_c + mg_b * Vector3(0.0, 4.22, tz), Vector3(6.9, 0.16, 0.20), bronze_trim, Vector3(0.0, mg_yaw_deg, 0.0), false)
	for sx in [-1.0, 1.0]:
		m.add_sphere(mg_c + mg_b * Vector3(sx * 2.35, 3.55, 1.65), 0.24, 0.42, lantern_glow, 8, 5, false)

	# Layer the wet cobbles into the existing masonry surface. The wide
	# skirt carries the downstream lip where the natural hillside falls away.
	var shore := RandomNumberGenerator.new()
	shore.seed = 560092
	for bank in [-1.0, 1.0]:
		for k in range(26):
			var along := -10.0 + k * 0.76
			var margin := 4.38 + 0.26 * sin(along * 1.4 + bank) + shore.randf_range(-0.13, 0.13)
			var r := shore.randf_range(0.72, 1.10)
			var stone := center + b_basis * Vector3(along, -0.52, bank * margin)
			m.add_sphere(stone, r, shore.randf_range(0.74, 1.30), wet_stone, 7, 3, false)
			for j in range(3):
				var pebble := stone + b_basis * Vector3(shore.randf_range(-0.4, 0.4), 0.19, -bank * shore.randf_range(0.6, 1.26))
				var size := shore.randf_range(0.09, 0.32)
				m.add_sphere(pebble, size, size * 1.12, wet_stone, 6, 2, false)
	m.commit_to(root, "SilverleafBridgeStatic", 185.0, 18.0)
	c.attach_to(root)

	# 4b. 1:1 Irregular Mossy Flagstone Approach Paths on BOTH Bridge Ends (`PainterlyPavingRestorer` mode 0, 2 DCs!)
	for end_idx in range(2):
		var end_s: float = -1.0 if end_idx == 0 else 1.0
		var app_pts := PackedVector3Array()
		for pi in range(6):
			var frac: float = float(pi) / 5.0
			var lz: float = end_s * lerpf(7.85, 14.6, frac)
			var lx: float = sin(frac * PI) * 0.45 * end_s
			var wp_pt: Vector3 = center_w + b_basis * Vector3(lx, 0.0, lz)
			var terrain_pt_y: float = WorldHeightfield.sample_height(wp_pt.x, wp_pt.z)
			var blend_y: float = lerpf(center_w.y + 0.02, terrain_pt_y + 0.02, clampf(frac * 1.15, 0.0, 1.0))
			app_pts.append(to_local.call(wp_pt.x, blend_y, wp_pt.z))
		var app_mi: MeshInstance3D = PainterlyPavingRestorer.build_stepping_stone_path(
			app_pts, 3.55, PainterlyPavingRestorer.MODE_TOWN_FLAGSTONE
		)
		app_mi.name = "BridgeMossyFlagstoneApproach_%d" % end_idx
		app_mi.visibility_range_end = 165.0
		app_mi.visibility_range_end_margin = 16.0
		if app_mi.material_override is ShaderMaterial:
			var sm := app_mi.material_override as ShaderMaterial
			sm.set_shader_parameter("stone_tint", Color(0.76, 0.78, 0.74))
			sm.set_shader_parameter("moss_amount", 0.46)
			sm.set_shader_parameter("wetness", 0.34)
			sm.set_shader_parameter("waterline", stream_y)
		root.add_child(app_mi)

	# 5. Shimmering Mirror-Spring Turquoise Stream Ribbon flowing beneath the stone arch + Cascade Spill!
	var stream_water := MeshInstance3D.new()
	stream_water.name = "MirrorSpringStreamWater"
	var sp_plane := PlaneMesh.new()
	sp_plane.size = Vector2(20.0, 8.4)
	sp_plane.subdivide_width = 16
	sp_plane.subdivide_depth = 8
	stream_water.mesh = sp_plane
	var spring := ShaderMaterial.new()
	spring.shader = preload("res://shaders/spring_shallows.gdshader")
	stream_water.material_override = spring
	# Keep clear of the existing quay coping and its mosaic at 18.40 m.
	stream_water.position = center + b_basis * Vector3(-0.6, stream_y - center_w.y, 0.0)
	stream_water.rotation_degrees = Vector3(0.0, bridge_yaw_deg, 0.0)
	stream_water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	stream_water.layers = 2
	stream_water.visibility_range_end = 180.0
	root.add_child(stream_water)

	# Graceful downstream silk cascade spilling SE from the bridge's stream apron toward Silverleaf Valley!
	var spill_start_a: Vector3 = center + b_basis * Vector3(8.6, stream_y - center_w.y, -1.6)
	var spill_start_b: Vector3 = center + b_basis * Vector3(8.6, stream_y - center_w.y, 1.6)
	var spill_end_a: Vector3 = to_local.call(572.5, WorldHeightfield.sample_height(572.5, 95.5) - 0.1, 95.5)
	var spill_end_b: Vector3 = to_local.call(570.5, WorldHeightfield.sample_height(570.5, 99.0) - 0.1, 99.0)
	var spill_mi := MeshInstance3D.new()
	spill_mi.name = "MirrorSpringSpillCascade"
	spill_mi.mesh = CutStoneGeometry.build_slender_waterfall_rills_mesh([
		[spill_start_a, spill_end_a, 1.45, 1.3, 1.4],
		[spill_start_b, spill_end_b, 1.30, 3.7, 1.2],
	])
	spill_mi.material_override = _get_cascade_mat(7.5)
	spill_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	spill_mi.visibility_range_end = 175.0
	root.add_child(spill_mi)

	# 6. Mossy Gorge Rock Rims flanking the Mirror-Spring Stream (`GorgeRockRims.ts` rhythm, 1 MultiMesh DC!)
	var rim_tfs: Array[Transform3D] = []
	for rs in [
		[Vector3(-7.8, -0.8, -4.8), Vector3(3.0, 2.4, 2.6), 18.0],
		[Vector3(-8.4, -0.7,  4.9), Vector3(3.2, 2.6, 2.8), -32.0],
		[Vector3(-3.2, -0.9, -5.2), Vector3(2.4, 1.8, 2.2), 45.0],
		[Vector3(-3.0, -0.9,  5.3), Vector3(2.5, 1.9, 2.3), -24.0],
		[Vector3(4.6, -1.85, -5.5), Vector3(2.35, 1.16, 1.92), 62.0],
		[Vector3(4.8, -1.85,  5.6), Vector3(2.50, 1.20, 1.95), -54.0],
		[Vector3(8.4, -3.45, -5.3), Vector3(2.55, 1.52, 1.82), 14.0],
		[Vector3(8.6, -3.52,  5.4), Vector3(2.52, 1.54, 1.88), -18.0],
		[Vector3(-10.5, -1.28, 0.0), Vector3(2.2, 0.88, 3.2), 8.0],
		[Vector3(5.2, -4.3, 0.0), Vector3(3.6, 1.82, 3.0), 0.0],
	]:
		var lp: Vector3 = center + b_basis * (rs[0] as Vector3)
		var lsc: Vector3 = rs[1]
		rim_tfs.append(Transform3D(Basis(Vector3.UP, deg_to_rad(bridge_yaw_deg + float(rs[2]))).scaled_local(lsc), lp))
	MeshBatcher.spawn_mesh_multimesh_batch(
		root, "BridgeGorgeRockRims", MeshBatcher.create_faceted_crag_mesh(), mossy_gorge,
		rim_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 165.0, 16.0, 1
	)

	# 6b. 1:1 Riparian Reeds, Ferns & White Gold-Core Rock Lilies (`PainterlyMeadowRestorer`, 2 DCs on layer 4!)
	var rip_samples: Array[Dictionary] = []
	for rs_spec in [
		# Hero white rock lilies hugging mossy gorge boulders (foreground SE & upstream NW banks!)
		[Vector3(-5.2, -0.18, -4.1), "rock_lily", 1.05],
		[Vector3(-4.8, -0.18,  4.2), "rock_lily", 1.12],
		[Vector3(5.6,  -0.22, -4.2), "rock_lily", 1.08],
		[Vector3(5.4,  -0.22,  4.3), "rock_lily", 1.16],
		[Vector3(2.8,  -0.20,  4.6), "rock_lily", 1.02],
		[Vector3(7.4,  -0.26,  3.9), "rock_lily", 1.10],
		# Arching V-folded stream reeds, golden seed spikes & lush ferns lining BOTH creek banks
		[Vector3(-7.6, -0.24, -4.3), "mixed", 1.05],
		[Vector3(-6.2, -0.24,  4.5), "mixed", 1.10],
		[Vector3(-2.6, -0.22, -4.8), "mixed", 0.96],
		[Vector3(-2.2, -0.22,  4.9), "mixed", 1.04],
		[Vector3(2.4,  -0.24, -4.8), "mixed", 1.02],
		[Vector3(3.8,  -0.25,  4.8), "mixed", 1.08],
		[Vector3(6.8,  -0.28, -4.4), "mixed", 1.14],
		[Vector3(7.2,  -0.28,  4.5), "mixed", 1.12],
		[Vector3(-8.8, -0.20, -3.5), "mixed", 1.00],
		[Vector3(-8.5, -0.20,  3.7), "mixed", 1.06],
	]:
		var rel_p: Vector3 = rs_spec[0] as Vector3
		var lp: Vector3 = center + b_basis * rel_p
		rip_samples.append({
			"local_pos": lp,
			"world_pos": chunk_origin + lp,
			"kind": str(rs_spec[1]),
			"scale": float(rs_spec[2]),
		})
	for bank in [-1.0, 1.0]:
		for k in range(18):
			var along := -8.5 + k * 0.98
			if absf(along) < 2.45:
				continue
			var lp := center + b_basis * Vector3(along, -0.19, bank * (3.65 + shore.randf_range(-0.25, 0.16)))
			rip_samples.append({"local_pos": lp, "world_pos": chunk_origin + lp,
				"kind": "rock_lily" if k % 3 == 0 else "mixed", "scale": shore.randf_range(0.68, 1.18)})
	var bridge_riparian: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(rip_samples)
	bridge_riparian.name = "BridgeRiparianFlora"
	root.add_child(bridge_riparian)

	# 6c. 1:1 Curved Meadow Grass & 5/6-Color Wildflower Banks Flanking the Mossy Bridge Approaches (2 DCs on layer 4!)
	var br_grass_samples: Array[Dictionary] = []
	var br_flower_samples: Array[Dictionary] = []
	var br_flower_anchors := PackedVector3Array()
	for side_end in [-1.0, 1.0]:
		for flank in [-1.0, 1.0]:
			for k in range(18):
				var t_k: float = float(k) / 17.0
				var lz: float = side_end * lerpf(6.8, 15.2, t_k)
				var lx: float = flank * (2.65 + fmod(float(k * 7 + (1 if flank > 0.0 else 3)), 5.0) * 0.92)
				var wp_p: Vector3 = center_w + b_basis * Vector3(lx, 0.0, lz)
				var gy: float = WorldHeightfield.sample_height(wp_p.x, wp_p.z)
				if gy < stream_y - 0.05:
					continue
				var lp: Vector3 = to_local.call(wp_p.x, gy, wp_p.z)
				br_grass_samples.append({
					"local_pos": lp,
					"world_pos": Vector3(wp_p.x, gy, wp_p.z),
					"scale": 0.86 + fmod(float(k * 11), 4.0) * 0.11,
				})
				if k % 2 == 0:
					var fp: Vector3 = lp + Vector3(0.18 * flank, 0.0, 0.15 * side_end)
					br_flower_samples.append({
						"local_pos": fp,
						"world_pos": Vector3(wp_p.x + 0.18 * flank, gy, wp_p.z + 0.15 * side_end),
						"scale": 0.95 + fmod(float(k * 5), 4.0) * 0.10,
						"species": (k / 2 + (0 if side_end < 0.0 else 3)) % 6,
					})
					br_flower_anchors.append(fp + Vector3(0.0, 0.34, 0.0))
	root.add_child(PainterlyMeadowRestorer.build_meadow_grass_multimesh(
		chunk_origin, br_grass_samples, {"biome": "arch", "max_distance": 66.0}, "medium"
	))
	root.add_child(PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(br_flower_samples, "arch"))

	# 7. Framing Weeping Sakura Dabs & Silverleaf Broadleaf Trees (`PainterlyCrowns`, 4 DC total!)
	var sakura_tfs: Array[Transform3D] = []
	var broad_tfs: Array[Transform3D] = []
	for t_spec in [
		[Vector3(-4.8, 0.0, -9.8), 1.38, true],
		[Vector3(4.6,  0.0, -9.2), 1.24, true],
		[Vector3(-4.5, 0.0,  9.8), 1.32, true],
		# Shifted clear of Shot #13 camera ray (570.4, 23.6, 101.4) -> (560, 20, 92) for 100% unobstructed bridge + moon-gate vista!
		[Vector3(-6.2, 0.0, 11.4), 1.26, true],
		[Vector3(-11.2, 0.0, -6.2), 1.44, false],
		[Vector3(-10.8, 0.0,  6.5), 1.36, false],
	]:
		var off: Vector3 = t_spec[0]
		var wp3: Vector3 = center_w + b_basis * off
		var gy: float = WorldHeightfield.sample_height(wp3.x, wp3.z)
		var sc: float = float(t_spec[1])
		var tf := Transform3D(Basis(Vector3.UP, wp3.x * 0.5).scaled_local(Vector3(sc, sc, sc)), to_local.call(wp3.x, gy - 0.14, wp3.z))
		if bool(t_spec[2]):
			sakura_tfs.append(tf)
		else:
			broad_tfs.append(tf)
	# Append 2 weeping sakuras framing the Moon-Gate Flower Pavilion (0 extra DCs!)
	for mg_t in [[Vector2(541.5, 81.2), 1.32], [Vector2(549.8, 81.8), 1.24]]:
		var mtp: Vector2 = mg_t[0]
		var mty: float = WorldHeightfield.sample_height(mtp.x, mtp.y)
		var msc: float = float(mg_t[1])
		sakura_tfs.append(Transform3D(Basis(Vector3.UP, mtp.x * 0.4).scaled_local(Vector3(msc, msc, msc)), to_local.call(mtp.x, mty - 0.14, mtp.y)))
	PainterlyCrowns.spawn_tree_multimesh(root, "BridgeSakuras", "cherry", sakura_tfs, false, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 175.0, 16.0, 1)
	PainterlyCrowns.spawn_tree_multimesh(root, "BridgeBroadleafs", "broadleaf", broad_tfs, false, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 175.0, 16.0, 1)

	# 8. Warm Bridge Lantern Light + Butterflies + Drifting Sakura Petals + Stream Mist!
	var b_light := OmniLight3D.new()
	b_light.position = center + Vector3(0.0, 3.8, 0.0)
	b_light.light_color = Color(1.0, 0.84, 0.54)
	b_light.light_energy = 2.6
	b_light.omni_range = 18.0
	b_light.shadow_enabled = false
	root.add_child(b_light)

	var bridge_butterflies: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		center + Vector3(0.0, 1.1, 0.0), 18, 11.5, br_flower_anchors, "arch"
	)
	bridge_butterflies.name = "BridgePaintedButterflies"
	root.add_child(bridge_butterflies)
	AmbientLifeVFX.spawn_particles(root, "BridgeSakuraPetals", "sakura_petals", center + Vector3(0.0, 5.2, 0.0), Vector3(10.0, 3.2, 10.0), 36)
	AmbientLifeVFX.spawn_particles(root, "BridgeStreamMist", "waterfall_mist", center + b_basis * Vector3(9.5, -2.5, 0.0), Vector3(3.2, 1.4, 3.6), 18)

	return root


# ==============================================================================
# REGION 3 · Dusk-Tide Coast — 海崖石拱与潮汐圣殿前庭 (Crimson Sea-Arch & Forecourt)
# Chunk (-4, -5), Framing `tide-echo-ruins` entry ~(-510, 12.0, -520)
# ==============================================================================

static func build_dusktide_sea_arch_forecourt(parent: Node3D, chunk_origin: Vector3) -> Node3D:
	var root := Node3D.new()
	root.name = "Phase5B_DuskTideSeaArchForecourt"
	parent.add_child(root)

	var to_local := func(wx: float, wy: float, wz: float) -> Vector3:
		return Vector3(wx - chunk_origin.x, wy, wz - chunk_origin.z)

	var temple_w := Vector3(-510.0, 12.0, -520.0)
	var temple_c: Vector3 = to_local.call(temple_w.x, temple_w.y, temple_w.z)
	# Ceremonial SW approach axis pointing from Sea-Arch (-524.5, 12.0, -508.5) -> Temple Center (-510, 12.0, -520)
	var arch_w := Vector3(-524.5, 12.0, -508.5)
	var arch_c: Vector3 = to_local.call(arch_w.x, arch_w.y, arch_w.z)
	var axis_vec: Vector3 = temple_c - arch_c
	var axis_len: float = Vector2(axis_vec.x, axis_vec.z).length()  # ~18.5m
	var axis_yaw_rad: float = atan2(axis_vec.x, axis_vec.z)
	var axis_yaw_deg: float = rad_to_deg(axis_yaw_rad)
	var axis_b := Basis(Vector3.UP, axis_yaw_rad)

	var crimson_stone: Material = _get_tidal_gold_mat(Color.html("#8c483a"))
	var dark_sandstone: Material = _get_cut_stone_mat(Color.html("#5e322c"), "wall", -9999.0)
	var bronze_mat: Material = _get_joinery_mat(Color.html("#9c7848"), "bronze")
	var gold_violet_glow: Material = _get_lora_ring_mat(Color.html("#e4a844"))
	var violet_portal_glow: StandardMaterial3D = _make_glow_mat(Color.html("#7458be"), 0.68, 0.88)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("DuskTideForecourtColliders")

	# 1. Monumental Crimson Sea-Arch (`kit_sea_arch.glb` merged to 1 MeshInstance3D!)
	var sea_arch_glb: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
		"res://assets/models/kit_sea_arch.glb",
		"KitSeaArchGLB",
		GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
		200.0,
		16.0,
		1
	)
	if sea_arch_glb != null:
		sea_arch_glb.position = arch_c
		sea_arch_glb.rotation_degrees = Vector3(0.0, axis_yaw_deg, 0.0)
		root.add_child(sea_arch_glb)
		# Exact pier & lintel Jolt colliders leaving the 6.0m x 7.4m central portal 100% open & walkable!
		for sx in [-1.0, 1.0]:
			c.add_box(arch_c + axis_b * Vector3(sx * 4.65, 5.15, 0.0), Vector3(3.3, 10.3, 3.2), Vector3(0.0, axis_yaw_deg, 0.0))
		c.add_box(arch_c + Vector3(0.0, 8.85, 0.0), Vector3(12.6, 2.9, 3.2), Vector3(0.0, axis_yaw_deg, 0.0))
	else:
		# Weathered stepped red-sandstone monumental sea archway + gilded tide-glyph inlays!
		for sx in [-1.0, 1.0]:
			var pier_p: Vector3 = arch_c + axis_b * Vector3(sx * 4.3, 0.0, 0.0)
			m.add_box(pier_p + Vector3(0.0, 0.55, 0.0), Vector3(3.1, 1.1, 3.4), dark_sandstone, Vector3(0.0, axis_yaw_deg, 0.0), true)
			m.add_box(pier_p + Vector3(0.0, 4.60, 0.0), Vector3(2.35, 7.2, 2.55), crimson_stone, Vector3(0.0, axis_yaw_deg, 0.0), true)
			m.add_box(pier_p + Vector3(0.0, 8.45, 0.0), Vector3(2.95, 0.72, 3.05), dark_sandstone, Vector3(0.0, axis_yaw_deg, 0.0), true)
			# Gilded tide-glyph inlay strips on both piers
			m.add_box(pier_p + axis_b * Vector3(0.0, 4.6, -1.32), Vector3(0.42, 5.4, 0.12), gold_violet_glow, Vector3(0.0, axis_yaw_deg, 0.0), false)
			c.add_box(pier_p + Vector3(0.0, 4.5, 0.0), Vector3(2.5, 9.0, 2.7), Vector3(0.0, axis_yaw_deg, 0.0))
		# Stepped monumental arch lintel & wave-frieze crown
		m.add_box(arch_c + Vector3(0.0, 9.55, 0.0), Vector3(11.8, 1.65, 3.0), crimson_stone, Vector3(0.0, axis_yaw_deg, 0.0), true)
		m.add_box(arch_c + Vector3(0.0, 10.65, 0.0), Vector3(9.4, 0.85, 2.4), dark_sandstone, Vector3(0.0, axis_yaw_deg, 0.0), true)
		m.add_box(arch_c + Vector3(0.0, 9.55, 0.0), Vector3(10.8, 0.28, 3.16), gold_violet_glow, Vector3(0.0, axis_yaw_deg, 0.0), false)

	# 2. Terraced Sandstone Ceremonial Causeway & Steps linking Sea-Arch -> Circular Tide Ruins Dais
	for st_i in range(4):
		var frac: float = float(st_i) / 4.0
		var st_p: Vector3 = arch_c.lerp(temple_c, 0.10 + frac * 0.28)
		var st_y: float = 0.12 + float(st_i) * 0.12
		m.add_box(Vector3(st_p.x, temple_c.y + st_y * 0.5, st_p.z), Vector3(7.4 - float(st_i) * 0.25, st_y + 0.16, 2.6), dark_sandstone if st_i % 2 == 0 else crimson_stone, Vector3(0.0, axis_yaw_deg, 0.0), true)
	# Smooth walkable ramp collider across the ceremonial staircase (0 snagging!)
	var ramp_mid: Vector3 = arch_c.lerp(temple_c, 0.24)
	c.add_box(Vector3(ramp_mid.x, temple_c.y + 0.28, ramp_mid.z), Vector3(7.4, 0.36, axis_len * 0.48), Vector3(-2.5, axis_yaw_deg, 0.0))

	# 3. 4 Terraced Sandstone Obelisks with Glowing Golden-Violet Glyph Rings flanking the Forecourt!
	var obelisk_offsets: Array[Array] = [
		[Vector3(-6.8, 0.0, 5.2), 8.6],
		[Vector3(6.8,  0.0, 5.2), 8.6],
		[Vector3(-7.6, 0.0, -3.5), 7.2],
		[Vector3(7.6,  0.0, -3.5), 7.2],
	]
	for ob in obelisk_offsets:
		var rel: Vector3 = ob[0]
		var ob_h: float = float(ob[1])
		var wp3: Vector3 = arch_w + axis_b * rel
		var oy: float = WorldHeightfield.sample_height(wp3.x, wp3.z)
		var op: Vector3 = to_local.call(wp3.x, oy, wp3.z)
		m.add_box(op + Vector3(0.0, 0.45, 0.0), Vector3(2.4, 0.90, 2.4), dark_sandstone, Vector3(0.0, axis_yaw_deg, 0.0), true)
		m.add_box(op + Vector3(0.0, 1.15, 0.0), Vector3(1.85, 0.55, 1.85), crimson_stone, Vector3(0.0, axis_yaw_deg, 0.0), true)
		m.add_cylinder(op + Vector3(0.0, 1.4 + ob_h * 0.45, 0.0), 0.42, 0.88, ob_h * 0.9, crimson_stone, 4, Vector3(0.0, axis_yaw_deg + 45.0, 0.0), true)
		# Sculpted bronze & subtle crystal glyph collar rings + faceted bronze pyramidion crown (ZERO flat neon triangles!)
		m.add_cylinder(op + Vector3(0.0, 1.4 + ob_h * 0.36, 0.0), 0.72, 0.74, 0.20, bronze_mat, 4, Vector3(0.0, axis_yaw_deg + 45.0, 0.0), false)
		m.add_cylinder(op + Vector3(0.0, 1.4 + ob_h * 0.68, 0.0), 0.56, 0.58, 0.20, violet_portal_glow, 4, Vector3(0.0, axis_yaw_deg + 45.0, 0.0), false)
		# Tapered faceted bronze pyramidion crown
		m.add_cylinder(op + Vector3(0.0, 1.4 + ob_h * 0.96, 0.0), 0.04, 0.44, 0.95, bronze_mat, 4, Vector3(0.0, axis_yaw_deg + 45.0, 0.0), false)
		c.add_box(op + Vector3(0.0, ob_h * 0.45, 0.0), Vector3(2.1, ob_h, 2.1), Vector3(0.0, axis_yaw_deg, 0.0))

	# 4. Warm Iron-Bronze Processional Torch Stands flanking the Forecourt & Portal
	var torch_positions: Array[Vector3] = [
		arch_c + axis_b * Vector3(-3.6, 0.0, 2.8),
		arch_c + axis_b * Vector3(3.6,  0.0, 2.8),
		temple_c + axis_b * Vector3(-4.2, 0.56, -5.8),
		temple_c + axis_b * Vector3(4.2,  0.56, -5.8),
	]
	for tp in torch_positions:
		m.add_cylinder(tp + Vector3(0.0, 1.35, 0.0), 0.14, 0.22, 2.70, bronze_mat, 8, Vector3.ZERO, false)
		m.add_cylinder(tp + Vector3(0.0, 2.72, 0.0), 0.48, 0.22, 0.36, dark_sandstone, 8, Vector3.ZERO, true)

	# 4A. Region 3 Frontier Landmark — 暮潮紫晶共鸣石环 (Resonant Amethyst Stone Circle at (-532, h, -528), 0 extra DCs!)
	var am_w := Vector3(-532.0, WorldHeightfield.sample_height(-532.0, -528.0), -528.0)
	var am_c: Vector3 = to_local.call(am_w.x, am_w.y, am_w.z)
	m.add_cylinder(am_c + Vector3(0.0, -0.95, 0.0), 6.2, 6.8, 2.25, dark_sandstone, 14, Vector3.ZERO, true)
	m.add_cylinder(am_c + Vector3(0.0, 0.28, 0.0), 5.65, 6.0, 0.34, crimson_stone, 14, Vector3.ZERO, true)
	m.add_torus(am_c + Vector3(0.0, 0.48, 0.0), 4.15, 4.42, bronze_mat, 22, 6, Vector3(90.0, 0.0, 0.0), false)
	m.add_cylinder(am_c + Vector3(0.0, 0.72, 0.0), 1.05, 1.35, 0.78, dark_sandstone, 8, Vector3.ZERO, true)
	c.add_cylinder(am_c + Vector3(0.0, 0.12, 0.0), 6.1, 0.65)
	c.add_cylinder(am_c + Vector3(0.0, 0.72, 0.0), 1.25, 0.80)
	for mi_idx in range(7):
		var ma: float = float(mi_idx) * TAU / 7.0 - 0.35
		var mx: float = cos(ma) * 5.25
		var mz: float = sin(ma) * 5.25
		var mh: float = 3.8 + fmod(float(mi_idx * 5), 3.0) * 0.95
		var myaw: float = rad_to_deg(atan2(mx, mz))
		var mp: Vector3 = am_c + Vector3(mx, 0.35 + mh * 0.5, mz)
		m.add_box(mp, Vector3(0.88, mh, 0.54), crimson_stone, Vector3(4.0, myaw, 0.0), true)
		m.add_cylinder(am_c + Vector3(mx * 0.82, 0.38 + mh * 0.32, mz * 0.82), 0.06, 0.34, mh * 0.56, violet_portal_glow, 6, Vector3(12.0, myaw, 0.0), false)
		c.add_box(mp, Vector3(0.95, mh, 0.62), Vector3(0.0, myaw, 0.0))
	m.add_cylinder(am_c + Vector3(0.0, 2.35, 0.0), 0.06, 0.52, 2.25, violet_portal_glow, 6, Vector3.ZERO, false)
	m.add_torus(am_c + Vector3(0.0, 2.45, 0.0), 1.45, 1.62, gold_violet_glow, 20, 6, Vector3(68.0, 24.0, 0.0), false)

	m.commit_to(root, "DuskTideForecourtStatic", 200.0, 18.0)
	c.attach_to(root)

	# 4b. 1:1 Tidal Temple Forecourt Radial Concentric Mosaic Stone Disc (`PainterlyPavingRestorer` mode 2, 1 DC!)
	var forecourt_rel: Vector3 = axis_b * Vector3(0.0, 0.0, -5.2)
	var forecourt_w: Vector3 = arch_w + forecourt_rel
	var forecourt_y: float = maxf(arch_w.y, WorldHeightfield.sample_height(forecourt_w.x, forecourt_w.z))
	var forecourt_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		5.8, PainterlyPavingRestorer.MODE_PORTAL_MOSAIC, 1.95, true, Color(0.98, 0.80, 0.70)
	)
	forecourt_plaza.name = "DuskTideForecourtMosaicDisc"
	forecourt_plaza.position = to_local.call(forecourt_w.x, forecourt_y + 0.02, forecourt_w.z)
	forecourt_plaza.visibility_range_end = 195.0
	forecourt_plaza.visibility_range_end_margin = 16.0
	if forecourt_plaza.material_override is ShaderMaterial:
		var dt_sm := forecourt_plaza.material_override as ShaderMaterial
		dt_sm.set_shader_parameter("brass_tint", Color(0.92, 0.70, 0.36))
		dt_sm.set_shader_parameter("inlay_tint", Color(0.46, 0.34, 0.66))
		dt_sm.set_shader_parameter("moss_amount", 0.08)
	root.add_child(forecourt_plaza)

	# (Dusk-Tide cliff grass & poppies folded into Chunk (-4,-5)'s shared batches for -2 DCs!)

	# 5. Cast-Bronze Brazier Bowls + Flickering Painterly Fire Plumes (2 MultiMesh DCs!)
	var bowl_tfs: Array[Transform3D] = []
	var flame_tfs: Array[Transform3D] = []
	for tp in torch_positions:
		bowl_tfs.append(Transform3D(Basis.IDENTITY, tp + Vector3(0.0, 2.65, 0.0)))
		flame_tfs.append(Transform3D(Basis.IDENTITY, tp + Vector3(0.0, 2.95, 0.0)))
	MeshBatcher.spawn_mesh_multimesh_batch(root, "ForecourtBrazierBowls", CutStoneGeometry.build_dawn_brazier_bowl_mesh(14), bronze_mat, bowl_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 145.0, 14.0, 1)
	MeshBatcher.spawn_mesh_multimesh_batch(root, "ForecourtBrazierFlames", CutStoneGeometry.build_brazier_flame_plume_mesh(), _get_flame_mat(), flame_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 145.0, 14.0, 1)

	# 6. Glowing Golden-Violet Astrolabe Portal Crown framing the `tide-echo-ruins` entry at (-510, 12, -520)!
	var halo_outer := RotatingSpinnerNode.new()
	halo_outer.name = "TidePortalOuterHalo"
	halo_outer.spin_speed_y = 0.42
	halo_outer.position = temple_c + Vector3(0.0, 4.4, 0.0)
	root.add_child(halo_outer)
	var t_out := MeshInstance3D.new()
	var tm1 := TorusMesh.new()
	tm1.inner_radius = 3.25
	tm1.outer_radius = 3.55
	tm1.rings = 28
	tm1.ring_segments = 8
	t_out.mesh = tm1
	t_out.material_override = gold_violet_glow
	t_out.rotation_degrees = Vector3(72.0, axis_yaw_deg, 0.0)
	t_out.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	t_out.visibility_range_end = 190.0
	halo_outer.add_child(t_out)

	var halo_inner := RotatingSpinnerNode.new()
	halo_inner.name = "TidePortalInnerHalo"
	halo_inner.spin_speed_y = -0.68
	halo_inner.bob_amp = 0.18
	halo_inner.position = temple_c + Vector3(0.0, 4.4, 0.0)
	root.add_child(halo_inner)
	var t_in := MeshInstance3D.new()
	var tm2 := TorusMesh.new()
	tm2.inner_radius = 2.35
	tm2.outer_radius = 2.58
	tm2.rings = 24
	tm2.ring_segments = 8
	t_in.mesh = tm2
	t_in.material_override = violet_portal_glow
	t_in.rotation_degrees = Vector3(-66.0, axis_yaw_deg + 25.0, 0.0)
	t_in.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	t_in.visibility_range_end = 190.0
	halo_inner.add_child(t_in)

	# 2 Warm Torchlight OmniLights (kept to 2 for mobile shader efficiency!)
	for lp_pos in [arch_c + Vector3(0.0, 4.2, 0.0), temple_c + Vector3(0.0, 4.0, 0.0)]:
		var tl := OmniLight3D.new()
		tl.position = lp_pos
		tl.light_color = Color(1.0, 0.72, 0.34)
		tl.light_energy = 3.4
		tl.omni_range = 20.0
		tl.shadow_enabled = false
		root.add_child(tl)

	# 7. Coastal Spruce Pines (`PainterlyCrowns` `"pine"`) framing the crimson headlands!
	var pine_tfs: Array[Transform3D] = []
	for p_spec in [
		[Vector2(-536.0, -518.0), 1.38], [Vector2(-533.0, -534.0), 1.50],
		[Vector2(-522.0, -540.0), 1.42], [Vector2(-496.0, -538.0), 1.36],
		[Vector2(-488.0, -518.0), 1.45], [Vector2(-518.0, -496.0), 1.30],
		[Vector2(-534.0, -500.0), 1.34], [Vector2(-504.0, -496.0), 1.26],
	]:
		var p2: Vector2 = p_spec[0]
		var ps: float = float(p_spec[1])
		var py: float = WorldHeightfield.sample_height(p2.x, p2.y)
		if py < 2.0:
			continue
		pine_tfs.append(Transform3D(Basis(Vector3.UP, p2.x * 0.7).scaled_local(Vector3(ps, ps, ps)), to_local.call(p2.x, py - 0.16, p2.y)))
	PainterlyCrowns.spawn_tree_multimesh(root, "DuskTideSprucePines", "pine", pine_tfs, false, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 195.0, 18.0, 1)

	# 8. Sunset Coastal Mist, Golden Dust & 1:1 Crescent Coastal Sea Swifts (1 DC!)
	AmbientLifeVFX.spawn_particles(root, "DuskTideCoastalMist", "waterfall_mist", arch_c + Vector3(-5.0, 1.4, -4.0), Vector3(14.0, 2.2, 14.0), 26)
	AmbientLifeVFX.spawn_particles(root, "DuskTideGoldMotes", "gold_dust", temple_c + Vector3(0.0, 4.5, 0.0), Vector3(12.0, 4.0, 12.0), 30)
	var dt_swifts: Node3D = PainterlyButterfliesRestorer.create_sea_swift_flock(
		arch_c + Vector3(-4.0, 2.0, -6.0), 8, 19.0, 13.5
	)
	dt_swifts.name = "DuskTideSeaSwifts"
	root.add_child(dt_swifts)

	return root


# ==============================================================================
# REGION 4 · Windward Sky City — 天城云桥与浮空星环台 (Cloud Bridges & Windvane Chain)
# Chunk (0, -3), Main Observatory at (120, 115.0, -320)
# ==============================================================================

static func build_skycity_cloud_bridges(parent: Node3D, chunk_origin: Vector3) -> Node3D:
	var root := Node3D.new()
	root.name = "Phase5B_SkyCityCloudBridges"
	parent.add_child(root)

	var to_local := func(wx: float, wy: float, wz: float) -> Vector3:
		return Vector3(wx - chunk_origin.x, wy, wz - chunk_origin.z)

	var center: Vector3 = to_local.call(120.0, 115.0, -320.0)
	var castle_local: Vector3 = to_local.call(72.0, 116.0, -330.0)

	var ivory_stone: Material = _get_cut_stone_mat(Color.html("#f4f3ee"), "wall", -9999.0)
	var sky_tile: Material = _get_joinery_mat(Color.html("#4a98d6"), "tile")
	var bronze_mat: Material = _get_joinery_mat(Color.html("#c49a52"), "bronze")
	var grass_top: Material = PainterlyMaterialFactory.create_island_turf_material()
	var cloud_mat: Material = PainterlyMaterialFactory.create_cloud_bank_material()
	# Defect A fix: chiseled faceted island undersides replace the old 8-12-sided smooth
	# cylinder stacks (blocky low-poly slabs). One merged mesh => +1 DC for the whole region.
	var island_rock_specs: Array = []
	# Deep slate tint (pale #7e8a9c washed out under sky fill in qa shot 21).
	var island_rock_tint: Color = Color.html("#5c6a82")
	var gold_glow: Material = _get_lora_ring_mat(Color.html("#e8c878"))
	var crystal_glow: StandardMaterial3D = _make_glow_mat(Color.html("#3bb8dc"), 0.82)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("SkyCityCloudBridgeColliders")

	# 1. Floating Star-Ring Observatory Islet NE of Main Plaza — lifted into open sky at center + (34, 10.0, -36) = (154, 125.0, -356) (ZERO mountain clipping!)
	var star_islet: Vector3 = center + Vector3(34.0, 10.0, -36.0)
	m.add_cylinder(star_islet + Vector3(0.0, 0.0, 0.0), 10.6, 11.2, 1.45, ivory_stone, 14, Vector3.ZERO, false)
	island_rock_specs.append({
		"pos": star_islet + Vector3(0.0, -0.55, 0.0), "top_r": 10.0, "depth": 5.6,
		"segs": 14, "seed": 57.3, "tint": island_rock_tint, "moss_amt": 0.60,
	})
	c.add_cylinder(star_islet + Vector3(0.0, 0.0, 0.0), 10.8, 1.65)
	# Ornate marble plinth + faceted crystal spire at Star-Ring Islet center
	m.add_cylinder(star_islet + Vector3(0.0, 1.35, 0.0), 1.65, 2.05, 1.10, ivory_stone, 8, Vector3.ZERO, false)
	m.add_cylinder(star_islet + Vector3(0.0, 3.10, 0.0), 0.12, 0.52, 2.40, crystal_glow, 6, Vector3.ZERO, false)
	for ci in range(6):
		var ca: float = float(ci) * TAU / 6.0
		var col_p: Vector3 = star_islet + Vector3(cos(ca) * 8.6, 2.55, sin(ca) * 8.6)
		m.add_cylinder(col_p, 0.34, 0.42, 3.6, ivory_stone, 8, Vector3.ZERO, false)
		m.add_cylinder(col_p + Vector3(0.0, 1.95, 0.0), 0.56, 0.38, 0.32, bronze_mat, 8, Vector3.ZERO, false)

	# 1B. NEW Walkable West Floating Wing Island — 浮空晴花苑 at center + (-44, 2.0, 32) = world (76, 117.0, -288) (terrain max_h=79.8m -> +26m open sky!)
	var west_wing: Vector3 = center + Vector3(-44.0, 2.0, 32.0)
	m.add_cylinder(west_wing + Vector3(0.0, 0.0, 0.0), 10.3, 10.8, 1.35, ivory_stone, 14, Vector3.ZERO, false)
	m.add_cylinder(west_wing + Vector3(0.0, 0.22, 0.0), 9.4, 9.7, 1.12, grass_top, 28, Vector3.ZERO, false)
	island_rock_specs.append({
		"pos": west_wing + Vector3(0.0, -0.55, 0.0), "top_r": 9.8, "depth": 10.0,
		"segs": 14, "seed": 73.1, "tint": island_rock_tint, "moss_amt": 0.77,
	})
	# Cushions pulled outward + shrunk so the chiseled spire stays visible (qa shot 21)
	for wca in [0.0, 2.1, 4.2]:
		WindSkyline.add_bank(m, west_wing + Vector3(cos(wca) * 7.0, -6.2, sin(wca) * 7.0), 4.0, 2.8, cloud_mat)
	c.add_cylinder(west_wing + Vector3(0.0, 0.12, 0.0), 10.4, 1.55)
	# Ivory marble garden pergola + sky-blue tile crown + stepped central flower planter
	m.add_cylinder(west_wing + Vector3(0.0, 0.95, 0.0), 2.8, 3.1, 0.42, ivory_stone, 10, Vector3.ZERO, false)
	m.add_cylinder(west_wing + Vector3(0.0, 1.16, 0.0), 2.45, 2.6, 0.26, grass_top, 10, Vector3.ZERO, false)
	for pi in range(4):
		var pa: float = float(pi) * TAU / 4.0 + PI * 0.25
		var pp_w: Vector3 = west_wing + Vector3(cos(pa) * 3.85, 2.65, sin(pa) * 3.85)
		m.add_cylinder(pp_w, 0.26, 0.34, 3.7, ivory_stone, 8, Vector3.ZERO, false)
		c.add_cylinder(pp_w, 0.38, 3.7)
	m.add_cylinder(west_wing + Vector3(0.0, 4.65, 0.0), 4.65, 4.95, 0.36, ivory_stone, 8, Vector3.ZERO, false)
	m.add_cylinder(west_wing + Vector3(0.0, 5.55, 0.0), 0.25, 4.6, 1.55, sky_tile, 8, Vector3.ZERO, false)
	m.add_cylinder(west_wing + Vector3(0.0, 6.62, 0.0), 0.06, 0.22, 0.72, bronze_mat, 6, Vector3.ZERO, false)

	# 1C. NEW Walkable East Floating Wing Island — 云巅观星台 at center + (58, 7.0, -42) = world (178, 122.0, -362) (terrain max_h=102m -> +11m open sky!)
	var east_wing: Vector3 = center + Vector3(58.0, 7.0, -42.0)
	m.add_cylinder(east_wing + Vector3(0.0, 0.0, 0.0), 10.0, 10.6, 1.40, ivory_stone, 14, Vector3.ZERO, false)
	island_rock_specs.append({
		"pos": east_wing + Vector3(0.0, -0.55, 0.0), "top_r": 9.6, "depth": 9.2,
		"segs": 14, "seed": 89.7, "tint": island_rock_tint, "moss_amt": 0.65,
	})
	# Cushions pulled outward + shrunk so the chiseled spire stays visible (qa shot 21)
	for eca in [0.4, 2.5, 4.6]:
		WindSkyline.add_bank(m, east_wing + Vector3(cos(eca) * 6.8, -6.0, sin(eca) * 6.8), 4.0, 2.8, cloud_mat)
	c.add_cylinder(east_wing + Vector3(0.0, 0.05, 0.0), 10.2, 1.55)
	# Stepped bronze astrolabe plinth + inclined armillary rings + brass sky-telescope + 4 sighting pillars
	m.add_cylinder(east_wing + Vector3(0.0, 0.85, 0.0), 3.4, 3.9, 0.42, ivory_stone, 12, Vector3.ZERO, false)
	m.add_cylinder(east_wing + Vector3(0.0, 1.35, 0.0), 1.45, 1.85, 0.68, bronze_mat, 10, Vector3.ZERO, false)
	c.add_cylinder(east_wing + Vector3(0.0, 1.25, 0.0), 1.9, 1.3)
	m.add_torus(east_wing + Vector3(0.0, 3.65, 0.0), 2.15, 2.38, bronze_mat, 22, 6, Vector3(62.0, 18.0, 0.0), false)
	m.add_torus(east_wing + Vector3(0.0, 3.65, 0.0), 1.55, 1.72, gold_glow, 20, 6, Vector3(-54.0, -32.0, 0.0), false)
	m.add_cylinder(east_wing + Vector3(0.0, 3.85, 0.0), 0.16, 0.28, 3.4, bronze_mat, 8, Vector3(36.0, -24.0, 0.0), false)
	m.add_sphere(east_wing + Vector3(0.0, 3.65, 0.0), 0.42, 0.84, crystal_glow, 8, 5, false)
	for si in range(4):
		var sa: float = float(si) * TAU / 4.0
		var sp_e: Vector3 = east_wing + Vector3(cos(sa) * 7.8, 2.35, sin(sa) * 7.8)
		m.add_cylinder(sp_e, 0.28, 0.36, 3.4, ivory_stone, 8, Vector3.ZERO, false)
		m.add_sphere(sp_e + Vector3(0.0, 1.95, 0.0), 0.28, 0.56, crystal_glow, 8, 5, false)
		c.add_cylinder(sp_e, 0.38, 3.5)

	# 2. All 7 Sculpted Cloud Bridge Spans (including open-sky West Wing 浮空晴花苑 & East Wing 云巅观星台 — 1 MultiMesh!)
	var bridge_specs: Array[Array] = [
		# (a) Observatory -> East Sakura Islet (center + (30, 1.5, -10))
		[center + Vector3(19.6, 0.85, -6.5),  rad_to_deg(atan2(30.0, -10.0)),  -3.2, 1.05],
		# (b) Observatory -> South-East Sakura Islet (center + (17, 2.0, 27))
		[center + Vector3(11.3, 1.15, 17.9),  rad_to_deg(atan2(17.0, 27.0)),   -4.0, 1.05],
		# (c) Observatory -> South-West Sky Study Islet (center + (-19, 1.2, 25))
		[center + Vector3(-12.6, 0.72, 16.5), rad_to_deg(atan2(-19.0, 25.0)),  -2.5, 1.05],
		# (d) Observatory -> Elevated NE Star-Ring Islet (center + (34, 10.0, -36))
		[center + Vector3(21.2, 5.2, -22.5),  rad_to_deg(atan2(34.0, -36.0)), -16.5, 1.52],
		# (e) Observatory -> Western Sky Citadel Terrace (72, 116, -330)
		[(center + castle_local) * 0.5 + Vector3(0.0, 0.45, 7.6), rad_to_deg(atan2(-48.0, -10.0)), -1.8, 1.65],
		# (f) SW Study Islet (-19, 1.2, 25) -> Open-Sky West Wing 浮空晴花苑 (-44, 2.0, 32)
		[center + Vector3(-31.5, 1.75, 28.5), rad_to_deg(atan2(-25.0, 7.0)),   -1.8, 0.96],
		# (g) Elevated NE Star-Ring Islet (34, 10.0, -36) -> Open-Sky East Wing 云巅观星台 (58, 7.0, -42)
		[center + Vector3(46.0, 8.6, -39.0),  rad_to_deg(atan2(24.0, -6.0)),    6.8, 0.98],
	]

	var cloud_bridge_tfs: Array[Transform3D] = []
	for bs in bridge_specs:
		var bp: Vector3 = bs[0]
		var byaw: float = float(bs[1])
		var bpitch: float = float(bs[2])
		var sz: float = float(bs[3])
		var rot_b := Basis.from_euler(Vector3(deg_to_rad(bpitch), deg_to_rad(byaw), 0.0))
		cloud_bridge_tfs.append(Transform3D(rot_b.scaled_local(Vector3(1.0, 1.0, sz)), bp))
		# 100% Continuous Walkable Jolt 3D Static Collision matching `kit_cloud_bridge.glb` (14m span, clear width 3.12m, deck crown +0.24m)!
		c.add_box(bp + rot_b * Vector3(0.0, -0.08, 0.0), Vector3(3.82, 0.44, 14.4 * sz), Vector3(bpitch, byaw, 0.0))
		for sx in [-1.0, 1.0]:
			var rail_off: Vector3 = rot_b * Vector3(sx * 1.76, 0.62, 0.0)
			c.add_box(bp + rail_off, Vector3(0.32, 0.90, 13.8 * sz), Vector3(bpitch, byaw, 0.0))

	var bridge_glb_ok: bool = MeshBatcher.spawn_glb_multimesh_batch(
		root, "SkyCloudBridgesGLB", "res://assets/models/kit_cloud_bridge.glb",
		cloud_bridge_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 220.0, 20.0, 1
	)
	if not bridge_glb_ok:
		# Sculpted ivory-stone + sky-blue tile + bronze wind-chime arch fallback matching `kit_cloud_bridge.glb`!
		for bs in bridge_specs:
			var bp: Vector3 = bs[0]
			var byaw: float = float(bs[1])
			var bpitch: float = float(bs[2])
			var sz: float = float(bs[3])
			var rot_b := Basis.from_euler(Vector3(deg_to_rad(bpitch), deg_to_rad(byaw), 0.0))
			var span_len: float = 14.2 * sz
			m.add_box(bp, Vector3(4.0, 0.44, span_len), ivory_stone, Vector3(bpitch, byaw, 0.0), true)
			# Sky-blue glazed tile side trim strips + low marble balustrades
			for sx in [-1.0, 1.0]:
				m.add_box(bp + rot_b * Vector3(sx * 1.92, 0.24, 0.0), Vector3(0.32, 0.16, span_len), sky_tile, Vector3(bpitch, byaw, 0.0), false)
				m.add_box(bp + rot_b * Vector3(sx * 1.98, 0.72, 0.0), Vector3(0.26, 0.68, span_len - 0.8), ivory_stone, Vector3(bpitch, byaw, 0.0), false)
			# Slender bronze wind-chime arches at center & ends + brass weathervane finial!
			for az in [-4.5 * sz, 0.0, 4.5 * sz]:
				for sx in [-1.0, 1.0]:
					m.add_cylinder(bp + rot_b * Vector3(sx * 1.95, 2.15, az), 0.09, 0.12, 3.8, bronze_mat, 7, Vector3(bpitch, byaw, 0.0), false)
				m.add_box(bp + rot_b * Vector3(0.0, 4.05, az), Vector3(4.2, 0.18, 0.24), bronze_mat, Vector3(bpitch, byaw, 0.0), false)
				m.add_cylinder(bp + rot_b * Vector3(0.0, 4.55, az), 0.04, 0.10, 0.95, gold_glow, 6, Vector3(bpitch, byaw, 0.0), false)

	# 3. `WindSkyline.ts` Scalloped Lower Cloud Banks floating gracefully below the Sky Bridges (air gleams between lobes!)
	var cloud_banks: Array[Array] = [
		[Vector3(36.0, -8.2, -32.0), 11.5, 5.8],
		[Vector3(22.0, -9.5, -38.0), 9.5,  5.2],
		[Vector3(42.0, -7.8, -14.0), 10.2, 5.4],
		[Vector3(28.0, -9.0,  22.0), 10.8, 5.6],
		[Vector3(-2.0, -10.2, 36.0), 12.0, 6.0],
		[Vector3(-30.0, -8.8, 28.0), 10.4, 5.4],
		[Vector3(-26.0, -9.5, -24.0), 11.2, 5.8],
		[Vector3(10.0, -11.4, -44.0), 13.0, 6.4],
	]
	for cb in cloud_banks:
		var cp: Vector3 = center + (cb[0] as Vector3)
		var rw: float = float(cb[1])
		var rh: float = float(cb[2])
		WindSkyline.add_bank(m, cp, rw, rh, cloud_mat)

	# 4. Sculpted Grass-Rim Stepping Border & Star-Ring Turf Planter Beds (softens satellite garden islets!)
	for garden_off in [Vector3(30.0, 2.05, -10.0), Vector3(17.0, 2.55, 27.0)]:
		m.add_cylinder(center + garden_off, 3.2, 3.5, 0.24, grass_top, 10, Vector3.ZERO, false)

	# Always visible within active Sky City chunk (prevents Shot #05 / Shot #21 culling of NE Star-Ring & East/West Wing Islands!)
	m.commit_to(root, "SkyCityCloudBridgesStatic", 0.0, 24.0)
	# Defect A: single merged chiseled-rock mesh for the Star-Ring & wing island undersides.
	var underside_mesh: ArrayMesh = FloatingIslandRock.build_underside_mesh(island_rock_specs)
	if underside_mesh != null:
		var underside_mi := MeshInstance3D.new()
		underside_mi.name = "SkyCityWingIslandUndersides"
		underside_mi.mesh = underside_mesh
		underside_mi.material_override = FloatingIslandRock.get_material()
		underside_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(underside_mi)
	c.attach_to(root)

	# 4b. 1:1 Carved Ivory Limestone Plazas on Star-Ring Islet & East Wing 云巅观星台 (`PainterlyPavingRestorer` mode 3!)
	var star_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		10.15, PainterlyPavingRestorer.MODE_SKY_IVORY, 2.35, true, Color(1.0, 0.99, 0.97)
	)
	star_plaza.name = "StarIsletCarvedIvoryPlaza"
	star_plaza.position = star_islet + Vector3(0.0, 0.71, 0.0)
	root.add_child(star_plaza)

	var east_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(
		9.65, PainterlyPavingRestorer.MODE_SKY_IVORY, 3.65, true, Color(1.0, 0.99, 0.97)
	)
	east_plaza.name = "EastWingAstrolabeIvoryPlaza"
	east_plaza.position = east_wing + Vector3(0.0, 0.71, 0.0)
	root.add_child(east_plaza)

	# 5. Twin Counter-Rotating Golden Star-Rings hovering above the NE Observatory Islet!
	var star_spin_a := RotatingSpinnerNode.new()
	star_spin_a.name = "StarIsletOuterRing"
	star_spin_a.spin_speed_y = 0.45
	star_spin_a.position = star_islet + Vector3(0.0, 4.6, 0.0)
	root.add_child(star_spin_a)
	var sr_a := MeshInstance3D.new()
	var srt1 := TorusMesh.new()
	srt1.inner_radius = 4.05
	srt1.outer_radius = 4.35
	srt1.rings = 28
	srt1.ring_segments = 8
	sr_a.mesh = srt1
	sr_a.material_override = gold_glow
	sr_a.rotation_degrees = Vector3(64.0, 0.0, 22.0)
	sr_a.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sr_a.visibility_range_end = 220.0
	star_spin_a.add_child(sr_a)

	var star_spin_b := RotatingSpinnerNode.new()
	star_spin_b.name = "StarIsletInnerRing"
	star_spin_b.spin_speed_y = -0.72
	star_spin_b.bob_amp = 0.22
	star_spin_b.position = star_islet + Vector3(0.0, 4.6, 0.0)
	root.add_child(star_spin_b)
	var sr_b := MeshInstance3D.new()
	var srt2 := TorusMesh.new()
	srt2.inner_radius = 2.65
	srt2.outer_radius = 2.86
	srt2.rings = 24
	srt2.ring_segments = 8
	sr_b.mesh = srt2
	sr_b.material_override = crystal_glow
	sr_b.rotation_degrees = Vector3(-58.0, 35.0, 14.0)
	sr_b.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sr_b.visibility_range_end = 220.0
	star_spin_b.add_child(sr_b)

	# (Sky islet grass, wildflowers, light-butterflies & sakura trees are unified into WorldChunk._build_sky_city_landmark for -5 DCs!)

	# 7. Windvane Updraft Wind Ring Chain connecting the Floating Islets!
	for r_spec in [
		[center + Vector3(36.0, 5.8, -19.0), Vector3(-6.0, 14.0, -10.0), Color(0.45, 0.94, 1.0),  "乘天城上升气流飞向浮空星环台！"],
		[center + Vector3(26.0, 5.2, 10.0),  Vector3(4.0,  13.0, -14.0), Color(0.98, 0.86, 0.48), "顺风穿过云桥风环！"],
		[center + Vector3(-2.0, 4.8, 30.0),  Vector3(-12.0, 12.0, -8.0), Color(0.62, 0.92, 1.0),  "云帆气旋助力滑翔！"],
	]:
		var wr := WindUpdraftRing.new()
		wr.configure(r_spec[1], 3.3, r_spec[2], str(r_spec[3]))
		wr.position = r_spec[0]
		root.add_child(wr)

	# 8. Trailing Cloud Wisps, Drifting Sakura Petals & Floating Golden Star Dust!
	AmbientLifeVFX.spawn_particles(root, "SkyBridgeCloudWisps", "waterfall_mist", star_islet + Vector3(-8.0, -2.5, 8.0), Vector3(18.0, 2.5, 18.0), 28)
	AmbientLifeVFX.spawn_particles(root, "SkyBridgeGoldDust", "gold_dust", star_islet + Vector3(0.0, 4.5, 0.0), Vector3(14.0, 4.5, 14.0), 30)
	AmbientLifeVFX.spawn_particles(root, "SkyIsletPetals", "sakura_petals", center + Vector3(24.0, 5.5, 8.0), Vector3(16.0, 3.5, 16.0), 26)

	return root


# ==============================================================================
# Phase 5C — world/render 补全构件放置 (render2-porter)
# 对应 Three.js `src/world/render/` 中此前 MISSING 的 18 个模块。只追加，不重构。
# ==============================================================================

## 营地图章：把 AdventureCommons 的三处营地锚进 Godot 的分区块坐标。
static func get_phase5c_camp_registry() -> Array[Dictionary]:
	return [
		{
			"id": "sector-start", "x": 22.0, "z": 74.0,
			"roof": LodgeSites.ROOF_TINT["sector-start"],
			"cloth": LodgeSites.CLOTH_TINT["sector-start"],
		},
		{
			"id": "sector-arch", "x": 534.0, "z": 62.0,
			"roof": LodgeSites.ROOF_TINT["sector-arch"],
			"cloth": LodgeSites.CLOTH_TINT["sector-arch"],
		},
		{
			"id": "sector-deep", "x": -470.0, "z": -470.0,
			"roof": LodgeSites.ROOF_TINT["sector-deep"],
			"cloth": LodgeSites.CLOTH_TINT["sector-deep"],
		},
	]


## 该 chunk 应当生成的 Phase 5C 构件清单（供单测与 QA 机位复用）。
static func get_phase5c_props_for_chunk(chunk_coord: Vector2i) -> Array[String]:
	match chunk_coord:
		Vector2i(-1, 0):
			return ["galleon_hull", "painterly_quay_lamps", "quay_court"]
		Vector2i(0, 0):
			return ["adventure_commons_camp", "lodge_rooms"]
		Vector2i(4, 0):
			return ["grotto_quays", "expedition_vistas"]
		Vector2i(0, -1):
			return ["dawn_crossing", "portal_seal_cavern"]
		Vector2i(0, -3):
			return ["wind_skyline", "portal_seal_illusion"]
		Vector2i(3, -1):
			return ["lake_lodge", "portal_seal_waterfall", "mountain_ridge"]
		Vector2i(-4, -4):
			return ["adventure_commons_camp", "sunlit_escarpment"]
		Vector2i(-4, -5):
			return ["portal_seal_ruins"]
	return []


static func _phase5c_ground(x: float, z: float) -> float:
	return WorldHeightfield.sample_height(x, z)


## Places every Phase 5C prop that belongs to `chunk_coord`. Returns the root node
## (empty when the chunk owns none of them) so callers can hang LOD policy off it.
static func build_phase5c_world_props(
	parent: Node3D, chunk_coord: Vector2i, chunk_origin: Vector3
) -> Node3D:
	var wanted := get_phase5c_props_for_chunk(chunk_coord)
	if wanted.is_empty():
		return null
	var root := Node3D.new()
	root.name = "Phase5C_WorldProps"
	parent.add_child(root)
	var to_local := func(wx: float, wy: float, wz: float) -> Vector3:
		return Vector3(wx - chunk_origin.x, wy, wz - chunk_origin.z)

	for prop in wanted:
		match prop:
			"galleon_hull":
				var gx := -116.0
				var gz := 74.0
				var gh := _phase5c_ground(gx, gz)
				GalleonHull.build_node(
					root, to_local.call(gx, maxf(gh, 0.0) + 0.35, gz),
					AdventureCommons.TIMBER_TINT_MAT(), 24.0, true)
			"painterly_quay_lamps":
				_phase5c_quay_lamps(root, to_local)
			"quay_court":
				# strongholdHalls.ts:240 buildQuayCourt — the keep's outer court apron.
				var court := CastleHallBuilder.build_quay_court(root, _get_cut_stone_mat(
					Color(0.7412, 0.6667, 0.5608), "wall"))
				court.position = -chunk_origin
			"adventure_commons_camp":
				_phase5c_camp(root, chunk_coord, to_local)
			"lodge_rooms":
				_phase5c_lodge_rooms(root, "sector-start", to_local)
			"lake_lodge":
				_phase5c_lake_lodge(root, to_local)
				_phase5c_lake_rocks(root, to_local)
			"mountain_ridge":
				# GrandWorldLandmarks.ts:1226 lays the ridged peak mesh under the
				# tide sector's fortress halls; the port had no ridge at all.
				_phase5c_mountain_ridge(root)
			"grotto_quays":
				var gq_mat := _get_cut_stone_mat(Color(0.5529, 0.6039, 0.5922), "floor")
				GrottoQuays.build_node(root, to_local.call(560.0, 18.4, 92.0), gq_mat)
			"expedition_vistas":
				_phase5c_vistas(root, to_local)
			"dawn_crossing":
				var floor_fn := func(_z: float) -> float:
					return 0.0
				DawnCrossing.build_node(
					root, to_local.call(24.0, -2.2, -96.0), floor_fn,
					_get_cut_stone_mat(Color(1.0, 1.0, 1.0), "arch"), true, false)
			"portal_seal_cavern":
				_phase5c_seal(root, "cavern", to_local.call(24.0, 6.0, -88.0))
			"portal_seal_illusion":
				_phase5c_seal(root, "illusion", to_local.call(146.0, 124.0, -344.0))
			"portal_seal_waterfall":
				_phase5c_seal(root, "waterfall", to_local.call(492.0, 21.0, -52.0))
			"portal_seal_ruins":
				_phase5c_seal(root, "ruins", to_local.call(-524.0, 14.4, -508.0))
			"wind_skyline":
				WindSkyline.build_node(root, Vector3.ZERO, PainterlyMaterialFactory.create_cloud_bank_material())
			"sunlit_escarpment":
				SunlitEscarpment.build_node(root, Vector3.ZERO,
					_get_gorge_rock_mat(Color(0.37, 0.33, 0.29), true, 0.18), 128)
	return root


## 海港栈桥提灯：沿用 painterly/quay.ts 的成对木桩间距，重基到 Godot 的防波堤栈桥上。
static func _phase5c_quay_lamps(root: Node3D, to_local: Callable) -> void:
	var dock_end := Vector3(-80.0, 1.50, 48.2)
	var headland := Vector3(-92.5, 1.85, 52.5)
	var delta := headland - dock_end
	var flat := Vector2(delta.x, delta.z)
	var yaw := atan2(delta.x, delta.z)
	var fwd := Vector3(sin(yaw), 0.0, cos(yaw))
	var right := Vector3(cos(yaw), 0.0, -sin(yaw))
	var m := MeshBatcher.StaticMeshMerger.new()
	var pairs := PainterlyQuay.lamp_pairs()
	for i in range(0, pairs.size(), 2):
		var t := 0.18 + float(i / 2) * 0.26
		if t > 0.94:
			break
		var centre := dock_end.lerp(headland, t)
		for k in range(2):
			var side := -1.0 if k == 0 else 1.0
			var wp := centre + right * (side * PainterlyQuay.LAMP_SPAN)
			AdventureCommons.build_lantern(
				m, wp.x, _phase5c_ground(wp.x, wp.z), wp.z)
	m.commit_to(root, "QuayLamps", 120.0, 18.0, true)


static func _phase5c_camp(root: Node3D, chunk_coord: Vector2i, to_local: Callable) -> void:
	for camp in get_phase5c_camp_registry():
		var c := camp as Dictionary
		var cx := float(c["x"])
		var cz := float(c["z"])
		if int(floor(cx / 128.0)) != chunk_coord.x or int(floor(cz / 128.0)) != chunk_coord.y:
			continue
		if _phase5c_ground(cx, cz) < 0.6:
			continue
		AdventureCommons.build_camp(root, c, Callable())


static func _phase5c_lodge_rooms(root: Node3D, sector: String, to_local: Callable) -> void:
	var interior := PainterlyLodgePaint.create_interior_material()
	for home in LodgeSites.camp_homes():
		if str(home["sector"]) != sector:
			continue
		LodgeRoom.build_node(root, Vector3.ZERO, home, interior)


static func _phase5c_lake_lodge(root: Node3D, to_local: Callable) -> void:
	var site := LodgeSites.lake_home()
	if _phase5c_ground(float(site["x"]), float(site["z"])) < -0.4:
		return
	# LodgeRoom already builds the walls and doorway. A second camp shell
	# was never committed and its solid box would close the entrance.
	var lodge := LodgeRoom.build_node(root, Vector3.ZERO, site, PainterlyLodgePaint.create_interior_material())
	lodge.position = to_local.call(site["x"], site["floor_y"], site["z"])
	lodge.rotation.y = float(site["yaw"])
	var floor_batch := MeshBatcher.StaticColliderBatch.new("LakeLodgeFloor")
	var half := float(site["half"])
	var depth := float(site["depth"])
	floor_batch.add_box(Vector3(0, -0.14, 0), Vector3(half * 2.0, 0.28, depth))
	for side in [-1.0, 1.0]:
		floor_batch.add_box(Vector3(side * (half - 0.11), 1.5, 0), Vector3(0.22, 3, depth))
	floor_batch.add_box(Vector3(0, 1.5, -depth * 0.5 + 0.11), Vector3(half * 2.0, 3, 0.22))
	floor_batch.attach_to(lodge)


static func _phase5c_vistas(root: Node3D, to_local: Callable) -> void:
	var places: Array = [
		Vector2(548.0, 78.0), Vector2(576.0, 104.0), Vector2(604.0, 74.0),
	]
	ExpeditionVistas.build_all(root, places, Callable())


static func _phase5c_seal(root: Node3D, face: String, local_pos: Vector3) -> void:
	var jewel := _make_glow_mat(Color(0.2431, 0.8000, 0.7804), 2.6)
	PortalSeal.build_node(root, local_pos, face, jewel)


## mirrorBasin.ts:10-17 / GrandWorldLandmarks.ts:1019 — the 22 shoreline rocks
## ringing the observatory lake, batched as granite at the waterline.
static func _phase5c_lake_rocks(root: Node3D, to_local: Callable) -> void:
	var rock_mat := _get_cut_stone_mat(Color(0.4784, 0.4941, 0.5216), "wall")
	var merger := MeshBatcher.StaticMeshMerger.new()
	for i in range(LakeRocks.ROCKS.size()):
		var tf: Transform3D = LakeRocks.transform_at(i)
		var sc: Vector3 = LakeRocks.scale_at(i)
		var world := tf.origin
		var local_pos: Vector3 = to_local.call(world.x, world.y, world.z)
		merger.add_box(local_pos, Vector3(sc.x, sc.y, sc.z), rock_mat,
			Vector3(0.0, rad_to_deg(tf.basis.get_euler().y), 0.0))
	# Hand the accumulated batch to the caller's scene the same way the other
	# Phase 5C builders do; the merger owns emission, not this function.
	root.set_meta("lake_rocks_merger", merger)


## mountainRidge.ts:13 / GrandWorldLandmarks.ts:1226 — the ridged peak plate that
## the tide sector's halls sit on. Crests are [peakX, peakZ, radius, rise].
static func _phase5c_mountain_ridge(root: Node3D) -> void:
	var crests: Array = [
		[468.0, -102.0, 26.0, 21.0],
		[452.0, -88.0, 18.0, 15.0],
		[486.0, -92.0, 19.0, 16.5],
		[470.0, -118.0, 22.0, 18.0],
	]
	var mesh := MountainRidge.build(crests, _phase5c_ground, false)
	if mesh == null:
		return
	var mi := MeshInstance3D.new()
	mi.name = "TideMountainRidge"
	mi.mesh = mesh
	mi.material_override = _get_cut_stone_mat(Color(0.4157, 0.3843, 0.4078), "wall")
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	root.add_child(mi)
