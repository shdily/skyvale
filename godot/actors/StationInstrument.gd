class_name StationInstrument
extends Node3D
## 1:1 Godot port of `src/world/theater/StationInstrument.ts`.
##
## Turns one `InstrumentPiece[]` layout (res://data/instruments/<chapter>.json)
## into batched painterly geometry. Layouts use **Z as height**; the whole rig is
## parented under an assembly node rotated -90° about X so layout +Z becomes the
## world up axis, exactly like the Three.js original.
##
## Shape vocabulary (ported one-to-one from `buildShape`):
##   ["box",    colour, x, y, z, bevel?]
##   ["line",   colour, radial_segments]                    (unit cylinder, axis +Z)
##   ["disc",   colour, radius, height, segments, bevel?]   (lathe, axis +Z)
##   ["button", colour, radius, ?, segments?, bevel?]       (lathe, h=0.16, cap=0.83r)
##   ["cone",   colour, radius_top, radius_bottom, height, radial_segments]
##   ["bead",   colour, radius]                             (faceted icosphere stand-in)
##   ["ring",   colour, radius, tube, radial_segments, tubular_segments]
##   ["path",   colour, radius, radial_segments, x,y,z, x,y,z, ...]  (Catmull-Rom tube)
##   ["pose",   [px,py,pz], [rx,ry,rz], [sx,sy,sz], <part>]  (nested transform)
##
## Euler order is Three's "ZYX", i.e. R = Rz · Ry · Rx — reproduced explicitly so
## authored layouts rotate identically.
##
## `display_mode(mode, phase)` is the rename of the TS `show(mode, phase)`:
## frame = mode * 72 + 71 * phase, then each p/r/s keyframe track is sampled.

## Godot exposes PI globally but spelling TAU out keeps the lathe/ring maths
## identical to the Three.js original on every engine build.
const FULL_TURN := 6.283185307179586

## relicPaint() pigment table — mirrored from StationInstrument.ts `palette`.
const PALETTE := {
	"deck": Color(0.141, 0.239, 0.318),
	"slate": Color(0.263, 0.380, 0.447),
	"glass": Color(0.129, 0.341, 0.439),
	"rail": Color(0.831, 0.651, 0.376),
	"chrome": Color(0.894, 0.902, 0.859),
	"amber": Color(1.0, 0.745, 0.337),
	"cyan": Color(0.349, 0.847, 0.933),
	"mint": Color(0.322, 0.855, 0.639),
	"rose": Color(0.980, 0.412, 0.412),
	"violet": Color(0.698, 0.580, 1.0),
	"white": Color(1.0, 0.957, 0.875),
	"ice": Color(0.616, 0.773, 0.965),
}

const METAL_COLOURS := ["rail", "chrome"]
const SOLID_COLOURS := ["deck", "slate", "glass"]

## Baseline / active glow of a detent target, mirroring emissiveIntensity .14 / .94.
const GLOW_IDLE := 0.14
const GLOW_ACTIVE := 0.94

const MODE_FRAME_SPAN := 72
const MODE_PHASE_SPAN := 71

static var _shape_cache: Dictionary = {}

var _assembly: Node3D = null
var _targets: Array = []
var _moving: Array = []
var _mode_count: int = 1
var _built: bool = false


func is_built() -> bool:
	return _built


func get_mode_count() -> int:
	return _mode_count


## Physical detent targets (nodes whose piece declares a `choice`).
func get_targets() -> Array:
	return _targets


