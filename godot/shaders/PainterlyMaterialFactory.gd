class_name PainterlyMaterialFactory
extends RefCounted
## Static factory creating configured Godot 4.8 Mobile painterly ShaderMaterials
## (1:1 Port of Small Magic v2.2.1 Painterly Core + backwards-compatible Phase 1–3 APIs).
## Every painterly material is auto-registered with PainterlyAtmosphere so uDusk/uClearDay/uNight/uSquall/uWind stay live-synced!

const SHADER_TERRAIN := "res://shaders/painterly_terrain.gdshader"
const SHADER_SOLID := "res://shaders/painterly_solid.gdshader"
const SHADER_CUT_STONE := "res://shaders/painterly_cut_stone.gdshader"
const SHADER_JOINERY := "res://shaders/painterly_joinery.gdshader"
const SHADER_DABS := "res://shaders/painterly_dabs.gdshader"
const SHADER_FOLIAGE := "res://shaders/painterly_foliage.gdshader"
const SHADER_GRASS := "res://shaders/painterly_grass.gdshader"
const SHADER_WATER := "res://shaders/painterly_water.gdshader"
const SHADER_CHARACTER := "res://shaders/painterly_character.gdshader"
const SHADER_CRYSTAL := "res://shaders/painterly_crystal.gdshader"
const SHADER_WATERFALL := "res://shaders/painterly_waterfall.gdshader"
const SHADER_FLAME := "res://shaders/painterly_flame.gdshader"
const SHADER_GODRAY := "res://shaders/painterly_godray.gdshader"
const SHADER_RELIC := "res://shaders/painterly_relic.gdshader"
const SHADER_CLOUD_BANK := "res://shaders/painterly_cloud_bank.gdshader"
const SHADER_CAVE_OCULUS := "res://shaders/painterly_cave_oculus.gdshader"
const SHADER_WIND_STONE := "res://shaders/painterly_wind_stone.gdshader"
const SHADER_BRIDGE_TRIM := "res://shaders/painterly_bridge_trim.gdshader"
const SHADER_CONTACT_SHADOW := "res://shaders/painterly_contact_shadow.gdshader"
const SHADER_TIDAL_GOLD := "res://shaders/painterly_tidal_gold.gdshader"
const SHADER_WET_STONE := "res://shaders/painterly_wet_stone.gdshader"

const TEX_BRUSH_VORONOI := "res://assets/textures/baked/brush_voronoi.png"
const TEX_COBBLE_HANDPAINTED := "res://assets/textures/baked/cobble_handpainted.png"
const TEX_ASHLAR_MASONRY := "res://assets/textures/baked/ashlar_masonry.png"
const TEX_EARTH_PATH := "res://assets/textures/baked/earth_path.png"
const TEX_WOOD_PAINTERLY := "res://assets/textures/baked/wood_painterly.png"
const TEX_GRASS_BLADE := "res://assets/textures/baked/grass_blade.png"
const TEX_LEAF_CLUSTER := "res://assets/textures/baked/leaf_cluster.png"
const TEX_WATER_NORMAL := "res://assets/textures/baked/water_normal.png"
const TEX_WATER_CAUSTICS := "res://assets/textures/baked/water_caustics.png"
const TEX_CLOUD_NOISE := "res://assets/textures/baked/cloud_noise.png"
const TEX_CUMULUS_ATLAS := "res://assets/textures/baked/cumulus_atlas.png"

const CUT_STONE_MODES := {
	"wall": 0,
	"column": 1,
	"floor": 2,
	"flags": 3,
	"arch": 4,
	"moonarch": 5,
	"astrolabe": 6,
	# Survey relief for LossIslandNode terrain (relief.ts:20-60). Without this key
	# create_relief_material() fell through to mode 0 and its relief_radius /
	# relief_accent uniforms were silently ignored.
	"relief": 7,
}

const JOINERY_MODES := {
	"timber": 0,
	"boards": 1,
	"hull": 2,
	"plaster": 3,
	"tile": 4,
	"rope": 5,
	"bronze": 6,
	"lamp": 7,
}

const TIDAL_GOLD_MODES := {
	"sandstone": 0,
	"bronze": 1,
	"lora_ring": 2,
	"lora": 2,
	"court": 3,
}

