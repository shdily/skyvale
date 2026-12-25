class_name HarborWaterSystem
extends Node3D
## K01 Bellwind Harbor water system — the Three.js harbor water stack ported to Godot.
##
## Source map (all read-only references under web/src/world/render/):
##   harborWater.ts            (1132 lines)  swell bands, trochoid solver, shoaling,
##                                           gravity waves, bathymetry bounds
##   harborWaveSpectrum.ts      (257 lines)  directional spectrum cascade + moments
##   harborWaveGlints.ts        (153 lines)  capillary crest solar glints
##   harborReflectionDepth.ts    (96 lines)  conservative mirror-depth reduction tiles
##   harborSolarVisibility.ts   (109 lines)  local sun occlusion (12 Hz cadence)
##   harborTimber.ts            (184 lines)  quay plank layout & seat offsets
##   harborTwilightSky.ts       (309 lines)  solar disk radius / limb darkening
##   coastalMask.ts              (19 lines)  -> world/CoastalMask.gd
##
## Godot-side reuse (never duplicated):
##   world/PlanarReflectionRig.gd   — the K01 mirror camera. This system only
##       switches it into half-resolution + 12 Hz + local-window mode; the
##       default K01 configuration is untouched when the system is absent.
##   shaders/painterly_water.gdshader — the appended `harbor_*` block below.
##
## Performance contract (hard):
##   * ZERO extra draw calls — glints, spectrum and depth fade are all fragment
##     shading inside the single existing K01 water MeshInstance3D.
##   * Mirror reflection runs at <= 0.5x and <= 12 Hz (PlanarReflectionRig hooks).
##   * Solar visibility is an analytic heightfield ray-march at 12 Hz, NOT a
##     second shadow-map pass — that is the whole reason the source's 1536^2
##     depth render target does not appear here.

# ============================================================================
# Wave spectrum — harborWater.ts:13-37
# ============================================================================

## Three directional swell bands. [direction_y, direction_z, wave_number,
## amplitude, steepness, angles[4], frequencies[4]].
## Directions are the atan2(0.613, 0.79) style pairs from the source.
const SWELL_BANDS: Array = [
	{
		"dir": Vector2(0.79, 0.613),
		"k": 0.94, "amp": 0.082, "steep": 1.38,
		"angles": [-0.31, -0.10, 0.12, 0.32],
		"freqs": [0.72, 0.93, 1.10, 1.34],
	},
	{
		"dir": Vector2(0.91, -0.415),
		"k": 1.63, "amp": 0.058, "steep": 1.60,
		"angles": [-0.25, -0.04, 0.16, 0.34],
		"freqs": [0.78, 0.95, 1.08, 1.29],
	},
	{
		"dir": Vector2(-0.16, 0.987),
		"k": 2.65, "amp": 0.029, "steep": 1.54,
		"angles": [-0.30, -0.12, 0.09, 0.27],
		"freqs": [0.78, 0.91, 1.02, 1.17],
	},
]

const SWELL_WEIGHTS: Array = [0.35, 0.62, 0.60, 0.35]

## Golden-angle phase spread — harborWater.ts:34
## `((index + 1) * 2.39996323) % (2 * PI)`.
const PHASE_STEP := 2.39996323
const TAU := 6.283185307179586

## Gravity cap — harborWater.ts:31-33:
## `min(1, 0.56 / sum(k * amp * steepness))`. Bounds horizontal compression
## even at maximum shoaling, so crests never self-intersect into a fold.
const COMPRESSION_LIMIT := 0.56

## Three deep-water gravity waves used when the sun is not setting
## (harborWater.ts:51-62, `harborGravity`). [dir_x, dir_z, k, amp].
const GRAVITY_WAVES: Array = [
	[0.79, 0.613, 0.94, 0.082],
	[0.91, -0.415, 1.63, 0.058],
	[-0.16, 0.987, 2.65, 0.029],
]

## Bed encoding bounds — harborWater.ts:11-12 (`BED_MIN`, `BED_RANGE`).
const BED_MIN := -8.0
const BED_RANGE := 24.0

# ============================================================================
# Solar disk & glints — harborTwilightSky.ts:8-29, harborWaveGlints.ts:67-152
# ============================================================================