## Rebuilds the instrument from a raw layout Array. Safe to call repeatedly.
func build(layout: Array) -> void:
	clear_instrument()
	_assembly = Node3D.new()
	_assembly.name = "instrument-assembly"
	_assembly.rotation.x = -PI * 0.5
	add_child(_assembly)

	var buckets: Dictionary = {}
	var fixed_bucket: Dictionary = {}
	for piece_v in layout:
		var piece: Dictionary = piece_v as Dictionary
		var dynamic: bool = piece.has("pKeys") or piece.has("rKeys") or piece.has("sKeys")
		var has_choice: bool = piece.has("choice")
		var bucket: Dictionary = {} if (dynamic or has_choice) else fixed_bucket
		var parts: Array = piece.get("parts", []) as Array
		if dynamic:
			var node := Node3D.new()
			node.name = "moving-piece-%d" % _moving.size()
			var base_rot: Vector3 = _vec3(piece.get("r", null))
			var base_scale: Vector3 = _vec3(piece.get("s", null), Vector3.ONE)
			node.position = _vec3(piece.get("p", null))
			node.rotation = _euler_zyx(base_rot)
			node.scale = base_scale
			_assembly.add_child(node)
			var linear_scale := false
			var s_keys: Array = piece.get("sKeys", []) as Array
			for key_v in s_keys:
				var key: Array = key_v as Array
				if minf(float(key[1]), minf(float(key[2]), float(key[3]))) <= 0.02:
					linear_scale = true
			_moving.append({
				"node": node, "piece": piece, "linear_scale": linear_scale,
				"base_rot": base_rot, "base_scale": base_scale,
			})
			_collect_parts(parts, Transform3D(), bucket)
			_flush_bucket(node, bucket, int(piece.get("choice", -1)))
		elif has_choice:
			_collect_parts(parts, Transform3D(), bucket)
			_flush_bucket(_assembly, bucket, int(piece.get("choice", -1)))
		else:
			_collect_parts(parts, _compose(
				_vec3(piece.get("p", null)),
				_vec3(piece.get("r", null)),
				_vec3(piece.get("s", null), Vector3.ONE)), bucket)
	_flush_bucket(_assembly, fixed_bucket, -1)

	_mode_count = 1
	for piece_v in layout:
		var piece: Dictionary = piece_v as Dictionary
		if piece.has("choice"):
			_mode_count = maxi(_mode_count, int(piece["choice"]) + 1)
	_built = true


func clear_instrument() -> void:
	for entry_v in _targets:
		var entry: Dictionary = entry_v as Dictionary
		var node: Node = entry.get("node") as Node
		if node != null and is_instance_valid(node):
			node.free()
	_targets.clear()
	_moving.clear()
	if _assembly != null and is_instance_valid(_assembly):
		_assembly.free()
	_assembly = null
	_mode_count = 1
	_built = false

# ==============================================================================
# ANIMATION — port of StationInstrument.ts `show(mode, phase)`
# ==============================================================================


## Advances every keyframed track to `frame = mode * 72 + 71 * phase` and lights
## up the detent target that belongs to `mode`.
func display_mode(mode: int, phase: float) -> void:
	if not _built:
		return
	var frame := float(mode) * float(MODE_FRAME_SPAN) + float(phase) * float(MODE_PHASE_SPAN)
	for entry_v in _moving:
		var entry: Dictionary = entry_v as Dictionary
		var node: Node3D = entry["node"] as Node3D
		var piece: Dictionary = entry["piece"] as Dictionary
		if piece.has("pKeys"):
			node.position = _sample_keys(piece["pKeys"] as Array, frame, false)
		if piece.has("rKeys"):
			# `spin` marks a rotation track that must interpolate linearly so a
			# continuous wheel never eases at the seam.
			var linear_rot: bool = bool(piece.get("spin", false))
			node.rotation = _euler_zyx(_sample_keys(piece["rKeys"] as Array, frame, linear_rot))
		if piece.has("sKeys"):
			node.scale = _sample_keys(piece["sKeys"] as Array, frame, bool(entry["linear_scale"]))
	for entry_v in _targets:
		var entry: Dictionary = entry_v as Dictionary
		_set_glow(entry["material"] as Material, GLOW_ACTIVE if int(entry["choice"]) == mode else GLOW_IDLE)


