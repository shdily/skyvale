class_name SunlitEscarpment
extends RefCounted
## 1:1 port of `src/world/render/sunlitEscarpment.ts` (225 lines).
##
## Continuous northern skyline: rotated-octave Ridged Multifractal carving
## serrated Dolomite & volcanic arêtes — zero smooth paper cones. The footprint
## and the silhouette stay identical at every quality tier; only the grid density
## changes.
##
## The `ridgePocket` attribute is the local horizon shelter (concave snow pockets
## receive less skylight than exposed ridges), computed over the same distance at
## both LODs.
##
## Source lines: ridgedFbm (ts:16-36), fbm (ts:38-54), the grid build (ts:57-142),
## the shelter pass (ts:144-158).

const MIN_X := -270.0
const MAX_X := 650.0
const MIN_Z := -345.0
const MAX_Z := -182.0
const SEG_X_FULL := 320
const SEG_Z_FULL := 72
## Godot tier: the same silhouette at a fraction of the tessellation, because the
## ridge is already band-limited by `saddleWave` well below one segment.
const SEG_X_MED := 128
const SEG_Z_MED := 30

const RIDGED_OCTAVES := 5
const FBM_OCTAVES := 2
const MACRO_FREQ := 0.0085
const WARP_X_AMP := 32.0
const WARP_Z_AMP := 26.0
const BASE_MAX_RISE := 94.0
## Regional silhouette curation (ts:94-98).
const HARBOR_OPEN_LO := 75.0
const HARBOR_OPEN_HI := 130.0
const MIRROR_LO := 105.0
const MIRROR_HI := 165.0
const MIRROR_FALL := 305.0
const MIRROR_FADE := 360.0
const TIDE_CLEAR_LO := 385.0
const TIDE_CLEAR_HI := 430.0
const TIDE_CLEAR_FALL := 505.0
const TIDE_CLEAR_END := 550.0
const TIDE_RISE := 34.0
const TIDE_FLANK_RISE := 62.0
## Strata benches (ts:107-111).
const STRATA_AMP := 1.35
const STRATA_FREQ := 0.34
const FOOT_SINK := 18.0
const GROUND_SINK := 10.0
## Shelter sampling radius in metres (ts:147-148).
const SHELTER_RADIUS := 18.0
const SHELTER_DIVISOR := 9.0


## ts:16-36 `ridgedFbm`. Rotated octaves with weight clamping — the ridge keeps
## its serration instead of collapsing into a smooth cone.
static func ridged_fbm(x: float, z: float, octaves: int = RIDGED_OCTAVES) -> float:
	var sum := 0.0
	var amp := 0.54
	var freq := 1.0
	var weight := 1.0
	var px := x
	var pz := z
	for i in range(octaves):
		var n := 1.0 - absf(terrain_noise(px * freq, pz * freq) * 2.0 - 1.0)
		var ridge := n * n * weight
		weight = minf(1.0, maxf(0.0, ridge * 1.9))
		sum += ridge * amp
		var rx := px * 0.8 - pz * 0.6
		var rz := px * 0.6 + pz * 0.8
		px = rx + 19.7
		pz = rz + 37.3
		freq *= 2.08
		amp *= 0.49
	return sum


## ts:38-54 `fbm`.
static func fbm(x: float, z: float, octaves: int = FBM_OCTAVES) -> float:
	var sum := 0.0
	var amp := 0.5
	var freq := 1.0
	var px := x
	var pz := z
	for i in range(octaves):
		sum += amp * (terrain_noise(px * freq, pz * freq) * 2.0 - 1.0)
		var rx := px * 0.8 - pz * 0.6
		var rz := px * 0.6 + pz * 0.8
		px = rx + 13.1
		pz = rz + 27.9
		freq *= 2.05
		amp *= 0.48
	return sum


## 1:1 port of `src/world/render/terrainNoise.ts` (28 lines). A continent height
## query revisits the same lattice cells at several octaves, so the corners are
## memoised; a collision only causes a recompute.
const NOISE_SLOTS := 1 << 15
static var _cell_x: PackedFloat64Array = PackedFloat64Array()
static var _cell_z: PackedFloat64Array = PackedFloat64Array()
static var _corners: PackedFloat64Array = PackedFloat64Array()


