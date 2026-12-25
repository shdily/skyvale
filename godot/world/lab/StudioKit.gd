class_name LabStudioKit
extends RefCounted
## Shared procedural 3D studio kit for the Lab scenes — zero external textures.
## Port of src/scene3d/shared/studioKit.ts (soft disc / glow orb / ring sprites,
## stage floor, seeded PRNG, subtree disposal) + src/scene3d/shared/studyPaint.ts
## (finish-based paint system), re-based onto the existing painterly material
## system (PainterlyMaterialFactory) per project visual rules.

# Godot 4.8 TorusMesh generates the ring around the Y axis (lying flat in XZ).
# Vertical rings (camera-facing halos) therefore need a PI/2 X rotation.
const TORUS_IS_FLAT := true

static var _disc_texture: ImageTexture = null
static var _glow_texture: ImageTexture = null
static var _ring_texture: ImageTexture = null

# ==============================================================================
# Procedural radial sprites (studioKit.ts getSoftDiscTexture / getGlowOrbTexture
# / getSoftRingTexture) — generated as ImageTextures, cached process-wide.
# ==============================================================================

static func _ramp(stops: Array, t: float) -> float:
	## Piecewise-linear alpha ramp; stops = [[pos, alpha], ...] ascending.
	if stops.is_empty():
		return 0.0
	if t <= float((stops[0] as Array)[0]):
		return float((stops[0] as Array)[1])
	for i in range(1, stops.size()):
		var p0 := float((stops[i - 1] as Array)[0])
		var a0 := float((stops[i - 1] as Array)[1])
		var p1 := float((stops[i] as Array)[0])
		var a1 := float((stops[i] as Array)[1])
		if t <= p1:
			var k := 0.0 if is_equal_approx(p1, p0) else (t - p0) / (p1 - p0)
			return a0 + (a1 - a0) * k
	return float((stops[stops.size() - 1] as Array)[1])

static func _radial_texture(size: int, inner_ratio: float, stops: Array) -> ImageTexture:
	var img := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var half := float(size) * 0.5
	for py in range(size):
		for px in range(size):
			var dx := float(px) + 0.5 - half
			var dy := float(py) + 0.5 - half
			var d := sqrt(dx * dx + dy * dy) / half
			var alpha := 0.0
			if inner_ratio <= 0.0:
				if d <= 1.0:
					alpha = _ramp(stops, d)
			elif d >= inner_ratio and d <= 1.0:
				alpha = _ramp(stops, (d - inner_ratio) / (1.0 - inner_ratio))
			img.set_pixel(px, py, Color(1.0, 1.0, 1.0, alpha))
	return ImageTexture.create_from_image(img)

## Crisp soft-edged circle sprite — replaces ugly square GL points (64px).
static func get_soft_disc_texture() -> ImageTexture:
	if _disc_texture != null:
		return _disc_texture
	_disc_texture = _radial_texture(64, 0.0, [
		[0.0, 1.0], [0.32, 0.92], [0.65, 0.34], [1.0, 0.0],
	])
	return _disc_texture

## Wide Gaussian bloom-like glow sprite for stars, beacons & signal pulses (96px).
static func get_glow_orb_texture() -> ImageTexture:
	if _glow_texture != null:
		return _glow_texture
	_glow_texture = _radial_texture(96, 0.0, [
		[0.0, 1.0], [0.18, 0.88], [0.45, 0.28], [0.75, 0.06], [1.0, 0.0],
	])
	return _glow_texture

## Crisp soft ring sprite for ground halos / radar pings (128px, inner 0.28·size).
static func get_soft_ring_texture() -> ImageTexture:
	if _ring_texture != null:
		return _ring_texture
	_ring_texture = _radial_texture(128, 0.56, [
		[0.0, 0.0], [0.42, 0.05], [0.68, 0.75], [0.82, 0.95], [0.92, 0.2], [1.0, 0.0],
	])
	return _ring_texture

# ==============================================================================
# studyPaint.ts finish system — mapped onto PainterlyMaterialFactory shaders.
# ==============================================================================

