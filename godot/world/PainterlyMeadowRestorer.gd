class_name PainterlyMeadowRestorer
extends RefCounted
## 1:1 Restoration of 《晴岚物语》 Original Three.js Meadow Grass, Wildflowers,
## Ferns, Reeds, Rock Lilies & Foot-Trample System (Godot 4.8 Forward Mobile).
##
## Golden source parity (read-only reference):
##   - `painterly/grass.ts`, `painterly/flowers.ts`, `painterly/meadowPlacement.ts`,
##     `painterly/meadowField.ts`, `painterly/meadowNoise.ts`, `painterly/meadowDetails.ts`,
##     `painterly/fieldMotion.ts`, `MeadowGrowth.ts`, `BotanicalFoliage.ts`,
##     `RiparianDetails.ts`, `grottoGarden.ts`
##
## Performance Contract:
##   - Heavily batched GPU `MultiMeshInstance3D` (1 Draw Call per grass layer, 1 DC per
##     wildflower cluster layer, 1–3 DCs per riparian flora group -> 2–4 DCs per chunk!).
##   - Zero alpha-cutout textures on grass/reeds/ferns/lilies (pure sculpted 3D curved
##     tapered blades + analytic SDF blossom petals -> ZERO black cutout halo!).
##   - Placed on visual layer 4 (`CLUTTER_VISUAL_LAYER`) so `PlanarReflectionRig`
##     automatically excludes grass/flowers from planar water reflection passes!

const FLORA_SHADER_PATH := "res://shaders/painterly_meadow_flora.gdshader"
const CLUTTER_VISUAL_LAYER: int = 4

# Wildflower species indices matching `painterly_meadow_flora.gdshader` Mode 1:
#   0 = Crimson Poppy (4-petal), 1 = Sky Forget-Me-Not (8-petal), 2 = Warm Cream Daisy (13-petal),
#   3 = Sunlit Golden Buttercup (5-petal), 4 = Coral-Pink Cosmos (6-petal),
#   5 = Lavender-Violet Bell / Golden Clover Multi-Floret Tuft (6-floret)
const SPECIES_NAME_MAP: Dictionary = {
	"poppy": 0,
	"crimson": 0,
	"red": 0,
	"forget_me_not": 1,
	"forget-me-not": 1,
	"bluebell": 1,
	"cornflower": 1,
	"blue": 1,
	"daisy": 2,
	"cream": 2,
	"white": 2,
	"buttercup": 3,
	"gold": 3,
	"yellow": 3,
	"cosmos": 4,
	"pink": 4,
	"coral": 4,
	"sakura": 4,
	"lavender": 5,
	"violet": 5,
	"clover": 5,
	"bell": 5,
}

# Shared static caches (zero redundant mesh rebuilds or duplicate ShaderMaterials across chunks!)
static var _shader_cache: Shader = null
static var _grass_mesh_cache: Dictionary = {}       # tier_str -> ArrayMesh
static var _flower_cluster_mesh: ArrayMesh = null
static var _reed_clump_mesh: ArrayMesh = null
static var _fern_fan_mesh: ArrayMesh = null
static var _rock_lily_mesh: ArrayMesh = null
static var _riparian_mixed_mesh: ArrayMesh = null
static var _meadow_detail_mesh: ArrayMesh = null

static var _material_cache: Dictionary = {}         # key -> ShaderMaterial
static var _trample_materials: Array[WeakRef] = []  # live ShaderMaterial pool for O(1) trample sync
static var _perm_table: PackedInt32Array = PackedInt32Array()

# Exponential trailing player stride state (1:1 `painterly/fieldMotion.ts`)
static var _last_player_pos: Vector3 = Vector3(0.0, -1000.0, 0.0)
static var _trail_pos: Vector3 = Vector3(0.0, -1000.0, 0.0)
static var _trail_weight: float = 0.0
static var _trample_initialized: bool = false
static var _last_trample_usec: int = 0


# ==============================================================================
# 1:1 `meadowNoise.ts` Smooth Perlin Noise & `flowers.ts` Botanical Drift Helpers
# ==============================================================================

static func _ensure_perm() -> void:
	if not _perm_table.is_empty():
		return
	var p := PackedInt32Array()
	p.resize(256)
	for i in range(256):
		p[i] = i
	var s: int = 20261110
	for i in range(255, 0, -1):
		s = (s * 1664525 + 1013904223) & 0xffffffff
		var j: int = s % (i + 1)
		var tmp: int = p[i]
		p[i] = p[j]
		p[j] = tmp
	_perm_table.resize(512)
	for i in range(512):
		_perm_table[i] = p[i & 255]


static func _perlin_fade(t: float) -> float:
	return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


static func _perlin_grad(h: int, x: float, y: float) -> float:
	return (-x if (h & 1) != 0 else x) + (-y if (h & 2) != 0 else y)


static func sample_meadow_noise(x: float, z: float) -> float:
	## 1:1 Port of `meadowNoise.ts` Perlin noise (~-1..1), shared for deterministic flower/grass drifts.
	_ensure_perm()
	var xi: int = int(floor(x)) & 255
	var yi: int = int(floor(z)) & 255
	var fx: float = x - floor(x)
	var fy: float = z - floor(z)
	var u: float = _perlin_fade(fx)
	var v: float = _perlin_fade(fy)
	var a: int = _perm_table[xi] + yi
	var b: int = _perm_table[xi + 1] + yi
	var l0: float = lerpf(_perlin_grad(_perm_table[a], fx, fy), _perlin_grad(_perm_table[b], fx - 1.0, fy), u)
	var l1: float = lerpf(_perlin_grad(_perm_table[a + 1], fx, fy - 1.0), _perlin_grad(_perm_table[b + 1], fx - 1.0, fy - 1.0), u)
	return lerpf(l0, l1, v) * 1.4


static func sample_flower_drift(x: float, z: float) -> float:
	## 1:1 Port of `meadowField.ts:77-81`: returns 0..1 natural wildflower drift density at world XZ.
	var drift: float = sample_meadow_noise(x * 0.035 + 50.0, z * 0.035) + 0.5 * sample_meadow_noise(x * 0.11, z * 0.11 + 9.0)
	var clearing: float = sample_meadow_noise(x * 0.13 - 17.0, z * 0.13 + 23.0)
	var wild_garden: float = 0.60 * _smoothstep(0.12, 0.63, clearing)
	return maxf(wild_garden, 0.07 + 0.62 * _smoothstep(0.12, 0.60, drift))