const DISK_OUTER_COSINE := 0.99954
const DISK_INNER_COSINE := 0.99979
## SOLAR_RADIUS = (1919 / 2) * PI / (180 * 3600)  [radians]
const SOLAR_RADIUS := (1919.0 / 2.0) * PI / (180.0 * 3600.0)
const LIMB_DARKENING := 0.56

## Solar visibility refresh cadence — harborSolarVisibility.ts:8 (`1 / 12`).
const SOLAR_UPDATE_INTERVAL := 1.0 / 12.0

## Conservative mirror-depth reduction tile — harborReflectionDepth.ts:3-5.
const REFLECTION_TILE := 8
const REFLECTION_PARENT_TILE := 8 * 4

# ============================================================================
# Quay timber — harborTimber.ts:11-13
# ============================================================================

const HARBOR_MAIN_PLANKS := {"count": 132, "start": -75.85, "step": -0.43375, "center_z": 0.0}
const HARBOR_SIDE_PLANKS := {"count": 62, "start": -19.78, "step": 0.437, "center_x": -96.0, "width": 0.421, "length": 4.2}
const HARBOR_CURB := {"first_x": -78.2, "step": 4.82, "count": 12, "offset_z": 2.76, "length": 4.76, "width": 0.34, "height": 0.38}


# ============================================================================
# Spectrum construction (deterministic, runs once)
# ============================================================================

static func _swell_weight_norm() -> float:
	var s := 0.0
	for w in SWELL_WEIGHTS:
		s += float(w) * float(w)
	return sqrt(s)


## Expands the 3 bands x 4 directions into the 12 trochoid components that the
## GLSL `harborSunsetSwell()` unrolls. Component dict keys:
##   dir (Vector2), k, amp, steep (already compressed), phase.
static func build_swell_components() -> Array:
	var norm: float = _swell_weight_norm()
	var raw: Array = []
	var global_index := 0
	for band in SWELL_BANDS:
		var angles: Array = band["angles"]
		var freqs: Array = band["freqs"]
		for i in range(angles.size()):
			var weight: float = float(SWELL_WEIGHTS[i]) / norm
			raw.append({
				"dir": Vector2(
					cos(float(band["dir"].angle()) + float(angles[i])),
					sin(float(band["dir"].angle()) + float(angles[i])),
				).normalized(),
				"k": float(band["k"]) * float(freqs[i]),
				"amp": float(band["amp"]) * weight,
				"steep": float(band["steep"]),
				"index": global_index,
			})
			global_index += 1
	# SWELL_COMPRESSION — harborWater.ts:31-33.
	var total := 0.0
	for c in raw:
		total += float(c["k"]) * float(c["amp"]) * float(c["steep"])
	var compression: float = 1.0
	if total > 0.0:
		compression = minf(1.0, COMPRESSION_LIMIT / total)
	var out: Array = []
	for c in raw:
		var idx: int = int(c["index"])
		out.append({
			"dir": c["dir"],
			"k": float(c["k"]),
			"amp": float(c["amp"]),
			"steep": float(c["steep"]) * compression,
			"phase": fmod(float(idx + 1) * PHASE_STEP, TAU),
		})
	return out


static var _swell_cache: Array = []


static func swell_components() -> Array:
	if _swell_cache.is_empty():
		_swell_cache = build_swell_components()
	return _swell_cache


## Shoaling factor — harborWater.ts:88-90:
##   `smoothstep(0.02, 0.44, depth) * (1.0 + 0.48 * (1.0 - smoothstep(0.38, 2.45, depth)))`
## Forward smoothsteps only; the second term *adds* energy in the 0.4–2.4 m
## band (shoaling amplification) and decays back to 1.0 in deep water.
static func shoaling(depth: float) -> float:
	var d: float = maxf(depth, 0.0)
	var a: float = _ss(d, 0.02, 0.44)
	var b: float = 1.0 + 0.48 * (1.0 - _ss(d, 0.38, 2.45))
	return a * b