static var _shader_cache: Dictionary = {}
static var _tex_cache: Dictionary = {}


static func _get_shader(path: String) -> Shader:
	if _shader_cache.has(path):
		return _shader_cache[path] as Shader
	var s := load(path) as Shader
	if s != null:
		_shader_cache[path] = s
	return s


static func _get_texture(path: String) -> Texture2D:
	if _tex_cache.has(path):
		return _tex_cache[path] as Texture2D
	var t := load(path) as Texture2D
	if t != null:
		_tex_cache[path] = t
	return t


static func _register(mat: ShaderMaterial) -> ShaderMaterial:
	PainterlyAtmosphere.register_shared_material(mat)
	return mat


# ==============================================================================
# PHASE 4 1:1 SMALL MAGIC V2.2.1 PAINTERLY CORE EXPORTS
# ==============================================================================

static func create_cut_stone_material(
	color: Color,
	surface: String = "wall",
	waterline: float = -9999.0
) -> ShaderMaterial:
	## 1:1 Port of `cutStone.ts`: dressed architectural masonry, fluted columns, inlaid floors,
	## flagstones, pointed/vista arches, moonArch gold-inlaid voussoirs, and astrolabe tide dials.
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_CUT_STONE)
	mat.set_shader_parameter("quarry",preload("res://shaders/limestone_relief.res"))
	var key: String = surface.strip_edges().to_lower()
	var mode_id: int = int(CUT_STONE_MODES.get(key, 0))
	mat.set_shader_parameter("surface_mode", mode_id)
	mat.set_shader_parameter("stone_color", color)
	mat.set_shader_parameter("waterline", waterline)
	mat.set_shader_parameter("use_vertex_color", true)
	return _register(mat)


static func create_dabs_material(is_cherry: bool = false) -> ShaderMaterial:
	## 1:1 Port of `crowns.ts` + `cherry.ts`: camera-facing analytic painterly brush-dab canopies
	## (broadleaf leaves, autumn gold, spruce needle sprays, and 5-lobed luminous weeping sakura).
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_DABS)
	if not is_cherry:
		mat.set_shader_parameter("canopy_strokes", preload("res://assets/textures/canopy_strokes.png"))
	mat.set_shader_parameter("is_cherry", is_cherry)
	mat.set_shader_parameter("tint_override", Color.WHITE)
	mat.set_shader_parameter("frost_response", 0.0 if is_cherry else 1.0)
	return _register(mat)


static func create_gorge_rock_material(
	color: Color,
	layered: bool = true,
	moss: float = 0.22,
	pool_level: float = -9999.0
) -> ShaderMaterial:
	## 1:1 Port of `gorgeBeds.ts` + `paint.ts`: stratified sedimentary cliff rock & karst outcrops.
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_SOLID)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("use_albedo_tex", false)
	mat.set_shader_parameter("use_dual_masonry", false)
	mat.set_shader_parameter("use_gorge_beds", true)
	mat.set_shader_parameter("gorge_layered", layered)
	mat.set_shader_parameter("pool_level", pool_level)
	mat.set_shader_parameter("tint", color)
	mat.set_shader_parameter("moss_amount", clampf(moss, 0.0, 1.0))
	mat.set_shader_parameter("is_rock", true)
	mat.set_shader_parameter("is_wood", false)
	mat.set_shader_parameter("use_vertex_color", true)
	mat.set_shader_parameter("brush_scale", 0.16)
	return _register(mat)


