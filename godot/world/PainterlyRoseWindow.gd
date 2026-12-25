class_name PainterlyRoseWindow
extends Node3D
## 1:1 Port of `src/world/render/painterly/roseWindow.ts` (99 lines, read-only source).
## `sanctum-rose-window`: the circular window standing on the end arch of the processional court.
## 32 short wedge stones turn the outside molding (every 8th projected to 9.02), 8 bezier-leaf
## glazed petals (#aa6f53 / #5d829f / #b69b63 / #857299) ring a #b89958 eye disc, lead tubes
## (r=0.142) trace each leaf, radial bars (r=0.14) fork (r=0.115) into the rim torus (1.32/0.20).
## Below: pointedArch(8.30, 0.96, 1.6) at y=-19.90 and twin piers (1.12 x 21.0 x 1.78) at ±8.51.
## Glass uses `painterly_stained_glass.gdshader` (transmitted sky+sun, air blend); optional
## `painterly_godray` slanted shafts pour the colored light into the hall.
##
## All tracery/glass geometry is procedural and follows the `painterly_cut_stone.gdshader`
## vertex attribute contract documented in CutStoneGeometry.gd (POSITION/NORMAL/UV/COLOR/
## CUSTOM0 = face_w, face_h, seed, 1). Pure layout functions are unit-tested (Suite 12).

const PANE_COLORS_HEX: Array = ["#aa6f53", "#5d829f", "#b69b63", "#857299"]
const EYE_COLOR_HEX := "#b89958"
# NOTE: Color.html() is not a const expression in GDScript — `const` here aborts
# the whole script parse and takes scenes/Main.gd down with it.
const STONE_COLOR := Color(155/255.0, 140/255.0, 136/255.0)   # roseWindow.ts:11 createCutStone('#9b8c88','wall')
const ARCH_STONE_COLOR := Color(156/255.0, 140/255.0, 131/255.0)  # roseWindow.ts:88 createCutStone('#9c8c83','arch')

const WEDGE_COUNT := 32
const PETAL_COUNT := 8
const WEDGE_INNER_R := 8.12
const WEDGE_OUTER_R := 8.86
const WEDGE_OUTER_KEY_R := 9.02   # every 8th wedge projects slightly (roseWindow.ts:38)
const WEDGE_JOINT_GAP := 0.002    # roseWindow.ts:37 small reveal shows each radial joint
const WEDGE_DEPTH := 0.68
const LEAF_LEAD_R := 0.142        # roseWindow.ts:54 TubeGeometry radius
const BAR_R := 0.14               # roseWindow.ts:58
const FORK_R := 0.115             # roseWindow.ts:59
const EYE_R := 1.27               # roseWindow.ts:62
const RIM_MAJOR_R := 1.32         # roseWindow.ts:64 TorusGeometry(1.32, 0.20, 8, 32)
const RIM_MINOR_R := 0.20
const ARCH_RADIUS := 8.30         # roseWindow.ts:88 pointedArch(8.30, 0.96, 1.6, ...)
const ARCH_WIDTH := 0.96
const ARCH_DEPTH := 1.6
const ARCH_Y := -19.90
const PIER_SIZE := Vector3(1.12, 21.0, 1.78)  # roseWindow.ts:92
const PIER_X := 8.51              # roseWindow.ts:93
const PIER_Y := -10.25
const PIER_Z := -0.12
## roseWindow.ts:47-49 leaf bezier: moveTo(0,1.38) then two mirrored cubics to (0,7.68)
const LEAF_P0 := Vector2(0.0, 1.38)
const LEAF_C1 := Vector2(-0.96, 2.35)
const LEAF_C2 := Vector2(-2.24, 5.96)
const LEAF_P3 := Vector2(0.0, 7.68)


static func pane_colors() -> Array:
	var out: Array = []
	for hex in PANE_COLORS_HEX:
		out.append(Color.html(str(hex)))
	return out


static func eye_color() -> Color:
	return Color.html(EYE_COLOR_HEX)


static func wedge_outer_radius(i: int) -> float:
	## roseWindow.ts:38 — `i % 8 === 0 ? 9.02 : 8.86`
	return WEDGE_OUTER_KEY_R if i % 8 == 0 else WEDGE_OUTER_R