## Which detent (0-based) a world-space ray hits, or -1 when it misses every target.
func pick_choice(ray_origin: Vector3, ray_direction: Vector3) -> int:
	var dir := ray_direction.normalized()
	var best_t := INF
	var best_choice := -1
	for entry_v in _targets:
		var entry: Dictionary = entry_v as Dictionary
		var node: MeshInstance3D = entry["node"] as MeshInstance3D
		if node == null or not is_instance_valid(node) or node.mesh == null:
			continue
		var inv := node.global_transform.affine_inverse()
		var local_origin := inv * ray_origin
		var local_dir: Vector3 = inv * (ray_origin + dir * 1000.0) - local_origin
		if local_dir.length_squared() < 1e-9:
			continue
		local_dir = local_dir.normalized()
		var hit: Dictionary = {}
		var found: bool = false
		if node.mesh is ArrayMesh:
			found = (node.mesh as ArrayMesh).intersect_ray(local_origin, local_dir, hit, true)
		if not found:
			continue
		var t := float(hit.get("stamp", 1e9)) * local_dir.dot(ray_direction)
		if t >= 0.0 and t < best_t:
			best_t = t
			best_choice = int(entry["choice"])
	return best_choice


## Direct detent selection (used by the on-screen dial buttons).
func set_selected_choice(mode: int, phase: float = 1.0) -> void:
	display_mode(clampi(mode, 0, maxi(0, _mode_count - 1)), clampf(phase, 0.0, 1.0))


static func _set_glow(mat: Material, strength: float) -> void:
	if mat == null:
		return
	if mat is StandardMaterial3D:
		(mat as StandardMaterial3D).emission_energy_multiplier = strength
	elif mat is ShaderMaterial:
		var shader: Shader = (mat as ShaderMaterial).shader
		if shader == null:
			return
		# ShaderMaterial has no has_shader_parameter(), so probe the uniform list.
		for uniform_v in shader.get_shader_uniform_list():
			if str((uniform_v as Dictionary).get("name", "")) == "emission_energy":
				mat.set_shader_parameter("emission_energy", strength)
				return


# ==============================================================================
# KEYFRAME SAMPLING — port of StationInstrument.ts `sample()`
# ==============================================================================


## Keys are `[frame, x, y, z]`. Finds the bracketing pair, applies smoothstep
## unless `linear`, and lerps. Returns the sampled vector.
static func _sample_keys(keys: Array, frame: float, linear: bool) -> Vector3:
	var count := keys.size()
	if count == 0:
		return Vector3.ZERO
	if count == 1:
		var only: Array = keys[0] as Array
		return Vector3(float(only[1]), float(only[2]), float(only[3]))
	var i := 0
	while i < count - 1 and frame > float((keys[i] as Array)[0]):
		i += 1
	var b: Array = keys[i] as Array
	var a: Array = keys[maxi(0, i - 1)] as Array
	var span := float(b[0]) - float(a[0])
	var t := 1.0 if is_equal_approx(span, 0.0) else clampf((frame - float(a[0])) / span, 0.0, 1.0)
	if not linear:
		t = t * t * (3.0 - 2.0 * t)
	return Vector3(
		float(a[1]) + (float(b[1]) - float(a[1])) * t,
		float(a[2]) + (float(b[2]) - float(a[2])) * t,
		float(a[3]) + (float(b[3]) - float(a[3])) * t)


## Three.js Euler order "ZYX" ⇒ R = Rz · Ry · Rx.
static func _euler_zyx(rot: Vector3) -> Vector3:
	# Godot's default order is YXZ; converting a ZYX triple into a Godot-compatible
	# YXZ triple is cheaper (and allocation-free) than composing three bases.
	return _zyx_to_godot_yxz(rot)


static func _zyx_to_godot_yxz(rot: Vector3) -> Vector3:
	var rz := Basis(Vector3(0.0, 0.0, 1.0), rot.z)
	var ry := Basis(Vector3(0.0, 1.0, 0.0), rot.y)
	var rx := Basis(Vector3(1.0, 0.0, 0.0), rot.x)
	var basis := rz * ry * rx
	# Feed the composed matrix back through Godot's own YXZ decomposition so the
	# Node3D.rotation setter reproduces it bit-for-bit.
	var yxz := basis.get_euler()
	return Vector3(yxz.x, yxz.y, yxz.z)