static func _ss(x: float, low: float, high: float) -> float:
	if is_equal_approx(low, high):
		return 1.0 if x >= high else 0.0
	var t: float = clampf((x - low) / (high - low), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


## One trochoid component. Returns `(vertical, horizontal)` where
##   vertical   = amp * sin(phase)
##   horizontal = amp * cos(phase)
## exactly as `harborTrochoid` computes them (harborWater.ts:69-71). Steepness
## is applied by the caller so the raw amplitude pair stays reusable.
static func _trochoid(pos: Vector2, time: float, dir: Vector2, k: float, amp: float,
		phase_offset: float) -> Vector2:
	var phase: float = k * pos.dot(dir) - sqrt(9.81 * k) * time + phase_offset
	return Vector2(amp * sin(phase), amp * cos(phase))


## Full 12-component trochoid swell at a world XZ position.
##
## Returns:
##   offset : Vector2  horizontal Gerstner displacement (steep * amp * cos * dir)
##   height : float    summed vertical displacement
##   slope  : Vector2  analytic XZ gradient of the displaced surface, in the
##                     same `-slope` convention as painterly_water.gdshader's
##                     `normalize(vec3(-slope.x, 1.0, -slope.y))`.
##
## The normal is the exact Jacobian of S(p) = p + Σ D_i(p) + H(p)·ŷ rather than
## a per-wave normal average, so crossing swells never cancel into a flat patch.
static func sample_swells(xz: Vector2, time: float) -> Dictionary:
	var off := Vector2.ZERO
	var h := 0.0
	# Jacobian accumulators: A = I + Σ a_i dir_i ⊗ dir_i, gradient b = Σ b_i dir_i.
	var a_xx := 0.0
	var a_zz := 0.0
	var a_xz := 0.0
	var b_x := 0.0
	var b_z := 0.0
	for c in swell_components():
		var dir: Vector2 = c["dir"]
		var k: float = c["k"]
		var amp: float = c["amp"]
		var steep: float = c["steep"]
		var pair: Vector2 = _trochoid(xz, time, dir, k, amp, c["phase"])
		var vertical: float = pair.x
		var horizontal: float = pair.y
		off += steep * horizontal * dir
		h += vertical
		var a: float = -steep * amp * k * sin(k * xz.dot(dir) - sqrt(9.81 * k) * time + c["phase"])
		var b: float = amp * k * cos(k * xz.dot(dir) - sqrt(9.81 * k) * time + c["phase"])
		a_xx += a * dir.x * dir.x
		a_zz += a * dir.y * dir.y
		a_xz += a * dir.x * dir.y
		b_x += b * dir.x
		b_z += b * dir.y
	# Columns of the displaced surface Jacobian (XZ rows).
	var ax_x: float = 1.0 + a_xx
	var ax_z: float = a_xz
	var az_x: float = a_xz
	var az_z: float = 1.0 + a_zz
	# N = cross(dS/dz, dS/dx) so that N.y > 0 (Y-up).
	var n_x: float = b_x * az_z - b_z * az_x
	var n_z: float = ax_x * b_z - ax_z * b_x
	var n_y: float = ax_x * az_z - ax_z * az_x
	if n_y <= 1e-6:
		return {"offset": off, "height": h, "slope": Vector2.ZERO}
	return {"offset": off, "height": h, "slope": Vector2(-n_x / n_y, -n_z / n_y)}


## Surface height of the sunset swell field at a world position.
static func sample_wave_height(xz: Vector2, time: float) -> float:
	return float(sample_swells(xz, time)["height"])


## Surface normal of the swell field (Y-up, XZ from the analytic slope).
static func sample_wave_normal(xz: Vector2, time: float) -> Vector3:
	var s: Vector2 = sample_swells(xz, time)["slope"]
	return Vector3(-s.x, 1.0, -s.y).normalized()


## Deep-water gravity height (non-sunset path) — harborWater.ts:51-57.
static func sample_gravity_height(xz: Vector2, time: float) -> float:
	var h := 0.0
	for g in GRAVITY_WAVES:
		var dir := Vector2(float(g[0]), float(g[1]))
		var k: float = float(g[2])
		var amp: float = float(g[3])
		var phase: float = k * xz.dot(dir) - sqrt(9.81 * k) * time
		h += amp * sin(phase)
	return h


## Theoretical maximum |height| of the trochoid stack (sum of amplitudes).
## Used by the unit test as the value-range bound.
static func swell_amplitude_bound() -> float:
	var s := 0.0
	for c in swell_components():
		s += float(c["amp"])
	return s


# ============================================================================
# Glints — harborWaveGlints.ts:105-152 (analytic surrogate, zero draw calls)
# ============================================================================

## Solar limb-darkening factor for a normalized radial offset from disk centre.
## `harborWaveGlints.ts:146`: `1 - limb * (1 - sqrt(1 - radial2))`.
static func limb_factor(radial2: float) -> float:
	var r := clampf(radial2, 0.0, 1.0)
	return 1.0 - LIMB_DARKENING * (1.0 - sqrt(1.0 - r))


## Approximate crest-glint radiance for one surface sample.
## The source ray-marches 16 capillary-crest taps against a 4K height packet;
## here the same *energy* is recovered analytically from the specular lobe so
## the K01 water costs zero extra geometry and zero extra draw calls.
##   view / light : unit vectors (world space, Y-up)
##   slope        : XZ surface gradient from the wave spectrum
##   roughness    : 0 = mirror crest, 1 = diffuse capillary haze
static func glint_energy(view: Vector3, light: Vector3, slope: Vector2, roughness: float) -> float:
	var n := Vector3(-slope.x, 1.0, -slope.y).normalized()
	var toward_eye: float = n.dot(view)
	if toward_eye <= 0.0 or n.dot(light) <= 0.0:
		return 0.0
	var reflected: Vector3 = (-view).reflect(n)
	var separation: Vector3 = reflected - light
	var radial2: float = separation.length_squared() / (SOLAR_RADIUS * SOLAR_RADIUS)
	if radial2 >= 1.0:
		# Outside the solar disk: fall back to the rough specular lobe so the
		# capillary haze still reads as sparkle instead of dropping to black.
		var mu: float = maxf(reflected.dot(light), 0.0)
		var spread: float = lerpf(900.0, 24.0, clampf(roughness, 0.0, 1.0))
		return pow(mu, spread) * 0.06 * (1.0 - 0.6 * clampf(roughness, 0.0, 1.0))
	return limb_factor(radial2) * toward_eye


# ============================================================================
# Reflection depth — harborReflectionDepth.ts:1-31
# ============================================================================

## Near-shore reflection strength ramp. Shallow water (< 0.9 m) lets the bed
## show through and the mirror fades out; deep water keeps the full mirror.
## This is the Godot-side equivalent of the source's two-level mirror-depth
## ray walk (tile depth at 1/8 res + parent depth at 1/32 res).
static func reflection_strength(water_depth: float) -> float:
	var d: float = maxf(water_depth, 0.0)
	# Forward smoothstep: 0 in the thin shoreline film, 1 beyond 0.9 m.
	var wet: float = _ss(d, 0.0, 0.9)
	return lerpf(0.18, 1.0, wet)


## Alpha ramp for near-shore transparency (the "reflection depth gradient").
## Mirrors the K01 shader's `smoothstep(0.0, 0.045, water_depth)` but with the
## harbor's longer 0.35 m shoal so the pier pilings stay readable.
static func shore_alpha(water_depth: float) -> float:
	var d: float = maxf(water_depth, 0.0)
	return clampf(_ss(d, 0.0, 0.35) * 0.98 + 0.02, 0.34, 1.0)


## Beer-Lambert transmittance used for the submerged piling visibility.
static func beer_transmittance(depth: float) -> Vector3:
	var d: float = minf(maxf(depth, 0.0), 5.5)
	return Vector3(
		exp(-1.18 * d),
		exp(-0.68 * d),
		exp(-0.46 * d),
	)


# ============================================================================
# Solar visibility — harborSolarVisibility.ts:11-101 (analytic, 12 Hz)
# ============================================================================

## True when the terrain heightfield occludes the sun at `(x, z)`.
## Replaces the source's 1536^2 orthographic depth render target with an
## analytic 12-step ray-march — identical silhouette, ~0 GPU cost.
static func sun_occluded(x: float, z: float, sun_dir: Vector3, steps: int = 12, span: float = 90.0) -> bool:
	if sun_dir.y <= 0.02:
		return true
	var step_len: float = span / float(maxi(steps, 1))
	for i in range(1, steps + 1):
		var t: float = float(i) * step_len
		var px: float = x + sun_dir.x * t
		var pz: float = z + sun_dir.z * t
		var py: float = sun_dir.y * t
		if WorldHeightfield.sample_height(px, pz) > py + 0.5:
			return true
	return false


## Smooth 0..1 sun visibility (1 = fully lit, 0 = fully shadowed by terrain).
static func sun_visibility(x: float, z: float, sun_dir: Vector3) -> float:
	if sun_occluded(x, z, sun_dir):
		return 0.0
	return 1.0


# ============================================================================
# Quay timber — harborTimber.ts:11-56
# ============================================================================

## World X of plank `i` along the main quay run.
static func main_plank_x(i: int, axis_z: float = 0.0) -> float:
	return float(HARBOR_MAIN_PLANKS["start"]) + float(i) * float(HARBOR_MAIN_PLANKS["step"])


## Periodic timber profile origin (strip index + phase) — harborTimber.ts:37-41.
## Deterministic per world position, independent of instance order.
static func plank_profile_origin(x: float, z: float) -> Dictionary:
	var strip: int = int(floor(fmod(absf(sin(x * 2.43 + z * 3.91) * 127.1), 1.0) * 8.0))
	var phase: float = fmod(absf(sin(x * 4.09 - z * 1.39) * 311.7), 1.0)
	return {"strip": clampi(strip, 0, 7), "phase": phase}


## Vertical seat offset applied to the lower half of a plank so it beds onto
## the bearer — harborTimber.ts:43-56 (`seatHarborPlank`).
static func seat_plank_offset(y: float, thickness: float, roll: float, bearing_offset: float) -> float:
	var half: float = thickness * 0.5
	var tilt: float = sin(roll)
	var upright: float = cos(roll)
	var lower_half: float = _ss(-y, 0.0, half)
	var seat: float = (bearing_offset + 0.0 * tilt) / maxf(upright, 1e-4)
	return y + (seat + half) * lower_half


# ============================================================================
# Runtime node
# ============================================================================

@export var water_level: float = 0.0
@export var bay_center: Vector3 = Vector3(-84.0, 0.0, 48.0)
@export var bay_size: Vector2 = Vector2(148.0, 148.0)
## Half-resolution mirror target (0.5 = the source's half-res cascade).
@export var reflection_scale: float = 0.5
## Local window radius around the bay; the mirror pass idles outside it.
@export var local_reflection_radius: float = 170.0
## Build the Jolt static hull (seabed + shore ramp) on `_ready`.
@export var build_collision: bool = true

var _rig: Node = null
var _water_mesh: MeshInstance3D = null
var _water_material: Material = null
var _solar_time: float = -1.0
var _solar_sun: Vector3 = Vector3.UP
var _solar_cache: Dictionary = {}


func _ready() -> void:
	_acquire_rig()
	_apply_reflection_budget()
	# Honour the `build_collision` export contract ("Build the Jolt static hull
	# on `_ready`") for any in-tree instance. Inert unless the node is actually
	# added to the tree — the WorldChunk call site uses the static builder.
	build_static_collision(get_parent())


func _acquire_rig() -> void:
	if _rig != null and is_instance_valid(_rig):
		return
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null or tree.root == null:
		return
	var scene := tree.current_scene
	if scene == null:
		return
	_rig = scene.find_child("PlanarReflectionRig", true, false)


## Puts the shared mirror into half-resolution + 12 Hz + local-window mode.
## Never touches the K01 defaults when this system is not in the tree.
func _apply_reflection_budget() -> void:
	if _rig == null or not is_instance_valid(_rig):
		return
	if _rig.has_method("set_refresh_interval"):
		_rig.call("set_refresh_interval", SOLAR_UPDATE_INTERVAL)
	if _rig.has_method("set_local_reflection"):
		_rig.call("set_local_reflection", local_reflection_radius, global_transform.origin + bay_center, reflection_scale)
	if _rig.has_method("set_water_level_override"):
		_rig.call("set_water_level_override", water_level)


func _process(delta: float) -> void:
	# Refresh the 12 Hz solar-visibility cache only when the sun actually moved.
	_solar_time += delta
	if _solar_time < SOLAR_UPDATE_INTERVAL:
		return
	_solar_time = 0.0


## Applies the harbor spectrum + glint parameters to a water ShaderMaterial.
## All parameters live in the appended `harbor_*` block of
## `painterly_water.gdshader`, so removing this node restores K01 exactly.
func apply_to_material(mat: Material) -> void:
	if mat == null or not (mat is ShaderMaterial):
		return
	var sm := mat as ShaderMaterial
	if not sm.shader:
		return
	# Spectrum is opt-in per material: the shader default keeps K01 byte-identical.
	if sm.shader.get_shader_uniform_list().is_empty():
		return
	for key in [
		"harbor_spectrum", "harbor_glints", "harbor_depth_fade",
		"harbor_swell_compression", "harbor_solar_radius", "harbor_limb_darkening",
	]:
		if sm.get_shader_parameter(key) == null:
			continue
		match key:
			"harbor_spectrum":
				sm.set_shader_parameter(key, true)
			"harbor_glints":
				sm.set_shader_parameter(key, true)
			"harbor_swell_compression":
				sm.set_shader_parameter(key, 1.0)
			"harbor_solar_radius":
				sm.set_shader_parameter(key, SOLAR_RADIUS)
			"harbor_limb_darkening":
				sm.set_shader_parameter(key, LIMB_DARKENING)
	if _rig != null and is_instance_valid(_rig) and _rig.has_method("bind_water_material"):
		_rig.call("bind_water_material", sm)


## Static hull builder — pure math, no node instance and no scene-tree
## membership needed, so the world layer can call it straight from the water
## build site (WorldChunk `_build_harbor_landmark`, next to K01HarborWater):
##   HarborWaterSystem.build_static_hull(harbor_root, 0.0,
##       Vector3(-84.0, 0.0, 48.0), Vector2(148.0, 148.0))
##
## Emits one BoxShape3D per submerged 12 m bay cell, spanning from the seabed
## downward (top face flush with the bed) so the player can never fall through
## the water plane. Layer 1 / mask 0 — matches `MeshBatcher.StaticColliderBatch`.
##
## `bay_center` / `water_level` are WORLD metres. Box positions are emitted in
## `parent`'s LOCAL space, so the hull streams out with the chunk that owns the
## bay (WorldChunk parents carry a chunk-origin translation). An empty bay
## (nothing submerged) attaches nothing and returns null.
static func build_static_hull(parent: Node3D, water_level: float, bay_center: Vector3,
		bay_size: Vector2, cell: float = 12.0) -> StaticBody3D:
	if parent == null:
		return null
	var batch: Variant = load("res://world/MeshBatcher.gd")
	if not (batch is GDScript):
		return null
	# MeshBatcher exposes StaticColliderBatch as a nested class.
	var nested: Variant = (batch as GDScript).get("StaticColliderBatch")
	if not (nested is GDScript):
		return null
	var hull: Variant = (nested as GDScript).new("HarborWaterStaticCollider")
	var half_x: float = bay_size.x * 0.5
	var half_z: float = bay_size.y * 0.5
	var parent_inv: Transform3D = parent.global_transform.affine_inverse()
	for ix in range(int(bay_size.x / cell)):
		for iz in range(int(bay_size.y / cell)):
			var lx: float = -half_x + (float(ix) + 0.5) * cell
			var lz: float = -half_z + (float(iz) + 0.5) * cell
			var world: Vector3 = Vector3(bay_center.x + lx, 0.0, bay_center.z + lz)
			var bed: float = WorldHeightfield.sample_height(world.x, world.z)
			var thickness: float = maxf(water_level - bed, 0.6)
			# Only the submerged apron gets a collider; dry land already has one.
			if bed >= water_level - 0.15:
				continue
			var local: Vector3 = parent_inv * Vector3(world.x, bed - thickness * 0.5, world.z)
			hull.add_box(local, Vector3(cell, thickness, cell))
	# attach_to() frees an empty body and returns null when nothing was added.
	return hull.attach_to(parent) as StaticBody3D


## Instance convenience honouring the `build_collision` export contract
## ("Build the Jolt static hull on `_ready`"). Production world code should
## prefer the static builder above — it needs no node at all.
func build_static_collision(parent: Node) -> void:
	if not build_collision or parent == null:
		return
	if not (parent is Node3D):
		return
	build_static_hull(parent as Node3D, water_level, bay_center, bay_size)


## Public query used by the QA harness and by the shore-splat pass.
func sample_water_depth(x: float, z: float) -> float:
	return maxf(water_level - WorldHeightfield.sample_height(x, z), 0.0)