static func create_harbor_water_material(is_mirror_pool: bool = false) -> ShaderMaterial:
	## 1:1 Port of `water.ts` + `reflectedPool.ts` + Beer-Lambert underwater piling visibility.
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_WATER)
	mat.render_priority = 0
	mat.set_shader_parameter("water_normal_tex", _get_texture(TEX_WATER_NORMAL))
	mat.set_shader_parameter("water_caustics_tex", _get_texture(TEX_WATER_CAUSTICS))
	mat.set_shader_parameter("is_k01_harbor", not is_mirror_pool)
	mat.set_shader_parameter("is_mirror_pool", is_mirror_pool)
	mat.set_shader_parameter("use_planar_reflection", false)
	if is_mirror_pool:
		mat.set_shader_parameter("shallow_color", Color.html("#478390"))
		mat.set_shader_parameter("mid_color", Color.html("#315b78"))
		mat.set_shader_parameter("deep_color", Color.html("#233c62"))
		mat.set_shader_parameter("depth_fade", 2.8)
		mat.set_shader_parameter("normal_strength", 0.10)
		mat.set_shader_parameter("reflection_distort", 0.016)
		mat.set_shader_parameter("caustics_strength", 0.0)
	else:
		mat.set_shader_parameter("shallow_color", Color(0.035, 0.50, 0.56))
		mat.set_shader_parameter("mid_color", Color(0.02, 0.24, 0.48))
		mat.set_shader_parameter("deep_color", Color(0.012, 0.07, 0.26))
		mat.set_shader_parameter("depth_fade", 3.4)
		mat.set_shader_parameter("normal_strength", 0.20)
		mat.set_shader_parameter("reflection_distort", 0.032)
		mat.set_shader_parameter("caustics_strength", 0.22)
	return _register(mat)


## K01 harbor water with the full harbor spectrum stack switched on.
## Additive sibling of `create_harbor_water_material()` — it only flips the
## appended `harbor_*` uniforms in painterly_water.gdshader, so the legacy call
## path (and every material already built through it) is untouched.
## Port of harborWater.ts (1132) + harborWaveGlints.ts (153) +
## harborReflectionDepth.ts (96) + harborSolarVisibility.ts (109).
##
## SOURCE AUDIT (wiring-fix, 2026-12): the spectrum stack is ALWAYS ON for the
## K01 ocean bay in Three.js — harborWater.ts:189-190 injects
## HARBOR_WAVE_SPECTRUM_GLSL + HARBOR_WAVE_GLINT_GLSL unconditionally into the
## harbor fragment shader, and only the ocean harbor bay carries harbor optics
## (`useHarborOptics: true` on mirrorSpecs #1; alpine lake / rainforest creek /
## sanctuary lagoons / grotto pools (reflectedPool family) carry none).
## => This function is the K01-bay material. The production call site is the
## K01 harbor water plane (WorldChunk `K01HarborWater`, via
## `_call_factory("create_harbor_spectrum_water_material", [])`). The base
## `create_harbor_water_material(false)` must stay legacy-identical: the
## cavern chasm pool, waterfall plunge pool and greenhouse canal reuse it and
## are NOT harbor water in the source — flipping the base path would paint
## ocean swell + solar glints onto underground/indoor pools.
static func create_harbor_spectrum_water_material() -> ShaderMaterial:
	var mat := create_harbor_water_material(false)
	# 12-component trochoid swell replacing the single-sine approximation.
	mat.set_shader_parameter("harbor_spectrum", true)
	# Capillary crest solar glints (shader-only, zero extra draw calls).
	mat.set_shader_parameter("harbor_glints", true)
	mat.set_shader_parameter("harbor_glint_intensity", 1.6)
	mat.set_shader_parameter("harbor_glint_roughness", 0.45)
	# Near-shore reflection depth gradient + the longer 0.35 m shore alpha ramp
	# that keeps the -3.8 m pier pilings legible.
	mat.set_shader_parameter("harbor_depth_fade", true)
	mat.set_shader_parameter("harbor_shoal_near", 0.0)
	mat.set_shader_parameter("harbor_shoal_far", 0.9)
	mat.set_shader_parameter("harbor_reflect_min", 0.18)
	mat.set_shader_parameter("harbor_swell_compression", 1.0)
	mat.set_shader_parameter("harbor_wave_gain", 1.0)
	# harborTwilightSky.ts:37 createHarborMarinePhase — the hydrated sea-salt phase the
	# harbour twilight sky and water share. Bound here so the K01 bay carries the same
	# scattering curve the reference does.
	mat.set_shader_parameter("marine_phase_tex", HarborMarinePhase.build_texture())
	# harborTwilightSky.ts:51 createHarborOpticalColumns — the harbour's sun dogs and
	# light pillars. Decoded offline into RGBA8 because the source needs browser atob().
	var oc_script: Script = load("res://core/HarborOpticalColumns.gd")
	if oc_script != null:
		mat.set_shader_parameter("optical_columns_tex", oc_script.call("build_texture"))
	return mat