## studyPaint(finish, options): enamel / metal / glass / signal / stone / cloth /
## rubber → existing painterly ShaderMaterials or unshaded StandardMaterials.
static func paint(finish: String, tint: Color, alpha: float = 1.0) -> Material:
	match finish:
		"metal":
			return PainterlyMaterialFactory.create_joinery_material(tint, "bronze")
		"stone":
			return PainterlyMaterialFactory.create_solid_material(tint, 0.05, true, 0.16)
		"glass":
			var mat := StandardMaterial3D.new()
			mat.albedo_color = Color(tint.r, tint.g, tint.b, alpha)
			mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			mat.roughness = 0.12
			mat.metallic = 0.05
			mat.cull_mode = BaseMaterial3D.CULL_DISABLED
			mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
			mat.disable_fog = true
			return mat
		"signal":
			return glow_material(tint, 1.0, false, false)
		"cloth":
			return PainterlyMaterialFactory.create_solid_material(tint, 0.0, false, 0.22)
		"rubber":
			return PainterlyMaterialFactory.create_solid_material(tint, 0.0, false, 0.1)
		_: # enamel
			return PainterlyMaterialFactory.create_solid_material(tint, 0.02, false, 0.12)

## Unshaded emissive material for glow orbs, halos, signal particles.
## `instance_color` enables MultiMesh per-instance color multiplication.
static func glow_material(color: Color, intensity: float = 1.0, additive: bool = true, instance_color: bool = true) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD if additive else BaseMaterial3D.BLEND_MODE_MIX
	mat.albedo_color = Color(
		clampf(color.r * intensity, 0.0, 4.0),
		clampf(color.g * intensity, 0.0, 4.0),
		clampf(color.b * intensity, 0.0, 4.0),
		clampf(intensity, 0.05, 1.0)
	)
	mat.vertex_color_use_as_albedo = instance_color
	mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.disable_fog = true
	return mat

## Painterly solid material that honors MultiMesh per-instance colors.
static func instance_color_solid(tint: Color) -> ShaderMaterial:
	var mat := PainterlyMaterialFactory.create_solid_material(tint, 0.02, false, 0.12)
	mat.set_shader_parameter("use_vertex_color", true)
	return mat

# ==============================================================================
# Stage furniture (studioKit.ts createStageFloor) — painterly re-interpretation.
# ==============================================================================

## Architectural studio floor: dark painterly disc + amber rim ring + center glow
## pool. Replaces the TS grid-line shader with existing-shader materials (DC≤3).
static func build_stage_floor(radius: float = 24.0, y: float = -0.35, theme: String = "dark") -> Node3D:
	var root := Node3D.new()
	root.name = "LabStageFloor"
	var light := theme == "light"

	var disc := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = radius
	cyl.bottom_radius = radius
	cyl.height = 0.02
	cyl.radial_segments = 72
	disc.mesh = cyl
	disc.position = Vector3(0.0, y, 0.0)
	var base_col := Color(0.867, 0.886, 0.906) if light else Color(0.059, 0.078, 0.106)
	disc.material_override = PainterlyMaterialFactory.create_solid_material(base_col, 0.03, false, 0.2)
	root.add_child(disc)

	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = radius * 0.42 - 0.035
	torus.outer_radius = radius * 0.42 + 0.035
	torus.rings = 6
	torus.ring_segments = 72
	ring.mesh = torus
	if not TORUS_IS_FLAT:
		ring.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	ring.position = Vector3(0.0, y + 0.02, 0.0)
	var accent := Color(0.706, 0.416, 0.07) if light else Color(0.91, 0.64, 0.24)
	ring.material_override = glow_material(accent, 0.85, false, false)
	root.add_child(ring)

	var pool := MeshInstance3D.new()
	var quad := QuadMesh.new()
	quad.size = Vector2(radius * 0.68, radius * 0.68)
	pool.mesh = quad
	if TORUS_IS_FLAT:
		pool.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	pool.position = Vector3(0.0, y + 0.03, 0.0)
	var pool_mat := StandardMaterial3D.new()
	pool_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pool_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pool_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	pool_mat.albedo_color = Color(accent.r, accent.g, accent.b, 0.16)
	pool_mat.albedo_texture = get_glow_orb_texture()
	pool_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	pool_mat.disable_fog = true
	pool.material_override = pool_mat
	root.add_child(pool)
	return root

# ==============================================================================
# Lights & environment (per-scene lamps replacing the outdoor day/night cycle).
# ==============================================================================

