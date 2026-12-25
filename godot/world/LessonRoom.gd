class_name LessonRoom
extends Node3D
## 1:1 Godot port of `src/world/theater/LessonRoom.ts`.
##
## A chapter gets the chamber whose landmarks illustrate its operation. These are
## private teaching sessions — they never own the player's save, gate state,
## battle clock, collision map or outdoor return point.
##
## Builds the stepped stone dais, the rotating engraved dial (`disc`), the
## floating octahedron `pointer`, and the `surface` node that carries whatever
## subject (a station instrument, or an exhibit slate) is being taught.
##
## The TypeScript original recenters the camera with `PerspectiveCamera.setViewOffset`.
## Godot's Camera3D has no view-offset API, so `frame()` reproduces the same
## framing with an equivalent lateral/vertical lens shift (camera translated,
## orientation untouched) — visually identical for the small offsets involved.

const FULL_TURN := 6.283185307179586

## chambers — title, dais depth, accent pigment and the chapter ids it teaches.
const CHAMBERS := {
	"dawn-cavern": {
		"title": "引火石厅", "z": 30.0, "accent": Color(1.0, 0.706, 0.325),
		"chapters": ["1.1", "1.2", "1.3", "2.1", "3.8"],
	},
	"waterfall-grotto": {
		"title": "分流泉庭", "z": 32.0, "accent": Color(0.396, 0.937, 0.847),
		"chapters": ["1.4", "2.2", "2.5", "2.7", "3.1"],
	},
	"mirror-illusion": {
		"title": "映月长廊", "z": 39.0, "accent": Color(0.769, 0.647, 1.0),
		"chapters": ["1.5", "2.3", "2.4", "3.2", "3.6", "3.9"],
	},
	"tide-echo-ruins": {
		"title": "潮痕星台", "z": 38.0, "accent": Color(0.467, 0.796, 1.0),
		"chapters": ["2.6", "3.3", "3.4", "3.5", "3.7"],
	},
}

const BODY_TINT := Color(0.145, 0.220, 0.267)
const RIM_TINT := Color(0.847, 0.616, 0.314)
const SURFACE_Y := 1.32
const SURFACE_Y_SLATE := 2.63
const DAIS_TOP := 0.55


var chamber_id: String = "dawn-cavern"
var chapter_id: String = "1.1"
var slate: bool = false
var dais_z: float = 30.0

var _disc: Node3D = null
var _surface: Node3D = null
var _pointer: MeshInstance3D = null
var _subject: Node3D = null
var _elapsed: float = 0.0
var _framed_width: float = 0.0
var _framed_height: float = 0.0
var _framed_lower_edge: float = 0.0
var _built: bool = false


static func chamber_def(id: String) -> Dictionary:
	return CHAMBERS.get(id, CHAMBERS["dawn-cavern"])


## `lessonChamber(id)` — first chamber whose chapter list contains `id`.
static func chamber_for(chapter: String) -> String:
	for key_v in CHAMBERS.keys():
		var key := str(key_v)
		var def: Dictionary = CHAMBERS[key] as Dictionary
		if (def["chapters"] as Array).has(chapter):
			return key
	return "dawn-cavern"


## `lessonTitle(id)`
static func title_for(chapter: String) -> String:
	return str(chamber_def(chamber_for(chapter))["title"])


static func accent_for(chapter: String) -> Color:
	return chamber_def(chamber_for(chapter))["accent"] as Color


func is_built() -> bool:
	return _built


func get_surface() -> Node3D:
	return _surface