static func window_layout() -> Dictionary:
	## Full parameter sheet — unit-tested against roseWindow.ts constants.
	return {
		"wedges": WEDGE_COUNT,
		"petals": PETAL_COUNT,
		"wedge_inner_r": WEDGE_INNER_R,
		"wedge_outer_r": WEDGE_OUTER_R,
		"wedge_outer_key_r": WEDGE_OUTER_KEY_R,
		"joint_gap": WEDGE_JOINT_GAP,
		"extrude_depth": WEDGE_DEPTH,
		"leaf_lead_r": LEAF_LEAD_R,
		"bar_r": BAR_R,
		"fork_r": FORK_R,
		"eye_r": EYE_R,
		"rim_major_r": RIM_MAJOR_R,
		"rim_minor_r": RIM_MINOR_R,
		"arch_radius": ARCH_RADIUS,
		"arch_width": ARCH_WIDTH,
		"arch_depth": ARCH_DEPTH,
		"arch_y": ARCH_Y,
		"pier_size": PIER_SIZE,
		"pier_x": PIER_X,
		"pier_y": PIER_Y,
		"pier_z": PIER_Z,
		"pane_colors": PANE_COLORS_HEX.duplicate(),
		"eye_color": EYE_COLOR_HEX,
		"stone_color": STONE_COLOR.to_html(),
	}


static func _cubic_bezier(p0: Vector2, c1: Vector2, c2: Vector2, p3: Vector2, t: float) -> Vector2:
	var u := 1.0 - t
	return p0 * (u * u * u) + c1 * (3.0 * u * u * t) + c2 * (3.0 * u * t * t) + p3 * (t * t * t)


static func leaf_outline_points(samples: int = 36) -> PackedVector2Array:
	## roseWindow.ts:46-50 — leaf shape sampled like `Shape.getSpacedPoints(36).slice(0,-1)`:
	## left cubic (0,1.38)->(0,7.68) via (-0.96,2.35)/(-2.24,5.96), then the mirrored right cubic.
	var pts := PackedVector2Array()
	var half: int = maxi(2, samples / 2)
	for k in range(half):
		pts.append(_cubic_bezier(LEAF_P0, LEAF_C1, LEAF_C2, LEAF_P3, float(k) / float(half)))
	var c1r := Vector2(-LEAF_C1.x, LEAF_C1.y)
	var c2r := Vector2(-LEAF_C2.x, LEAF_C2.y)
	for k in range(half):
		pts.append(_cubic_bezier(LEAF_P3, c1r, c2r, LEAF_P0, float(k) / float(half)))
	return pts


# ==============================================================================
# Procedural tracery mesh — cut-stone vertex contract (POSITION/NORMAL/UV/COLOR/
# CUSTOM0 = face_w, face_h, seed, 1), CW-outward winding proven in-game by
# CutStoneGeometry.build_arch_mesh. Quad order (a,b,c,d) -> n = (b-a).cross(d-a).
# ==============================================================================

class _RoseBuf extends RefCounted:
	var _verts := PackedVector3Array()
	var _norms := PackedVector3Array()
	var _uvs := PackedVector2Array()
	var _cols := PackedColorArray()
	var _custom0 := PackedFloat32Array()
	var _indices := PackedInt32Array()

	func push_quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, seed_v: float, col: Color = Color.WHITE) -> void:
		CutStoneGeometry._push_cut_quad(_verts, _norms, _uvs, _cols, _custom0, _indices, a, b, c, d, seed_v, col)

	func push_box(center: Vector3, size: Vector3, seed_v: float, col: Color = Color.WHITE) -> void:
		var x0 := center.x - size.x * 0.5
		var x1 := center.x + size.x * 0.5
		var y0 := center.y - size.y * 0.5
		var y1 := center.y + size.y * 0.5
		var z0 := center.z - size.z * 0.5
		var z1 := center.z + size.z * 0.5
		push_quad(Vector3(x1, y0, z0), Vector3(x1, y1, z0), Vector3(x1, y1, z1), Vector3(x1, y0, z1), seed_v, col)
		push_quad(Vector3(x0, y0, z1), Vector3(x0, y1, z1), Vector3(x0, y1, z0), Vector3(x0, y0, z0), seed_v, col)
		push_quad(Vector3(x1, y1, z0), Vector3(x0, y1, z0), Vector3(x0, y1, z1), Vector3(x1, y1, z1), seed_v, col)
		push_quad(Vector3(x0, y0, z0), Vector3(x1, y0, z0), Vector3(x1, y0, z1), Vector3(x0, y0, z1), seed_v, col)
		push_quad(Vector3(x0, y0, z1), Vector3(x1, y0, z1), Vector3(x1, y1, z1), Vector3(x0, y1, z1), seed_v, col)
		push_quad(Vector3(x1, y0, z0), Vector3(x0, y0, z0), Vector3(x0, y1, z0), Vector3(x1, y1, z0), seed_v, col)

	func build() -> ArrayMesh:
		return CutStoneGeometry._commit_cut_mesh(_verts, _norms, _uvs, _cols, _custom0, _indices)