## Key + fill + rim lamps mirroring the TS scene light rigs (no shadows: the lab
## renders inside a SubViewport with a strict DC budget).
static func build_study_lights(parent: Node3D, theme: String = "dark") -> void:
	var light := theme == "light"
	var key := DirectionalLight3D.new()
	key.name = "LabKeyLight"
	key.light_color = Color(1.0, 0.953, 0.875)
	key.light_energy = 1.15 if light else 1.3
	key.shadow_enabled = false
	key.rotation_degrees = Vector3(-48.0, -150.0, 0.0)
	parent.add_child(key)

	var fill := DirectionalLight3D.new()
	fill.name = "LabFillLight"
	fill.light_color = Color(0.557, 0.722, 1.0)
	fill.light_energy = 0.32 if light else 0.45
	fill.shadow_enabled = false
	fill.rotation_degrees = Vector3(-140.0, 130.0, 0.0)
	parent.add_child(fill)

	var rim := DirectionalLight3D.new()
	rim.name = "LabRimLight"
	rim.light_color = Color(1.0, 0.835, 0.62)
	rim.light_energy = 0.3
	rim.shadow_enabled = false
	rim.rotation_degrees = Vector3(-125.0, 15.0, 0.0)
	parent.add_child(rim)

## Dedicated WorldEnvironment for the lab SubViewport: solid backdrop + depth
## fog + AgX tone mapping (Scene3DManager.ts AgXToneMapping exposure 0.94).
static func build_study_environment(bg_color: Color, fog_near: float = 48.0, fog_far: float = 96.0) -> WorldEnvironment:
	var we := WorldEnvironment.new()
	we.name = "LabEnvironment"
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = bg_color
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.32, 0.34, 0.38)
	env.ambient_light_energy = 0.55
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 0.94
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = bg_color
	env.fog_depth_begin = fog_near
	env.fog_depth_end = fog_far
	env.glow_enabled = true
	env.glow_intensity = 0.55
	env.glow_strength = 0.85
	we.environment = env
	return we

# ==============================================================================
# Labels & helpers
# ==============================================================================

## Frosted-pill 3D label (TS makeLabel sprites) as a camera-fixed Label3D.
static func make_label(text: String, color: Color, font_size: int = 34) -> Label3D:
	var label := Label3D.new()
	label.text = text
	label.font = UiStyleBuilder.make_cjk_font(700)
	label.font_size = font_size
	label.pixel_size = 0.006
	label.billboard = BaseMaterial3D.BILLBOARD_FIXED_Y
	label.no_depth_test = true
	label.outline_size = maxi(4, font_size / 8)
	label.outline_modulate = Color(0.08, 0.045, 0.02, 0.85)
	label.modulate = color
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	return label

# ==============================================================================
# SurfaceTool geometry helpers — merge many primitives into ONE ArrayMesh so a
# whole sculpture / cage / frame costs a single draw call (DC budget rule).
# ==============================================================================

static func add_box(st: SurfaceTool, center: Vector3, size: Vector3, color: Color = Color.WHITE) -> void:
	var hx := size.x * 0.5
	var hy := size.y * 0.5
	var hz := size.z * 0.5
	var c := center
	# +Z / -Z / +X / -X / +Y / -Y faces, each 2 triangles with flat normal.
	var faces: Array = [
		[Vector3(0, 0, 1), [Vector3(-hx, -hy, hz), Vector3(hx, -hy, hz), Vector3(hx, hy, hz), Vector3(-hx, hy, hz)]],
		[Vector3(0, 0, -1), [Vector3(hx, -hy, -hz), Vector3(-hx, -hy, -hz), Vector3(-hx, hy, -hz), Vector3(hx, hy, -hz)]],
		[Vector3(1, 0, 0), [Vector3(hx, -hy, hz), Vector3(hx, -hy, -hz), Vector3(hx, hy, -hz), Vector3(hx, hy, hz)]],
		[Vector3(-1, 0, 0), [Vector3(-hx, -hy, -hz), Vector3(-hx, -hy, hz), Vector3(-hx, hy, hz), Vector3(-hx, hy, -hz)]],
		[Vector3(0, 1, 0), [Vector3(-hx, hy, hz), Vector3(hx, hy, hz), Vector3(hx, hy, -hz), Vector3(-hx, hy, -hz)]],
		[Vector3(0, -1, 0), [Vector3(-hx, -hy, -hz), Vector3(hx, -hy, -hz), Vector3(hx, -hy, hz), Vector3(-hx, -hy, hz)]],
	]
	for face in faces:
		var n: Vector3 = face[0]
		var quad: Array = face[1]
		st.set_normal(n)
		st.set_color(color)
		st.add_vertex(c + quad[0])
		st.set_normal(n)
		st.set_color(color)
		st.add_vertex(c + quad[1])
		st.set_normal(n)
		st.set_color(color)
		st.add_vertex(c + quad[2])
		st.set_normal(n)
		st.set_color(color)
		st.add_vertex(c + quad[0])
		st.set_normal(n)
		st.set_color(color)
		st.add_vertex(c + quad[2])
		st.set_normal(n)
		st.set_color(color)
		st.add_vertex(c + quad[3])


