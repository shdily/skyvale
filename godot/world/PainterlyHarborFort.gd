class_name PainterlyHarborFort
extends RefCounted
## 1:1 Port of `src/world/render/painterly/harborFort.ts` (115 lines, read-only source).
## Sea-fort stonework: five bearing towers (four corner drums + the keep), the gate gallery
## corbel table, curtain walls and the keep's roof-borne drum. One profile (`drum_courses`)
## drives both the masonry courses and the window reveals.
##
## FORT_STONE's indirect fill attenuation (beneathLedge/drumReturn, harborFort.ts:56-115) is
## approximated here with real geometry (corbels, oversailing parapets, deep reveals) plus the
## `painterly_wet_stone` / `painterly_cut_stone` waterline band at world y=0 — the analytic
## fill pass itself lives in tideMasonry shader integration and is intentionally not duplicated.
##
## Pure functions below mirror the TypeScript exactly and are unit-tested (Suite 12).

const WATER_LEVEL := 0.0            # WorldHeightfield.WATER_LEVEL
const GATE_AXIS := 10.0             # harborFort.ts:6
const GATE_FLOOR := WATER_LEVEL + 1.65  # harborFort.ts:7
const TOWER_FOOT := GATE_FLOOR - 2.2    # harborFort.ts:8 (= -0.55, drums stand in the sea)
## KEEP = {x:-151, floor:GATE_FLOOR+0.166+0.48, height:11.9} (harborFort.ts:9)
const KEEP_X := -151.0
const KEEP_FLOOR := GATE_FLOOR + 0.166 + 0.48
const KEEP_HEIGHT := 11.9
const KEEP_DRUM_FOOT := KEEP_FLOOR + KEEP_HEIGHT + 0.11  # harborFort.ts:10
## harborFort.ts:11-15 [x, z, radius, height]
const HARBOR_TOWERS: Array = [
	[-136.0, -3.5, 3.6, 15.5],
	[-136.0, 23.5, 3.6, 15.5],
	[-152.0, -7.0, 3.2, 14.0],
	[-152.0, 27.0, 3.2, 14.0],
	[KEEP_X, GATE_AXIS, 4.2, 18.3],
]
## Fort-space shifts: source centroid (~-145.4, 10) maps onto the node origin.
const FX_SHIFT := 145.4
const FZ_SHIFT := -10.0


static func drum_courses(radius: float, height: float) -> Dictionary:
	## harborFort.ts:17-23 — exact port.
	var denom: float = maxf(0.55, minf(0.82, radius * 0.28))
	var rows: int = int(ceil(height / denom))
	var rise: float = height / float(rows)
	var first: int = int(ceil(float(rows) * 0.65))
	var last: int = mini(rows - 1, first + maxi(2, int(round(minf(2.7, height * 0.18) / rise))))
	return {"rows": rows, "rise": rise, "first": first, "last": last}


static func tower_profile(index: int) -> Dictionary:
	## harborFort.ts:46-52 `profile(index)` — drum courses + window-pane centre/half-height.
	var t: Array = HARBOR_TOWERS[index]
	var x: float = float(t[0])
	var z: float = float(t[1])
	var r: float = float(t[2])
	var h: float = float(t[3])
	var dc := drum_courses(r, h * 0.74)
	var rise: float = float(dc["rise"])
	var first: int = int(dc["first"])
	var last: int = int(dc["last"])
	var pane_center: float = 0.19 * h + float(first + last) * rise * 0.5
	var pane_half: float = float(last - first) * rise * 0.5
	return {
		"x": x, "z": z, "z_rel": absf(z - GATE_AXIS), "r": r, "h": h,
		"pane_center": pane_center, "pane_half": pane_half,
		"rows": int(dc["rows"]), "rise": rise, "first": first, "last": last,
	}


static func gate_gallery_blocks() -> Array:
	## harborFort.ts:27-44 `gateGallery` — continuous bearing for the battlements.
	## Each bracket sits on a pier or the spandrel, leaving the gate's load-bearing
	## arch and clear width intact. Source world coordinates; `center`/`size` in metres.
	var cap := GATE_FLOOR + 7.5
	var out: Array = []
	for i in range(-8, 9):
		var z := GATE_AXIS + float(i) * 1.38
		out.append({
			"center": Vector3(-133.22, cap - 0.16, z),
			"size": Vector3(0.67, 0.40, 1.38),
			"color": Color.html("#d8bf97") if i % 3 == 0 else Color.html("#c8ab86"),
		})
		out.append({
			"center": Vector3(-133.19, cap - 0.41, z),
			"size": Vector3(0.42, 0.10, 1.38),
			"color": Color.html("#84665b"),
		})
		if absi(i) == 3 or absi(i) == 6:
			continue
		out.append({
			"center": Vector3(-133.21, cap - 0.56, z),
			"size": Vector3(0.53, 0.21, 0.51),
			"color": Color.html("#a18c79"),
		})
		out.append({
			"center": Vector3(-133.29, cap - 0.81, z),
			"size": Vector3(0.31, 0.29, 0.40),
			"color": Color.html("#8c786d"),
		})
	for side in [-1, 1]:
		for offset in [4.05, 8.45]:
			# `for x in [literal]` yields Variant, so `:=` cannot infer `zs` — annotate it.
			var zs: float = GATE_AXIS + float(side) * float(offset)
			out.append({
				"center": Vector3(-133.03, cap - 0.68, zs),
				"size": Vector3(0.83, 0.24, 1.07),
				"color": Color.html("#ad9281"),
			})
			out.append({
				"center": Vector3(-133.04, GATE_FLOOR + 1.43, zs),
				"size": Vector3(0.92, 0.36, 1.19),
				"color": Color.html("#917767"),
			})
	return out