static func create_brazier_flame_material() -> ShaderMaterial:
	## 1:1 Port of `brazierFire.ts`: HDR 3-tone leaping fire tongues (`UV.y = 0` bottom -> `1` top).
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_FLAME)
	mat.render_priority = 2
	mat.set_shader_parameter("flip_uv_y", false)
	mat.set_shader_parameter("flame_speed", 4.2)
	mat.set_shader_parameter("sway_amp", 0.085)
	mat.set_shader_parameter("heat_boost", 1.0)
	return _register(mat)


static func create_cascade_material(fall_height: float = 12.0) -> ShaderMaterial:
	## 1:1 Port of `grottoCascade.ts` (`gardenRills` + `sheet`): slender gravity-accelerated silk ribbons.
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_WATERFALL)
	mat.render_priority = 1
	mat.set_shader_parameter("flow_noise_tex", _get_texture(TEX_CLOUD_NOISE))
	mat.set_shader_parameter("fall_height", clampf(fall_height, 2.0, 35.0))
	mat.set_shader_parameter("flow_speed", 1.15)
	mat.set_shader_parameter("base_opacity", 0.92)
	return _register(mat)


static func create_contact_shadow_material(
	opacity: float = 0.34,
	tint: Color = Color(0.32, 0.36, 0.52),
	sharpness: float = 3.5
) -> ShaderMaterial:
	## 1:1 Port of Small Magic `contactAo.ts`: seamlessly feathered multiply-blended radial contact shadow
	## (render_priority = -2: strictly after PainterlyTonePost=-128 and below water=0) to ground characters, pets & NPCs!
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_CONTACT_SHADOW)
	mat.render_priority = -2
	mat.set_shader_parameter("shadow_tint", tint)
	mat.set_shader_parameter("opacity", clampf(opacity, 0.0, 1.0))
	mat.set_shader_parameter("sharpness", clampf(sharpness, 1.2, 6.0))
	mat.set_shader_parameter("depth_bias", 0.018)
	return mat


# ==============================================================================
# PHASE 5B AAA TIDAL TEMPLE & RAIN-SLICKED WET STONE EXPORTS
# ==============================================================================