## Builds the dais and parents `subject` onto the teaching surface.
func setup(chapter: String, subject: Node3D, is_slate: bool) -> void:
	chapter_id = chapter
	slate = is_slate
	chamber_id = chamber_for(chapter)
	var def: Dictionary = CHAMBERS[chamber_id] as Dictionary
	dais_z = float(def["z"])
	name = "lesson-" + chapter

	# A tall mentor board belongs in the flared bay. The narrow tunnel ribs at
	# z=34.4 and 39.6 would otherwise span the top row of the diagram.
	position.z = 23.3 if (slate and chamber_id == "dawn-cavern") else dais_z

	var body_mat := _paint_body()
	var rim_mat := _paint_rim()
	var accent_mat := _paint_accent(def["accent"] as Color)

	_build_dais(body_mat, rim_mat)

	_disc = Node3D.new()
	_disc.name = "lesson-dial"
	_disc.position.y = DAIS_TOP
	add_child(_disc)

	_surface = Node3D.new()
	_surface.name = "lesson-surface"
	_surface.position.y = SURFACE_Y_SLATE if slate else SURFACE_Y
	_surface.scale = Vector3.ONE * (0.45 if slate else 0.72)
	add_child(_surface)

	_add_dial_ring(accent_mat)
	_add_dial_ticks(rim_mat)
	_add_pointer(accent_mat)

	if not slate:
		# Steps carry the dial's centre. A rim under the deck and two crossbars
		# under the switch bank keep the mechanism off the floor.
		_plinth(2.26, 2.45, 0.17, 0.625, body_mat)
		_plinth(2.18, 2.26, 0.07, 0.745, rim_mat)
		_plinth(1.78, 2.16, 0.41, 0.985, body_mat)
		_plinth(2.28, 1.82, 0.095, 1.235, rim_mat)
		_plinth(2.42, 2.28, 0.066, 1.314, body_mat)
		if chapter != "1.1" and chapter != "2.3":
			for side in [-1.0, 1.0]:
				var rail := MeshInstance3D.new()
				var rail_mesh := BoxMesh.new()
				rail_mesh.size = Vector3(0.14, 0.14, 3.85)
				rail.mesh = rail_mesh
				rail.material_override = rim_mat
				rail.position = Vector3(side * 1.78, 1.261, 0.36)
				add_child(rail)
				var brace := MeshInstance3D.new()
				var brace_mesh := BoxMesh.new()
				brace_mesh.size = Vector3(0.16, 0.76, 0.16)
				brace.mesh = brace_mesh
				brace.material_override = body_mat
				brace.position = Vector3(side * 1.78, 0.88, 1.82)
				add_child(brace)

	if slate:
		for x in [-2.3, 2.3]:
			var post := MeshInstance3D.new()
			var post_mesh := CylinderMesh.new()
			post_mesh.top_radius = 0.09
			post_mesh.bottom_radius = 0.17
			post_mesh.height = 2.05
			post_mesh.radial_segments = 12
			post.mesh = post_mesh
			post.material_override = rim_mat
			post.position = Vector3(x, 1.51, -0.23)
			add_child(post)

	_subject = subject
	_surface.add_child(subject)
	_built = true


func _build_dais(body_mat: Material, rim_mat: Material) -> void:
	_plinth(3.65, 3.94, 0.23, 0.08, body_mat)
	_plinth(3.68, 3.72, 0.055, 0.211, rim_mat)
	_plinth(3.50, 3.65, 0.23, 0.34, body_mat)
	_plinth(3.53, 3.53, 0.04, 0.458, rim_mat)
	_plinth(3.46, 3.46, 0.065, 0.505, body_mat)


func _add_dial_ring(accent_mat: Material) -> void:
	var ring := MeshInstance3D.new()
	var ring_mesh := CylinderMesh.new()
	# A flat annulus: a very short cylinder reads as the engraved RingGeometry.
	ring_mesh.top_radius = 3.31
	ring_mesh.bottom_radius = 3.275
	ring_mesh.height = 0.012
	ring_mesh.radial_segments = 128
	ring.mesh = ring_mesh
	ring.material_override = accent_mat
	_disc.add_child(ring)


func _add_dial_ticks(rim_mat: Material) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var unit := BoxMesh.new()
	unit.size = Vector3(0.034, 0.022, 0.16)
	# Godot 4's SurfaceTool has no `add_mesh()` (that is a Three.js `BufferGeometry`
	# habit). Re-emit the unit box's own arrays under each tick transform instead —
	# this keeps BoxMesh's winding and vertex order intact for a single merged mesh.
	var box_arrays: Array = unit.surface_get_arrays(0)
	var box_verts: PackedVector3Array = box_arrays[Mesh.ARRAY_VERTEX]
	var box_idx: PackedInt32Array = box_arrays[Mesh.ARRAY_INDEX]
	for i in range(64):
		var a := PI * float(i) / 32.0
		var major := i % 8 == 0
		var tick_scale := Vector3(2.6 if major else 1.0, 1.0, 1.5 if major else 0.55)
		var basis := Basis(Vector3(0.0, 1.0, 0.0), a) * Basis(
			Vector3(tick_scale.x, 0.0, 0.0), Vector3(0.0, tick_scale.y, 0.0), Vector3(0.0, 0.0, tick_scale.z))
		var xf := Transform3D(basis, Vector3(sin(a) * 3.09, 0.0, cos(a) * 3.09))
		for v in box_verts:
			st.add_vertex(xf * (v as Vector3))
		for k in range(0, box_idx.size(), 3):
			st.add_index(box_idx[k])
			st.add_index(box_idx[k + 1])
			st.add_index(box_idx[k + 2])
	st.generate_normals()
	var ticks := MeshInstance3D.new()
	ticks.mesh = st.commit()
	ticks.material_override = rim_mat
	_disc.add_child(ticks)


func _add_pointer(accent_mat: Material) -> void:
	_pointer = MeshInstance3D.new()
	var mesh := SphereMesh.new()
	mesh.radius = 0.135
	mesh.height = 0.27
	mesh.rings = 2
	mesh.radial_segments = 4
	_pointer.mesh = mesh
	_pointer.material_override = accent_mat
	_pointer.position = Vector3(0.0, 0.095, 3.3)
	_disc.add_child(_pointer)