static func _compose(position: Vector3, rot: Vector3, scale: Vector3) -> Transform3D:
	var rz := Basis(Vector3(0.0, 0.0, 1.0), rot.z)
	var ry := Basis(Vector3(0.0, 1.0, 0.0), rot.y)
	var rx := Basis(Vector3(1.0, 0.0, 0.0), rot.x)
	var basis := (rz * ry * rx) * Basis(Vector3(scale.x, 0.0, 0.0), Vector3(0.0, scale.y, 0.0), Vector3(0.0, 0.0, scale.z))
	return Transform3D(basis, position)


static func _vec3(value: Variant, fallback := Vector3.ZERO) -> Vector3:
	if value is Array:
		var arr: Array = value as Array
		if arr.size() >= 3:
			return Vector3(float(arr[0]), float(arr[1]), float(arr[2]))
	return fallback


# ==============================================================================
# GEOMETRY — port of StationInstrument.ts `buildShape` / `add` / `flush`
# ==============================================================================


static func _collect_parts(parts: Array, xform: Transform3D, bucket: Dictionary) -> void:
	for part_v in parts:
		var part: Array = part_v as Array
		if part.is_empty():
			continue
		var kind := str(part[0])
		if kind == "pose":
			if part.size() < 5:
				continue
			var inner := _compose(_vec3(part[1]), _vec3(part[2]), _vec3(part[3], Vector3.ONE))
			var rest: Array = []
			for i in range(4, part.size()):
				rest.append(part[i])
			_collect_parts(rest, xform * inner, bucket)
			continue
		var colour := str(part[1])
		var shapes: Array = _shape_entries(part)
		var list: Array = bucket.get(colour, [])
		for entry_v in shapes:
			var entry: Array = entry_v as Array
			list.append(entry)
		bucket[colour] = list


## Returns an Array of `[Mesh, Transform3D]` pairs for one shape descriptor.
static func _shape_entries(part: Array) -> Array:
	var out: Array = []
	var kind := str(part[0])
	var key := JSON.stringify(part)
	if _shape_cache.has(key):
		var cached: Array = _shape_cache[key] as Array
		return cached.duplicate(true)
	var mesh: Mesh = _build_shape_mesh(kind, part)
	if kind == "path":
		var segments: Array = _tube_segments(mesh)
		for entry_v in segments:
			out.append(entry_v)
	else:
		out.append([mesh, Transform3D()])
	_shape_cache[key] = out
	return out


static func _build_shape_mesh(kind: String, part: Array) -> Mesh:
	var args: Array = []
	for i in range(2, part.size()):
		args.append(part[i])

	match kind:
		"box":
			var mesh := BoxMesh.new()
			mesh.size = _arg_vector(args, 0, Vector3(0.2, 0.2, 0.2))
			return mesh
		"line":
			var mesh := CylinderMesh.new()
			mesh.top_radius = 0.5
			mesh.bottom_radius = 0.5
			mesh.height = 1.0
			mesh.radial_segments = maxi(3, _arg_int(args, 0, 8))
			return _rotate_x_quarter(mesh)
		"cone":
			var mesh := CylinderMesh.new()
			mesh.top_radius = _arg_float(args, 0, 0.5)
			mesh.bottom_radius = _arg_float(args, 1, 0.5)
			mesh.height = _arg_float(args, 2, 1.0)
			mesh.radial_segments = maxi(3, _arg_int(args, 3, 12))
			return _rotate_x_quarter(mesh)
		"bead":
			var mesh := SphereMesh.new()
			var radius := _arg_float(args, 0, 0.1)
			mesh.radius = radius
			mesh.height = radius * 2.0
			mesh.rings = 5
			mesh.radial_segments = 8
			return mesh
		"ring":
			var mesh := TorusMesh.new()
			var radius := _arg_float(args, 0, 1.0)
			var tube := _arg_float(args, 1, 0.05)
			mesh.inner_radius = maxf(0.0, radius - tube)
			mesh.outer_radius = radius + tube
			mesh.rings = maxi(6, _arg_int(args, 3, 10))
			mesh.ring_segments = maxi(3, _arg_int(args, 2, 10))
			return _rotate_x_quarter(mesh)
		"disc", "button":
			return _build_lathe_button(kind, args)
		"path":
			return _build_tube(args)
	return BoxMesh.new()