static func create_tidal_gold_material(
	tint: Color = Color(0.84, 0.75, 0.62),
	bronze_accent: Color = Color(0.88, 0.67, 0.34),
	surface: String = "sandstone",
	waterline: float = -9999.0
) -> ShaderMaterial:
	## Phase 5B Tidal Temple gilded sandstone, brushed antique bronze & concentric tideCourt.ts floor.
	## `surface`: "sandstone" (0), "bronze" (1), "lora_ring" (2), or "court" (3).
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_TIDAL_GOLD)
	var key: String = surface.strip_edges().to_lower()
	var mode_id: int = int(TIDAL_GOLD_MODES.get(key, 0))
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("ashlar_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("surface_mode", mode_id)
	mat.set_shader_parameter("stone_tint", tint)
	mat.set_shader_parameter("bronze_tint", bronze_accent)
	mat.set_shader_parameter("waterline", waterline)
	mat.set_shader_parameter("use_vertex_color", true)
	return _register(mat)


static func create_lora_ring_material(
	gold_color: Color = Color(1.0, 0.79, 0.35),
	violet_color: Color = Color(0.70, 0.45, 1.0),
	flow_speed: float = 1.35,
	rank_intensity: float = 1.25
) -> ShaderMaterial:
	## Phase 5B Animated LoRA low-rank gold-violet energy flow material for `kit_lora_ring.glb` & gyro-rings.
	## Dial `rank_intensity` live (e.g. 0.0 for r=0, 0.95 for r=4, 1.65 for r=8) to visualize rank bypass energy!
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_TIDAL_GOLD)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("ashlar_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("surface_mode", 2)
	mat.set_shader_parameter("bronze_tint", Color(0.84, 0.64, 0.32))
	mat.set_shader_parameter("gold_energy_color", gold_color)
	mat.set_shader_parameter("violet_energy_color", violet_color)
	mat.set_shader_parameter("flow_speed", clampf(flow_speed, 0.0, 6.0))
	mat.set_shader_parameter("rank_intensity", clampf(rank_intensity, 0.0, 2.5))
	mat.set_shader_parameter("use_vertex_color", true)
	return _register(mat)


static func create_wet_stone_material(
	tint: Color = Color(0.86, 0.85, 0.83),
	wetness: float = 0.78,
	puddle_amount: float = 0.62,
	waterline: float = 0.0,
	moss: float = 0.24
) -> ShaderMaterial:
	## Phase 5B Rain-slicked cobblestone & stone-bridge masonry with puddle darkening, Fresnel sky/lantern
	## specular reflections, capillary waterline wet band & animated lacy shoreline surf foam (`rainBridge.ts`!).
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_WET_STONE)
	mat.set_shader_parameter("cobble_tex", _get_texture(TEX_COBBLE_HANDPAINTED))
	mat.set_shader_parameter("ashlar_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("stone_tint", tint)
	mat.set_shader_parameter("wetness", clampf(wetness, 0.0, 1.0))
	mat.set_shader_parameter("puddle_amount", clampf(puddle_amount, 0.0, 1.0))
	mat.set_shader_parameter("waterline", waterline)
	mat.set_shader_parameter("foam_strength", 0.85)
	mat.set_shader_parameter("moss_amount", clampf(moss, 0.0, 1.0))
	mat.set_shader_parameter("use_vertex_color", true)
	return _register(mat)


static func create_joinery_material(
	color: Color,
	kind: String = "timber",
	waterline: float = 0.0,
	piece_extent: Vector3 = Vector3(1.0, 0.25, 0.25)
) -> ShaderMaterial:
	## 1:1 Port of `joinery.ts`: timber beams, 0.2m deck boards, clinker ship hulls, plaster,
	## scalloped roof tiles, hemp rope, patinated sanctuary bronze, and glowing lamp glass.
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_JOINERY)
	var key: String = kind.strip_edges().to_lower()
	var mode_id: int = int(JOINERY_MODES.get(key, 0))
	mat.set_shader_parameter("finish_mode", mode_id)
	mat.set_shader_parameter("tint_color", color)
	mat.set_shader_parameter("piece_extent", piece_extent)
	mat.set_shader_parameter("piece_seed", 1.0)
	mat.set_shader_parameter("waterline", waterline)
	mat.set_shader_parameter("use_vertex_color", true)
	return _register(mat)


# ==============================================================================
# BACKWARDS-COMPATIBLE PHASE 1–3 EXPORTS (UPGRADED TO PHASE 4 LIGHTING & SYNC)
# ==============================================================================

static func create_terrain_material() -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_TERRAIN)
	mat.set_shader_parameter("mineral",preload("res://shaders/limestone_relief.res"))
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("cobble_tex", _get_texture(TEX_COBBLE_HANDPAINTED))
	mat.set_shader_parameter("earth_path_tex", _get_texture(TEX_EARTH_PATH))
	return _register(mat)


static func create_solid_material(
	tint: Color,
	moss: float = 0.25,
	is_rock: bool = false,
	scale: float = 0.18
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_SOLID)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("use_albedo_tex", false)
	mat.set_shader_parameter("use_dual_masonry", false)
	mat.set_shader_parameter("use_gorge_beds", false)
	mat.set_shader_parameter("tint", tint)
	mat.set_shader_parameter("moss_amount", clampf(moss, 0.0, 1.0))
	mat.set_shader_parameter("is_rock", is_rock)
	mat.set_shader_parameter("is_wood", false)
	mat.set_shader_parameter("brush_scale", clampf(scale, 0.02, 2.0))
	return _register(mat)


