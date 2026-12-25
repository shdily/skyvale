class_name AmbientLifeVFX
extends RefCounted
## Phase 5A AAA Atmospheric Life, Contact AO Shadows & Mobile-Safe GPUParticles3D Suite.
## Implements:
##   1. Coastal Sea Swifts (`seaSwifts.ts` silhouette & wheeling flight) — 1 MultiMesh draw call!
##   2. Meadow Butterflies (`butterflies.ts` 6-species palette & fluttering wings) — 1 MultiMesh draw call!
##   3. Soft Ground Contact Shadows (`create_contact_shadow_material()` + smooth radial fallback).
##   4. Preprocessed Mobile GPUParticles3D (`sakura_petals`, `cavern_motes`, `gold_dust`, `waterfall_mist`, `fountain_spray`).

static var _swift_mesh_cache: ArrayMesh = null
static var _butterfly_mesh_cache: ArrayMesh = null
static var _contact_mat_cache: Material = null
static var _particle_tex_cache: Dictionary = {}
static var _fade_ramp_cache: GradientTexture1D = null


static func _get_lifetime_fade_ramp() -> GradientTexture1D:
	if _fade_ramp_cache != null:
		return _fade_ramp_cache
	var grad := Gradient.new()
	grad.offsets = PackedFloat32Array([0.0, 0.16, 0.78, 1.0])
	grad.colors = PackedColorArray([
		Color(1.0, 1.0, 1.0, 0.0),
		Color(1.0, 1.0, 1.0, 1.0),
		Color(1.0, 1.0, 1.0, 1.0),
		Color(1.0, 1.0, 1.0, 0.0),
	])
	var tex := GradientTexture1D.new()
	tex.gradient = grad
	tex.width = 64
	_fade_ramp_cache = tex
	return _fade_ramp_cache