## Point on the window disc: roseWindow.ts:15 `point(r, a, z)`.
static func _disc_point(r: float, a: float, z: float) -> Vector3:
	return Vector3(r * cos(a), r * sin(a), z)


static func build_tracery_mesh(arc_segments: int = 3) -> ArrayMesh:
	## Wedge molding ring + lead tubes + radial bars/forks + eye rim torus + twin piers.
	var b := _RoseBuf.new()
	var seed_base := 0.173

	# --- 32 wedge stones (roseWindow.ts:36-45) ---
	for i in range(WEDGE_COUNT):
		var a0 := float(i) * PI / 16.0 + WEDGE_JOINT_GAP
		var a1 := float(i + 1) * PI / 16.0 - WEDGE_JOINT_GAP
		var r_out := wedge_outer_radius(i)
		var z0 := -WEDGE_DEPTH * 0.5
		var z1 := WEDGE_DEPTH * 0.5
		var seed_v: float = fmod(seed_base + float(i) * 0.61803398875, 1.0)
		for s in range(arc_segments):
			var ta: float = lerpf(a0, a1, float(s) / float(arc_segments))
			var tb: float = lerpf(a0, a1, float(s + 1) / float(arc_segments))
			# Front (+Z) & back (-Z) annular sector strips
			b.push_quad(_disc_point(WEDGE_INNER_R, tb, z1), _disc_point(WEDGE_INNER_R, ta, z1),
				_disc_point(r_out, ta, z1), _disc_point(r_out, tb, z1), seed_v)
			b.push_quad(_disc_point(WEDGE_INNER_R, ta, z0), _disc_point(WEDGE_INNER_R, tb, z0),
				_disc_point(r_out, tb, z0), _disc_point(r_out, ta, z0), seed_v)
			# Outer arc (outward) & inner arc (inward)
			b.push_quad(_disc_point(r_out, ta, z0), _disc_point(r_out, tb, z0),
				_disc_point(r_out, tb, z1), _disc_point(r_out, ta, z1), seed_v)
			b.push_quad(_disc_point(WEDGE_INNER_R, tb, z0), _disc_point(WEDGE_INNER_R, ta, z0),
				_disc_point(WEDGE_INNER_R, ta, z1), _disc_point(WEDGE_INNER_R, tb, z1), seed_v)
		# Radial joint side caps at a0 (-tangent) and a1 (+tangent)
		b.push_quad(_disc_point(WEDGE_INNER_R, a0, z1), _disc_point(WEDGE_INNER_R, a0, z0),
			_disc_point(r_out, a0, z0), _disc_point(r_out, a0, z1), seed_v)
		b.push_quad(_disc_point(WEDGE_INNER_R, a1, z0), _disc_point(WEDGE_INNER_R, a1, z1),
			_disc_point(r_out, a1, z1), _disc_point(r_out, a1, z0), seed_v)

	# --- 8 leaf glazed petals: lead tubes, radial bars, forks (roseWindow.ts:46-60) ---
	var outline := leaf_outline_points(36)
	var n_pts := outline.size()
	for i in range(PETAL_COUNT):
		var angle := PI * float(i) / 4.0
		var rot := Basis(Vector3.FORWARD, angle)
		var seed_v := fmod(seed_base + 0.31 + float(i) * 0.61803398875, 1.0)
		# Lead tube swept along the closed leaf outline (TubeGeometry r=0.142, 7 radial segs)
		var tube_pts: Array[Vector3] = []
		for k in range(n_pts):
			tube_pts.append(rot * Vector3(outline[k].x, outline[k].y, 0.12))
		var radial := 7
		for k in range(n_pts):
			var p := tube_pts[k]
			var p_prev := tube_pts[(k + n_pts - 1) % n_pts]
			var p_next := tube_pts[(k + 1) % n_pts]
			var tangent := (p_next - p_prev)
			tangent = tangent.normalized() if tangent.length_squared() > 1e-9 else Vector3.RIGHT
			var n1 := Vector3(-tangent.y, tangent.x, 0.0).normalized()
			var n2 := Vector3.FORWARD
			for j in range(radial):
				var t0 := TAU * float(j) / float(radial)
				var t1 := TAU * float(j + 1) / float(radial)
				var k_next := (k + 1) % n_pts
				var q00 := p + (n1 * cos(t0) + n2 * sin(t0)) * LEAF_LEAD_R
				var q01 := p + (n1 * cos(t1) + n2 * sin(t1)) * LEAF_LEAD_R
				var q10 := tube_pts[k_next] + (Vector3(-tangent.y, tangent.x, 0.0).normalized() * cos(t0)
					+ n2 * sin(t0)) * LEAF_LEAD_R
				var q11 := tube_pts[k_next] + (Vector3(-tangent.y, tangent.x, 0.0).normalized() * cos(t1)
					+ n2 * sin(t1)) * LEAF_LEAD_R
				b.push_quad(q00, q01, q11, q10, seed_v)
		# Radial bar + twin forks (roseWindow.ts:57-59)
		var axis := angle + PI * 0.5 + PI / 8.0
		_add_bar(b, rot * _disc_point(1.22, axis, 0.16), rot * _disc_point(5.9, axis, 0.16), BAR_R, seed_v)
		for fork in [-1.0, 1.0]:
			_add_bar(b, rot * _disc_point(5.9, axis, 0.16),
				rot * _disc_point(8.19, axis + fork * 0.17, 0.16), FORK_R, seed_v)

	# --- Eye rim torus (roseWindow.ts:64: TorusGeometry(1.32, 0.20, 8, 32)) ---
	var seg_u := 32
	var seg_v := 8
	for i_u in range(seg_u):
		var phi0 := TAU * float(i_u) / float(seg_u)
		var phi1 := TAU * float((i_u + 1) % seg_u) / float(seg_u)
		for j in range(seg_v):
			var th0 := TAU * float(j) / float(seg_v)
			var th1 := TAU * float((j + 1) % seg_v) / float(seg_v)
			var q00 := _torus_point(RIM_MAJOR_R, RIM_MINOR_R, phi0, th0)
			var q01 := _torus_point(RIM_MAJOR_R, RIM_MINOR_R, phi1, th0)
			var q11 := _torus_point(RIM_MAJOR_R, RIM_MINOR_R, phi1, th1)
			var q10 := _torus_point(RIM_MAJOR_R, RIM_MINOR_R, phi0, th1)
			b.push_quad(q00, q01, q11, q10, 0.618)

	# --- Twin piers (roseWindow.ts:91-97) ---
	for side in [-1.0, 1.0]:
		b.push_box(Vector3(side * PIER_X, PIER_Y, PIER_Z), PIER_SIZE, fmod(seed_base + 0.77, 1.0))

	return b.build()