static func _hash(x: float, z: float) -> float:
	var s := sin(x * 127.1 + z * 311.7) * 43758.5453123
	return s - floor(s)


static func _ensure_noise_cache() -> void:
	if _cell_x.size() == NOISE_SLOTS:
		return
	_cell_x.resize(NOISE_SLOTS)
	_cell_z.resize(NOISE_SLOTS)
	_cell_x.fill(-1.0e30)
	_corners.resize(NOISE_SLOTS * 4)


static func terrain_noise(x: float, z: float) -> float:
	_ensure_noise_cache()
	var ix := int(floor(x))
	var iz := int(floor(z))
	var slot := ((ix * 131) ^ (iz * 193)) & (NOISE_SLOTS - 1)
	var k := slot * 4
	if _cell_x[slot] != float(ix) or _cell_z[slot] != float(iz):
		_cell_x[slot] = float(ix)
		_cell_z[slot] = float(iz)
		_corners[k] = _hash(float(ix), float(iz))
		_corners[k + 1] = _hash(float(ix + 1), float(iz))
		_corners[k + 2] = _hash(float(ix), float(iz + 1))
		_corners[k + 3] = _hash(float(ix + 1), float(iz + 1))
	var fx := x - float(ix)
	var fz := z - float(iz)
	var ux := fx * fx * (3.0 - 2.0 * fx)
	var uz := fz * fz * (3.0 - 2.0 * fz)
	var a := _corners[k]
	var b := _corners[k + 1]
	var c := _corners[k + 2]
	var d := _corners[k + 3]
	return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uz


## ts:78-121. One vertex of the escarpment grid.
static func sample_point(u: float, v: float, ground_fn: Callable) -> Vector3:
	var wx := lerpf(MIN_X, MAX_X, u)
	var wz := lerpf(MIN_Z, MAX_Z, v)
	# Smooth foot-to-crest envelope tapering solidly below continent height.
	var z_env := sin(v * PI)
	var z_crest := pow(maxf(0.0, z_env), 0.72)
	var x_edge := _smoothstep(u, 0.0, 0.06) * (1.0 - _smoothstep(u, 0.94, 1.0))
	var mask := z_crest * x_edge

	var warp_x := fbm(wx * 0.0055, wz * 0.0055) * WARP_X_AMP
	var warp_z := fbm(wx * 0.0055 + 7.3, wz * 0.0055 - 4.1) * WARP_Z_AMP
	var rx := (wx + warp_x) * MACRO_FREQ
	var rz := (wz + warp_z) * 0.0095
	var macro_ridge := ridged_fbm(rx, rz)
	var med_crag := ridged_fbm((wx + warp_x * 0.4) * 0.022 + 3.1, (wz + warp_z * 0.4) * 0.022 - 1.8, 4)
	var fine_saw := ridged_fbm(wx * 0.056 - 2.4, wz * 0.056 + 4.7, 3)
	var saddle_wave := 0.62 + 0.38 * sin(wx * 0.021 + 0.8) * cos(wx * 0.009 - 0.5)

	var harbor_open := _smoothstep(-wx, HARBOR_OPEN_LO, HARBOR_OPEN_HI)
	var mirror_zone := _smoothstep(wx, MIRROR_LO, MIRROR_HI) * (1.0 - _smoothstep(wx, MIRROR_FALL, MIRROR_FADE))
	var tide_clear := _smoothstep(wx, TIDE_CLEAR_LO, TIDE_CLEAR_HI) \
		* (1.0 - _smoothstep(wx, TIDE_CLEAR_FALL, TIDE_CLEAR_END))
	var tide_flank := _smoothstep(wx, 340.0, 385.0) * (1.0 - _smoothstep(wx, 545.0, 600.0)) \
		* (1.0 - tide_clear * 0.72)

	var max_rise := BASE_MAX_RISE
	max_rise *= 1.0 - harbor_open * 0.62
	max_rise = lerpf(max_rise, 84.0, mirror_zone)
	max_rise = lerpf(max_rise, TIDE_RISE, tide_clear)
	max_rise = lerpf(max_rise, TIDE_FLANK_RISE, tide_flank)

	var rise := (macro_ridge * 0.64 + med_crag * 0.28 + fine_saw * 0.14) * saddle_wave * max_rise * mask
	if rise > 12.0:
		rise += sin(rise * STRATA_AMP + wx * 0.04) * STRATA_AMP * mask

	var ground := 0.0
	if ground_fn.is_valid():
		ground = float(ground_fn.call(wx, wz))
	else:
		ground = WorldHeightfield.sample_height(wx, wz)
	var foot_sink := (1.0 - mask) * FOOT_SINK
	return Vector3(wx, ground - GROUND_SINK - foot_sink + rise, wz)