static func create_ashlar_material(
	tint: Color = Color(0.96, 0.94, 0.89),
	moss: float = 0.06,
	scale: float = 0.22
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_SOLID)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("albedo_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("wall_albedo_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("use_albedo_tex", true)
	mat.set_shader_parameter("use_dual_masonry", false)
	mat.set_shader_parameter("use_gorge_beds", false)
	mat.set_shader_parameter("tint", tint)
	mat.set_shader_parameter("moss_amount", clampf(moss, 0.0, 1.0))
	mat.set_shader_parameter("is_rock", false)
	mat.set_shader_parameter("is_wood", false)
	mat.set_shader_parameter("brush_scale", clampf(scale, 0.04, 2.0))
	return _register(mat)


static func create_cobble_material(
	tint: Color = Color(0.97, 0.95, 0.90),
	moss: float = 0.06,
	scale: float = 0.20
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_SOLID)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("albedo_tex", _get_texture(TEX_COBBLE_HANDPAINTED))
	mat.set_shader_parameter("wall_albedo_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("use_albedo_tex", true)
	mat.set_shader_parameter("use_dual_masonry", true)
	mat.set_shader_parameter("use_gorge_beds", false)
	mat.set_shader_parameter("tint", tint)
	mat.set_shader_parameter("moss_amount", clampf(moss, 0.0, 1.0))
	mat.set_shader_parameter("is_rock", false)
	mat.set_shader_parameter("is_wood", false)
	mat.set_shader_parameter("brush_scale", clampf(scale, 0.04, 2.0))
	return _register(mat)


static func create_wood_material(
	tint: Color = Color(0.92, 0.86, 0.78),
	moss: float = 0.04,
	scale: float = 0.34
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_SOLID)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("albedo_tex", _get_texture(TEX_WOOD_PAINTERLY))
	mat.set_shader_parameter("use_albedo_tex", true)
	mat.set_shader_parameter("use_dual_masonry", false)
	mat.set_shader_parameter("use_gorge_beds", false)
	mat.set_shader_parameter("tint", tint)
	mat.set_shader_parameter("moss_amount", clampf(moss, 0.0, 1.0))
	mat.set_shader_parameter("is_rock", false)
	mat.set_shader_parameter("is_wood", true)
	mat.set_shader_parameter("brush_scale", clampf(scale, 0.04, 2.0))
	return _register(mat)


static func create_crystal_material(
	core_color: Color = Color(0.06, 0.84, 0.95),
	rim_color: Color = Color(0.32, 0.96, 1.0),
	emission_energy: float = 1.45,
	pulse_speed: float = 1.6
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_CRYSTAL)
	mat.set_shader_parameter("brush_voronoi_tex", _get_texture(TEX_BRUSH_VORONOI))
	mat.set_shader_parameter("core_color", core_color)
	mat.set_shader_parameter("deep_color", core_color.darkened(0.75))
	mat.set_shader_parameter("rim_color", rim_color)
	mat.set_shader_parameter("emission_energy", clampf(emission_energy, 0.0, 6.0))
	mat.set_shader_parameter("pulse_speed", clampf(pulse_speed, 0.0, 6.0))
	return _register(mat)


static func create_waterfall_material() -> ShaderMaterial:
	return create_cascade_material(12.0)


static func create_flame_material() -> ShaderMaterial:
	return create_brazier_flame_material()


static func create_godray_material(
	tint_color: Color = Color(0.28, 0.92, 0.95, 0.24)
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_GODRAY)
	mat.render_priority = 3
	mat.set_shader_parameter("tint_color", tint_color)
	return mat


## relic.ts:7-34 — the four painted-relic finishes. `finish` selects the branch:
## 0 crystal, 1 lens, 2 bronze, 3 enamel. Without this the relic data in
## WorldState.gd had no material to paint with (PARTIAL_AUDIT.md item 11, P1).
static func create_relic_material(
	tint_color: Color = Color(0.82, 0.68, 0.34),
	finish: int = 0,
	light_mask_bias: float = 0.5
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_RELIC)
	mat.set_shader_parameter("albedo_color", tint_color)
	mat.set_shader_parameter("finish", finish)
	mat.set_shader_parameter("light_mask_bias", light_mask_bias)
	return _register(mat)


static func create_island_turf_material() -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader("res://shaders/painterly_island_turf.gdshader")
	return _register(mat)


## windStone.ts:45-63 — the windward cloister's cloud-bank finish: two stacked
## scales of banks tapering into a cool base, with the sun caught in three bands.
static func create_cloud_bank_material(
	tint_color: Color = Color(0.62, 0.74, 0.88)
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_CLOUD_BANK)
	mat.set_shader_parameter("tint", tint_color)
	return _register(mat)


## windStone.ts:69-118 — the six masonry finishes the windward cloister batches
## from: 0 kiln stone, 1 mosaic, 2 hammered brass, 3 glazed roof, 4 wind-cut shale,
## 5 sail canvas.
static func create_wind_stone_material(
	tint_color: Color = Color(0.7412, 0.6667, 0.5608),
	finish: int = 0,
	roughness: float = 0.5
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_WIND_STONE)
	mat.set_shader_parameter("tint", tint_color)
	mat.set_shader_parameter("finish", finish)
	mat.set_shader_parameter("roughness_input", roughness)
	return _register(mat)


## caveSeams.ts:131-196 — the dawn cavern's stratified skylight dome. Viewed from
## inside (cull_front), so the material must be applied to a dome whose normals
## face outward.
static func create_cave_oculus_material() -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_CAVE_OCULUS)
	return _register(mat)


static func create_bridge_trim_material(
	glow_color: Color = Color(0.32, 0.96, 1.0)
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_BRIDGE_TRIM)
	mat.set_shader_parameter("stone_tex", _get_texture(TEX_ASHLAR_MASONRY))
	mat.set_shader_parameter("glow_color", glow_color)
	return _register(mat)


static func create_foliage_material(
	light_col: Color,
	shadow_col: Color,
	use_leaf_tex: bool = false,
	albedo_tex: Texture2D = null
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_FOLIAGE)
	mat.set_shader_parameter("leaf_tex", _get_texture(TEX_LEAF_CLUSTER))
	mat.set_shader_parameter("use_leaf_texture", use_leaf_tex and albedo_tex == null)
	if albedo_tex != null:
		mat.set_shader_parameter("albedo_tex", albedo_tex)
		mat.set_shader_parameter("use_albedo_tex", true)
	else:
		mat.set_shader_parameter("use_albedo_tex", false)
	mat.set_shader_parameter("light_color", light_col)
	mat.set_shader_parameter("shadow_color", shadow_col)
	var ao_col := Color(shadow_col.r * 0.52, shadow_col.g * 0.64, minf(shadow_col.b * 0.94 + 0.08, 1.0))
	mat.set_shader_parameter("inner_ao_tint", ao_col)
	return _register(mat)


static func create_grass_material() -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_GRASS)
	mat.set_shader_parameter("grass_tex", _get_texture(TEX_GRASS_BLADE))
	mat.set_shader_parameter("use_blade_texture", true)
	var max_dist: float = 90.0
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null:
		var gm := tree.root.get_node_or_null("GraphicsManager")
		if gm != null and gm.has_method("get_config"):
			var cfg: Dictionary = gm.call("get_config")
			max_dist = float(cfg.get("grass_max_dist", 90.0))
	mat.set_shader_parameter("max_distance", max_dist)
	return _register(mat)