static func _torus_point(major: float, minor: float, phi: float, theta: float) -> Vector3:
	var rr := major + minor * cos(theta)
	return Vector3(rr * cos(phi), rr * sin(phi), minor * sin(theta))


static func _add_bar(b: _RoseBuf, a: Vector3, c: Vector3, radius: float, seed_v: float, segments: int = 8) -> void:
	## 8-sided cylinder between a and c (roseWindow.ts:16-23 `bar`). No end caps:
	## both ends terminate inside the eye rim / wedge ring and stay hidden.
	var axis := c - a
	var length := axis.length()
	if length < 1e-6:
		return
	axis = axis / length
	var u := axis.cross(Vector3.UP)
	if u.length_squared() < 1e-6:
		u = axis.cross(Vector3.RIGHT)
	u = u.normalized()
	var v := axis.cross(u).normalized()
	for j in range(segments):
		var t0 := TAU * float(j) / float(segments)
		var t1 := TAU * float((j + 1) % segments) / float(segments)
		var rad0 := (u * cos(t0) + v * sin(t0)) * radius
		var rad1 := (u * cos(t1) + v * sin(t1)) * radius
		b.push_quad(a + rad0, a + rad1, c + rad1, c + rad0, seed_v)


# ==============================================================================
# Procedural glazing mesh — per-vertex pane tints (roseWindow.ts:24-33, 61-66)
# ==============================================================================