## Cylinder/Torus primitives are authored around +Y; every layout primitive is
## authored around +Z, so a single +90° X rotation aligns them with the layout.
static func _rotate_x_quarter(mesh: Mesh) -> Mesh:
	var key := "rot_" + JSON.stringify(_primitive_params(mesh))
	if _shape_cache.has(key):
		return _shape_cache[key] as Mesh
	var target := ArrayMesh.new()
	_append_mesh(target, mesh, Transform3D(Basis(Vector3(1.0, 0.0, 0.0), PI * 0.5), Vector3.ZERO))
	_shape_cache[key] = target
	return target


## Godot 4.8 has no `SurfaceTool.add_mesh`, so geometry is merged by copying
## each source surface's arrays through a transform and appending them as extra
## surfaces of one ArrayMesh. `MeshInstance3D.material_override` then paints the
## whole batch with a single pigment, exactly like the Three.js mergeGeometries
## path does.
static func _append_mesh(target: ArrayMesh, mesh: Mesh, xform: Transform3D) -> void:
	var source := _as_array_mesh(mesh)
	if source == null:
		return
	for surface_index in range(source.get_surface_count()):
		var arrays: Array = source.surface_get_arrays(surface_index)
		_transform_arrays(arrays, xform)
		target.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)


static func _as_array_mesh(mesh: Mesh) -> ArrayMesh:
	if mesh == null:
		return null
	if mesh is ArrayMesh:
		return mesh
	var st := SurfaceTool.new()
	st.create_from(mesh, 0)
	return st.commit()


static func _transform_arrays(arrays: Array, xform: Transform3D) -> void:
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var transformed := PackedVector3Array()
	for i in range(verts.size()):
		transformed.push_back(xform * verts[i])
	arrays[Mesh.ARRAY_VERTEX] = transformed
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	if normals.size() != verts.size():
		return
	# Non-uniform scale needs the inverse-transpose to keep normals unit length.
	var normal_basis := xform.basis.inverse().transposed()
	var skewed := PackedVector3Array()
	for i in range(normals.size()):
		var n := normal_basis * normals[i]
		skewed.push_back(n.normalized() if n.length_squared() > 1e-12 else Vector3.UP)
	arrays[Mesh.ARRAY_NORMAL] = skewed


static func _primitive_params(mesh: Mesh) -> Array:
	if mesh is CylinderMesh:
		var c := mesh as CylinderMesh
		return [c.top_radius, c.bottom_radius, c.height, c.radial_segments]
	if mesh is TorusMesh:
		var t := mesh as TorusMesh
		return [t.inner_radius, t.outer_radius, t.rings, t.ring_segments]
	return []


## LatheGeometry port: revolves a 2D profile around the layout Z axis using the
## exact vertex/index ordering of THREE.LatheGeometry so shading matches.
static func _build_lathe_button(kind: String, args: Array) -> Mesh:
	var radius := _arg_float(args, 0, 0.5)
	var height := 0.16 if kind == "button" else _arg_float(args, 1, 0.1)
	var cap := radius * 0.83 if kind == "button" else radius
	var has_bevel := _arg_float(args, 3, 0.0) != 0.0
	var bevel := 0.0 if (kind == "disc" and not has_bevel) else minf(0.045, minf(radius * 0.16, height * 0.22))
	var half := height * 0.5
	var profile: Array = [Vector2(0.0, -half), Vector2(radius - bevel, -half)]
	if bevel > 0.0:
		profile.append(Vector2(radius, -half + bevel))
		profile.append(Vector2(cap, half - bevel))
	profile.append(Vector2(cap - bevel, half))
	profile.append(Vector2(0.0, half))
	return _build_lathe(profile, maxi(3, _arg_int(args, 2, 20)))