## ts:57-158. Builds the escarpment surface plus the `ridgePocket` shelter field.
## Returns `{"mesh": ArrayMesh, "pockets": PackedFloat32Array, "vertices": int}`.
static func build(ground_fn: Callable = Callable(), segments_x: int = SEG_X_MED, segments_z: int = SEG_Z_MED) -> Dictionary:
	var seg_x := maxi(8, segments_x)
	var seg_z := maxi(4, segments_z)
	var cols := seg_x + 1
	var rows := seg_z + 1
	var count := cols * rows
	var positions := PackedVector3Array()
	positions.resize(count)
	for iz in range(rows):
		var v := float(iz) / float(seg_z)
		for ix in range(cols):
			var u := float(ix) / float(seg_x)
			positions[iz * cols + ix] = sample_point(u, v, ground_fn)

	# ts:124-137 — trace an elevation contour through each saddle. A fixed
	# diagonal leaves a row of slanted facets across long snow beds.
	var idx := PackedInt32Array()
	for iz in range(seg_z):
		for ix in range(seg_x):
			var a := iz * cols + ix
			var b := a + 1
			var c := a + cols
			var d := c + 1
			var across := absf(positions[a].y - positions[d].y)
			var along := absf(positions[b].y - positions[c].y)
			if across < along:
				for t in [a, c, d, a, d, b]:
					idx.append(t)
			else:
				for t in [a, c, b, b, c, d]:
					idx.append(t)

	# ts:144-158 — local horizon shelter over the same distance at both LODs.
	var dx := maxi(1, int(round(SHELTER_RADIUS * float(seg_x) / (MAX_X - MIN_X))))
	var dz := maxi(1, int(round(SHELTER_RADIUS * float(seg_z) / (MAX_Z - MIN_Z))))
	var pockets := PackedFloat32Array()
	pockets.resize(count)
	for z in range(dz, rows - dz):
		for x in range(dx, cols - dx):
			var i := z * cols + x
			var side := positions[i - dx].y + positions[i + dx].y
			var along_y := positions[i - dz * cols].y + positions[i + dz * cols].y
			pockets[i] = clampf(((side + along_y) * 0.25 - positions[i].y) / SHELTER_DIVISOR, -1.0, 1.0)

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for t in range(0, idx.size(), 3):
		for k in range(3):
			st.add_vertex(positions[idx[t + k]])
	st.generate_normals()

	var mesh := st.commit()
	return {"mesh": mesh, "pockets": pockets, "vertices": count, "indices": idx.size()}


## Snow deposit term (ts:196-206) for a CPU bake or a QA capture.
static func snow_deposit(pack: float, rise: float, east: float, frost: float, winter: float) -> float:
	var snow := maxf(
		_smoothstep(45.0, 67.0, rise) * (1.0 - east),
		frost * (0.54 + 0.46 * winter))
	return snow * _smoothstep(0.38, 0.83, rise)


## Places the escarpment as a distant backdrop. It casts no shadow and carries no
## collision: it is sky-line geometry, not walkable terrain.
static func build_node(parent: Node3D, origin: Vector3, material: Material, segments_x: int = SEG_X_MED) -> Node3D:
	var root := Node3D.new()
	root.name = "SunlitEscarpment"
	parent.add_child(root)
	var built := build(Callable(), segments_x)
	var mi := MeshInstance3D.new()
	mi.name = "NorthernEscarpment"
	mi.mesh = built["mesh"]
	if material != null:
		mi.material_override = material
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = origin
	root.add_child(mi)
	return root


static func _smoothstep(e0: float, e1: float, x: float) -> float:
	if e0 == e1:
		return 0.0 if x < e0 else 1.0
	return clampf((x - e0) / (e1 - e0), 0.0, 1.0)