static func to_fort_space(v: Vector3) -> Vector3:
	## Source world coordinates -> fort local space (y=0 at TOWER_FOOT).
	return Vector3(v.x + FX_SHIFT, v.y - TOWER_FOOT, v.z + FZ_SHIFT)


# ==============================================================================
# Instance builder
# ==============================================================================

const TOWER_SEGMENTS := 14
## Warm sandstone family from the source gallery palette (painterly 琥珀/暖木 compliant).
## NOTE: Color.html() is not a const expression in GDScript, so these are script-level
## `var`s rather than `const`s — declaring them `const` aborts the whole script parse.
const MAIN_STONE := Color(200/255.0, 171/255.0, 134/255.0)
const CORBEL_STONE := Color(140/255.0, 120/255.0, 109/255.0)
const WET_BASE := Color(138/255.0, 116/255.0, 96/255.0)


static func build_fort(parent: Node3D, center_world: Vector3, opts: Dictionary = {}) -> Node3D:
	## Builds the sea fort as a batched node. `center_world`: desired world position of the
	## fort centroid at water level (node y is placed so drum feet sit at TOWER_FOOT).
	## Opts: with_gallery (default true), with_colliders (default true), y_offset (float).
	var fort := Node3D.new()
	fort.name = "PainterlyHarborFort"
	fort.position = Vector3(center_world.x, TOWER_FOOT + float(opts.get("y_offset", 0.0)), center_world.z)
	if parent != null:
		parent.add_child(fort)

	var main_stone: Material = PainterlyMaterialFactory.create_cut_stone_material(MAIN_STONE, "wall", WATER_LEVEL)
	var corbel_stone: Material = PainterlyMaterialFactory.create_cut_stone_material(CORBEL_STONE, "wall", WATER_LEVEL)
	var wet_stone: Material = PainterlyMaterialFactory.create_wet_stone_material(WET_BASE, 0.82, 0.5, WATER_LEVEL, 0.18)
	var lamp_mat: Material = PainterlyMaterialFactory.create_joinery_material(Color(1.0, 0.6, 0.24), "lamp")

	var m := MeshBatcher.StaticMeshMerger.new()
	var colliders := MeshBatcher.StaticColliderBatch.new("HarborFortColliders")
	var cap_fy := GATE_FLOOR + 7.5 - TOWER_FOOT  # gallery cap in fort space (9.7)

	# --- Five towers: wet foot course, dry drum, masonry rings, reveal lamp, parapet ---
	# Tower height `h` spans TOWER_FOOT..TOWER_FOOT+h; the dressed course band covers the
	# lower 74% (drum_courses) and the window reveal sits in the upper course region,
	# exactly matching harborFort.ts `profile()` pane centres.
	for i in range(HARBOR_TOWERS.size()):
		var t: Array = HARBOR_TOWERS[i]
		var prof := tower_profile(i)
		var x: float = float(t[0]) + FX_SHIFT
		var z: float = float(t[1]) + FZ_SHIFT
		var r: float = float(t[2])
		var h: float = float(t[3])
		var is_keep: bool = (i == 4)
		# Wet tidal foot (world y < ~0.6) — painterly_wet_stone waterline sheen
		m.add_cylinder(Vector3(x, 0.575, z), r + 0.04, r + 0.06, 1.15, wet_stone, TOWER_SEGMENTS, Vector3.ZERO, true)
		# Dry drum (full tower height)
		m.add_cylinder(Vector3(x, (1.0 + h) * 0.5, z), r, r, h - 1.0, main_stone, TOWER_SEGMENTS, Vector3.ZERO, true)
		# Masonry course rings every 2nd course (drum_courses profile, lower 74%)
		var rows: int = int(prof["rows"])
		var rise: float = float(prof["rise"])
		for k in range(2, rows, 2):
			m.add_cylinder(Vector3(x, float(k) * rise, z), r + 0.055, r + 0.055, 0.07, corbel_stone, TOWER_SEGMENTS, Vector3.ZERO, false)
		# Seaward (+x) window reveal with warm lamp glow (FORT_STONE `lamp` term)
		var pane_c: float = clampf(float(prof["pane_center"]), 2.0, h - 1.5)
		var pane_hh := maxf(0.3, float(prof["pane_half"]))
		m.add_box(Vector3(x + r * 0.88, pane_c, z), Vector3(0.42, pane_hh * 1.7, 0.5), corbel_stone, Vector3.ZERO, false)
		m.add_box(Vector3(x + r * 0.99, pane_c, z), Vector3(0.16, pane_hh * 1.3, 0.3), lamp_mat, Vector3.ZERO, false)
		# Oversailing parapet cap + crenels
		m.add_cylinder(Vector3(x, h + 0.2, z), r + 0.18, r + 0.14, 0.4, main_stone, TOWER_SEGMENTS, Vector3.ZERO, true)
		for c_i in range(8):
			var a := TAU * float(c_i) / 8.0
			m.add_box(Vector3(x + cos(a) * (r + 0.02), h + 0.62, z + sin(a) * (r + 0.02)),
				Vector3(0.5, 0.55, 0.5), main_stone, Vector3.ZERO, true)
		if is_keep:
			# Keep lantern drum resting on the tower top (harborFort.ts:99-102 keep drum)
			m.add_cylinder(Vector3(x, h + 0.6, z), 3.1, 3.3, 0.4, corbel_stone, TOWER_SEGMENTS, Vector3.ZERO, true)
			m.add_cylinder(Vector3(x, h + 0.8 + 1.72, z), 2.6, 2.7, 3.44, main_stone, TOWER_SEGMENTS, Vector3.ZERO, true)
			m.add_cylinder(Vector3(x, h + 0.8 + 3.44 + 0.2, z), 2.8, 2.75, 0.4, main_stone, TOWER_SEGMENTS, Vector3.ZERO, true)
		if bool(opts.get("with_colliders", true)):
			var col_h: float = h + (4.6 if is_keep else 1.2)
			colliders.add_cylinder(Vector3(x, col_h * 0.5, z), r + 0.1, col_h)

	# --- Curtain walls: west pair (with gate house) + east pair ---
	var wall_h := cap_fy
	# West wall (fx 9.4) split around the 5.2 m gate opening at fz 0
	m.add_box(Vector3(9.4, wall_h * 0.5, -8.05), Vector3(1.6, wall_h, 10.9), main_stone, Vector3.ZERO, true)
	m.add_box(Vector3(9.4, wall_h * 0.5, 8.05), Vector3(1.6, wall_h, 10.9), main_stone, Vector3.ZERO, true)
	# Projecting gate house carrying the gallery corbel run (source brackets sit at fx ~12.2)
	m.add_box(Vector3(10.8, wall_h * 0.5, -6.8), Vector3(4.0, wall_h, 8.4), main_stone, Vector3.ZERO, true)
	m.add_box(Vector3(10.8, wall_h * 0.5, 6.8), Vector3(4.0, wall_h, 8.4), main_stone, Vector3.ZERO, true)
	m.add_box(Vector3(10.8, wall_h - 2.25, 0.0), Vector3(4.0, 4.5, 5.2), main_stone, Vector3.ZERO, true)
	# East wall (fx -6.6) spanning the east tower pair
	m.add_box(Vector3(-6.6, wall_h * 0.5, 0.0), Vector3(1.6, wall_h, 34.0), main_stone, Vector3.ZERO, true)
	if bool(opts.get("with_colliders", true)):
		colliders.add_box(Vector3(9.4, wall_h * 0.5, -8.05), Vector3(1.6, wall_h, 10.9))
		colliders.add_box(Vector3(9.4, wall_h * 0.5, 8.05), Vector3(1.6, wall_h, 10.9))
		colliders.add_box(Vector3(10.8, wall_h * 0.5, -6.8), Vector3(4.0, wall_h, 8.4))
		colliders.add_box(Vector3(10.8, wall_h * 0.5, 6.8), Vector3(4.0, wall_h, 8.4))
		colliders.add_box(Vector3(-6.6, wall_h * 0.5, 0.0), Vector3(1.6, wall_h, 34.0))

	# --- Gate gallery corbel table (exact harborFort.ts:27-44 port) ---
	if bool(opts.get("with_gallery", true)):
		for blk in gate_gallery_blocks():
			var c: Vector3 = to_fort_space(blk["center"] as Vector3)
			var s: Vector3 = blk["size"] as Vector3
			var col: Color = blk["color"] as Color
			var mat: Material = main_stone if col in [Color.html("#d8bf97"), Color.html("#c8ab86")] else corbel_stone
			m.add_box(c, s, mat, Vector3.ZERO, false)

	m.commit_to(fort, "HarborFortMasonry")
	if bool(opts.get("with_colliders", true)):
		colliders.attach_to(fort)

	# --- Gate arch (separate cut-stone mesh crossing the 5.2 m opening) ---
	var arch_mi := MeshInstance3D.new()
	arch_mi.name = "HarborFortGateArch"
	arch_mi.mesh = CutStoneGeometry.build_arch_mesh(2.6, 0.5, 4.2, "pointed")
	arch_mi.material_override = PainterlyMaterialFactory.create_cut_stone_material(MAIN_STONE, "arch", WATER_LEVEL)
	arch_mi.rotation_degrees = Vector3(0.0, 90.0, 0.0)
	arch_mi.position = Vector3(10.8, 2.6, 0.0)
	arch_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	fort.add_child(arch_mi)
	return fort