static func add_cylinder(st: SurfaceTool, center: Vector3, bottom_r: float, top_r: float, height: float, segments: int = 16, color: Color = Color.WHITE, axis: Vector3 = Vector3.UP) -> void:
	## Frustum/cylinder/cone (top_r == 0) around `axis`, centered at `center`.
	var h := height * 0.5
	var up := axis.normalized()
	var right := up.cross(Vector3.FORWARD)
	if right.length_squared() < 0.001:
		right = up.cross(Vector3.RIGHT)
	right = right.normalized()
	var fwd := right.cross(up).normalized()
	var ring_bot: Array[Vector3] = []
	var ring_top: Array[Vector3] = []
	for i in range(segments):
		var a := TAU * float(i) / float(segments)
		var ca := cos(a)
		var sa := sin(a)
		var radial := (right * ca + fwd * sa).normalized()
		ring_bot.append(center - up * h + radial * bottom_r)
		ring_top.append(center + up * h + radial * top_r)
	for i in range(segments):
		var j := (i + 1) % segments
		# Side quad (skip degenerate cone tip quads gracefully).
		var n_side: Vector3 = (ring_bot[i] + ring_bot[j]) * 0.5 - center
		if n_side.length_squared() > 0.000001:
			n_side = n_side.normalized()
			st.set_normal(n_side)
			st.set_color(color)
			st.add_vertex(ring_bot[i])
			st.set_normal(n_side)
			st.set_color(color)
			st.add_vertex(ring_bot[j])
			st.set_normal(n_side)
			st.set_color(color)
			st.add_vertex(ring_top[j])
			st.set_normal(n_side)
			st.set_color(color)
			st.add_vertex(ring_bot[i])
			st.set_normal(n_side)
			st.set_color(color)
			st.add_vertex(ring_top[j])
			st.set_normal(n_side)
			st.set_color(color)
			st.add_vertex(ring_top[i])
		# Caps.
		if bottom_r > 0.001:
			st.set_normal(-up)
			st.set_color(color)
			st.add_vertex(center - up * h)
			st.set_normal(-up)
			st.set_color(color)
			st.add_vertex(ring_bot[j])
			st.set_normal(-up)
			st.set_color(color)
			st.add_vertex(ring_bot[i])
		if top_r > 0.001:
			st.set_normal(up)
			st.set_color(color)
			st.add_vertex(center + up * h)
			st.set_normal(up)
			st.set_color(color)
			st.add_vertex(ring_top[i])
			st.set_normal(up)
			st.set_color(color)
			st.add_vertex(ring_top[j])


static func add_sphere(st: SurfaceTool, center: Vector3, radius: float, rings: int = 10, segments: int = 14, color: Color = Color.WHITE) -> void:
	for i in range(rings):
		var phi0 := PI * float(i) / float(rings) - PI * 0.5
		var phi1 := PI * float(i + 1) / float(rings) - PI * 0.5
		for j in range(segments):
			var th0 := TAU * float(j) / float(segments)
			var th1 := TAU * float(j + 1) / float(segments)
			var p00 := _sphere_point(center, radius, phi0, th0)
			var p01 := _sphere_point(center, radius, phi0, th1)
			var p10 := _sphere_point(center, radius, phi1, th0)
			var p11 := _sphere_point(center, radius, phi1, th1)
			for p in [p00, p01, p11]:
				st.set_normal((p - center).normalized())
				st.set_color(color)
				st.add_vertex(p)
			for p in [p00, p11, p10]:
				st.set_normal((p - center).normalized())
				st.set_color(color)
				st.add_vertex(p)