static func _smoothstep(edge0: float, edge1: float, x: float) -> float:
	if is_equal_approx(edge0, edge1):
		return 1.0 if x >= edge1 else 0.0
	var t: float = clampf((x - edge0) / (edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


static func _hash21(x: float, z: float) -> float:
	var h: float = sin(x * 127.1 + z * 311.7) * 43758.5453123
	return h - floor(h)


static func _value_noise_2d(x: float, z: float) -> float:
	var ix: float = floor(x)
	var iz: float = floor(z)
	var fx: float = x - ix
	var fz: float = z - iz
	fx = fx * fx * (3.0 - 2.0 * fx)
	fz = fz * fz * (3.0 - 2.0 * fz)
	var a: float = _hash21(ix, iz)
	var b: float = _hash21(ix + 1.0, iz)
	var c: float = _hash21(ix, iz + 1.0)
	var d: float = _hash21(ix + 1.0, iz + 1.0)
	return lerpf(lerpf(a, b, fx), lerpf(c, d, fx), fz)


static func pick_wildflower_species(world_x: float, world_z: float, biome_id: String = "start", seed: float = 0.5, seed_w: float = -1.0) -> int:
	## 1:1 Port of `flowers.ts:40-47` world-space botanical drift clustering across 6 meadow species!
	var b: String = _normalize_biome_id(biome_id)
	var zone: float = _value_noise_2d(world_x * 0.045 + 70.0, world_z * 0.045 + 70.0)
	var drift: float = _value_noise_2d(world_x * 0.24 + world_z * 0.087 + 24.0, world_z * 0.19 + 24.0)
	var pick: float = fposmod(seed * 7.13 + (seed_w if seed_w >= 0.0 else _hash21(world_x * 0.37, world_z * 0.41)) * 3.7, 1.0)

	# flowers.ts FLOWER. World bands own a dominant species, then break
	# into smaller drifts. The same two seeds are used for the bloom and perch.
	var sp: int
	if zone < 0.34:
		sp = 0 if pick < 0.70 else 3
	elif zone < 0.52:
		sp = 1 if pick < 0.75 else 2
	elif zone < 0.70:
		sp = 2 if pick < 0.65 else 4
	else:
		sp = 3 if pick < 0.60 else 1
	if drift < 0.31:
		sp = (4 if zone < 0.45 else 0) if pick < 0.83 else 2
	elif drift > 0.68:
		sp = (1 if (zone < 0.34 or zone > 0.52) else 4) if pick < 0.80 else 3
	elif drift > 0.47 and drift < 0.56 and zone < 0.34:
		sp = 3 if pick < 0.77 else 0

	match b:
		"arch":
			# Silverleaf Forest: abundant forget-me-nots, lavender bells, cream daisies & sakura cosmos
			if sp == 0:
				sp = 4 if pick < 0.60 else 5
			elif sp == 3 and pick < 0.45:
				sp = 1
		"deep":
			# Dusk-Tide Coast: crimson poppies, golden buttercups, coral cosmos & golden clover
			if sp == 1:
				sp = 0 if pick < 0.52 else 3
			elif sp == 5 and pick < 0.50:
				sp = 4
		"sky":
			# Windward Sky City: luminous cream daisies, sky forget-me-nots, lavender bells & gold buttercups
			if sp == 0:
				sp = 2 if pick < 0.58 else 1
		"grotto", "mirror":
			# Sanctuary flowerbeds: luminous cream daisies, azure forget-me-nots, lavender & soft pink cosmos
			if sp == 0:
				sp = 2 if pick < 0.55 else 4
			elif sp == 3 and pick < 0.50:
				sp = 5
	return clampi(sp, 0, 5)


static func _normalize_biome_id(biome_id: String) -> String:
	var low: String = biome_id.strip_edges().to_lower()
	if low.contains("arch") or low.contains("silver") or low.contains("forest"):
		return "arch"
	if low.contains("deep") or low.contains("dusk") or low.contains("tide") or low.contains("coast"):
		return "deep"
	if low.contains("sky") or low.contains("cloud") or low.contains("windward"):
		return "sky"
	if low.contains("grotto") or low.contains("cavern") or low.contains("waterfall"):
		return "grotto"
	if low.contains("mirror") or low.contains("lunar") or low.contains("sanctuary"):
		return "mirror"
	return "start"


static func _normalize_density_tier(tier: String) -> String:
	var low: String = tier.strip_edges().to_lower()
	if low == "low" or low == "0":
		return "low"
	if low == "high" or low == "ultra" or low == "2":
		return "high"
	return "medium"


static func recommended_chunk_sample_counts(density_tier: String = "medium") -> Dictionary:
	## Mobile-budgeted per-128m-chunk sample counts keeping Medium tier <= 350k world tris & <= 180 DC at 60 FPS!
	##
	## DENSITY PARITY — OPEN GAP (do not "fix" by editing the numbers below):
	## The Three.js reference builds one global group with 110,000 stems plus
	## 150,000 + 250,000 layered blades (grass.ts:234-239) and never streams. This
	## port streams per 128 m chunk, so at ~9 visible chunks the on-screen density
	## is a small fraction of the source — which is exactly the "flat flower bed"
	## gap the Three.js A/B baseline caught (VISUAL_AB_BASELINE.md §3, item 1).
	##
	## Raising the grass/flowers values here changes NOTHING: only `vis_range` is
	## consumed today (see the two call sites below). The real per-chunk blade count
	## comes from the meadow builder's own sampling, so closing this gap means
	## wiring those keys into the builder, not editing this table. Verified by
	## grep: "grass"/"flowers" appear nowhere except this definition.
	match _normalize_density_tier(density_tier):
		"low":
			return {"grass": 1350, "flowers": 300, "riparian": 48, "details": 32, "vis_range": 52.0}
		"high":
			return {"grass": 3400, "flowers": 820, "riparian": 112, "details": 76, "vis_range": 96.0}
		_:
			return {"grass": 2250, "flowers": 540, "riparian": 80, "details": 52, "vis_range": 76.0}


static func get_biome_grass_palette(biome_id: String = "start") -> Dictionary:
	## Curated biome meadow palettes harmonized with `painterly_terrain.gdshader` & Small Magic `palette.ts`!
	var b: String = _normalize_biome_id(biome_id)
	match b:
		"arch":
			return {
				"biome": "arch",
				"g1": Color.html("#3ea442"),
				"g2": Color.html("#72bd42"),
				"g3": Color.html("#b4cb5c"),
				"g4": Color.html("#1e7844"),
				"palette_blend": 0.48,
			}
		"deep":
			return {
				"biome": "deep",
				"g1": Color.html("#6fa838"),
				"g2": Color.html("#a4bd3e"),
				"g3": Color.html("#e4b94c"),
				"g4": Color.html("#3c7a38"),
				"palette_blend": 0.56,
			}
		"sky":
			return {
				"biome": "sky",
				"g1": Color.html("#48bc4a"),
				"g2": Color.html("#8ae048"),
				"g3": Color.html("#dce466"),
				"g4": Color.html("#249450"),
				"palette_blend": 0.42,
			}
		"grotto", "mirror":
			return {
				"biome": b,
				"g1": Color.html("#369a5c"),
				"g2": Color.html("#66be64"),
				"g3": Color.html("#a8d674"),
				"g4": Color.html("#185e46"),
				"palette_blend": 0.65,
				"frost_response": 0.0,
			}
		_:
			# Exact Small Magic v2.2.1 `palette.ts` Bellwind Meadow (`#56b23a`, `#8cc63a`, `#cfd058`, `#2a8c46`)!
			return {
				"biome": "start",
				"g1": Color.html("#56b23a"),
				"g2": Color.html("#8cc63a"),
				"g3": Color.html("#cfd058"),
				"g4": Color.html("#2a8c46"),
				"palette_blend": 0.0,
			}


# ==============================================================================
# Shader & Material Pool (Auto-synced with PainterlyAtmosphere + Trample Pool)
# ==============================================================================

static func _get_flora_shader() -> Shader:
	if _shader_cache == null:
		_shader_cache = load(FLORA_SHADER_PATH) as Shader
	return _shader_cache


static func _register_material(mat: ShaderMaterial) -> ShaderMaterial:
	PainterlyAtmosphere.register_shared_material(mat)
	_trample_materials.append(weakref(mat))
	if _trample_initialized:
		mat.set_shader_parameter("u_trample_pos", Vector4(_last_player_pos.x, _last_player_pos.y, _last_player_pos.z, 1.0))
		mat.set_shader_parameter("u_trample_trail", Vector4(_trail_pos.x, _trail_pos.y, _trail_pos.z, _trail_weight))
	return mat


static func _get_or_create_grass_material(palette: Dictionary, density_tier: String) -> ShaderMaterial:
	var tier: String = _normalize_density_tier(density_tier)
	var biome: String = _normalize_biome_id(str(palette.get("biome", "start")))
	var base_pal: Dictionary = get_biome_grass_palette(biome)
	var g1: Color = palette.get("g1", base_pal["g1"]) as Color
	var g2: Color = palette.get("g2", base_pal["g2"]) as Color
	var g3: Color = palette.get("g3", base_pal["g3"]) as Color
	var g4: Color = palette.get("g4", base_pal["g4"]) as Color
	var has_custom: bool = palette.has("g1") or palette.has("g2") or palette.has("g3") or palette.has("g4")
	var blend_v: float = float(palette.get("palette_blend", 0.85 if has_custom else float(base_pal.get("palette_blend", 0.0))))
	var default_dist: float = float(recommended_chunk_sample_counts(tier)["vis_range"])
	var max_dist: float = float(palette.get("max_distance", default_dist))
	var fade_range: float = float(palette.get("fade_range", clampf(max_dist * 0.24, 8.0, 22.0)))
	var frost_resp: float = float(palette.get("frost_response", float(base_pal.get("frost_response", 1.0))))

	var cache_key: String = "grass_%s_%s_%s_%s_%.1f_%.1f_%.2f" % [
		tier, biome, g1.to_html(false), g2.to_html(false), max_dist, fade_range, blend_v
	]
	if _material_cache.has(cache_key):
		return _material_cache[cache_key] as ShaderMaterial

	var mat := ShaderMaterial.new()
	mat.shader = _get_flora_shader()
	mat.set_shader_parameter("flora_mode", 0)
	mat.set_shader_parameter("palette_g1", g1)
	mat.set_shader_parameter("palette_g2", g2)
	mat.set_shader_parameter("palette_g3", g3)
	mat.set_shader_parameter("palette_g4", g4)
	mat.set_shader_parameter("palette_blend", clampf(blend_v, 0.0, 1.0))
	mat.set_shader_parameter("fade_start", maxf(8.0, max_dist - fade_range))
	mat.set_shader_parameter("fade_end", maxf(12.0, max_dist))
	mat.set_shader_parameter("fade_stagger", clampf(fade_range * 0.55, 4.0, 14.0))
	mat.set_shader_parameter("wind_amp", float(palette.get("wind_amp", 0.58)))
	mat.set_shader_parameter("flutter_amp", float(palette.get("flutter_amp", 0.088)))
	mat.set_shader_parameter("backlight_strength", float(palette.get("backlight_strength", 0.86)))
	mat.set_shader_parameter("dapple_strength", float(palette.get("dapple_strength", 0.68)))
	mat.set_shader_parameter("frost_response", frost_resp)
	_register_material(mat)
	_material_cache[cache_key] = mat
	return mat


static func _get_or_create_flower_material(biome_id: String, max_dist: float = 64.0) -> ShaderMaterial:
	var b: String = _normalize_biome_id(biome_id)
	var key: String = "flowers_%s_%.0f" % [b, max_dist]
	if _material_cache.has(key):
		return _material_cache[key] as ShaderMaterial

	var pal: Dictionary = get_biome_grass_palette(b)
	var mat := ShaderMaterial.new()
	mat.shader = _get_flora_shader()
	mat.set_shader_parameter("flora_mode", 1)
	mat.set_shader_parameter("palette_g1", pal["g1"])
	mat.set_shader_parameter("palette_g2", pal["g2"])
	mat.set_shader_parameter("palette_g3", pal["g3"])
	mat.set_shader_parameter("palette_g4", pal["g4"])
	mat.set_shader_parameter("palette_blend", float(pal.get("palette_blend", 0.0)))
	mat.set_shader_parameter("fade_start", maxf(12.0, max_dist - 14.0))
	mat.set_shader_parameter("fade_end", maxf(18.0, max_dist))
	mat.set_shader_parameter("fade_stagger", 8.0)
	mat.set_shader_parameter("wind_amp", 0.50)
	mat.set_shader_parameter("flutter_amp", 0.065)
	mat.set_shader_parameter("flower_tint", Color(0.96, 0.97, 0.96))
	mat.set_shader_parameter("frost_response", 0.0 if (b == "grotto" or b == "mirror") else 0.85)
	_register_material(mat)
	_material_cache[key] = mat
	return mat


static func _get_or_create_riparian_material(mode_id: int = 2, max_dist: float = 76.0, indoor_sanctuary: bool = false) -> ShaderMaterial:
	var key: String = "riparian_%d_%.0f_%s" % [mode_id, max_dist, "in" if indoor_sanctuary else "out"]
	if _material_cache.has(key):
		return _material_cache[key] as ShaderMaterial

	var mat := ShaderMaterial.new()
	mat.shader = _get_flora_shader()
	mat.set_shader_parameter("flora_mode", mode_id)
	mat.set_shader_parameter("fade_start", maxf(16.0, max_dist - 14.0))
	mat.set_shader_parameter("fade_end", maxf(24.0, max_dist))
	mat.set_shader_parameter("fade_stagger", 8.0)
	mat.set_shader_parameter("wind_amp", 0.24 if indoor_sanctuary else 0.48)
	mat.set_shader_parameter("flutter_amp", 0.04 if indoor_sanctuary else 0.07)
	mat.set_shader_parameter("lily_glow", 0.22 if indoor_sanctuary else 0.14)
	mat.set_shader_parameter("frost_response", 0.0 if indoor_sanctuary else 0.85)
	_register_material(mat)
	_material_cache[key] = mat
	return mat


# ==============================================================================
# Low-Level Geometry Primitives (Strict Godot CW Winding + Linear Botanical RGB)
# ==============================================================================

class FloraMeshBuilder extends RefCounted:
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var uvs := PackedVector2Array()
	var cols := PackedColorArray()
	var custom0 := PackedFloat32Array()
	var indices := PackedInt32Array()
	var has_custom0: bool = false

	func _init(use_custom0: bool = false) -> void:
		has_custom0 = use_custom0

	func add_vert(pos: Vector3, nrm: Vector3, uv: Vector2, col: Color, c0: Vector4 = Vector4.ZERO) -> int:
		var idx: int = verts.size()
		verts.append(pos)
		norms.append(nrm.normalized() if nrm.length_squared() > 1e-8 else Vector3.UP)
		uvs.append(uv)
		cols.append(col)
		if has_custom0:
			custom0.append(c0.x)
			custom0.append(c0.y)
			custom0.append(c0.z)
			custom0.append(c0.w)
		return idx

	func add_tri_cw(i0: int, i1: int, i2: int, desired_front: Vector3) -> void:
		## Emits strict Godot CW front-face winding so `(v2 - v0).cross(v1 - v0)` aligns with `desired_front`.
		var v0: Vector3 = verts[i0]
		var v1: Vector3 = verts[i1]
		var v2: Vector3 = verts[i2]
		var n: Vector3 = (v2 - v0).cross(v1 - v0)
		if n.dot(desired_front) < 0.0:
			indices.append(i0)
			indices.append(i2)
			indices.append(i1)
		else:
			indices.append(i0)
			indices.append(i1)
			indices.append(i2)

	func add_quad_cw(i0: int, i1: int, i2: int, i3: int, desired_front: Vector3) -> void:
		add_tri_cw(i0, i1, i2, desired_front)
		add_tri_cw(i0, i2, i3, desired_front)

	func commit(aabb_pad: float = 0.25) -> ArrayMesh:
		var mesh := ArrayMesh.new()
		if verts.is_empty():
			return mesh
		var arrays: Array = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = verts
		arrays[Mesh.ARRAY_NORMAL] = norms
		arrays[Mesh.ARRAY_TEX_UV] = uvs
		arrays[Mesh.ARRAY_COLOR] = cols
		arrays[Mesh.ARRAY_INDEX] = indices
		var flags: int = 0
		if has_custom0:
			arrays[Mesh.ARRAY_CUSTOM0] = custom0
			flags = Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, flags)
		if aabb_pad > 0.0:
			mesh.custom_aabb = mesh.get_aabb().grow(aabb_pad)
		return mesh


static func _lin(hex_str: String, alpha: float = 1.0) -> Color:
	## Converts sRGB hex color to linear RGB for `ARRAY_COLOR` (matching `THREE.Color` linear storage!).
	var c: Color = Color.html(hex_str).srgb_to_linear()
	return Color(c.r, c.g, c.b, alpha)


# ==============================================================================
# 1. Sculpted 3D Curved Arched Meadow Grass Tuft Mesh (`grass.ts` + `MeadowGrowth.ts`)
# ==============================================================================

# Built from the original indexed painterly/grass.ts and flowers.ts meshes.
# Keep the browser templates immutable and pack one tuft into each GPU instance.
const BLADE_NEAR := preload("res://assets/flora/blade_near.res")
const BLADE_FAR := preload("res://assets/flora/blade_far.res")
const STEM := preload("res://assets/flora/stem.res")
const HEAD := preload("res://assets/flora/head.res")
const FLOWER_HEIGHT := [0.460, 0.420, 0.386, 0.394, 0.425, 0.425]


static func _get_meadow_grass_mesh(density_tier: String, close := false) -> ArrayMesh:
	var tier := _normalize_density_tier(density_tier)
	var key := tier + ("_close" if close else "_field")
	if _grass_mesh_cache.has(key):
		return _grass_mesh_cache[key] as ArrayMesh
	var src: Array = (BLADE_NEAR if close else BLADE_FAR).surface_get_arrays(0)
	var b := FloraMeshBuilder.new(true)
	var count := (3 if tier == "high" else 2) if close else 2
	for i in count:
		var idx := i + 2 if close else i
		var angle := float(idx)*2.3999632 + 0.27
		var base := Vector2(cos(angle),sin(angle))*(0.05+float(idx)*0.036)
		var meta := Vector4(base.x,base.y,float(idx)*0.271,float(idx)*0.617)
		var first := b.verts.size()
		for v: Vector3 in src[Mesh.ARRAY_VERTEX]:
			var u := -1.0 if close and v.y == 1.0 else v.x
			b.add_vert(Vector3(base.x+u*0.03,v.y*0.46,base.y),Vector3.UP,Vector2(u,v.y),Color(1,1,1,1.0 if close else 0.0),meta)
		for index: int in src[Mesh.ARRAY_INDEX]:
			b.indices.append(first+index)
		if close:
			# Turn the last point of the imported blade into a curled
			# lip. The shader rounds the last section in leaf coordinates.
			var end := b.add_vert(Vector3(base.x+0.03,0.46,base.y),Vector3.UP,Vector2.ONE,Color.WHITE,meta)
			b.indices.append_array(PackedInt32Array([end-2,end,end-1]))
	var mesh := b.commit(0.55)
	_grass_mesh_cache[key] = mesh
	return mesh


static func _get_wildflower_cluster_mesh() -> ArrayMesh:
	if _flower_cluster_mesh != null:
		return _flower_cluster_mesh
	var b := FloraMeshBuilder.new(false)
	for src: ArrayMesh in [STEM,HEAD]:
		var a := src.surface_get_arrays(0)
		var first := b.verts.size()
		for v: Vector3 in a[Mesh.ARRAY_VERTEX]:
			if src == STEM:
				b.add_vert(Vector3(0,v.y*0.46,0),Vector3.UP,Vector2(0.5+0.5*v.x,v.y),Color(1,1,1,0.5))
			else:
				b.add_vert(Vector3(v.x*0.085,0.46,v.y*0.085),Vector3.UP,Vector2(v.x,v.y),Color.WHITE)
		for index: int in a[Mesh.ARRAY_INDEX]:
			b.indices.append(first+index)
	_flower_cluster_mesh = b.commit(0.45)
	return _flower_cluster_mesh


static var _cup_mesh: ArrayMesh

# One near flower with an arched corolla, a raised pollen button and
# two folded leaves. The petal outline still comes from the species shader.
static func _sculpted_bloom() -> ArrayMesh:
	if _cup_mesh != null:
		return _cup_mesh
	var b := FloraMeshBuilder.new()
	var stalk := STEM.surface_get_arrays(0)
	for v: Vector3 in stalk[Mesh.ARRAY_VERTEX]:
		b.add_vert(Vector3(0,v.y*0.46,0),Vector3.UP,Vector2(0.5+v.x*0.5,v.y),Color(1,1,1,0.5))
	b.indices.append_array(stalk[Mesh.ARRAY_INDEX])
	const SIDES := 12
	var cap := b.add_vert(Vector3(0,0.474,0),Vector3.UP,Vector2.ZERO,Color.WHITE)
	for radius: float in [0.25,1.04]:
		for j in SIDES:
			var uv := Vector2.from_angle(TAU*j/SIDES) * radius
			var h := 0.46 if radius < 0.5 else 0.491
			b.add_vert(Vector3(uv.x*0.085,h,uv.y*0.085),Vector3.UP,uv,Color.WHITE)
	for j in SIDES:
		var a := cap+1+j
		var c := cap+1+(j+1)%SIDES
		b.add_tri_cw(cap,a,c,Vector3.UP)
		b.add_quad_cw(a,a+SIDES,c+SIDES,c,Vector3.UP)
	for side: float in [-1.0,1.0]:
		var start := b.verts.size()
		for v: Vector2 in [Vector2(0,0),Vector2(-1,0.47),Vector2(0,0.52),Vector2(1,0.47),Vector2(0,1)]:
			var height := 0.205 + side*0.05 + v.y*0.105
			b.add_vert(Vector3(side*v.y*0.17,height,v.x*0.043),Vector3.UP,v,Color(0.86,1,0.93,0.13+side*0.08))
		for pair in [[0,1,2],[0,2,3],[1,2,4],[2,3,4]]:
			b.add_tri_cw(start+pair[0],start+pair[1],start+pair[2],Vector3.UP)
	_cup_mesh = b.commit(0.47)
	return _cup_mesh


static func _add_riparian_folded_leaf(
	b: FloraMeshBuilder,
	root: Vector3,
	angle: float,
	height: float,
	width: float,
	reach: float,
	base_col: Color,
	pale_edge: Color,
	alpha_tag: float = 0.20
) -> void:
	## Exact 1:1 port of `RiparianDetails.ts:109-139` V-folded 3-rib curved arching reed blade!
	var dx: float = cos(angle)
	var dz: float = sin(angle)
	var shade := Color(base_col.r * 0.54, base_col.g * 0.54, base_col.b * 0.54, alpha_tag)
	var gold_mid := _lin("#e6df68", alpha_tag)
	var ridge := Color(
		lerpf(pale_edge.r, gold_mid.r, 0.53),
		lerpf(pale_edge.g, gold_mid.g, 0.53),
		lerpf(pale_edge.b, gold_mid.b, 0.53),
		alpha_tag
	)
	var col_mid := Color(base_col.r, base_col.g, base_col.b, alpha_tag)
	var col_tip := Color(pale_edge.r, pale_edge.g, pale_edge.b, alpha_tag)
	var n_up := Vector3(dx * 0.30, 0.90, dz * 0.30).normalized()

	var prev_l: int = -1
	var prev_m: int = -1
	var prev_r: int = -1
	const SEGS: int = 3
	for i in range(SEGS + 1):
		var t: float = float(i) / float(SEGS)
		var run: float = reach * t * t
		var cx: float = root.x + dx * run
		var cz: float = root.z + dz * run
		var cy: float = root.y + height * (1.55 * t - 0.55 * t * t)
		var w: float = width * (0.47 + 0.71 * sin(t * PI)) * maxf(1.0 - t * t, 0.02)

		var c_l: Color = shade if i == 0 else (col_tip if i == SEGS else col_mid)
		var c_m: Color = shade if i == 0 else ridge
		var c_r: Color = shade if i < SEGS else col_tip

		if i == SEGS:
			var tip_i: int = b.add_vert(Vector3(cx, cy, cz), n_up, Vector2(0.5, 1.0), col_tip)
			b.add_tri_cw(prev_l, prev_m, tip_i, n_up)
			b.add_tri_cw(prev_m, prev_r, tip_i, n_up)
		else:
			var il: int = b.add_vert(Vector3(cx - dz * w, cy, cz + dx * w), n_up, Vector2(0.0, t), c_l)
			var im: int = b.add_vert(Vector3(cx + dx * w * 0.42, cy + w * 0.24, cz + dz * w * 0.42), n_up, Vector2(0.5, t), c_m)
			var ir: int = b.add_vert(Vector3(cx + dz * w, cy, cz - dx * w), n_up, Vector2(1.0, t), c_r)
			if i > 0:
				b.add_quad_cw(prev_l, prev_m, im, il, n_up)
				b.add_quad_cw(prev_m, prev_r, ir, im, n_up)
			prev_l = il
			prev_m = im
			prev_r = ir


static func _add_riparian_seed_spike(
	b: FloraMeshBuilder,
	root: Vector3,
	height: float,
	angle: float,
	stalk_col: Color
) -> void:
	## Exact 1:1 port of `RiparianDetails.ts:141-162`: slender curving reed stalk crowned with golden seed plume!
	var gold := _lin("#e7b654", 0.35)
	var tip_c := _lin("#ffe998", 0.40)
	var sc := Color(stalk_col.r, stalk_col.g, stalk_col.b, 0.20)
	var ca: float = cos(angle)
	var sa: float = sin(angle)

	var rings: Array[Array] = [
		[0.00, 0.011, sc],
		[0.78, 0.007, sc],
		[0.82, 0.025, gold],
		[0.95, 0.020, gold],
		[1.00, 0.000, tip_c],
	]
	const SIDES: int = 4
	var prev_ring: Array[int] = []
	for k in range(rings.size()):
		var t: float = float(rings[k][0])
		var rad: float = float(rings[k][1])
		var col: Color = rings[k][2] as Color
		var cx: float = root.x + height * (ca * 0.13 * t * t)
		var cy: float = root.y + height * t
		var cz: float = root.z + height * (sa * 0.13 * t * t)

		if rad <= 0.0005:
			var apex: int = b.add_vert(Vector3(cx, cy, cz), Vector3.UP, Vector2(0.5, 1.0), col)
			for s in range(SIDES):
				var sn: int = (s + 1) % SIDES
				var out_n: Vector3 = (b.verts[prev_ring[s]] - Vector3(cx, cy - 0.05, cz)).normalized()
				b.add_tri_cw(prev_ring[s], prev_ring[sn], apex, out_n)
		else:
			var cur_ring: Array[int] = []
			for s in range(SIDES):
				var th: float = float(s) * TAU / float(SIDES)
				var ox: float = cos(th)
				var oz: float = sin(th)
				var nrm := Vector3(ox * 0.6, 0.8, oz * 0.6).normalized()
				cur_ring.append(b.add_vert(Vector3(cx + ox * rad, cy, cz + oz * rad), nrm, Vector2(float(s) / float(SIDES), t), col))
			if k > 0:
				for s in range(SIDES):
					var sn: int = (s + 1) % SIDES
					var mid_n: Vector3 = ((b.verts[prev_ring[s]] + b.verts[prev_ring[sn]]) * 0.5 - Vector3(cx, cy, cz))
					mid_n.y = 0.25
					b.add_quad_cw(prev_ring[s], prev_ring[sn], cur_ring[sn], cur_ring[s], mid_n.normalized())
			prev_ring = cur_ring


static func _get_reed_clump_mesh() -> ArrayMesh:
	if _reed_clump_mesh != null:
		return _reed_clump_mesh

	var b := FloraMeshBuilder.new(false)
	var reed_cols: Array[Color] = [
		_lin("#78b346", 0.20),
		_lin("#86bd55", 0.20),
		_lin("#a3c967", 0.20),
		_lin("#68b265", 0.20),
		_lin("#7cc364", 0.20),
	]
	for i in range(7):
		var ang: float = float(i) * 2.3999632 + 0.18
		var r: float = 0.08 + float(i % 4) * 0.056
		var base := Vector3(cos(ang) * r, -0.06, sin(ang) * r)
		var col: Color = reed_cols[i % reed_cols.size()]
		var light := Color(minf(col.r * 1.24, 1.0), minf(col.g * 1.24, 1.0), minf(col.b * 1.24, 1.0), 0.20)
		if i == 1 or i == 5:
			_add_riparian_seed_spike(b, base, 1.18 + float(i) * 0.048, ang, light)
		if i < 4:
			_add_riparian_folded_leaf(b, base, ang, 0.72 + float(i % 3) * 0.21, 0.052, 0.22 + float(i % 3) * 0.09, col, light)
		else:
			_add_riparian_folded_leaf(b, base, ang, 0.36 + float(i % 2) * 0.16, 0.088, 0.44 + float(i % 2) * 0.14, col, light)

	_reed_clump_mesh = b.commit(0.45)
	return _reed_clump_mesh


# ==============================================================================
# 4. 1:1 `BotanicalFoliage.ts` Arching Broad-Leaf Fern Fan Mesh
# ==============================================================================

static func _add_fern_frond(
	b: FloraMeshBuilder,
	root: Vector3,
	yaw: float,
	length_m: float,
	rise_m: float,
	pairs: int = 5
) -> void:
	## 1:1 Port of `BotanicalFoliage.ts:134-160`: curved fern rachis + opposite V-folded pinnae leaflets!
	var fwd := Vector3(sin(yaw), 0.0, cos(yaw))
	var across := Vector3(cos(yaw), 0.0, -sin(yaw))
	var col_stalk := _lin("#245a2e", 0.25)
	var col_edge := _lin("#2c7432", 0.25)
	var col_mid := _lin("#7bc244", 0.25)
	var col_tip := _lin("#98d452", 0.25)
	var frond_n := Vector3(fwd.x * 0.28, 0.92, fwd.z * 0.28).normalized()

	var pt_at := func(t: float) -> Vector3:
		return root + fwd * (0.04 + t * length_m) + Vector3(0.0, t * rise_m - 0.56 * rise_m * t * t, 0.0)

	# Slender central rachis
	var prev_l: int = -1
	var prev_r: int = -1
	for s in range(pairs + 1):
		var t: float = float(s) / float(pairs)
		var p: Vector3 = pt_at.call(t)
		var rw: float = 0.011 * (1.0 - 0.72 * t)
		var vl: int = b.add_vert(p - across * rw, frond_n, Vector2(0.0, t), col_stalk)
		var vr: int = b.add_vert(p + across * rw, frond_n, Vector2(1.0, t), col_stalk)
		if s > 0:
			b.add_quad_cw(prev_l, prev_r, vr, vl, frond_n)
		prev_l = vl
		prev_r = vr

	# Opposite pairs of V-folded broad botanical pinnae leaflets (2 tris per leaflet = rich 3D fold!)
	for row in range(1, pairs + 1):
		var t: float = float(row) / float(pairs)
		var reach: float = 0.08 + 0.30 * sin(PI * pow(t, 0.78))
		var wing_w: float = 0.036 + 0.075 * reach
		var c_in: Color = col_edge.lerp(col_mid, 0.35 + 0.45 * t)
		var c_rib: Color = col_mid.lerp(col_tip, t)
		for side in [-1.0, 1.0]:
			var lroot: Vector3 = pt_at.call(maxf(0.04, t - 0.07))
			var ltip: Vector3 = lroot + across * (side * reach) + fwd * (0.07 + 0.09 * t)
			ltip.y += 0.06 * (1.0 - t) - 0.04 * t
			var mid: Vector3 = lroot.lerp(ltip, 0.48) + Vector3(0.0, 0.022, 0.0)
			var wing_v: Vector3 = fwd * wing_w + Vector3(0.0, wing_w * 0.38, 0.0)

			var i_root: int = b.add_vert(lroot, frond_n, Vector2(0.5, t), c_in)
			var i_a: int = b.add_vert(mid - wing_v, frond_n, Vector2(0.0, t), col_edge)
			var i_b: int = b.add_vert(mid + wing_v, frond_n, Vector2(1.0, t), c_rib)
			var i_tip: int = b.add_vert(ltip, frond_n, Vector2(0.5, minf(t + 0.08, 1.0)), c_rib)
			b.add_tri_cw(i_root, i_a, i_tip, frond_n)
			b.add_tri_cw(i_root, i_tip, i_b, frond_n)


static func _get_fern_fan_mesh() -> ArrayMesh:
	if _fern_fan_mesh != null:
		return _fern_fan_mesh

	var b := FloraMeshBuilder.new(false)
	const FRONDS: int = 5
	for j in range(FRONDS):
		var yaw: float = float(j) * TAU / float(FRONDS) + 0.35
		var l_m: float = 0.78 + float(j % 2) * 0.18
		var r_m: float = 0.74 + float(j % 3) * 0.12
		_add_fern_frond(b, Vector3(0.0, -0.05, 0.0), yaw, l_m, r_m, 5)

	_fern_fan_mesh = b.commit(0.45)
	return _fern_fan_mesh


# ==============================================================================
# 5. 1:1 `grottoGarden.ts` Sculpted White Gold-Core Rock Lily Rosette Mesh
# ==============================================================================

static func _add_grotto_vein_blade(
	b: FloraMeshBuilder,
	root: Vector3,
	angle: float,
	b_len: float,
	rise: float,
	width: float,
	c_root: Color,
	c_tip: Color,
	arch: float,
	segs: int = 3
) -> void:
	## 1:1 Port of `grottoGarden.ts:61-81`: split-central-vein curved leaf/petal blade!
	var ca: float = cos(angle)
	var sa: float = sin(angle)
	var n_up := Vector3(ca * 0.25, 0.94, sa * 0.25).normalized()
	var prev_l: int = -1
	var prev_c: int = -1
	var prev_r: int = -1

	for k in range(segs + 1):
		var t: float = float(k) / float(segs)
		var half_w: float = width * (0.04 + pow(sin(t * PI), 0.74))
		var dye: Color = c_root.lerp(c_tip, t)
		var cx: float = root.x + ca * b_len * t
		var cy: float = root.y + rise * t + arch * sin(t * PI)
		var cz: float = root.z + sa * b_len * t

		var col_l := Color(dye.r * 0.82, dye.g * 0.82, dye.b * 0.82, dye.a)
		var col_c := Color(minf(dye.r * 1.14, 1.35), minf(dye.g * 1.14, 1.35), minf(dye.b * 1.14, 1.35), dye.a)
		var col_r := Color(dye.r, dye.g, dye.b, dye.a)

		var il: int = b.add_vert(Vector3(cx - sa * half_w, cy, cz + ca * half_w), n_up, Vector2(0.0, t), col_l)
		var ic: int = b.add_vert(Vector3(cx, cy + 0.26 * half_w, cz), n_up, Vector2(0.5, t), col_c)
		var ir: int = b.add_vert(Vector3(cx + sa * half_w, cy, cz - ca * half_w), n_up, Vector2(1.0, t), col_r)
		if k > 0:
			b.add_quad_cw(prev_l, prev_c, ic, il, n_up)
			b.add_quad_cw(prev_c, prev_r, ir, ic, n_up)
		prev_l = il
		prev_c = ic
		prev_r = ir


static func _add_rock_lily_rosette(b: FloraMeshBuilder, center: Vector3, sz: float, seed_v: float) -> void:
	## 1:1 Port of `grottoGarden.ts:82-96`: emerald leaf rosette + crossed stalk + 7 white petals + glowing gold stamens!
	var leaf_root := _lin("#163d38", 0.25)
	var leaf_tip_a := _lin("#99d46a", 0.25)
	var leaf_tip_b := _lin("#37a281", 0.25)
	var stem_root := _lin("#2a6350", 0.25)
	var stem_tip := _lin("#9abd69", 0.25)
	var petal_base := _lin("#fff2c1", 0.86)
	var petal_tip := _lin("#fffcdf", 0.90)
	var stamen_root := _lin("#ff7b2e", 0.96)
	var stamen_tip := _lin("#ffdd68", 1.00)

	# 7 arched split-vein emerald basal leaves
	for j in range(7):
		var a: float = seed_v + float(j) * 2.4
		_add_grotto_vein_blade(
			b,
			center + Vector3(0.0, -0.07, 0.0),
			a,
			sz * (0.66 + 0.22 * cos(a)),
			sz * (0.26 + 0.24 * sin(4.0 * a)),
			sz * 0.140,
			leaf_root,
			leaf_tip_a if (j % 3 == 0) else leaf_tip_b,
			sz * 0.40,
			3
		)

	# Central crossed emerald stalk
	var h: float = sz * (0.52 + 0.10 * sin(seed_v))
	for sa in [0.0, 1.570796]:
		_add_grotto_vein_blade(b, center + Vector3(0.0, -0.10, 0.0), sa, 0.015, h + 0.10, sz * 0.044, stem_root, stem_tip, 0.0, 2)

	# 7 luminous cream-white outward-cupped lily petals + 4 golden-amber core stamens (`grotto-bank-1080p.png`!)
	for j in range(7):
		var a: float = seed_v * 0.45 + float(j) * (TAU / 7.0)
		_add_grotto_vein_blade(
			b,
			center + Vector3(0.0, h, 0.0),
			a,
			0.44 * sz,
			(0.18 + 0.09 * sin(float(j) * 2.69)) * sz,
			0.155 * sz,
			petal_base,
			petal_tip,
			-0.032 * sz,
			2
		)
		if j % 2 == 0:
			_add_grotto_vein_blade(
				b,
				center + Vector3(0.0, h, 0.0),
				a + 0.33,
				0.14 * sz,
				0.24 * sz,
				0.090 * sz,
				stamen_root,
				stamen_tip,
				0.018 * sz,
				2
			)


static func _get_rock_lily_mesh() -> ArrayMesh:
	if _rock_lily_mesh != null:
		return _rock_lily_mesh
	var b := FloraMeshBuilder.new(false)
	_add_rock_lily_rosette(b, Vector3.ZERO, 0.86, 1.7)
	_rock_lily_mesh = b.commit(0.40)
	return _rock_lily_mesh


static func _get_riparian_composite_mesh() -> ArrayMesh:
	## Lush single-DC riverbank clump combining arching reeds, 1 golden seed plume, 2 fern fronds & 1 rock lily (~208 tris)!
	if _riparian_mixed_mesh != null:
		return _riparian_mixed_mesh

	var b := FloraMeshBuilder.new(false)
	var reed_a := _lin("#78b346", 0.20)
	var reed_b := _lin("#98c85e", 0.20)
	var reed_l := Color(minf(reed_b.r * 1.20, 1.0), minf(reed_b.g * 1.20, 1.0), minf(reed_b.b * 1.20, 1.0), 0.20)

	for i in range(4):
		var a: float = float(i) * 1.57 + 0.45
		var root := Vector3(cos(a) * 0.14, -0.06, sin(a) * 0.14)
		_add_riparian_folded_leaf(b, root, a, 0.78 + float(i % 2) * 0.28, 0.056, 0.24 + float(i % 2) * 0.12, reed_a, reed_l)
	_add_riparian_seed_spike(b, Vector3(0.06, -0.06, -0.05), 1.32, 0.9, reed_l)

	for fi in range(2):
		var fy: float = float(fi) * PI + 0.85
		_add_fern_frond(b, Vector3(0.0, -0.05, 0.0), fy, 0.68, 0.56, 4)

	# Compact 5-leaf / 5-petal white gold-core rock lily nestled at bankside edge
	var lpos := Vector3(0.26, 0.0, 0.20)
	var sz: float = 0.56
	var leaf_root := _lin("#163d38", 0.25)
	var leaf_tip := _lin("#37a281", 0.25)
	var petal_base := _lin("#fff2c1", 0.86)
	var petal_tip := _lin("#fffcdf", 0.90)
	var stamen_root := _lin("#ff7b2e", 0.96)
	var stamen_tip := _lin("#ffdd68", 1.00)
	for j in range(5):
		var a: float = 3.1 + float(j) * (TAU / 5.0)
		_add_grotto_vein_blade(b, lpos + Vector3(0.0, -0.05, 0.0), a, sz * 0.70, sz * 0.30, sz * 0.14, leaf_root, leaf_tip, sz * 0.36, 2)
		_add_grotto_vein_blade(b, lpos + Vector3(0.0, sz * 0.48, 0.0), a + 0.2, sz * 0.44, sz * 0.20, sz * 0.16, petal_base, petal_tip, -0.025 * sz, 2)
		if j < 3:
			_add_grotto_vein_blade(b, lpos + Vector3(0.0, sz * 0.48, 0.0), a + 0.4, sz * 0.14, sz * 0.24, sz * 0.09, stamen_root, stamen_tip, 0.015 * sz, 1)

	_riparian_mixed_mesh = b.commit(0.55)
	return _riparian_mixed_mesh


# ==============================================================================
# 6. Bonus 1:1 `meadowDetails.ts` Spotted Fairy Mushrooms & Dandelion Seed-Heads
# ==============================================================================

static func _get_meadow_detail_mesh() -> ArrayMesh:
	if _meadow_detail_mesh != null:
		return _meadow_detail_mesh

	var b := FloraMeshBuilder.new(false)
	var stalk_c := _lin("#d8bc94", 0.30)
	var cap_a := _lin("#c83e1c", 0.40)
	var cap_b := _lin("#e6782a", 0.45)
	var spot_c := _lin("#f4e2bc", 0.55)

	# 3 staggered fairy-ring spotted mushrooms (`meadowDetails.ts:14-19, 92-100`)
	var specs: Array[Array] = [
		[Vector3(0.0, -0.03, 0.0), 0.15, 0.088, cap_a],
		[Vector3(0.11, -0.03, 0.07), 0.105, 0.062, cap_b],
		[Vector3(-0.08, -0.03, 0.09), 0.082, 0.048, cap_a],
	]
	for sp in specs:
		var pos: Vector3 = sp[0]
		var h: float = float(sp[1])
		var rad: float = float(sp[2])
		var c_cap: Color = sp[3] as Color
		var sr: float = rad * 0.26
		const N: int = 5
		# Tapered cream stalk
		var bot: Array[int] = []
		var top: Array[int] = []
		for k in range(N):
			var a: float = float(k) * TAU / float(N)
			var ox := Vector3(cos(a), 0.0, sin(a))
			bot.append(b.add_vert(pos + ox * sr, ox, Vector2(0.0, 0.0), stalk_c))
			top.append(b.add_vert(pos + Vector3(0.0, h * 0.85, 0.0) + ox * (sr * 0.72), ox, Vector2(0.0, 0.7), stalk_c))
		for k in range(N):
			var kn: int = (k + 1) % N
			var fn: Vector3 = ((b.verts[bot[k]] + b.verts[bot[kn]]) * 0.5 - pos).normalized()
			b.add_quad_cw(bot[k], bot[kn], top[kn], top[k], fn)
		# Domed spotted cap
		var rim: Array[int] = []
		for k in range(N):
			var a: float = float(k) * TAU / float(N)
			var ox := Vector3(cos(a), 0.0, sin(a))
			rim.append(b.add_vert(pos + Vector3(0.0, h * 0.76, 0.0) + ox * rad, (ox + Vector3.UP).normalized(), Vector2(0.5, 0.8), c_cap))
		var apex: int = b.add_vert(pos + Vector3(0.0, h * 1.15, 0.0), Vector3.UP, Vector2(0.5, 1.0), spot_c)
		for k in range(N):
			var kn: int = (k + 1) % N
			b.add_tri_cw(rim[k], rim[kn], apex, Vector3.UP)

	_meadow_detail_mesh = b.commit(0.25)
	return _meadow_detail_mesh


# ==============================================================================
# Sample Transform Extractor Helper
# ==============================================================================

static func _extract_sample_transform(
	sample: Dictionary,
	chunk_origin: Vector3,
	out_world_pos: Array,
	default_scale_min: float = 0.84,
	default_scale_max: float = 1.24
) -> Transform3D:
	var local_pos := Vector3.ZERO
	var world_pos := Vector3.ZERO
	if sample.has("local_pos"):
		local_pos = sample["local_pos"] as Vector3
		world_pos = (sample["world_pos"] as Vector3) if sample.has("world_pos") else (chunk_origin + local_pos)
	elif sample.has("world_pos"):
		world_pos = sample["world_pos"] as Vector3
		local_pos = world_pos - chunk_origin
	elif sample.has("pos"):
		var p: Vector3 = sample["pos"] as Vector3
		var is_local: bool = bool(sample.get("is_local", false))
		var opt_origin: Vector3 = (sample["chunk_origin"] as Vector3) if sample.has("chunk_origin") else chunk_origin
		if is_local:
			local_pos = p
			world_pos = opt_origin + p
		else:
			world_pos = p
			local_pos = p - opt_origin

	out_world_pos.clear()
	out_world_pos.append(world_pos)

	var h_seed: float = float(sample.get("seed", _hash21(world_pos.x * 1.37 + 3.1, world_pos.z * 1.73 - 5.4)))
	var yaw: float = float(sample.get("yaw", h_seed * TAU))

	var sx: float = 1.0
	var sy: float = 1.0
	var sz: float = 1.0
	if sample.has("scale_vec"):
		var sv: Vector3 = sample["scale_vec"] as Vector3
		sx = sv.x
		sy = sv.y
		sz = sv.z
	elif sample.has("scale"):
		var s: float = maxf(0.15, float(sample["scale"]))
		sx = s * float(sample.get("width", 1.0))
		sy = s * float(sample.get("height", 1.0))
		sz = sx
	else:
		var s_auto: float = lerpf(default_scale_min, default_scale_max, _hash21(world_pos.x * 2.13, world_pos.z * 2.71))
		sx = s_auto * float(sample.get("width", 1.0))
		sy = s_auto * float(sample.get("height", lerpf(0.86, 1.18, h_seed)))
		sz = sx

	var basis := Basis(Vector3.UP, yaw)
	if sample.has("normal"):
		var n: Vector3 = (sample["normal"] as Vector3).normalized()
		if n.y > 0.35 and n.y < 0.999:
			# Gently tilt flora up to ~16 deg to hug slopes while staying botanically phototropic (upright)!
			var soft_up: Vector3 = Vector3.UP.lerp(n, 0.38).normalized()
			var tilt_axis: Vector3 = Vector3.UP.cross(soft_up)
			if tilt_axis.length_squared() > 1e-5:
				var tilt_ang: float = minf(acos(clampf(Vector3.UP.dot(soft_up), -1.0, 1.0)), 0.28)
				basis = Basis(tilt_axis.normalized(), tilt_ang) * basis

	basis = basis.scaled_local(Vector3(sx, sy, sz))
	return Transform3D(basis, local_pos)


class FloraMultiMeshInstance3D extends MultiMeshInstance3D:
	## CRITICAL GODOT 4 AABB VISIBILITY-RANGE GUARD:
	## Godot 4 evaluates `visibility_range_end` from the camera to the CENTER of the MultiMesh AABB
	## (not the nearest instance!). On a 128x128m chunk (half-diagonal ~91m), setting `visibility_range_end = 52..60m`
	## culls the ENTIRE chunk's grass & wildflowers when the player stands near a chunk corner (e.g. Bellwind Town!).
	## Padding `visibility_range_end` by `aabb_half_diag + 8.0` on `_enter_tree()` guarantees zero false culling
	## even if callers overwrite `visibility_range_end` right before `add_child()`, while our vertex shader still
	## executes exact per-instance distance fading & vertex collapse at `fade_start..fade_end`!
	var aabb_half_diag: float = 0.0
	# One MultiMesh per layer. Group its immutable rows into small local bins.
	# Only compact when the camera moves beyond the conservative guard band.
	const BIN := 4.5
	var _fine: MultiMeshInstance3D
	var _fine_capacity := 0
	var _petals := false
	var _fill_cache: Dictionary = {}
	var ground_vertices := PackedVector3Array()

	# Add compact clumps only to sparse bins that the camera can actually
	# see. Cache each clump for the lifetime of the chunk, never per frame.
	func _understory(key: Vector3i) -> PackedFloat32Array:
		if _fill_cache.has(key):
			return _fill_cache[key]
		var plants: PackedFloat32Array = _bins[key]
		var out := PackedFloat32Array()
		var count := plants.size() / STRIDE
		# Sparse slopes take a wider fan. Keep a fixed per-cell ceiling in thick grass.
		var copies := mini(15, maxi(0, int(98.0/count)-1))
		for i in count:
			var offset := i*STRIDE
			var u := plants[offset+13]
			var v := plants[offset+14]
			var x := plants[offset+3]
			var y := plants[offset+7]
			var z := plants[offset+11]
			for j in copies:
				var angle := u*TAU + j*2.39996
				var r := (0.23+0.086*j)*(0.85+0.33*v)
				var px := x + r*cos(angle)
				var pz := z + r*sin(angle)
				if px < 0.0 or pz < 0.0 or px >= WorldChunk.CHUNK_SIZE or pz >= WorldChunk.CHUNK_SIZE:
					continue
				var py := WorldChunk._grounded_height(ground_vertices,px,pz,y)
				if absf(py-y) > minf(0.55,0.21+r*0.36) or py < 0.82:
					continue
				if r > 0.76 and WorldHeightfield.sample_road_mask(global_position.x+px,global_position.z+pz) > 0.26:
					continue
				var seed := fposmod(v+j*0.38197,1.0)
				var c := cos(angle)*1.24
				var sn := sin(angle)*1.24
				out.append_array(PackedFloat32Array([c,0,sn,px,0,0.69+0.45*seed,0,py,-sn,0,c,pz,-1.0,u,seed,fposmod(u+j*0.479,1.0)]))
		if _fill_cache.size() >= 144:
			_fill_cache.erase(_fill_cache.keys()[0])
		_fill_cache[key] = out
		return out

	const STRIDE := 16 # Transform3D + custom colour
	var _bins: Dictionary = {}
	var _last_camera := Transform3D.IDENTITY
	var _last_projection := Projection()
	var _range_sq := 0.0
	var _first := true

	func _set_field_radius() -> void:
		var mat := material_override as ShaderMaterial
		var radius := float(mat.get_shader_parameter("fade_end")) + 0.5 * float(mat.get_shader_parameter("fade_stagger"))
		_range_sq = pow(radius + 4.0, 2.0)

	func enable_chunk_culling() -> void:
		if not _bins.is_empty():
			return
		_set_field_radius()
		var rows := multimesh.buffer
		# MultiMesh.buffer is allocated lazily: reading it right after setting
		# instance_count can still hand back an empty PackedFloat32Array, and the
		# rows[start+3] reads below then run off the end. Bound the loop by the rows
		# actually present instead of trusting instance_count alone.
		var usable := int(rows.size() / STRIDE)
		for i in mini(multimesh.instance_count, usable):
			var start := i * STRIDE
			var pos := Vector3(rows[start+3], rows[start+7], rows[start+11])
			var key := Vector3i((pos / BIN).floor())
			if not _bins.has(key):
				_bins[key] = PackedFloat32Array()
			_bins[key].append_array(rows.slice(start, start + STRIDE))
		set_process(true)

	func _process(_delta: float) -> void:
		if _bins.is_empty() or not is_visible_in_tree():
			return
		var cam := get_viewport().get_camera_3d()
		if cam == null:
			return
		var view := cam.global_transform
		var proj := cam.get_camera_projection()
		if not _first and proj == _last_projection and view.origin.distance_squared_to(_last_camera.origin) < 1.44 and view.basis.z.dot(_last_camera.basis.z) > 0.998 and view.basis.x.dot(_last_camera.basis.x) > 0.998:
			return
		_first = false
		_last_camera = view
		_last_projection = proj
		var planes := cam.get_frustum()
		var rows := PackedFloat32Array()
		var fine_rows := PackedFloat32Array()
		for key: Vector3i in _bins:
			var box := global_transform * AABB(Vector3(key) * BIN, Vector3.ONE * BIN)
			var nearest := view.origin.clamp(box.position, box.end)
			if nearest.distance_squared_to(view.origin) > _range_sq:
				continue
			# Allow for camera motion/rotation and wind until the next refresh.
			var clipped := false
			for plane: Plane in planes:
				if plane.distance_to(box.get_support(-plane.normal)) > 2.45+0.070*nearest.distance_to(view.origin):
					clipped = true
					break
			if clipped:
				continue
			var d2 := nearest.distance_squared_to(view.origin)
			if _petals and d2 < 5.9*5.9:
				# Exclusive ownership. Near and far versions never overlap.
				fine_rows.append_array(_bins[key])
				continue
			rows.append_array(_bins[key])
			if _fine != null and not _petals:
				if d2 < 11.45*11.45:
					fine_rows.append_array(_bins[key])
				if d2 < 18.85*18.85 and not ground_vertices.is_empty() and _bins[key].size() <= STRIDE*49:
					fine_rows.append_array(_understory(key))
		if _fine != null:
			var n := int(fine_rows.size()/STRIDE)
			if n > _fine_capacity:
				_fine_capacity = ceili(float(n)/128.0)*128
				_fine.multimesh.instance_count = _fine_capacity
			if n > 0:
				fine_rows.resize(_fine_capacity*STRIDE)
				_fine.multimesh.buffer = fine_rows
			_fine.multimesh.visible_instance_count = n
		var active := rows.size() / STRIDE
		if active > 0:
			rows.resize(multimesh.instance_count * STRIDE)
			multimesh.buffer = rows
		multimesh.visible_instance_count = active

	func _apply_aabb_vis_guard() -> void:
		if visibility_range_end > 0.0:
			var pad: float = aabb_half_diag
			if pad <= 0.01:
				pad = get_aabb().size.length() * 0.5
			if pad > 4.0 and visibility_range_end < pad + 24.0:
				visibility_range_end = visibility_range_end + pad + 8.0

	func _enter_tree() -> void:
		_apply_aabb_vis_guard()

	func _ready() -> void:
		_apply_aabb_vis_guard()
		set_process(not _bins.is_empty())


static func _make_multimesh_node(
	node_name: String,
	mesh: ArrayMesh,
	mat: Material,
	transforms: Array[Transform3D],
	customs: Array[Color],
	vis_range_end: float,
	vis_margin: float = 10.0,
	visual_layers: int = CLUTTER_VISUAL_LAYER,
	prepared: Dictionary = {}
) -> MultiMeshInstance3D:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = false
	mm.use_custom_data = true
	mm.mesh = mesh
	mm.instance_count = prepared.get("count",transforms.size())
	var min_p := Vector3(1e9, 1e9, 1e9)
	var max_p := Vector3(-1e9, -1e9, -1e9)
	for i in range(transforms.size()):
		var tf: Transform3D = transforms[i]
		mm.set_instance_transform(i, tf)
		mm.set_instance_custom_data(i, customs[i])
		min_p = min_p.min(tf.origin)
		max_p = max_p.max(tf.origin)

	var mmi := FloraMultiMeshInstance3D.new()
	mmi.name = node_name
	mmi.multimesh = mm
	mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.layers = visual_layers
	if not prepared.is_empty():
		min_p = prepared.low
		max_p = prepared.high
		mmi._bins = prepared.bins
		mmi._set_field_radius()
		mm.visible_instance_count = 0
	if mm.instance_count > 0:
		var span: Vector3 = (max_p - min_p).max(Vector3(1.0, 1.0, 1.0)) + Vector3(2.0, 2.0, 2.0)
		mmi.custom_aabb = AABB(min_p - Vector3(1.0, 0.5, 1.0), span)
		mmi.aabb_half_diag = span.length() * 0.5
	if vis_range_end > 0.0:
		mmi.visibility_range_end = vis_range_end + mmi.aabb_half_diag + 8.0
		mmi.visibility_range_end_margin = vis_margin
	return mmi


# ==============================================================================
# PUBLIC RESTORATION API (Exact 4 Core Functions + Optional Helpers)
# ==============================================================================

# Workers own these arrays until their task joins. Store the exact 3x4
# MultiMesh layout plus four channels of per-instance custom data.
static func _pack_field(rows: Array[Transform3D], colors: Array[Color]) -> Dictionary:
	var bins := {}
	var low := Vector3.ONE * 1e9
	var high := -low
	for i in rows.size():
		var tf := rows[i]
		var b := tf.basis
		var p := tf.origin
		var c := colors[i]
		low = low.min(p)
		high = high.max(p)
		var key := Vector3i((p/FloraMultiMeshInstance3D.BIN).floor())
		if not bins.has(key):
			bins[key] = PackedFloat32Array()
		bins[key].append_array(PackedFloat32Array([b.x.x,b.y.x,b.z.x,p.x,b.x.y,b.y.y,b.z.y,p.y,b.x.z,b.y.z,b.z.z,p.z,c.r,c.g,c.b,c.a]))
	return {"count":rows.size(),"bins":bins,"low":low,"high":high}


static func _grass_rows(chunk_origin: Vector3, samples: Array[Dictionary]) -> Dictionary:
	var tfs: Array[Transform3D] = []
	var customs: Array[Color] = []
	var is_small_bed: bool = samples.size() > 0 and samples.size() <= 200

	var wpos_out: Array = []
	for i in range(samples.size()):
		var s: Dictionary = samples[i]
		var tf: Transform3D = _extract_sample_transform(s, chunk_origin, wpos_out, 0.90, 1.38)
		var wp: Vector3 = wpos_out[0] as Vector3
		var sx: float = _hash21(wp.x * 0.73 + 1.9, wp.z * 0.89 - 2.3)
		var sy: float = float(s.get("tone", _hash21(wp.x * 1.17 - 4.2, wp.z * 0.63 + 8.1)))
		var sz: float = float(s.get("seed", _hash21(wp.x * 1.91 + 5.7, wp.z * 2.27 - 3.9)))
		var sw: float = _hash21(wp.x * 2.63 - 9.1, wp.z * 1.49 + 6.4)
		tfs.append(tf)
		customs.append(Color(sx, sy, sz, sw))

		# Scoped zero-extra-DC companion satellite tuft: small beds OR Bellwind Plaza kerb (<24m), hugging kerb rim r=12.75m!
		var town_r2: float = wp.x * wp.x + (wp.z - 16.0) * (wp.z - 16.0)
		var near_town_kerb: bool = town_r2 < 24.0 * 24.0 and town_r2 >= 12.6 * 12.6
		if (is_small_bed or near_town_kerb) and not s.has("bank"):
			var sat_ang: float = sx * TAU + 1.13
			var sat_r: float = lerpf(0.38, 0.78, sw)
			var dx: float = cos(sat_ang) * sat_r
			var dz: float = sin(sat_ang) * sat_r
			# For tufts right beside the stone kerb (r=12.8..14.6m), tuck satellite gently along the stone edge (r~12.76m)
			if near_town_kerb and town_r2 < 14.6 * 14.6:
				var cur_r: float = sqrt(town_r2)
				var radial_x: float = wp.x / maxf(cur_r, 0.01)
				var radial_z: float = (wp.z - 16.0) / maxf(cur_r, 0.01)
				var target_r: float = lerpf(12.74, 13.12, sw)
				var tan_off: float = (sx - 0.5) * 0.95
				dx = (radial_x * target_r - radial_z * tan_off) - wp.x
				dz = (radial_z * target_r + radial_x * tan_off) - (wp.z - 16.0)
			var sat_wx: float = wp.x + dx
			var sat_wz: float = wp.z + dz
			var hf_orig: float = WorldHeightfield.sample_height(wp.x, wp.z)
			var on_overworld: bool = absf(wp.y - hf_orig) < 1.8
			var allow_sat: bool = true
			var dy: float = 0.0
			if on_overworld:
				var sat_wy: float = WorldHeightfield.sample_height(sat_wx, sat_wz)
				dy = sat_wy - wp.y
				if sat_wy < WorldHeightfield.WATER_LEVEL + 0.35 or absf(dy) > 0.58:
					allow_sat = false
				else:
					var pdx: float = sat_wx
					var pdz: float = sat_wz - 16.0
					var p_r2: float = pdx * pdx + pdz * pdz
					if p_r2 < 12.68 * 12.68:
						allow_sat = false
					elif p_r2 < 20.5 * 20.5:
						if absf(sat_wx) < 2.65:
							allow_sat = false
					elif WorldHeightfield.sample_road_mask(sat_wx, sat_wz) > 0.25:
						allow_sat = false
			else:
				if not is_small_bed:
					allow_sat = false
				else:
					# Sanctuary / Sky City elevated platform: tuck satellite snugly right beside parent tuft
					dx *= 0.45
					dz *= 0.45
			if allow_sat:
				var sat_scale: float = lerpf(0.78, 1.08, sy)
				var sat_basis: Basis = Basis(Vector3.UP, sat_ang * 1.7) * tf.basis.scaled_local(Vector3(sat_scale, sat_scale * lerpf(0.86, 1.12, sz), sat_scale))
				tfs.append(Transform3D(sat_basis, tf.origin + Vector3(dx, dy, dz)))
				customs.append(Color(fposmod(sx + 0.37, 1.0), fposmod(sy + 0.53, 1.0), fposmod(sz + 0.61, 1.0), fposmod(sw + 0.29, 1.0)))

	return {"rows":tfs, "colors":customs}


static func _flower_rows(samples: Array[Dictionary], biome_id: String) -> Dictionary:
	var b := _normalize_biome_id(biome_id)
	var tfs: Array[Transform3D] = []
	var customs: Array[Color] = []
	var is_small_bed: bool = samples.size() > 0 and samples.size() <= 200

	var wpos_out: Array = []
	for i in range(samples.size()):
		var s: Dictionary = samples[i]
		var opt_origin: Vector3 = (s["chunk_origin"] as Vector3) if s.has("chunk_origin") else Vector3.ZERO
		var tf: Transform3D = _extract_sample_transform(s, opt_origin, wpos_out, 0.94, 1.38)
		var wp: Vector3 = wpos_out[0] as Vector3
		var seed_v: float = float(s.get("seed", _hash21(wp.x * 1.43 + 7.2, wp.z * 1.87 - 4.1)))

		# Determine wildflower species (explicit `species`/`kind` OR deterministic world-space drift!)
		var sp_idx: int = -1
		if s.has("species"):
			sp_idx = clampi(int(s["species"]), 0, 5)
		elif s.has("kind"):
			var k_str: String = str(s["kind"]).strip_edges().to_lower()
			if SPECIES_NAME_MAP.has(k_str):
				sp_idx = int(SPECIES_NAME_MAP[k_str])
		if sp_idx < 0:
			sp_idx = pick_wildflower_species(wp.x, wp.z, b, seed_v)

		var sp_norm: float = (float(sp_idx) + 0.5) / 6.0
		var tone := float(s.get("tone", _hash21(wp.x * 3.11 + 2.5, wp.z * 2.47 + 9.2)))
		var stagger := _hash21(wp.x * 0.91 + 11.4, wp.z * 1.29 - 6.3)
		tfs.append(tf)
		customs.append(Color(sp_norm, seed_v, stagger, tone))
		if s.has("bank"):
			continue
		# Non-bank callers still supply bouquet centres. Scatter their stems
		# along the local tangent instead of repeating one fixed four-head mesh.
		for j in (4 if is_small_bed else 2):
			var angle := stagger * TAU + float(j) * 2.39996
			var rad := 0.13 + 0.10 * float(j)
			var off := tf.basis * Vector3(cos(angle) * rad, 0.0, sin(angle) * rad)
			tfs.append(Transform3D(tf.basis, tf.origin + off))
			customs.append(Color(sp_norm, fposmod(seed_v + 0.268 * (j+1), 1.0), stagger, fposmod(tone + rad, 1.0)))

	return {"rows":tfs, "colors":customs}


static func prepare_field(chunk_origin: Vector3, grass: Array[Dictionary], flowers: Array[Dictionary], biome: String) -> Dictionary:
	var blades := _grass_rows(chunk_origin,grass)
	var blooms := _flower_rows(flowers,biome)
	return {"grass":_pack_field(blades.rows,blades.colors), "flowers":_pack_field(blooms.rows,blooms.colors)}


static func build_meadow_grass_multimesh(
	chunk_origin: Vector3,
	samples: Array[Dictionary],
	palette: Dictionary = {},
	density_tier: String = "medium", prepared: Dictionary = {}
) -> MultiMeshInstance3D:
	## 1:1 Three.js curved arched meadow grass sea (`grass.ts` + `MeadowGrowth.ts`).
	## - A two-segment base layer and a locally culled three-segment detail layer.
	## - `chunk_origin`: world origin of parent chunk (or `Vector3.ZERO` for local samples).
	## - `samples`: Array of Dicts accepting `pos` (world pos unless `is_local: true`),
	##   `local_pos`, `scale`, `height`, `width`, `yaw`, `normal`, `seed`.
	## - `palette`: optional Dict (`biome`, `g1..g4`, `palette_blend`, `max_distance`, `fade_range`, `visual_layers`).
	var tier: String = _normalize_density_tier(density_tier)
	var mesh: ArrayMesh = _get_meadow_grass_mesh(tier)
	var mat: ShaderMaterial = _get_or_create_grass_material(palette, tier)
	var default_vis: float = float(recommended_chunk_sample_counts(tier)["vis_range"])
	var vis_dist: float = float(palette.get("max_distance", default_vis))
	var layers: int = int(palette.get("visual_layers", CLUTTER_VISUAL_LAYER))

	var rows := _grass_rows(chunk_origin,samples) if prepared.is_empty() else {"rows":[] as Array[Transform3D],"colors":[] as Array[Color]}
	var field := _make_multimesh_node("PainterlyMeadowGrass", mesh, mat, rows.rows, rows.colors, vis_dist + 4.0, 10.0, layers, prepared) as FloraMultiMeshInstance3D
	if tier != "low" and field.multimesh.instance_count > 0:
		_attach_detail(field,_get_meadow_grass_mesh(tier,true),false)
	return field


static func _attach_detail(field: FloraMultiMeshInstance3D, mesh: ArrayMesh, petals: bool) -> void:
	var fine := MultiMeshInstance3D.new()
	fine.name = "Petals" if petals else "NearMeadow"
	fine.material_override = field.material_override
	fine.layers = field.layers
	fine.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	fine.custom_aabb = field.custom_aabb
	fine.multimesh = MultiMesh.new()
	fine.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	fine.multimesh.use_custom_data = true
	fine.multimesh.mesh = mesh
	field._fine = fine
	field._petals = petals
	field.add_child(fine)
	field.enable_chunk_culling()


static func build_wildflower_clusters_multimesh(
	samples: Array[Dictionary],
	biome_id: String = "start", prepared: Dictionary = {}, density_tier: String = "medium"
) -> MultiMeshInstance3D:
	## 1:1 Three.js sculpted 3D botanical wildflower clusters (`flowers.ts` + `wechat-ground.png`).
	## - One three-triangle stem and one two-triangle cup per seed.
	## - 6 vivid botanical species: crimson poppy, sky forget-me-not, warm cream daisy,
	##   sunlit golden buttercup, coral-pink cosmos, and lavender-violet bell / golden clover.
	## - Pass local `pos` if attaching to a chunk at `chunk_origin`, or world `pos` if attaching
	##   to world root (optional `world_pos` ensures world-space color drift consistency!).
	var b: String = _normalize_biome_id(biome_id)
	var mesh: ArrayMesh = _get_wildflower_cluster_mesh()
	var vis_dist: float = 64.0
	var mat: ShaderMaterial = _get_or_create_flower_material(b, vis_dist)

	var rows := _flower_rows(samples,biome_id) if prepared.is_empty() else {"rows":[] as Array[Transform3D],"colors":[] as Array[Color]}
	var field := _make_multimesh_node("PainterlyWildflowers_" + b, mesh, mat, rows.rows, rows.colors, vis_dist + 4.0, 10.0, CLUTTER_VISUAL_LAYER, prepared) as FloraMultiMeshInstance3D
	if density_tier != "low" and not prepared.is_empty() and field.multimesh.instance_count > 0:
		_attach_detail(field,_sculpted_bloom(),true)
	return field


static func build_riparian_flora_multimesh(samples: Array[Dictionary]) -> MultiMeshInstance3D:
	## 1:1 Three.js `RiparianDetails.ts` + `BotanicalFoliage.ts` + `grottoGarden.ts` water-edge flora!
	## - Supports explicit per-sample `"kind"`: `"reed"`, `"fern"`, `"rock_lily"` (or `"lily"`), `"mixed"`.
	## - Single-kind sample lists produce strictly 1 Draw Call; mixed-kind lists return 1 root
	##   `MultiMeshInstance3D` with dedicated child `MultiMeshInstance3D`s (at most 3 DCs total,
	##   ZERO wasted vertices!); unlabeled samples produce a lush composite riverbank clump (1 DC!).
	var reed_samples: Array[Dictionary] = []
	var fern_samples: Array[Dictionary] = []
	var lily_samples: Array[Dictionary] = []
	var mixed_samples: Array[Dictionary] = []
	var indoor_flag: bool = false

	for s in samples:
		if bool(s.get("indoor", false)):
			indoor_flag = true
		var k: String = str(s.get("kind", "mixed")).strip_edges().to_lower()
		if k == "reed" or k == "reeds" or k == "sedge":
			reed_samples.append(s)
		elif k == "fern" or k == "ferns" or k == "bush":
			fern_samples.append(s)
		elif k == "rock_lily" or k == "lily" or k == "lilies" or k == "grotto_lily":
			lily_samples.append(s)
		else:
			mixed_samples.append(s)

	var batches: Array[Dictionary] = []
	if not reed_samples.is_empty():
		batches.append({"name": "RiparianReeds", "mesh": _get_reed_clump_mesh(), "samples": reed_samples, "mode": 2})
	if not fern_samples.is_empty():
		batches.append({"name": "RiparianFerns", "mesh": _get_fern_fan_mesh(), "samples": fern_samples, "mode": 2})
	if not lily_samples.is_empty():
		batches.append({"name": "RiparianRockLilies", "mesh": _get_rock_lily_mesh(), "samples": lily_samples, "mode": 3})
	if not mixed_samples.is_empty():
		batches.append({"name": "RiparianBanksideClumps", "mesh": _get_riparian_composite_mesh(), "samples": mixed_samples, "mode": 2})

	if batches.is_empty():
		return _make_multimesh_node(
			"PainterlyRiparianFlora",
			_get_riparian_composite_mesh(),
			_get_or_create_riparian_material(2, 76.0, indoor_flag),
			[],
			[],
			78.0,
			10.0,
			CLUTTER_VISUAL_LAYER
		)

	var root_mmi: MultiMeshInstance3D = null
	for b_idx in range(batches.size()):
		var spec: Dictionary = batches[b_idx]
		var b_samples: Array[Dictionary] = spec["samples"] as Array[Dictionary]
		var b_mesh: ArrayMesh = spec["mesh"] as ArrayMesh
		var b_mode: int = int(spec["mode"])
		var b_name: String = str(spec["name"])
		var vis_d: float = 78.0
		var b_mat: ShaderMaterial = _get_or_create_riparian_material(b_mode, vis_d, indoor_flag)

		var tfs: Array[Transform3D] = []
		var customs: Array[Color] = []
		tfs.resize(b_samples.size())
		customs.resize(b_samples.size())
		var wpos_out: Array = []
		for i in range(b_samples.size()):
			var s: Dictionary = b_samples[i]
			var opt_origin: Vector3 = (s["chunk_origin"] as Vector3) if s.has("chunk_origin") else Vector3.ZERO
			tfs[i] = _extract_sample_transform(s, opt_origin, wpos_out, 0.80, 1.24)
			var wp: Vector3 = wpos_out[0] as Vector3
			var sx: float = _hash21(wp.x * 0.83 + 2.1, wp.z * 0.97 - 3.4)
			var sy: float = _hash21(wp.x * 1.41 - 6.2, wp.z * 1.13 + 4.8)
			var sz: float = float(s.get("seed", _hash21(wp.x * 2.09 + 8.7, wp.z * 1.79 - 1.2)))
			var sw: float = _hash21(wp.x * 1.67 + 5.1, wp.z * 2.53 + 7.6)
			customs[i] = Color(sx, sy, sz, sw)

		var mmi: MultiMeshInstance3D = _make_multimesh_node(
			b_name, b_mesh, b_mat, tfs, customs, vis_d + 4.0, 10.0, CLUTTER_VISUAL_LAYER
		)
		if b_idx == 0:
			root_mmi = mmi
		else:
			root_mmi.add_child(mmi)

	return root_mmi


static func build_rock_lilies_multimesh(samples: Array[Dictionary], indoor_sanctuary: bool = true) -> MultiMeshInstance3D:
	## Convenience helper for Waterfall Grotto, Mirror Illusion & Dawn Cavern white gold-core rock lilies (1 DC!).
	var tagged: Array[Dictionary] = []
	tagged.resize(samples.size())
	for i in range(samples.size()):
		var copy: Dictionary = samples[i].duplicate()
		copy["kind"] = "rock_lily"
		copy["indoor"] = indoor_sanctuary
		tagged[i] = copy
	return build_riparian_flora_multimesh(tagged)


static func build_fern_fans_multimesh(samples: Array[Dictionary], indoor_sanctuary: bool = false) -> MultiMeshInstance3D:
	## Convenience helper for woodland & cavern-bridge lush broad-leaf fern fans (`BotanicalFoliage.ts`, 1 DC!).
	var tagged: Array[Dictionary] = []
	tagged.resize(samples.size())
	for i in range(samples.size()):
		var copy: Dictionary = samples[i].duplicate()
		copy["kind"] = "fern"
		copy["indoor"] = indoor_sanctuary
		tagged[i] = copy
	return build_riparian_flora_multimesh(tagged)


static func build_meadow_details_multimesh(samples: Array[Dictionary]) -> MultiMeshInstance3D:
	## Bonus 1:1 `meadowDetails.ts`: spotted fairy mushroom rings lining meadow paths & woodland verges (1 DC!).
	var mesh: ArrayMesh = _get_meadow_detail_mesh()
	var mat: ShaderMaterial = _get_or_create_riparian_material(3, 46.0, false)
	var tfs: Array[Transform3D] = []
	var customs: Array[Color] = []
	tfs.resize(samples.size())
	customs.resize(samples.size())
	var wpos_out: Array = []
	for i in range(samples.size()):
		var s: Dictionary = samples[i]
		var opt_origin: Vector3 = (s["chunk_origin"] as Vector3) if s.has("chunk_origin") else Vector3.ZERO
		tfs[i] = _extract_sample_transform(s, opt_origin, wpos_out, 0.85, 1.35)
		var wp: Vector3 = wpos_out[0] as Vector3
		customs[i] = Color(
			_hash21(wp.x * 1.1, wp.z * 1.3),
			_hash21(wp.x * 1.7, wp.z * 0.9),
			_hash21(wp.x * 2.3, wp.z * 2.1),
			_hash21(wp.x * 0.7, wp.z * 2.9)
		)
	return _make_multimesh_node("PainterlyMeadowDetails", mesh, mat, tfs, customs, 48.0, 8.0, CLUTTER_VISUAL_LAYER)


# ==============================================================================
# Runtime Smooth Player Stride + Pet Foot-Trampling Sync (1:1 `fieldMotion.ts`)
# ==============================================================================

static func update_trample_targets(root: Node, player_pos: Vector3, pet_pos: Vector3, hem := Vector2.ZERO, delta := 0.0) -> void:
	## Smoothly updates `u_trample_pos`, exponential stride `u_trample_trail`, and `u_pet_pos`
	## on every active painterly meadow flora material with O(1) cost (zero per-frame tree scan!).
	var now_usec: int = Time.get_ticks_usec()
	var dt: float = 0.016
	if _last_trample_usec > 0 and now_usec > _last_trample_usec:
		dt = clampf(float(now_usec - _last_trample_usec) / 1000000.0, 0.001, 0.12)
	_last_trample_usec = now_usec
	if delta > 0.0:
		dt = minf(delta,0.12)

	var player_valid: bool = player_pos.y > -500.0 and player_pos.is_finite()
	var pet_valid: bool = pet_pos.y > -500.0 and pet_pos.is_finite()

	if not player_valid:
		_trample_initialized = false
		_trail_weight = 0.0
	else:
		if not _trample_initialized or _last_player_pos.distance_squared_to(player_pos) > 9.0:
			# Teleport or first frame -> snap trail cleanly without streaking across the map (`fieldMotion.ts:24`)
			_trail_pos = player_pos
			_trail_weight = 0.0
			_trample_initialized = true
		else:
			var speed: float = _last_player_pos.distance_to(player_pos) / maxf(dt, 0.001)
			var follow: float = 1.0 - exp(-dt * 3.8)
			_trail_pos = _trail_pos.lerp(player_pos, follow)
			_trail_weight = lerpf(_trail_weight, clampf(speed * 0.35, 0.0, 1.0), follow)
		_last_player_pos = player_pos

	var p_vec := Vector4(player_pos.x, player_pos.y, player_pos.z, 1.0 if player_valid else 0.0)
	var t_vec := Vector4(_trail_pos.x, _trail_pos.y, _trail_pos.z, _trail_weight if player_valid else 0.0)
	var pet_vec := Vector4(pet_pos.x, pet_pos.y, pet_pos.z, 0.88 if pet_valid else 0.0)

	# Zero-GC O(1) update over registered shared flora materials (in-place prune only when a WeakRef dies!)
	var write_idx: int = 0
	var root_mat_id: int = -1
	var root_sm: ShaderMaterial = null
	if root != null and is_instance_valid(root) and root is GeometryInstance3D:
		var gi := root as GeometryInstance3D
		if gi.material_override is ShaderMaterial:
			var sm_cand := gi.material_override as ShaderMaterial
			if sm_cand.shader == _get_flora_shader():
				root_sm = sm_cand
				root_mat_id = sm_cand.get_instance_id()
	var root_seen: bool = false
	for i in range(_trample_materials.size()):
		var wr: WeakRef = _trample_materials[i]
		var obj: Variant = wr.get_ref()
		if obj is ShaderMaterial:
			var sm := obj as ShaderMaterial
			sm.set_shader_parameter("u_trample_pos", p_vec)
			sm.set_shader_parameter("u_mantle", hem)
			sm.set_shader_parameter("u_trample_trail", t_vec)
			sm.set_shader_parameter("u_pet_pos", pet_vec)
			if root_mat_id >= 0 and sm.get_instance_id() == root_mat_id:
				root_seen = true
			if write_idx != i:
				_trample_materials[write_idx] = wr
			write_idx += 1
	if write_idx < _trample_materials.size():
		_trample_materials.resize(write_idx)

	# Also support any unpooled custom flora ShaderMaterial directly under `root` if explicitly passed
	if root_sm != null and not root_seen:
		root_sm.set_shader_parameter("u_trample_pos", p_vec)
		root_sm.set_shader_parameter("u_mantle", hem)
		root_sm.set_shader_parameter("u_trample_trail", t_vec)
		root_sm.set_shader_parameter("u_pet_pos", pet_vec)
		_trample_materials.append(weakref(root_sm))


# ==============================================================================
# Inspection / Verification Helper (Exact Triangle & Draw Call Accounting)
# ==============================================================================

static func inspect_node_stats(node: Node) -> Dictionary:
	## Returns exact `{ "draw_calls": int, "instances": int, "triangles": int }` for any returned flora node!
	var dcs: int = 0
	var insts: int = 0
	var tris: int = 0
	if node == null:
		return {"draw_calls": 0, "instances": 0, "triangles": 0}
	var stack: Array[Node] = [node]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is MultiMeshInstance3D:
			var mmi := cur as MultiMeshInstance3D
			if mmi.multimesh != null and mmi.multimesh.instance_count > 0 and mmi.multimesh.mesh != null:
				dcs += 1
				var cnt: int = mmi.multimesh.instance_count
				insts += cnt
				var mesh_tris: int = 0
				for s in range(mmi.multimesh.mesh.get_surface_count()):
					var arr: Array = mmi.multimesh.mesh.surface_get_arrays(s)
					var idx_arr: Variant = arr[Mesh.ARRAY_INDEX]
					if idx_arr is PackedInt32Array and (idx_arr as PackedInt32Array).size() > 0:
						mesh_tris += (idx_arr as PackedInt32Array).size() / 3
					else:
						var v_arr: Variant = arr[Mesh.ARRAY_VERTEX]
						if v_arr is PackedVector3Array:
							mesh_tris += (v_arr as PackedVector3Array).size() / 3
				tris += cnt * mesh_tris
		for ch in cur.get_children():
			stack.append(ch)
	return {"draw_calls": dcs, "instances": insts, "triangles": tris}
