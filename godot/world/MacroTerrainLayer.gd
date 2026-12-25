class_name MacroTerrainLayer
extends RefCounted
## Large-scale "macro terrain" layer for the Qinglan continent.
##
## Ported from Three.js:
##   web/src/world/render/macroTerrain.ts  (2591 lines)
##     - `terrainNoise` lattice                -> macroTerrain.ts / terrainNoise.ts:1-30
##     - `fbmRot`          (macroTerrain.ts:86-102)   -> `_fbm_rot`
##     - `ridgedFbm`       (macroTerrain.ts:105-125)  -> `_ridged_fbm`
##     - `riverCenterZ`    (macroTerrain.ts:127-129)  -> `river_center_z`
##     - `SEA_SPURS`       (macroTerrain.ts:133-139)  -> SEA_SPURS
##     - `coastalSpurs`    (macroTerrain.ts:141-158)  -> `coastal_spurs`
##     - `sampleBaseMacroHeight` (macroTerrain.ts:166-215) -> `sample_base_macro`
##     - sedimentary ledge band (macroTerrain.ts:210-212)   -> `sedimentary_ledge`
##     - terrace blend     (macroTerrain.ts:477-486)  -> `terraced`
##   web/src/world/render/coastalMask.ts (19 lines) -> re-exported via CoastalMask
##
## Design contract with `WorldHeightfield.gd`:
##   * `sample_base_macro()` is the *authoritative* Three.js continent height. It is
##     deliberately NOT wired into `WorldHeightfield.sample_height()` — that function
##     is the single source of truth for the 433-test gameplay contract (roads, castle
##     plateaus, station pads). Replacing it would move every landmark.
##   * `sample_macro_delta()` is the *additive* port: the multi-octave ridges, the
##     river incision, the coast transition and the terracing, faded in only beyond
##     the landmark ring so no authored pad can ever be lifted or sunk.
##   * `WorldHeightfield.sample_height_macro()` = base + delta * macro_weight.

## ---------------------------------------------------------------- noise core

## `fract()` matching the TS `s - Math.floor(s)`.
static func _fract(v: float) -> float:
	return v - floor(v)


## `hash(x, z)` from terrainNoise.ts:7-10.
static func _noise_hash(x: float, z: float) -> float:
	var s: float = sin(x * 127.1 + z * 311.7) * 43758.5453123
	return _fract(s)


## Value-noise lattice identical to terrainNoise.ts:12-30 (the TS version caches
## corners in a Float64Array; GDScript recomputes — the values are identical).
static func terrain_noise(x: float, z: float) -> float:
	var ix: int = int(floor(x))
	var iz: int = int(floor(z))
	var fx: float = x - float(ix)
	var fz: float = z - float(iz)
	var ux: float = fx * fx * (3.0 - 2.0 * fx)
	var uz: float = fz * fz * (3.0 - 2.0 * fz)
	var a: float = _noise_hash(float(ix), float(iz))
	var b: float = _noise_hash(float(ix + 1), float(iz))
	var c: float = _noise_hash(float(ix), float(iz + 1))
	var d: float = _noise_hash(float(ix + 1), float(iz + 1))
	return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uz


## `fbmRot` — rotated-octave fBm. macroTerrain.ts:86-102.
## Octave rotation matrix is (0.8, -0.6 / 0.6, 0.8); per-octave offsets (13.7, 29.3);
## freq *= 2.04; amp *= 0.48.
static func _fbm_rot(x: float, z: float, octaves: int = 4) -> float:
	var sum: float = 0.0
	var amp: float = 0.5
	var freq: float = 1.0
	var px: float = x
	var pz: float = z
	for _i in range(octaves):
		sum += amp * (terrain_noise(px * freq, pz * freq) * 2.0 - 1.0)
		var rx: float = px * 0.8 - pz * 0.6
		var rz: float = px * 0.6 + pz * 0.8
		px = rx + 13.7
		pz = rz + 29.3
		freq *= 2.04
		amp *= 0.48
	return sum