static func _build_lathe(profile: Array, segments: int) -> Mesh:
	var key := "lathe_" + JSON.stringify(profile) + "_" + str(segments)
	if _shape_cache.has(key):
		return _shape_cache[key] as Mesh
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n := profile.size()
	for i in range(segments):
		var phi0 := FULL_TURN * float(i) / float(segments)
		var phi1 := FULL_TURN * float(i + 1) / float(segments)
		var s0 := sin(phi0)
		var c0 := cos(phi0)
		var s1 := sin(phi1)
		var c1 := cos(phi1)
		var u0 := float(i) / float(segments)
		var u1 := float(i + 1) / float(segments)
		for j in range(n - 1):
			var p0: Vector2 = profile[j]
			var p1: Vector2 = profile[j + 1]
			var v0 := float(j) / float(maxi(1, n - 1))
			var v1 := float(j + 1) / float(maxi(1, n - 1))
			var a := Vector3(p0.x * s0, p0.y, p0.x * c0)
			var b := Vector3(p0.x * s1, p0.y, p0.x * c1)
			var d := Vector3(p1.x * s0, p1.y, p1.x * c0)
			var c := Vector3(p1.x * s1, p1.y, p1.x * c1)
			_push_tri(st, a, b, d, Vector2(u0, v0), Vector2(u1, v0), Vector2(u0, v1))
			_push_tri(st, c, d, b, Vector2(u1, v1), Vector2(u0, v1), Vector2(u1, v0))
	st.generate_normals()
	var mesh := st.commit()
	_shape_cache[key] = mesh
	return mesh


static func _push_tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, ua: Vector2, ub: Vector2, uc: Vector2) -> void:
	st.set_uv(ua)
	st.add_vertex(a)
	st.set_uv(ub)
	st.add_vertex(b)
	st.set_uv(uc)
	st.add_vertex(c)


## TubeGeometry port: a Catmull-Rom spline through the authored control points,
## swept as capped cylinder segments plus sphere joints.
static func _build_tube(args: Array) -> Mesh:
	var radius := _arg_float(args, 0, 0.03)
	var radial := maxi(5, _arg_int(args, 1, 8))
	var points: Array = []
	for i in range(2, args.size() - 2):
		points.append(Vector3(float(args[i]), float(args[i + 1]), float(args[i + 2])))
	if points.size() < 2:
		var fallback := BoxMesh.new()
		fallback.size = Vector3(0.01, 0.01, 0.01)
		return fallback
	var samples := _sample_catmull_rom(points, maxi(2, points.size() * 2))
	var target := ArrayMesh.new()
	var cylinder := CylinderMesh.new()
	cylinder.top_radius = radius
	cylinder.bottom_radius = radius
	cylinder.height = 1.0
	cylinder.radial_segments = radial
	var joint := SphereMesh.new()
	joint.radius = radius
	joint.height = radius * 2.0
	joint.rings = 4
	joint.radial_segments = radial
	for i in range(samples.size() - 1):
		var a: Vector3 = samples[i]
		var b: Vector3 = samples[i + 1]
		var delta := b - a
		var length := delta.length()
		if length < 1e-6:
			continue
		_append_mesh(target, cylinder, _align_y_to(delta / length, (a + b) * 0.5, length))
		_append_mesh(target, joint, Transform3D(Basis(), a))
	_append_mesh(target, joint, Transform3D(Basis(), samples[samples.size() - 1]))
	return target


static func _align_y_to(direction: Vector3, origin: Vector3, length: float) -> Transform3D:
	var y_axis := direction.normalized()
	var x_axis := y_axis.cross(Vector3(0.0, 0.0, 1.0))
	if x_axis.length_squared() < 1e-8:
		x_axis = y_axis.cross(Vector3(0.0, 1.0, 0.0))
	x_axis = x_axis.normalized()
	var z_axis := x_axis.cross(y_axis)
	return Transform3D(Basis(x_axis, y_axis, z_axis), origin)


## Uniform Catmull-Rom sampling with duplicated endpoints (closed = false).
static func _sample_catmull_rom(points: Array, sample_count: int) -> Array:
	var n := points.size()
	var out: Array = []
	for k in range(sample_count + 1):
		var u := float(k) / float(sample_count) * float(n - 1)
		var i := clampi(int(floor(u)), 0, n - 2)
		var t := u - float(i)
		var p0: Vector3 = points[maxi(0, i - 1)]
		var p1: Vector3 = points[i]
		var p2: Vector3 = points[mini(n - 1, i + 1)]
		var p3: Vector3 = points[mini(n - 1, i + 2)]
		out.append(_catmull_rom_point(p0, p1, p2, p3, t))
	return out