static func _sphere_point(center: Vector3, radius: float, phi: float, theta: float) -> Vector3:
	return center + Vector3(cos(phi) * cos(theta), sin(phi), cos(phi) * sin(theta)) * radius


static func add_torus(st: SurfaceTool, center: Vector3, ring_radius: float, tube_radius: float, rings: int = 10, segments: int = 24, color: Color = Color.WHITE, flat: bool = true) -> void:
	## Torus around Y when `flat` (Godot TorusMesh convention), around Z when not.
	for i in range(segments):
		var a0 := TAU * float(i) / float(segments)
		var a1 := TAU * float(i + 1) / float(segments)
		for j in range(rings):
			var b0 := TAU * float(j) / float(rings)
			var b1 := TAU * float(j + 1) / float(rings)
			var v00 := _torus_point(center, ring_radius, tube_radius, a0, b0, flat)
			var v01 := _torus_point(center, ring_radius, tube_radius, a0, b1, flat)
			var v10 := _torus_point(center, ring_radius, tube_radius, a1, b0, flat)
			var v11 := _torus_point(center, ring_radius, tube_radius, a1, b1, flat)
			for p in [v00, v01, v11]:
				st.set_normal((p - _torus_tube_center(center, ring_radius, a0, flat)).normalized())
				st.set_color(color)
				st.add_vertex(p)
			for p in [v00, v11, v10]:
				st.set_normal((p - _torus_tube_center(center, ring_radius, a1, flat)).normalized())
				st.set_color(color)
				st.add_vertex(p)


static func _torus_tube_center(center: Vector3, ring_radius: float, angle: float, flat: bool) -> Vector3:
	if flat:
		return center + Vector3(cos(angle), 0.0, sin(angle)) * ring_radius
	return center + Vector3(cos(angle), sin(angle), 0.0) * ring_radius


static func _torus_point(center: Vector3, ring_radius: float, tube_radius: float, angle: float, tube_angle: float, flat: bool) -> Vector3:
	var tc := _torus_tube_center(center, ring_radius, angle, flat)
	var radial_dir: Vector3
	var up_dir: Vector3
	if flat:
		radial_dir = Vector3(cos(angle), 0.0, sin(angle))
		up_dir = Vector3.UP
	else:
		radial_dir = Vector3(cos(angle), sin(angle), 0.0)
		up_dir = Vector3.FORWARD
	return tc + (radial_dir * cos(tube_angle) + up_dir * sin(tube_angle)) * tube_radius


## Square luminous cage frame (CnnScene.buildBoxCage): 4 bars in the XY plane.
static func build_cage_mesh(span: float, thickness: float, depth: float = 0.18) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var hw := span * 0.5
	var hh := span * 0.5
	add_box(st, Vector3(0.0, hh, 0.0), Vector3(span + thickness, thickness, depth))
	add_box(st, Vector3(0.0, -hh, 0.0), Vector3(span + thickness, thickness, depth))
	add_box(st, Vector3(hw, 0.0, 0.0), Vector3(thickness, span + thickness, depth))
	add_box(st, Vector3(-hw, 0.0, 0.0), Vector3(thickness, span + thickness, depth))
	st.generate_normals()
	return st.commit()


## Line-primitive ArrayMesh from a PackedVector3Array of segment endpoints
## (pairs of points). One draw call for rays / trails / gradient fields.
static func build_line_mesh(points: PackedVector3Array, colors: PackedColorArray = PackedColorArray()) -> ArrayMesh:
	var mesh := ArrayMesh.new()
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = points
	if colors.size() == points.size():
		arrays[Mesh.ARRAY_COLOR] = colors
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_LINES, arrays)
	return mesh


# ==============================================================================
# Labels & helpers
# ==============================================================================
## resources automatically on free(); this only clears references to the shared
## texture cache so cached sprites survive scene switches. The caller frees the
## node itself (free()/queue_free()).
static func dispose_subtree(root: Node) -> void:
	if root == null:
		return
	var shared: Array = [_disc_texture, _glow_texture, _ring_texture]
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var node: Node = stack.pop_back()
		for child in node.get_children():
			stack.append(child)
		if node is GeometryInstance3D:
			var gi := node as GeometryInstance3D
			var mat: Material = gi.material_override
			if mat is StandardMaterial3D:
				var sm := mat as StandardMaterial3D
				if sm.albedo_texture != null and not shared.has(sm.albedo_texture):
					sm.albedo_texture = null