## `ridgedFbm` — rotated-octave Ridged Multifractal. macroTerrain.ts:105-125.
## freq *= 2.08; amp *= 0.48; weight = clamp(ridge * 1.85, 0, 1); offsets (17.3, 31.9).
static func _ridged_fbm(x: float, z: float, octaves: int = 5) -> float:
	var sum: float = 0.0
	var amp: float = 0.5
	var freq: float = 1.0
	var weight: float = 1.0
	var px: float = x
	var pz: float = z
	for _i in range(octaves):
		var n: float = 1.0 - absf(terrain_noise(px * freq, pz * freq) * 2.0 - 1.0)
		var ridge: float = n * n * weight
		weight = clampf(ridge * 1.85, 0.0, 1.0)
		sum += ridge * amp
		var rx: float = px * 0.8 - pz * 0.6
		var rz: float = px * 0.6 + pz * 0.8
		px = rx + 17.3
		pz = rz + 31.9
		freq *= 2.08
		amp *= 0.48
	return sum


static func _smoothstep(x: float, low: float, high: float) -> float:
	if is_equal_approx(low, high):
		return 1.0 if x >= high else 0.0
	var t: float = clampf((x - low) / (high - low), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


## ---------------------------------------------------------------- hydrology

## `riverCenterZ` — macroTerrain.ts:127-129. Winding emerald-azure gorge axis.
static func river_center_z(x: float) -> float:
	return 26.0 + sin(x * 0.011 + 0.5) * 44.0 + cos(x * 0.0055) * 22.0


## Signed distance from the gorge axis. 0 = on the river, grows outward.
static func river_distance(x: float, z: float) -> float:
	return absf(z - river_center_z(x))


## Down-incision (metres) applied by the gorge. macroTerrain.ts:205-206:
## `(1 - smoothstep(rDist, 9, 28)) * 12.2`. Forward smoothstep only.
static func river_carve(x: float, z: float) -> float:
	var r_dist: float = river_distance(x, z)
	return (1.0 - _smoothstep(r_dist, 9.0, 28.0)) * 12.2


## Valley-floor mask in [0, 1]: 1 inside the incised channel, 0 beyond 28 m.
## Drives the riparian splat (wet gravel -> meadow -> bank forest).
static func river_valley_mask(x: float, z: float) -> float:
	return 1.0 - _smoothstep(river_distance(x, z), 9.0, 28.0)


## ---------------------------------------------------------------- coastal shelf

## Fault-bounded blocks on the submerged northern shelf.
## macroTerrain.ts:133-139 — [x, z, run, breadth, height, strike(dx/dz)].
const SEA_SPURS: Array = [
	[-260.0, -94.0, 32.0, 21.0, 16.0, -0.66],
	[-241.0, -88.0, 18.0, 16.0, 10.0, -0.24],
	[-225.0, -98.0, 21.0, 26.0, 23.0, -0.37],
	[-214.0, -78.0, 11.0, 12.0, 9.0, -0.51],
]

const WATER_LEVEL: float = 0.0


## `coastalSpurs` — macroTerrain.ts:141-158. Low apron, broken risers and ridged
## crown of each fault block, sharing one waterline with the surrounding shelf.
static func coastal_spurs(x: float, z: float, bed: float) -> float:
	if x > -190.0 or x < -325.0 or z > -50.0 or z < -145.0:
		return bed
	var joint: float = terrain_noise(x * 0.088 + 0.026 * z, z * 0.043) - 0.5
	var tilt: float = terrain_noise(x * 0.031, z * 0.052) - 0.5
	for spur in SEA_SPURS:
		var cx: float = float(spur[0])
		var cz: float = float(spur[1])
		var length: float = float(spur[2])
		var breadth: float = float(spur[3])
		var rise: float = float(spur[4])
		var strike: float = float(spur[5])
		var u: float = absf((x - cx - strike * (z - cz)) / length)
		var v: float = absf((z - cz) / breadth)
		var r: float = maxf(maxf(u, v), 0.71 * u + 0.68 * v) + 0.25 * joint
		if r > 1.36:
			continue
		var profile: float = 1.0 - 0.34 * _smoothstep(r, 0.22, 0.56) \
			- 0.39 * _smoothstep(r, 0.62, 0.85) \
			- 0.27 * _smoothstep(r, 0.89, 1.36)
		var crown: float = WATER_LEVEL - 5.0 + profile * (rise + 5.0 + 5.0 * tilt - 3.0 * joint)
		bed = maxf(bed, crown)
	return bed


## ---------------------------------------------------------------- macro heights

## Sedimentary cliff ledge band. macroTerrain.ts:210-212:
## `if (h > 14 && h < 85) h += Math.sin(h * 0.42) * 0.45;`
## A 0.45 m sine ripple in *height* space (not world space) so the strata bands
## stay horizontal on every slope — no reverse-smoothstep, no banding seam.
static func sedimentary_ledge(h: float) -> float:
	if h > 14.0 and h < 85.0:
		return h + sin(h * 0.42) * 0.45
	return h


## Authoritative continent height. 1:1 with `sampleBaseMacroHeight`
## (macroTerrain.ts:166-215). Range roughly [-5.6, +175].
static func sample_base_macro(x: float, z: float) -> float:
	var sector_climb: float = _smoothstep(x, -60.0, 520.0) * 14.5

	# Domain-warped sharp alpine ridged walls ringing the horizon (up to y ~ 130).
	var wx: float = x * 0.0068 + _fbm_rot(x * 0.004, z * 0.004, 2) * 0.42
	var wz: float = z * 0.0068 + _fbm_rot(x * 0.004 + 5.1, z * 0.004 - 3.7, 2) * 0.42
	var alpine_peak: float = _ridged_fbm(wx, wz, 5)

	# Open western Dawn Sunset Ocean horizon + Mirror Lake / Tide Citadel sight lines.
	var harbor_open_z: float = 1.0 - _smoothstep(z, 36.0, 78.0)
	var harbor_open_north: float = _smoothstep(z, -145.0, -108.0)
	var bay_horizon_open: float = harbor_open_z * harbor_open_north
	var harbor_north_cut: float = _smoothstep(-x, 76.0, 108.0)
	var mirror_horizon_relief: float = _smoothstep(x, 120.0, 175.0) * (1.0 - _smoothstep(x, 355.0, 405.0))
	var tide_sky_relief: float = _smoothstep(x, 330.0, 385.0) * (1.0 - _smoothstep(x, 540.0, 610.0))

	# Multi-scale eroded crag spurs, couloirs and sharp aretes.
	var med_crag: float = _ridged_fbm(x * 0.015 - 2.3, z * 0.015 + 3.1, 4) * 22.0
	var fine_crest: float = _ridged_fbm(x * 0.032 + 4.3, z * 0.032 - 2.1, 4) * 14.0 \
		+ _ridged_fbm(x * 0.068 - 1.7, z * 0.068 + 3.8, 3) * 6.5

	var north_scale: float = (1.0 - harbor_north_cut * 0.88) \
		* (1.0 - mirror_horizon_relief * 0.86) \
		* (1.0 - tide_sky_relief * 0.88)
	var north_wall: float = _smoothstep(-z, 84.0, 250.0) \
		* (26.0 + 74.0 * alpine_peak + med_crag + fine_crest) * north_scale
	var south_rim: float = _smoothstep(z, 122.0, 290.0) \
		* (18.0 + 48.0 * alpine_peak + med_crag * 0.72 + fine_crest * 0.80)
	var west_rim: float = _smoothstep(-x, 96.0, 290.0) \
		* (28.0 + 66.0 * alpine_peak + fine_crest * 0.65) * (1.0 - bay_horizon_open * 0.96)
	var east_north_clear: float = _smoothstep(-z, 75.0, 135.0) * (1.0 - _smoothstep(x, 585.0, 650.0))
	var east_rim: float = _smoothstep(x, 530.0, 725.0) \
		* (40.0 + 92.0 * alpine_peak + med_crag * 0.85) * (1.0 - east_north_clear * 0.72)

	# Rolling contoured valley hills + subtle sedimentary rock ledges.
	var hills: float = _fbm_rot(x * 0.009 + 1.3, z * 0.009 - 0.7, 4) * 10.5
	var local_ridges: float = _ridged_fbm(x * 0.013, z * 0.013, 3) * 7.2

	# Winding emerald-azure river gorge.
	var river_cut: float = river_carve(x, z)

	# Past the navigable boundary the NE range recedes behind the citadel.
	var distant_shoulder: float = _smoothstep(x, 590.0, 675.0) * _smoothstep(-z, 185.0, 295.0)
	var outside_rim: float = east_rim * (1.0 - 0.38 * distant_shoulder)

	var h: float = 1.2 + sector_climb + hills + local_ridges * 0.52 \
		+ north_wall + south_rim + west_rim + outside_rim - river_cut
	h = sedimentary_ledge(h)
	return maxf(-5.6, h)


## ---------------------------------------------------------------- Godot delta

## Radius below which authored landmark plateaus own the terrain. The macro
## delta is strictly zero inside this ring, so `WorldHeightfield`'s castle pads,
## station pads and the harbor slipway can never be lifted or sunk.
const LANDMARK_RING_INNER := 168.0
const LANDMARK_RING_OUTER := 262.0

## Coast transition band width (metres) — the soft shore -> dry-land blend.
const COAST_BAND_WIDTH := 34.0


## Macro ring weight in [0, 1]. 0 at/below LANDMARK_RING_INNER, 1 beyond OUTER.
## Forward smoothstep only (never inverted) — verified by the unit test.
static func macro_ring_weight(x: float, z: float) -> float:
	var r: float = sqrt(x * x + z * z)
	if r <= LANDMARK_RING_INNER:
		return 0.0
	if r >= LANDMARK_RING_OUTER:
		return 1.0
	return _smoothstep(r, LANDMARK_RING_INNER, LANDMARK_RING_OUTER)


## Raw additive macro detail, with NO landmark authority applied:
##   hills + local ridges (0.52x) + coarse alpine + crag spurs - river incision.
## Bounded to roughly [-12.2, +96]. Callers decide where this is allowed to bite
## — see `WorldHeightfield.macro_authority_weight()`, which owns the four-region
## landmark list. This function deliberately knows nothing about landmarks.
static func sample_macro_detail(x: float, z: float) -> float:
	var hills: float = _fbm_rot(x * 0.009 + 1.3, z * 0.009 - 0.7, 4) * 10.5
	var local_ridges: float = _ridged_fbm(x * 0.013, z * 0.013, 3) * 7.2
	# A single low-frequency alpine term keeps the far ring dramatic without
	# re-running the expensive 5-octave domain warp for every gameplay query.
	var alpine: float = _ridged_fbm(x * 0.0068 + 3.1, z * 0.0068 - 1.9, 3) * 58.0
	var med_crag: float = _ridged_fbm(x * 0.015 - 2.3, z * 0.015 + 3.1, 3) * 15.0
	return hills + local_ridges * 0.52 + alpine + med_crag - river_carve(x, z)


## Standalone delta using only the origin ring. Prefer
## `WorldHeightfield.sample_macro_delta()` in game code: the origin ring alone
## does NOT protect the sector-arch / sector-deep landmarks, which all sit far
## beyond LANDMARK_RING_OUTER from the world origin.
static func sample_macro_delta(x: float, z: float) -> float:
	var ring: float = macro_ring_weight(x, z)
	if ring <= 0.0:
		return 0.0
	return sample_macro_detail(x, z) * ring


## Terracing / sedimentary strata. `strength` in [0, 1]; 0 returns `h` untouched.
## Two effects, both forward-only:
##   1. quantised step shelves on mid slopes (the `getTerraces` shelf idea),
##   2. the 0.45 m sine ledge ripple from macroTerrain.ts:210-212.
static func terraced(h: float, strength: float = 1.0) -> float:
	if strength <= 0.0:
		return h
	var step: float = 4.2
	var q: float = floor(h / step) * step
	var shelf: float = lerpf(h, q + step * 0.5, 0.42 * strength)
	return sedimentary_ledge(lerpf(h, shelf, strength))


## Coast transition weight in [0, 1]. 1 = deep water, 0 = dry land.
## Used by the shore splat and by the water shader's near-shore fade.
static func coast_transition(height: float, x: float, z: float) -> float:
	if height >= COAST_BAND_WIDTH * 0.1:
		return 0.0
	return 1.0 - _smoothstep(height, -COAST_BAND_WIDTH * 0.1, COAST_BAND_WIDTH * 0.1)


## Analytic normal of the *combined* macro surface (delta only). EPS matches the
## Three.js `sampleSlope` probe distance scaled down for gameplay-sized queries.
static func sample_macro_delta_normal(x: float, z: float, eps: float = 1.4) -> Vector3:
	var h_l: float = sample_macro_delta(x - eps, z)
	var h_r: float = sample_macro_delta(x + eps, z)
	var h_d: float = sample_macro_delta(x, z - eps)
	var h_u: float = sample_macro_delta(x, z + eps)
	return Vector3(h_l - h_r, 2.0 * eps, h_d - h_u).normalized()


## Bake a PackedFloat32Array heightfield (row-major, `width` x `height`) over
## `[x0 - w/2, x0 + w/2] x [z0 - h/2, z0 + h/2]` using `sample_base_macro`.
## Consumed by `WorldHeightfield` for far-field LOD chunks and by the QA harness.
static func bake_heightfield(
	x0: float, z0: float, width: float, depth: float, cols: int, rows: int
) -> PackedFloat32Array:
	var out := PackedFloat32Array()
	out.resize(cols * rows)
	var step_x: float = width / float(maxi(cols - 1, 1))
	var step_z: float = depth / float(maxi(rows - 1, 1))
	var west: float = x0 - width * 0.5
	var north: float = z0 - depth * 0.5
	for row in range(rows):
		var wz: float = north + float(row) * step_z
		for col in range(cols):
			var wx: float = west + float(col) * step_x
			out[row * cols + col] = coastal_spurs(wx, wz, sample_base_macro(wx, wz))
	return out


## Bilinear sample of a baked `bake_heightfield` grid. Returns 0.0 when the
## grid is invalid so callers can fall back to the analytic path.
static func sample_baked(
	data: PackedFloat32Array, x0: float, z0: float,
	width: float, depth: float, cols: int, rows: int, x: float, z: float
) -> float:
	if data.is_empty() or cols < 2 or rows < 2:
		return 0.0
	var u: float = clampf((x - (x0 - width * 0.5)) / width, 0.0, 1.0) * float(cols - 1)
	var v: float = clampf((z - (z0 - depth * 0.5)) / depth, 0.0, 1.0) * float(rows - 1)
	var ix: int = int(floor(u))
	var iz: int = int(floor(v))
	var fx: float = u - float(ix)
	var fz: float = v - float(iz)
	var ix1: int = mini(ix + 1, cols - 1)
	var iz1: int = mini(iz + 1, rows - 1)
	var a: float = data[iz * cols + ix]
	var b: float = data[iz * cols + ix1]
	var c: float = data[iz1 * cols + ix]
	var d: float = data[iz1 * cols + ix1]
	return lerpf(lerpf(a, b, fx), lerpf(c, d, fx), fz)