static func _call_factory_mat(method_name: String, args: Array) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if res is GDScript:
			for m in (res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == method_name:
					var out: Variant = res.callv(method_name, args)
					if out is Material:
						return out as Material
					break
	return null


static func _get_radial_texture(is_petal: bool = false, is_dark: bool = false) -> ImageTexture:
	var key: String = "%s_%s" % ["petal" if is_petal else "dot", "dark" if is_dark else "light"]
	if _particle_tex_cache.has(key):
		return _particle_tex_cache[key] as ImageTexture
	const SZ: int = 64
	var img := Image.create(SZ, SZ, false, Image.FORMAT_RGBA8)
	for y in range(SZ):
		var v: float = (float(y) + 0.5) / float(SZ) * 2.0 - 1.0
		for x in range(SZ):
			var u: float = (float(x) + 0.5) / float(SZ) * 2.0 - 1.0
			var a: float = 0.0
			if is_petal:
				# Crisp delicate notched sakura petal silhouette (no blurry fog blob!)
				var px: float = u * 1.18
				var py: float = v * 0.90
				var notch: float = maxf(0.0, py) * 0.28 * exp(-px * px * 11.0)
				var r: float = sqrt(px * px + (py + notch) * (py + notch))
				a = clampf(1.0 - smoothstep(0.74, 0.92, r), 0.0, 1.0)
			else:
				var r2: float = u * u + v * v
				var r: float = sqrt(r2)
				if is_dark:
					a = clampf(exp(-r2 * 3.1) * (1.0 - smoothstep(0.68, 1.0, r)), 0.0, 1.0)
				else:
					# Soft painterly Gaussian core tapering cleanly to zero before quad edges (zero bokeh rings!)
					a = clampf(exp(-r2 * 4.4) * (1.0 - smoothstep(0.45, 0.96, r)), 0.0, 1.0)
			if is_dark:
				img.set_pixel(x, y, Color(0.04, 0.06, 0.12, a))
			else:
				img.set_pixel(x, y, Color(1.0, 1.0, 1.0, a))
	var tex := ImageTexture.create_from_image(img)
	_particle_tex_cache[key] = tex
	return tex


static func get_contact_shadow_material() -> Material:
	if _contact_mat_cache != null:
		return _contact_mat_cache
	var mat: Material = _call_factory_mat("create_contact_shadow_material", [])
	if mat == null:
		var fb := StandardMaterial3D.new()
		fb.albedo_texture = _get_radial_texture(false, true)
		fb.albedo_color = Color(0.08, 0.12, 0.22, 0.48)
		fb.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		fb.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		fb.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		fb.cull_mode = BaseMaterial3D.CULL_DISABLED
		fb.no_depth_test = false
		mat = fb
	_contact_mat_cache = mat
	return _contact_mat_cache


static func attach_contact_shadow(actor: Node3D, radius: float = 0.72, y_offset: float = 0.03) -> MeshInstance3D:
	## Attaches a soft ground contact-AO shadow disc beneath characters, pets, NPCs & bosses!
	if actor == null:
		return null
	var existing: Node = actor.get_node_or_null("ContactShadowAO")
	if existing is MeshInstance3D:
		return existing as MeshInstance3D
	var mi := MeshInstance3D.new()
	mi.name = "ContactShadowAO"
	var quad := QuadMesh.new()
	quad.size = Vector2(radius * 2.0, radius * 2.0)
	mi.mesh = quad
	mi.material_override = get_contact_shadow_material()
	mi.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	mi.position = Vector3(0.0, y_offset, 0.0)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.layers = 1
	actor.add_child(mi)
	return mi


static func _build_swift_mesh() -> ArrayMesh:
	## Exact swept-wing coastal swift geometry from `painterly/seaSwifts.ts:12-22` (16 tris/bird!).
	if _swift_mesh_cache != null:
		return _swift_mesh_cache
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var add_tri := func(tone: float, a: Vector3, b: Vector3, c: Vector3) -> void:
		var col := Color(0.05, 0.08, 0.16).lerp(Color(0.92, 0.89, 0.78), tone * tone)
		var n: Vector3 = (b - a).cross(c - a)
		n = n.normalized() if n.length_squared() > 1e-6 else Vector3.UP
		st.set_normal(n); st.set_color(col); st.add_vertex(a)
		st.set_normal(n); st.set_color(col); st.add_vertex(b)
		st.set_normal(n); st.set_color(col); st.add_vertex(c)

	for s in [-1.0, 1.0]:
		var root: float = 0.055 * s
		var wrist: float = 0.42 * s
		add_tri.call(0.36, Vector3(0.0, 0.06, 0.37), Vector3(root, 0.0, 0.06), Vector3(0.0, 0.02, -0.28))
		add_tri.call(0.96, Vector3(0.0, -0.055, 0.27), Vector3(root, 0.0, 0.06), Vector3(0.0, 0.02, -0.28))
		add_tri.call(0.12, Vector3(0.0, 0.02, -0.18), Vector3(0.14 * s, 0.0, -0.47), Vector3(0.0, 0.0, -0.31))
		add_tri.call(0.58, Vector3(0.0, 0.0, 0.12), Vector3(wrist, 0.05, 0.20), Vector3(wrist, 0.02, -0.05))
		add_tri.call(0.89, Vector3(0.0, 0.0, 0.12), Vector3(wrist, 0.02, -0.05), Vector3(0.0, 0.0, -0.19))
		add_tri.call(0.36, Vector3(wrist, 0.05, 0.20), Vector3(s, 0.08, -0.24), Vector3(wrist, 0.02, -0.05))
		add_tri.call(0.16, Vector3(wrist, 0.03, 0.06), Vector3(0.88 * s, 0.06, -0.27), Vector3(wrist, 0.02, -0.05))
		add_tri.call(0.11, Vector3(wrist, 0.02, 0.02), Vector3(0.74 * s, 0.04, -0.26), Vector3(wrist, 0.02, -0.05))
	_swift_mesh_cache = st.commit()
	return _swift_mesh_cache


static func _build_butterfly_mesh() -> ArrayMesh:
	## Crisp angled twin-wing butterfly mesh (4 tris/butterfly, colored per-instance with `butterflies.ts` palette!).
	if _butterfly_mesh_cache != null:
		return _butterfly_mesh_cache
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for s in [-1.0, 1.0]:
		var n := Vector3(0.0, 1.0, 0.0)
		var p0 := Vector3(0.0, 0.0, 0.06)
		var p1 := Vector3(0.0, 0.0, -0.06)
		var p2 := Vector3(0.16 * s, 0.09, 0.12)
		var p3 := Vector3(0.13 * s, 0.07, -0.11)
		st.set_normal(n); st.set_color(Color.WHITE); st.add_vertex(p0)
		st.set_normal(n); st.set_color(Color.WHITE); st.add_vertex(p2)
		st.set_normal(n); st.set_color(Color.WHITE); st.add_vertex(p1)
		st.set_normal(n); st.set_color(Color(0.88, 0.88, 0.88)); st.add_vertex(p1)
		st.set_normal(n); st.set_color(Color(0.88, 0.88, 0.88)); st.add_vertex(p2)
		st.set_normal(n); st.set_color(Color(0.88, 0.88, 0.88)); st.add_vertex(p3)
	_butterfly_mesh_cache = st.commit()
	return _butterfly_mesh_cache


class WheelingFlockNode extends Node3D:
	## Animates a single MultiMesh flock of coastal swifts or meadow butterflies at near-zero CPU cost.
	var mm: MultiMesh = null
	var orbits: Array[Dictionary] = []
	var is_butterfly: bool = false
	var _t: float = 0.0

	func _ready() -> void:
		_update_transforms(0.0)

	func _process(delta: float) -> void:
		_t += delta
		_update_transforms(_t)

	func _update_transforms(t: float) -> void:
		if mm == null:
			return
		for i in range(orbits.size()):
			var o: Dictionary = orbits[i]
			var center: Vector3 = o["center"]
			var rad: float = float(o["radius"])
			var speed: float = float(o["speed"])
			var phase: float = float(o["phase"])
			var sc: float = float(o["scale"])
			if is_butterfly:
				var ang: float = t * speed + phase
				var px: float = center.x + cos(ang) * rad + sin(ang * 2.3 + phase) * 0.45
				var pz: float = center.z + sin(ang * 0.85) * rad + cos(ang * 1.9) * 0.45
				var py: float = center.y + 0.55 + sin(t * 2.8 + phase) * 0.32
				var yaw: float = atan2(-sin(ang), cos(ang * 0.85))
				var flap_y: float = 0.35 + 0.95 * absf(sin(t * 11.5 + phase * 3.0))
				var b := Basis(Vector3.UP, yaw).scaled_local(Vector3(sc, sc * flap_y, sc))
				mm.set_instance_transform(i, Transform3D(b, Vector3(px, py, pz)))
			else:
				var a: float = t * speed + phase + 0.08 * sin(0.83 * t + phase)
				var wheel: float = sin(2.0 * a + phase)
				var pos := center + Vector3(cos(a) * rad, 1.45 * wheel, 0.72 * sin(a) * rad)
				var fwd := Vector3(-sin(a), 0.14 * cos(2.0 * a + phase), 0.72 * cos(a)).normalized()
				var right: Vector3 = Vector3.UP.cross(fwd).normalized()
				var up: Vector3 = fwd.cross(right).normalized()
				var bank: float = -0.32 + 0.20 * wheel
				var flap: float = 0.72 + 0.48 * sin(t * 9.5 + phase * 2.7)
				var rot_b := Basis(right, up, fwd).rotated(fwd, bank).scaled_local(Vector3(sc, sc * flap, sc))
				mm.set_instance_transform(i, Transform3D(rot_b, pos))


static func spawn_sea_swifts(parent: Node3D, batch_name: String, orbit_specs: Array[Array]) -> Node3D:
	## Spawns 1 MultiMesh flock of 1:1 `seaSwifts.ts` coastal swifts via PainterlyButterfliesRestorer (1 DC!).
	## Each orbit_spec: [Vector3 center, float radius, float speed, int count, float scale].
	if parent == null or orbit_specs.is_empty():
		return null
	var flock: Node3D = PainterlyButterfliesRestorer.create_sea_swift_multi_orbit(orbit_specs, batch_name)
	parent.add_child(flock)
	return flock


static func spawn_butterflies(
	parent: Node3D,
	batch_name: String,
	center: Vector3,
	spread: float = 12.0,
	count: int = 16,
	flower_anchors: PackedVector3Array = PackedVector3Array(),
	biome_id: String = "start"
) -> Node3D:
	## Spawns 1 MultiMesh flutter of 1:1 `butterflies.ts` 4-wing painted butterflies via PainterlyButterfliesRestorer (1 DC!).
	if parent == null or count <= 0:
		return null
	var flock: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(center, count, spread, flower_anchors, biome_id)
	flock.name = batch_name
	parent.add_child(flock)
	return flock


static func spawn_particles(
	parent: Node3D,
	node_name: String,
	kind: String,
	pos: Vector3,
	box_extents: Vector3,
	amount: int = 36
) -> GPUParticles3D:
	## Spawns preprocessed mobile-friendly GPUParticles3D (blooms immediately on frame 1!).
	if parent == null:
		return null
	var gp := GPUParticles3D.new()
	gp.name = node_name
	gp.position = pos
	gp.amount = amount
	gp.preprocess = 2.6
	gp.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gp.layers = 1

	var pmat := ParticleProcessMaterial.new()
	pmat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pmat.emission_box_extents = box_extents

	var draw_mat := StandardMaterial3D.new()
	draw_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	draw_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	draw_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	draw_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	draw_mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	draw_mat.billboard_keep_scale = true
	draw_mat.vertex_color_use_as_albedo = true
	# Near-camera pixel-alpha fade prevents ANY floating particle from ever turning into a giant foreground lens blob!
	draw_mat.distance_fade_mode = BaseMaterial3D.DISTANCE_FADE_PIXEL_ALPHA
	draw_mat.distance_fade_min_distance = 4.0
	draw_mat.distance_fade_max_distance = 7.5

	pmat.color_ramp = _get_lifetime_fade_ramp()

	var quad := QuadMesh.new()
	match kind:
		"sakura_petals":
			gp.lifetime = 5.5
			pmat.gravity = Vector3(0.24, -0.52, 0.10)
			pmat.initial_velocity_min = 0.18
			pmat.initial_velocity_max = 0.48
			pmat.angular_velocity_min = -1.8
			pmat.angular_velocity_max = 1.8
			pmat.scale_min = 0.78
			pmat.scale_max = 1.12
			pmat.color = Color(1.0, 0.78, 0.91, 0.88)
			draw_mat.albedo_texture = _get_radial_texture(true, false)
			quad.size = Vector2(0.14, 0.10)
		"cavern_motes":
			gp.lifetime = 6.0
			pmat.gravity = Vector3(0.0, 0.10, 0.0)
			pmat.initial_velocity_min = 0.08
			pmat.initial_velocity_max = 0.26
			pmat.scale_min = 0.78
			pmat.scale_max = 1.24
			pmat.color = Color(0.55, 0.96, 1.0, 0.56)
			draw_mat.albedo_texture = _get_radial_texture(false, false)
			draw_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
			quad.size = Vector2(0.10, 0.10)
		"gold_dust":
			gp.lifetime = 6.5
			pmat.gravity = Vector3(0.03, -0.05, 0.0)
			pmat.initial_velocity_min = 0.06
			pmat.initial_velocity_max = 0.20
			pmat.scale_min = 0.78
			pmat.scale_max = 1.24
			pmat.color = Color(1.0, 0.88, 0.56, 0.52)
			draw_mat.albedo_texture = _get_radial_texture(false, false)
			draw_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
			quad.size = Vector2(0.10, 0.10)
		"waterfall_mist":
			gp.lifetime = 3.2
			pmat.direction = Vector3(0.0, 1.0, 0.4)
			pmat.spread = 48.0
			pmat.gravity = Vector3(0.0, 0.35, 0.0)
			pmat.initial_velocity_min = 0.55
			pmat.initial_velocity_max = 1.35
			pmat.scale_min = 0.76
			pmat.scale_max = 1.24
			pmat.color = Color(0.84, 0.97, 0.98, 0.17)
			draw_mat.albedo_texture = _get_radial_texture(false, false)
			quad.size = Vector2(0.72, 0.72)
		"fountain_spray":
			gp.lifetime = 1.8
			pmat.direction = Vector3(0.0, 1.0, 0.0)
			pmat.spread = 36.0
			pmat.gravity = Vector3(0.0, -4.2, 0.0)
			pmat.initial_velocity_min = 1.6
			pmat.initial_velocity_max = 2.8
			pmat.scale_min = 0.30
			pmat.scale_max = 0.54
			pmat.color = Color(0.86, 0.97, 1.0, 0.40)
			draw_mat.albedo_texture = _get_radial_texture(false, false)
			quad.size = Vector2(0.56, 0.56)
		_:
			gp.lifetime = 4.5
			pmat.gravity = Vector3(0.0, 0.10, 0.0)
			pmat.scale_min = 0.78
			pmat.scale_max = 1.24
			pmat.color = Color(0.95, 0.98, 1.0, 0.55)
			draw_mat.albedo_texture = _get_radial_texture(false, false)
			quad.size = Vector2(0.10, 0.10)

	quad.material = draw_mat
	gp.process_material = pmat
	gp.draw_pass_1 = quad
	gp.visibility_aabb = AABB(-box_extents - Vector3(4.0, 4.0, 4.0), box_extents * 2.0 + Vector3(8.0, 8.0, 8.0))
	parent.add_child(gp)
	return gp