static func create_water_material(is_k01_harbor: bool = false) -> ShaderMaterial:
	if is_k01_harbor:
		return create_harbor_water_material(false)
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_WATER)
	mat.set_shader_parameter("water_normal_tex", _get_texture(TEX_WATER_NORMAL))
	mat.set_shader_parameter("water_caustics_tex", _get_texture(TEX_WATER_CAUSTICS))
	mat.set_shader_parameter("is_k01_harbor", false)
	mat.set_shader_parameter("is_mirror_pool", false)
	mat.set_shader_parameter("use_planar_reflection", false)
	return _register(mat)


static func create_character_material(
	albedo: Color = Color.WHITE,
	rim: Color = Color(1.0, 0.96, 0.85),
	albedo_tex: Texture2D = null,
	warm_bounce: float = 0.24
) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = _get_shader(SHADER_CHARACTER)
	mat.set_shader_parameter("albedo_color", albedo)
	mat.set_shader_parameter("rim_color", rim)
	mat.set_shader_parameter("warm_bounce_strength", clampf(warm_bounce, 0.0, 0.8))
	if albedo_tex != null:
		mat.set_shader_parameter("albedo_tex", albedo_tex)
		mat.set_shader_parameter("use_albedo_tex", true)
	else:
		mat.set_shader_parameter("use_albedo_tex", false)
	return _register(mat)