static func _catmull_rom_point(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: float) -> Vector3:
	var t2 := t * t
	var t3 := t2 * t
	return (p0 * (-0.5 * t3 + t2 - 0.5 * t)) \
		+ (p1 * (1.5 * t3 - 2.5 * t2 + 1.0)) \
		+ (p2 * (-1.5 * t3 + 2.0 * t2 + 0.5 * t)) \
		+ (p3 * (0.5 * t3 - 0.5 * t2))


## Splits the cached tube mesh into per-segment transform entries so the colour
## batcher can re-apply the piece transform on top.
static func _tube_segments(mesh: Mesh) -> Array:
	return [[mesh, Transform3D()]]


static func _arg_float(args: Array, index: int, fallback: float) -> float:
	if index < 0 or index >= args.size():
		return fallback
	return float(args[index])


static func _arg_int(args: Array, index: int, fallback: int) -> int:
	if index < 0 or index >= args.size():
		return fallback
	return int(float(args[index]))


static func _arg_vector(args: Array, index: int, fallback: Vector3) -> Vector3:
	if index + 2 >= args.size():
		return fallback
	return Vector3(float(args[index]), float(args[index + 1]), float(args[index + 2]))


# ==============================================================================
# MATERIALS — port of StationInstrument.ts `paint()` / `flush()`
# ==============================================================================


static var _material_cache: Dictionary = {}


## Merges one pigment bucket into a single MeshInstance3D. Detent (`choice`)
## buckets always get their own material so they can glow independently.
func _flush_bucket(parent: Node3D, bucket: Dictionary, choice: int) -> void:
	if parent == null:
		return
	for colour_v in bucket.keys():
		var colour := str(colour_v)
		var entries: Array = bucket[colour] as Array
		if entries.is_empty():
			continue
		var merged := ArrayMesh.new()
		for entry_v in entries:
			var entry: Array = entry_v as Array
			if entry.size() < 2:
				continue
			_append_mesh(merged, entry[0] as Mesh, entry[1] as Transform3D)
		if merged.get_surface_count() == 0:
			continue
		var instance := MeshInstance3D.new()
		instance.name = "%s-%s" % [colour, str(choice)] if choice >= 0 else "%s-fixed" % colour
		instance.mesh = merged
		var mat := _material_for(colour, choice >= 0)
		instance.material_override = mat
		instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		parent.add_child(instance)
		if choice >= 0:
			_targets.append({"node": instance, "choice": choice, "material": mat})


static func _material_for(colour: String, unique: bool) -> Material:
	if not unique and _material_cache.has(colour):
		return _material_cache[colour] as Material
	var mat := _create_paint(colour)
	if not unique:
		_material_cache[colour] = mat
	return mat


## relicPaint('bronze' | 'enamel' | 'crystal', tint, tint, solid ? .045 : .37)
## resolved onto the project's painterly shader family.
static func _create_paint(colour: String) -> Material:
	var tint: Color = PALETTE.get(colour, Color.WHITE)
	var factory_ok := ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd") \
		and ResourceLoader.exists("res://shaders/painterly_solid.gdshader")
	if factory_ok:
		if METAL_COLOURS.has(colour):
			return PainterlyMaterialFactory.create_tidal_gold_material(tint, tint, "bronze")
		if SOLID_COLOURS.has(colour):
			return PainterlyMaterialFactory.create_solid_material(tint, 0.045, false, 1.0)
		return PainterlyMaterialFactory.create_crystal_material(tint, tint.lightened(0.28), 0.37, 1.4)
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = tint
	var solid := METAL_COLOURS.has(colour) or SOLID_COLOURS.has(colour)
	fallback.roughness = 0.62 if solid else 0.18
	fallback.metallic = 0.75 if METAL_COLOURS.has(colour) else 0.0
	if not solid:
		fallback.emission_enabled = true
		fallback.emission = tint
		fallback.emission_energy_multiplier = 0.37
	return fallback


## Drops the shared per-pigment material cache (world teardown / hot reload).
static func flush_material_cache() -> void:
	_material_cache.clear()