static func build_glass_mesh() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var colors := pane_colors()
	var eye_col := eye_color()
	var outline := leaf_outline_points(36)

	for i in range(PETAL_COUNT):
		var angle := PI * float(i) / 4.0
		var rot := Basis(Vector3.FORWARD, angle)
		var tint: Color = colors[i % colors.size()]
		# Fan-centroid of the rotated leaf outline
		var centroid := Vector3.ZERO
		for p in outline:
			centroid += rot * Vector3(p.x, p.y, 0.0)
		centroid /= float(outline.size())
		centroid.z = -0.12
		var ring: Array[Vector3] = []
		for p in outline:
			var v := rot * Vector3(p.x, p.y, 0.0)
			v.z = -0.12
			ring.append(v)
		for k in range(ring.size()):
			var k1 := (k + 1) % ring.size()
			st.set_color(tint)
			st.set_normal(Vector3.FORWARD)
			st.set_uv(Vector2(0.5, 0.5))
			st.add_vertex(centroid)
			st.set_color(tint)
			st.set_normal(Vector3.FORWARD)
			st.set_uv(Vector2(0.5, 0.5))
			st.add_vertex(ring[k])
			st.set_color(tint)
			st.set_normal(Vector3.FORWARD)
			st.set_uv(Vector2(0.5, 0.5))
			st.add_vertex(ring[k1])

	# Central eye disc (roseWindow.ts:61-63, r=1.27, #b89958)
	var eye_segs := 32
	for k in range(eye_segs):
		var a0 := TAU * float(k) / float(eye_segs)
		var a1 := TAU * float((k + 1) % eye_segs) / float(eye_segs)
		st.set_color(eye_col)
		st.set_normal(Vector3.FORWARD)
		st.set_uv(Vector2(0.5, 0.5))
		st.add_vertex(Vector3(0.0, 0.0, -0.12))
		st.set_color(eye_col)
		st.set_normal(Vector3.FORWARD)
		st.set_uv(Vector2(cos(a0) * 0.5 + 0.5, sin(a0) * 0.5 + 0.5))
		st.add_vertex(_disc_point(EYE_R, a0, -0.12))
		st.set_color(eye_col)
		st.set_normal(Vector3.FORWARD)
		st.set_uv(Vector2(cos(a1) * 0.5 + 0.5, sin(a1) * 0.5 + 0.5))
		st.add_vertex(_disc_point(EYE_R, a1, -0.12))

	return st.commit()


# ==============================================================================
# Instance assembly
# ==============================================================================

const GLASS_SHADER_PATH := "res://shaders/painterly_stained_glass.gdshader"
const GODRAY_TINT := Color(1.0, 0.72, 0.48, 0.32)  # amber-rose hall shaft (painterly family)


static func build_window(opts: Dictionary = {}) -> PainterlyRoseWindow:
	## Opts: scale (uniform, default 1.0), with_arch (default true), with_godrays (default false).
	var win := PainterlyRoseWindow.new()
	win.name = "SanctumRoseWindow"
	var s := float(opts.get("scale", 1.0))
	win.scale = Vector3(s, s, s)

	var tracery := MeshInstance3D.new()
	tracery.name = "RoseTracery"
	tracery.mesh = build_tracery_mesh()
	tracery.material_override = PainterlyMaterialFactory.create_cut_stone_material(STONE_COLOR, "wall")
	tracery.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	win.add_child(tracery)

	var glass := MeshInstance3D.new()
	glass.name = "RoseGlass"
	glass.mesh = build_glass_mesh()
	var glass_mat := ShaderMaterial.new()
	glass_mat.shader = load(GLASS_SHADER_PATH) as Shader
	glass_mat.render_priority = 2
	glass.material_override = glass_mat
	glass.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	win.add_child(glass)

	if bool(opts.get("with_arch", true)):
		var arch_mi := MeshInstance3D.new()
		arch_mi.name = "RoseArch"
		arch_mi.mesh = CutStoneGeometry.build_arch_mesh(ARCH_RADIUS, ARCH_WIDTH, ARCH_DEPTH, "pointed")
		arch_mi.material_override = PainterlyMaterialFactory.create_cut_stone_material(ARCH_STONE_COLOR, "arch")
		arch_mi.position = Vector3(0.0, ARCH_Y, 0.0)
		arch_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		win.add_child(arch_mi)

	if bool(opts.get("with_godrays", false)):
		# Two slanted painterly_godray shafts pouring the window light into the hall,
		# merged into a single draw call (same pattern as CastleHallBuilder 8B).
		var ray_mat: Material = PainterlyMaterialFactory.create_godray_material(GODRAY_TINT)
		if ray_mat != null:
			var shaft := CylinderMesh.new()
			shaft.top_radius = 0.9
			shaft.bottom_radius = 2.3
			shaft.height = 11.5
			shaft.radial_segments = 12
			shaft.cap_top = false
			shaft.cap_bottom = false
			var shaft_arr: Array = shaft.get_mesh_arrays()
			var ray_merger := MeshBatcher.StaticMeshMerger.new()
			for sx in [-1.0, 1.0]:
				var b_rot := Vector3(125.0, sx * 6.0, 0.0)
				var b_tf := Transform3D(
					Basis.from_euler(Vector3(deg_to_rad(b_rot.x), deg_to_rad(b_rot.y), deg_to_rad(b_rot.z))),
					Vector3(sx * 1.8, -3.2, 4.6))
				ray_merger.add_arrays(shaft_arr, b_tf, ray_mat, false, 1)
			ray_merger.commit_to(win, "RoseGodrays")
	return win