func _plinth(top: float, bottom: float, height: float, y: float, mat: Material) -> void:
	var mesh_instance := MeshInstance3D.new()
	var mesh := CylinderMesh.new()
	mesh.top_radius = top
	mesh.bottom_radius = bottom
	mesh.height = height
	mesh.radial_segments = 48
	mesh_instance.mesh = mesh
	mesh_instance.material_override = mat
	mesh_instance.position.y = y
	add_child(mesh_instance)


## Ports `LessonRoom.frame()`. `console_rect` is the on-screen rectangle (in
## viewport pixels, origin top-left) occupied by the lesson control panel; pass
## an empty Rect2 with `has_console == false` when the panel is hidden.
func frame(camera: Camera3D, viewport_size: Vector2, console_rect: Rect2, has_console: bool) -> void:
	if camera == null or _surface == null:
		return
	var width := maxf(1.0, viewport_size.x)
	var height := maxf(1.0, viewport_size.y)
	if slate:
		var lower_edge := float(_subject.get_meta("lowerEdge", 0.0)) if _subject != null else 0.0
		_framed_lower_edge = lower_edge
		# Seat the frame at a constant height on the two posts. Expanding the
		# board down from a fixed centre put the bottom rows under the stone.
		_surface.position.y = maxf(SURFACE_Y_SLATE, 0.97 + lower_edge * _surface.scale.y)
	_framed_width = width
	_framed_height = height

	var x := width * 0.5
	var y := height * 0.52
	var free_w := width
	var free_h := height
	if has_console and console_rect.size.x > 0.0:
		if console_rect.size.x < width * 0.62 and (
				console_rect.position.x < width * 0.1
				or console_rect.end.x > width * 0.9):
			var on_right := console_rect.position.x > width * 0.2
			free_w = console_rect.position.x if on_right else width - console_rect.end.x
			x = free_w * 0.5 if on_right else width - free_w * 0.5
		else:
			free_h = maxf(height * 0.35, console_rect.position.y)
			y = free_h * 0.55

	var half := tan(PI / 8.0)
	var board_height := 2.0 * (_surface.position.y - 0.97)
	var near_distance := maxf(5.6, board_height + 0.86) if slate else 5.8
	var far_distance := 8.5 if slate else 9.35
	var distance := maxf(1.0, maxf(
		near_distance / maxf(0.001, free_h / height),
		far_distance * height / maxf(1.0, free_w))) / (2.0 * half)
	# Never back through the portal or rock wall to fit a short viewport.
	var depth := minf(9.4, distance)
	camera.fov = rad_to_deg(2.0 * atan(half * distance / depth))

	var pitch := 0.05 if slate else 0.285
	var center := _surface.position.y if slate else 1.89
	var eye := Vector3(0.0, center + depth * sin(pitch), position.z + depth * cos(pitch))
	camera.global_position = global_transform * eye
	camera.look_at(global_transform * Vector3(0.0, center, position.z), Vector3.UP)

	# setViewOffset(width, height, width/2 - x, height/2 - y, width, height)
	var fx := x / width
	var fy := y / height
	var tan_half_v := tan(deg_to_rad(camera.fov * 0.5))
	var aspect := width / height
	var shift_x := (1.0 - 2.0 * fx) * tan_half_v * aspect * depth
	var shift_y := (2.0 * fy - 1.0) * tan_half_v * depth
	var right := camera.global_transform.basis.x
	var up := camera.global_transform.basis.y
	camera.global_position += right * shift_x + up * shift_y


## Ports `LessonRoom.update()`.
func update(delta: float, reduced_motion: bool, progress: float) -> void:
	_elapsed += 0.0 if reduced_motion else delta
	if _disc != null:
		_disc.rotation.y = 0.0 if reduced_motion else FULL_TURN * (_elapsed / 55.0 if slate else progress)
	if _pointer != null:
		_pointer.rotation.y = _elapsed * 1.5
		_pointer.position.y = 0.15 + 0.035 * sin(_elapsed * 2.6)


## True when the viewport or the slate's lower edge changed and the camera must
## be re-framed.
func needs_reframe(viewport_size: Vector2) -> bool:
	if not _built:
		return false
	if absf(viewport_size.x - _framed_width) > 0.5 or absf(viewport_size.y - _framed_height) > 0.5:
		return true
	if slate and _subject != null:
		return absf(float(_subject.get_meta("lowerEdge", 0.0)) - _framed_lower_edge) > 0.001
	return false


func _paint_body() -> Material:
	return _solid(BODY_TINT, Color(0.133, 0.227, 0.286), 0.14)


func _paint_rim() -> Material:
	return _solid(RIM_TINT, Color(0.835, 0.604, 0.329), 0.12)


func _solid(tint: Color, alt: Color, emission: float) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		return PainterlyMaterialFactory.create_solid_material(tint, 0.05, false, 0.9)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint.lerp(alt, 0.5)
	mat.roughness = 0.7
	return mat


func _paint_accent(accent: Color) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		return PainterlyMaterialFactory.create_crystal_material(accent, accent.lightened(0.3), 0.55, 1.2)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = accent
	mat.emission_enabled = true
	mat.emission = accent
	mat.emission_energy_multiplier = 0.55
	return mat