static func apply_character_shader_to_scene(
	root: Node,
	rim: Color = Color(1.0, 0.96, 0.85),
	warm_bounce: float = 0.24
) -> int:
	if root == null:
		return 0
	var converted: int = 0
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var node: Node = stack.pop_back()
		if node is MeshInstance3D:
			var mi := node as MeshInstance3D
			var mesh: Mesh = mi.mesh
			if mesh != null:
				var surf_count: int = mesh.get_surface_count()
				for s in range(surf_count):
					var src_mat: Material = mi.get_active_material(s)
					if src_mat is StandardMaterial3D:
						var std := src_mat as StandardMaterial3D
						var cmat: ShaderMaterial = create_character_material(
							std.albedo_color,
							rim,
							std.albedo_texture,
							warm_bounce
						)
						if std.resource_name.begins_with("Hero_"):
							# Skeleton drives cloth and hair. No world-space wind applied to joints.
							var hard := std.resource_name in ["Hero_Eye","Hero_Gold","Hero_ClaspGem"]
							cmat.set_shader_parameter("wind_sway_strength",0.0)
							cmat.set_shader_parameter("spec_strength",0.085 if hard else 0.0)
							cmat.set_shader_parameter("rim_strength",0.075 if hard else 0.0)
							cmat.set_shader_parameter("sky_rim_strength",0.035 if hard else 0.0)
							cmat.set_shader_parameter("highlight_strength",0.085 if hard else 0.018)
							cmat.set_shader_parameter("cel_smoothness",0.29)
							cmat.set_shader_parameter("shadow_saturation_lift",0.09)
							cmat.set_shader_parameter("warm_bounce_strength",0.13)
						var key := std.resource_name
						var portrait := key in ["Hero_Face","Npc_Face"]
						var pet := key.get_slice("_",0) in ["Lan","Echo","Moss","Kite","Fox","Mirror","Tide","Shale","Ray","Astral","Seed","Swift","Spark"]
						if portrait or pet or key.begins_with("Npc_"):
							var eye := key.ends_with("_Eye")
							# Protect the original skinned contours. Animation, rather than a
							# second wind displacement, is responsible for blinking and flapping.
							cmat.set_shader_parameter("wind_sway_strength",0.0)
							cmat.set_shader_parameter("spec_strength",0.0)
							cmat.set_shader_parameter("rim_strength",0.028 if pet else 0.0)
							cmat.set_shader_parameter("sky_rim_strength",0.014 if pet else 0.0)
							cmat.set_shader_parameter("highlight_strength",0.065)
							cmat.set_shader_parameter("cel_smoothness",0.33)
							cmat.set_shader_parameter("shadow_saturation_lift",0.095)
							cmat.set_shader_parameter("warm_bounce_strength",0.14)
							cmat.set_shader_parameter("finish",1 if portrait else (2 if eye else 6))
							if eye or portrait:
								var ink := Color("29c7cc")
								match key.get_slice("_",0):
									"Hero": ink = Color("28c1b2")
									"Echo","Moss","Astral","Seed","Npc": ink = Color("ffad35")
									"Swift","Tide","Kite": ink = Color("9883ff")
									"Mirror","Fox": ink = Color("87df72")
								cmat.set_shader_parameter("iris_tint",ink)
						match key:
							"Hero_Locks": cmat.set_shader_parameter("finish",3)
							"Hero_Filigree","Hero_Skin": cmat.set_shader_parameter("finish",4)
							"Hero_Cape": cmat.set_shader_parameter("finish",5)
							"Hero_Tunic": cmat.set_shader_parameter("finish",7)
							"Lan_Plume": cmat.set_shader_parameter("finish",8)
							"Lan_Tuft","Echo_Tuft","Moss_Tuft": cmat.set_shader_parameter("finish",4)
						if std.emission_enabled and not pet and not key.ends_with("_Eye"):
							cmat.set_shader_parameter("emission_color", std.emission)
							cmat.set_shader_parameter("emission_energy", std.emission_energy_multiplier)
						mi.set_surface_override_material(s, cmat)
						converted += 1
		for child in node.get_children():
			stack.append(child)
	return converted
