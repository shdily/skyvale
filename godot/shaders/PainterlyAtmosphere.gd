class_name PainterlyAtmosphere
extends Node3D
## 1:1 Port of Small Magic v2.2.1 PainterlyAir + Palette + Sky Look Controller (Godot 4.8 Mobile).
## Uses TONE_MAPPER_LINEAR so PainterlyTonePost owns the exact tone.ts display curve without double-ACES.
## Syncs both RenderingServer global uniforms AND shared per-material uniforms across every painterly material!

const SKY_SHADER_PATH := "res://shaders/painterly_sky.gdshader"
const CUMULUS_ATLAS_PATH := "res://assets/textures/baked/cumulus_atlas.png"
const CLOUD_NOISE_PATH := "res://assets/textures/baked/cloud_noise.png"

# Exact Small Magic v2.2.1 linear palette from palette.ts:
const PAL_SUN := Vector3(1.220, 1.063, 0.786)      # #fff0d2 linear * 1.22
const PAL_SKY := Vector3(0.145, 0.207, 0.720)      # #7c92ff linear * 0.72
const PAL_HAZE := Vector3(0.2747, 0.5089, 0.9216)  # #8fbdf6 linear
const PAL_HAZE_SUN := Vector3(0.8148, 0.7605, 0.6445) # #e9e2d2 linear
const PAL_AIR_K: float = 0.0044

const MOON_KEY := Vector3(0.1344, 0.2062, 0.3920)  # #9bbcfa linear * 0.41
const MOON_FILL := Vector3(0.0690, 0.1059, 0.2965) # #728bde linear * 0.41
const MOON_HAZE := Vector3(0.0296, 0.0865, 0.2462) # #305388 linear
const MOON_RIM := Vector3(0.1812, 0.3419, 0.6584)  # #769ed4 linear

var world_environment: WorldEnvironment
var sun_light: DirectionalLight3D
var sky_material: ShaderMaterial

var current_weather: String = "clear"
var current_hour: float = 10.5
var current_atmosphere_mode: String = "outdoor"

# Exposed live look state for PainterlyTonePost & newly created materials
var current_sun_dir: Vector3 = Vector3(-0.5, 0.56, -0.66).normalized()
var current_dusk: float = 0.0
var current_clear_day: float = 1.0
var current_night: float = 0.0
var current_squall: float = 0.0
var current_overcast: float = 0.0
var current_highland: float = 1.0
var current_wind: Vector4 = Vector4(0.86, 0.5, 0.55, 0.0)

static var _active_instance: PainterlyAtmosphere = null
static var _shared_materials: Array[WeakRef] = []

var _last_player_pos: Vector3 = Vector3(1e9, 1e9, 1e9)
var _current_tier: int = 2
var _elapsed: float = 0.0
## WeatherSystem.ts:650-710 — eased weather change. `_weather_blend` runs 0..1 and
## is stepped each frame toward `_weather_blend_target`.
var _weather_blend: float = 1.0
var _weather_blend_target: float = 1.0
var _weather_blend_rate: float = 0.0

signal weather_blend_changed(weight: float)
var _gm: Node = null
var _ws: Node = null


static func register_shared_material(mat: ShaderMaterial) -> void:
	if mat == null:
		return
	_shared_materials.append(weakref(mat))
	if _active_instance != null and is_instance_valid(_active_instance):
		_active_instance._sync_single_material(mat)


func _ready() -> void:
	_active_instance = self
	_setup_environment()
	_setup_sun_light()

	_gm = get_node_or_null("/root/GraphicsManager")
	_ws = get_node_or_null("/root/WorldState")

	if _gm != null:
		if _gm.has_signal("tier_changed") and not _gm.is_connected("tier_changed", _on_graphics_tier_changed):
			_gm.connect("tier_changed", _on_graphics_tier_changed)
		_apply_graphics_tier(int(_gm.get("current_tier")))
	else:
		_apply_graphics_tier(2)

	if _ws != null:
		if _ws.has_signal("weather_changed") and not _ws.is_connected("weather_changed", _on_weather_changed):
			_ws.connect("weather_changed", _on_weather_changed)
		if _ws.has_signal("time_of_day_changed") and not _ws.is_connected("time_of_day_changed", _on_time_of_day_changed):
			_ws.connect("time_of_day_changed", _on_time_of_day_changed)
		apply_preset(str(_ws.get("current_weather")), float(_ws.get("time_of_day")))
		var p_pos: Variant = _ws.get("player_position")
		if p_pos is Vector3:
			_sync_player_position(p_pos as Vector3)
	else:
		apply_preset("clear", 10.5)


func _exit_tree() -> void:
	if _active_instance == self:
		_active_instance = null
	if _ws != null and is_instance_valid(_ws):
		if _ws.has_signal("weather_changed") and _ws.is_connected("weather_changed", _on_weather_changed):
			_ws.disconnect("weather_changed", _on_weather_changed)
		if _ws.has_signal("time_of_day_changed") and _ws.is_connected("time_of_day_changed", _on_time_of_day_changed):
			_ws.disconnect("time_of_day_changed", _on_time_of_day_changed)
	if _gm != null and is_instance_valid(_gm):
		if _gm.has_signal("tier_changed") and _gm.is_connected("tier_changed", _on_graphics_tier_changed):
			_gm.disconnect("tier_changed", _on_graphics_tier_changed)


func _process(delta: float) -> void:
	_elapsed += delta
	# Gentle Small Magic wind pulse matching air.ts tick()
	current_wind.z = 0.54 + 0.11 * sin(_elapsed * 0.64) + current_overcast * 0.35
	# WeatherSystem.ts:693-710 — weather changes ease in rather than snapping. The
	# port applied presets instantly, so a storm appeared in a single frame. The source
	# steps every blend toward its target with `rate = min(1, dt * 2.4)`; mirror that
	# here and expose the eased weight so shaders can fade precipitation in.
	if _weather_blend_rate > 0.0 and delta > 0.0:
		# WeatherSystem.ts:697 — `rate = min(1, dt * 2.4)`, recomputed per frame so a
		# long frame settles the change in one step instead of crawling.
		var step_rate := minf(1.0, delta * 2.4) * _weather_blend_rate
		_weather_blend += (_weather_blend_target - _weather_blend) * step_rate
		weather_blend_changed.emit(_weather_blend)
	if _ws != null and is_instance_valid(_ws):
		var p_pos: Variant = _ws.get("player_position")
		if p_pos is Vector3:
			_sync_player_position(p_pos as Vector3)


## WeatherSystem.ts:650 setWeather — start easing toward a new weather weight.
## `immediate` snaps, matching the source's instant-cut path (used by the QA capture
## sequence and by scripted cutscenes that must not fade).
func begin_weather_transition(immediate: bool = false) -> void:
	_weather_blend_target = 1.0
	if immediate:
		_weather_blend = 1.0
		weather_blend_changed.emit(_weather_blend)
	else:
		_weather_blend = 0.0


## WeatherSystem.ts:697 — the ease rate. Reduced-motion playback slows to 15%.
func set_weather_blend_rate(rate: float, reduce_motion: bool = false) -> void:
	_weather_blend_rate = clampf(rate, 0.0, 1.0) * (0.15 if reduce_motion else 1.0)


## 0..1 progress of the current weather change; 1.0 means fully settled.
func get_weather_blend() -> float:
	return _weather_blend


func _setup_environment() -> void:
	world_environment = get_node_or_null("WorldEnvironment") as WorldEnvironment
	if world_environment == null:
		world_environment = WorldEnvironment.new()
		world_environment.name = "WorldEnvironment"
		add_child(world_environment)

	var env := Environment.new()
	env.background_mode = Environment.BG_SKY

	var sky := Sky.new()
	sky_material = ShaderMaterial.new()
	var sky_shader := load(SKY_SHADER_PATH) as Shader
	if sky_shader != null:
		sky_material.shader = sky_shader
	var atlas_tex := load(CUMULUS_ATLAS_PATH) as Texture2D
	if atlas_tex != null:
		sky_material.set_shader_parameter("u_cloud_atlas", atlas_tex)
	var cloud_tex := load(CLOUD_NOISE_PATH) as Texture2D
	if cloud_tex != null:
		sky_material.set_shader_parameter("cloud_noise_tex", cloud_tex)
	sky.sky_material = sky_material
	sky.process_mode = Sky.PROCESS_MODE_REALTIME
	env.sky = sky

	# Fallback ambient for standard/PBR glTF props; painterly shaders compute their own lit() hemisphere!
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 0.55
	env.ambient_light_energy = 0.58

	# CRITICAL Phase 4 Color Space Iron Law:
	# TONE_MAPPER_LINEAR + no Godot contrast/glow -> PainterlyTonePost runs tone.ts 1:1 with zero double-tonemap!
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	env.tonemap_exposure = 1.0
	env.adjustment_enabled = false
	env.fog_enabled = false
	env.glow_enabled = false

	world_environment.environment = env


func _setup_sun_light() -> void:
	sun_light = get_node_or_null("SunLight") as DirectionalLight3D
	if sun_light == null:
		sun_light = DirectionalLight3D.new()
		sun_light.name = "SunLight"
		add_child(sun_light)

	sun_light.shadow_enabled = true
	sun_light.shadow_bias = 0.035
	sun_light.shadow_normal_bias = 1.4
	sun_light.directional_shadow_fade_start = 0.84
	sun_light.directional_shadow_split_1 = 0.10
	sun_light.directional_shadow_split_2 = 0.28
	sun_light.directional_shadow_split_3 = 0.58


func _apply_graphics_tier(tier: int) -> void:
	_current_tier = tier
	var shadow_dist: float = 110.0
	if _gm != null and is_instance_valid(_gm) and _gm.has_method("get_config"):
		var cfg: Dictionary = _gm.call("get_config")
		shadow_dist = float(cfg.get("shadow_max_distance", 110.0))

	if sun_light != null:
		sun_light.directional_shadow_max_distance = shadow_dist
		match tier:
			0:
				sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
				sun_light.directional_shadow_blend_splits = false
				sun_light.shadow_blur = 0.6
			1:
				sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
				sun_light.directional_shadow_blend_splits = true
				sun_light.shadow_blur = 1.0
			_:
				sun_light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
				sun_light.directional_shadow_blend_splits = true
				sun_light.shadow_blur = 1.25


func apply_preset(weather_id: String, hour: float) -> void:
	var normalized_weather: String = weather_id.strip_edges().to_lower()
	if normalized_weather.is_empty():
		normalized_weather = "clear"

	if normalized_weather == "cavern":
		apply_cavern_atmosphere()
		return
	if normalized_weather == "mirror" or normalized_weather == "mirror_sanctuary":
		apply_mirror_sanctuary_atmosphere()
		return
	if normalized_weather == "tidal" or normalized_weather == "tidal_temple" or normalized_weather == "tide_echo_ruins" or normalized_weather == "tide-echo-ruins":
		apply_tidal_temple_atmosphere()
		return
	if normalized_weather == "interior" or normalized_weather == "castle_interior":
		apply_castle_interior_atmosphere()
		return

	current_weather = normalized_weather
	current_hour = fposmod(hour, 24.0)
	current_atmosphere_mode = "outdoor"

	var preset: Dictionary = _build_preset(current_weather, current_hour)
	_apply_preset_dict(preset, true, 0.58)


func apply_cavern_atmosphere(
	accent_color: Color = Color(0.08, 0.86, 0.96),
	energy_scale: float = 1.0
) -> void:
	## 1:1 Dawn Cavern & Waterfall Grotto interior atmosphere (air.ts setInterior + cavern-bridge-1080p.png).
	current_atmosphere_mode = "cavern"
	var e: float = clampf(energy_scale, 0.45, 2.0)
	var acc := Vector3(accent_color.r, accent_color.g, accent_color.b)
	var fog_col := Vector3(0.048, 0.145, 0.215).lerp(acc * 0.22, 0.25)
	var preset: Dictionary = {
		"sun_dir": Vector3(0.28, 0.86, 0.42).normalized(),
		"sun_col": PAL_SUN * Vector3(0.22, 0.42, 0.58) * e,
		"sky_col": PAL_SKY.lerp(fog_col, 0.32) * Vector3(0.75, 0.92, 0.96) * e,
		"haze_col": PAL_HAZE.lerp(fog_col, 0.82),
		"haze_sun_col": PAL_HAZE_SUN.lerp(fog_col * 1.45, 0.80),
		"air_k": 0.0135,
		"wind_strength": 0.16,
		"frost": 0.0,
		"wetness": 0.22,
		"dusk": 0.0,
		"clear_day": 0.0,
		"night": 0.0,
		"squall": 0.0,
		"highland": 0.0,
		"cloud_layers": Vector4(0.0, 0.0, 0.0, 0.0),
		"light_color": Color(0.58, 0.86, 1.0),
		"light_energy": 0.42 * e,
		"shadow_opacity": 0.35,
		"zenith_color": Color(0.025, 0.085, 0.165),
		"horizon_color": Color(0.065, 0.195, 0.285),
		"cloud_color": Color(0.10, 0.26, 0.36),
		"cloud_mid": Color(0.06, 0.16, 0.24),
		"cloud_shade": Color(0.02, 0.07, 0.13),
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}
	# The cavern was hard-wired to no sun shadows, so its god-ray shafts and crystal
	# clusters had nothing to cast against and the floor read flat. High tier now keeps
	# the shadow map on so the oculus light shafts gain real occlusion; Medium/Low stay
	# shadowless to protect the phone budget. The cavern is its own Cell, so this never
	# touches the open-world steady state.
	_apply_preset_dict(preset, _tier_allows_sun_shadows(), 0.36)


func apply_mirror_sanctuary_atmosphere() -> void:
	## 1:1 Mirror Illusion Sanctuary lunar tidal sky & serene sapphire-lavender moonlight (lunarSky.ts + mirror-bank-1080p.png).
	current_atmosphere_mode = "mirror_sanctuary"
	var preset: Dictionary = {
		"sun_dir": Vector3(-0.14, 0.34, -0.93).normalized(),
		"sun_col": MOON_KEY * 1.38,
		"sky_col": MOON_FILL * 1.42,
		"haze_col": Vector3(0.045, 0.082, 0.185),
		"haze_sun_col": Vector3(0.28, 0.19, 0.44),
		"air_k": 0.0042,
		"wind_strength": 0.38,
		"frost": 0.0,
		"wetness": 0.12,
		"dusk": 0.0,
		"clear_day": 0.0,
		"night": 1.0,
		"squall": 0.0,
		"highland": 0.0,
		"cloud_layers": Vector4(0.0, 0.0, 0.0, 0.0),
		"light_color": Color(0.76, 0.86, 1.0),
		"light_energy": 0.72,
		"shadow_opacity": 0.45,
		"zenith_color": Color(0.004, 0.009, 0.055),
		"horizon_color": Color(0.091, 0.148, 0.48),
		"cloud_color": Color(0.84, 0.62, 0.94),
		"cloud_mid": Color(0.48, 0.30, 0.72),
		"cloud_shade": Color(0.14, 0.12, 0.36),
		"moonlight": 1.0,
		"galaxy_mode": 1.0,
	}
	_apply_preset_dict(preset, true, 0.56)


func apply_tidal_temple_atmosphere(
	accent_color: Color = Color(1.0, 0.72, 0.34),
	energy_scale: float = 1.0
) -> void:
	## Phase 5B Tidal Temple (`tide-echo-ruins`) twilight-sunset atmosphere (`tideCourt.ts` + `tideCrown.ts` + `SanctuaryStage.ts`):
	## Dramatic deep twilight-indigo zenith melting into molten apricot-gold sunset horizon,
	## warm golden volumetric directional key + cool lavender-indigo sky bounce, and mirror tidal water harmony!
	current_atmosphere_mode = "tidal_temple"
	var e: float = clampf(energy_scale, 0.50, 2.0)
	var acc := Vector3(accent_color.r, accent_color.g, accent_color.b)
	var preset: Dictionary = {
		"sun_dir": Vector3(-0.73, 0.43, -0.58).normalized(),
		"sun_col": (PAL_SUN * Vector3(1.16, 0.90, 0.64)).lerp(acc * 1.28, 0.16) * e,
		"sky_col": Vector3(0.24, 0.19, 0.56) * e,
		"haze_col": Vector3(0.22, 0.14, 0.30),
		"haze_sun_col": Vector3(0.94, 0.52, 0.28),
		"air_k": 0.0034,
		"wind_strength": 0.72,
		"frost": 0.0,
		"wetness": 0.08,
		"dusk": 0.88,
		"clear_day": 0.08,
		"night": 0.0,
		"squall": 0.0,
		"highland": 0.35,
		"cloud_layers": Vector4(0.92, 0.0, 0.0, 0.0),
		"light_color": Color(1.0, 0.74, 0.44),
		"light_energy": 1.24 * e,
		"shadow_opacity": 0.99,
		"zenith_color": Color(0.045, 0.038, 0.245),   # Deep twilight violet-indigo zenith
		"horizon_color": Color(1.0, 0.62, 0.36),     # Molten apricot-gold sunset horizon
		"cloud_color": Color(1.48, 0.98, 0.56),      # Sunlit molten gold cumulus crowns
		"cloud_mid": Color(0.84, 0.46, 0.58),        # Rose-coral mid cloud decks
		"cloud_shade": Color(0.22, 0.15, 0.42),      # Cool lavender-indigo cloud undersides
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}
	_apply_preset_dict(preset, true, 0.58)


func apply_castle_interior_atmosphere(warmth: float = 1.0) -> void:
	## Warm candlelit & hearth-lit castle hall / town interior atmosphere (air.ts setInterior).
	current_atmosphere_mode = "castle_interior"
	var w: float = clampf(warmth, 0.5, 1.8)
	var warm_fog := Vector3(0.32, 0.26, 0.28)
	var preset: Dictionary = {
		"sun_dir": Vector3(-0.60, 1.0, -0.26).normalized(),
		"sun_col": PAL_SUN * Vector3(0.95 * w, 0.82, 0.64),
		"sky_col": PAL_SKY.lerp(warm_fog, 0.38) * 0.92,
		"haze_col": warm_fog,
		"haze_sun_col": Vector3(0.68, 0.52, 0.36),
		"air_k": 0.0016,
		"wind_strength": 0.10,
		"frost": 0.0,
		"wetness": 0.0,
		"dusk": 0.0,
		"clear_day": 0.0,
		"night": 0.0,
		"squall": 0.0,
		"highland": 0.0,
		"cloud_layers": Vector4(0.0, 0.0, 0.0, 0.0),
		"light_color": Color(1.0, 0.86, 0.66),
		"light_energy": 0.85,
		"shadow_opacity": 0.65,
		"zenith_color": Color(0.12, 0.12, 0.22),
		"horizon_color": Color(0.38, 0.30, 0.30),
		"cloud_color": Color(0.84, 0.74, 0.62),
		"cloud_mid": Color(0.54, 0.44, 0.46),
		"cloud_shade": Color(0.24, 0.22, 0.32),
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}
	# Same reasoning as the cavern: the hall's rose window and sunbeam props have
	# nothing to break up the floor without a shadow map. High tier enables it; the
	# phone tiers keep the flat path.
	_apply_preset_dict(preset, _tier_allows_sun_shadows(), 0.58)


func restore_outdoor_atmosphere() -> void:
	var weather_id: String = current_weather
	var hour_val: float = current_hour
	if _ws != null and is_instance_valid(_ws):
		var ws_w: String = str(_ws.get("current_weather")).strip_edges()
		if not ws_w.is_empty():
			weather_id = ws_w
		hour_val = float(_ws.get("time_of_day"))
	apply_preset(weather_id, hour_val)


func _apply_preset_dict(preset: Dictionary, enable_sun_shadows: bool, ambient_energy: float) -> void:
	var sun_dir: Vector3 = (preset["sun_dir"] as Vector3).normalized()
	var sun_col: Vector3 = preset["sun_col"] as Vector3
	var sky_col: Vector3 = preset["sky_col"] as Vector3
	var haze_col: Vector3 = preset["haze_col"] as Vector3
	var haze_sun_col: Vector3 = preset["haze_sun_col"] as Vector3
	var air_k: float = float(preset["air_k"])
	var wind_strength: float = float(preset["wind_strength"])
	var frost: float = float(preset["frost"])
	var wetness: float = float(preset["wetness"])
	var layers: Vector4 = preset.get("cloud_layers", Vector4.ZERO) as Vector4

	current_sun_dir = sun_dir
	current_dusk = float(preset.get("dusk", layers.x))
	# air.ts:82 drives the clear-day optical term as `clearFraction(next) * (1 - night)`,
	# so the valley/horizon transparency gain fades out after dusk. Reading the preset
	# value alone left uClearDay at full strength at night, which made night air denser
	# (less transparent) than the Three.js reference.
	var _clear_day_raw := float(preset.get("clear_day", clampf(1.0 - layers.x - layers.y - layers.z - layers.w, 0.0, 1.0)))
	current_night = float(preset.get("night", 0.0))
	current_clear_day = _clear_day_raw * (1.0 - current_night)
	current_squall = float(preset.get("squall", layers.w))
	current_overcast = clampf(layers.y + layers.z + layers.w, 0.0, 1.0)
	current_highland = float(preset.get("highland", 1.0))

	if world_environment != null and world_environment.environment != null:
		var env: Environment = world_environment.environment
		env.ambient_light_energy = ambient_energy

	if sun_light != null:
		var up_axis := Vector3.UP if absf(sun_dir.dot(Vector3.UP)) < 0.98 else Vector3.FORWARD
		sun_light.look_at_from_position(sun_dir * 50.0, Vector3.ZERO, up_axis)
		sun_light.light_color = preset["light_color"] as Color
		sun_light.light_energy = float(preset["light_energy"])
		sun_light.shadow_opacity = float(preset["shadow_opacity"])
		sun_light.shadow_enabled = enable_sun_shadows

	if sky_material != null:
		sky_material.set_shader_parameter("u_zenith", preset["zenith_color"] as Color)
		sky_material.set_shader_parameter("u_horizon", preset["horizon_color"] as Color)
		sky_material.set_shader_parameter("u_cloud", preset["cloud_color"] as Color)
		sky_material.set_shader_parameter("u_cloud_mid", preset["cloud_mid"] as Color)
		sky_material.set_shader_parameter("u_cloud_shade", preset["cloud_shade"] as Color)
		sky_material.set_shader_parameter("u_layers", layers)
		sky_material.set_shader_parameter("u_moonlight", float(preset.get("moonlight", 0.0)))
		sky_material.set_shader_parameter("u_galaxy_mode", float(preset.get("galaxy_mode", 0.0)))

	RenderingServer.global_shader_parameter_set("u_sun_dir", sun_dir)
	RenderingServer.global_shader_parameter_set("u_sun_col", sun_col)
	RenderingServer.global_shader_parameter_set("u_sky_col", sky_col)
	RenderingServer.global_shader_parameter_set("u_haze_col", haze_col)
	RenderingServer.global_shader_parameter_set("u_haze_sun_col", haze_sun_col)
	RenderingServer.global_shader_parameter_set("u_air_k", air_k)
	RenderingServer.global_shader_parameter_set("u_wind_strength", wind_strength)
	RenderingServer.global_shader_parameter_set("u_frost", frost)
	RenderingServer.global_shader_parameter_set("u_wetness", wetness)

	_sync_all_shared_materials()


func _sync_single_material(mat: ShaderMaterial) -> void:
	mat.set_shader_parameter("uDusk", current_dusk)
	mat.set_shader_parameter("uClearDay", current_clear_day)
	mat.set_shader_parameter("uNight", current_night)
	mat.set_shader_parameter("uSquall", current_squall)
	mat.set_shader_parameter("uHighland", current_highland)
	mat.set_shader_parameter("uWind", current_wind)


func _sync_all_shared_materials() -> void:
	var alive: Array[WeakRef] = []
	for wr in _shared_materials:
		var obj: Variant = wr.get_ref()
		if obj is ShaderMaterial:
			_sync_single_material(obj as ShaderMaterial)
			alive.append(wr)
	_shared_materials = alive


func _build_preset(weather_id: String, hour: float) -> Dictionary:
	match weather_id:
		"golden":
			return _preset_golden()
		"sunset":
			return _preset_sunset()
		"rain":
			return _preset_rain()
		"night":
			return _preset_night()
		"snow", "frost":
			return _preset_frost()
		_:
			return _preset_clear_by_hour(hour)


func _preset_clear_by_hour(hour: float) -> Dictionary:
	if hour < 5.5 or hour >= 20.5:
		return _preset_night()
	if hour >= 18.0 and hour < 20.5:
		var t: float = clampf((hour - 18.0) / 2.5, 0.0, 1.0)
		return _lerp_preset(_preset_sunset(), _preset_night(), smoothstep(0.0, 1.0, t))
	if hour >= 16.0 and hour < 18.0:
		var t: float = clampf((hour - 16.0) / 2.0, 0.0, 1.0)
		return _lerp_preset(_preset_golden(), _preset_sunset(), smoothstep(0.0, 1.0, t))
	if hour >= 14.5 and hour < 16.0:
		var t: float = clampf((hour - 14.5) / 1.5, 0.0, 1.0)
		return _lerp_preset(_preset_clear_day(hour), _preset_golden(), smoothstep(0.0, 1.0, t))
	if hour >= 5.5 and hour < 7.5:
		var t: float = clampf((hour - 5.5) / 2.0, 0.0, 1.0)
		return _lerp_preset(_preset_golden(), _preset_clear_day(hour), smoothstep(0.0, 1.0, t))
	return _preset_clear_day(hour)


func _preset_clear_day(hour: float) -> Dictionary:
	# Exact Small Magic v2.2.1 clear-day sky & sun palette (palette.ts + sky.ts clearSky!)
	var day_t: float = clampf((hour - 6.0) / 12.0, 0.05, 0.95)
	var az: float = lerpf(-1.05, 0.83, smoothstep(0.05, 0.95, day_t))
	var elev: float = sin(day_t * PI) * 0.28 + 0.205
	var sun_dir := Vector3(sin(az), elev, -cos(az) * 0.85).normalized()

	return {
		"sun_dir": sun_dir,
		"sun_col": PAL_SUN,
		"sky_col": PAL_SKY,
		"haze_col": PAL_HAZE,
		"haze_sun_col": PAL_HAZE_SUN,
		"air_k": PAL_AIR_K,
		"wind_strength": 1.0,
		"frost": 0.0,
		"wetness": 0.0,
		"dusk": 0.0,
		"clear_day": 1.0,
		"night": 0.0,
		"squall": 0.0,
		"highland": 1.0,
		"cloud_layers": Vector4(0.0, 0.0, 0.0, 0.0),
		"light_color": Color(1.0, 0.94, 0.82),
		"light_energy": 1.22,
		"shadow_opacity": 0.99,
		"zenith_color": Color(0.039, 0.180, 0.671),  # #0a2eab
		"horizon_color": Color(0.682, 0.937, 1.0),   # #aeefff
		"cloud_color": Color(1.45, 1.42, 1.36),      # #fffaf0 * 1.45
		"cloud_mid": Color(0.918, 0.918, 1.0),       # #eaeaff
		"cloud_shade": Color(0.475, 0.612, 0.886),   # #799ce2
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}


func _preset_golden() -> Dictionary:
	return {
		"sun_dir": Vector3(0.76, 0.28, -0.58).normalized(),
		"sun_col": PAL_SUN,
		"sky_col": PAL_SKY,
		"haze_col": PAL_HAZE,
		"haze_sun_col": PAL_HAZE_SUN,
		"air_k": PAL_AIR_K,
		"wind_strength": 0.95,
		"frost": 0.0,
		"wetness": 0.0,
		"dusk": 0.55,
		"clear_day": 0.45,
		"night": 0.0,
		"squall": 0.0,
		"highland": 1.0,
		"cloud_layers": Vector4(0.55, 0.0, 0.0, 0.0),
		"light_color": Color(1.0, 0.82, 0.58),
		"light_energy": 1.18,
		"shadow_opacity": 0.84,
		"zenith_color": Color(0.06, 0.14, 0.58),
		"horizon_color": Color(0.96, 0.68, 0.54),
		"cloud_color": Color(1.42, 1.12, 0.82),
		"cloud_mid": Color(0.88, 0.66, 0.72),
		"cloud_shade": Color(0.36, 0.34, 0.66),
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}


func _preset_sunset() -> Dictionary:
	# Exact Small Magic sunset cloudLayers.x = 1.0 (sky.ts evening + cumulus.ts amber/violet/blush towers!)
	return {
		"sun_dir": Vector3(0.86, 0.455, -0.48).normalized(),
		"sun_col": PAL_SUN,
		"sky_col": PAL_SKY,
		"haze_col": PAL_HAZE,
		"haze_sun_col": PAL_HAZE_SUN,
		"air_k": PAL_AIR_K,
		"wind_strength": 0.82,
		"frost": 0.0,
		"wetness": 0.0,
		"dusk": 1.0,
		"clear_day": 0.0,
		"night": 0.0,
		"squall": 0.0,
		"highland": 1.0,
		"cloud_layers": Vector4(1.0, 0.0, 0.0, 0.0),
		"light_color": Color(1.0, 0.68, 0.42),
		"light_energy": 1.15,
		"shadow_opacity": 0.82,
		"zenith_color": Color(0.036, 0.056, 0.352),
		"horizon_color": Color(0.96, 0.56, 0.44),
		"cloud_color": Color(1.45, 0.96, 0.58),
		"cloud_mid": Color(0.82, 0.42, 0.56),
		"cloud_shade": Color(0.24, 0.16, 0.42),
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}


func _preset_rain() -> Dictionary:
	return {
		"sun_dir": Vector3(0.38, 0.64, -0.66).normalized(),
		"sun_col": PAL_SUN * 0.55,
		"sky_col": PAL_SKY * 0.72,
		"haze_col": Vector3(0.248, 0.428, 0.605),
		"haze_sun_col": Vector3(0.45, 0.54, 0.66),
		"air_k": 0.0052,
		"wind_strength": 1.65,
		"frost": 0.0,
		"wetness": 0.92,
		"dusk": 0.0,
		"clear_day": 0.0,
		"night": 0.0,
		"squall": 0.25,
		"highland": 1.0,
		"cloud_layers": Vector4(0.0, 0.85, 0.0, 0.15),
		"light_color": Color(0.76, 0.84, 0.94),
		"light_energy": 0.76,
		"shadow_opacity": 0.48,
		"zenith_color": Color(0.18, 0.28, 0.44),
		"horizon_color": Color(0.52, 0.64, 0.76),
		"cloud_color": Color(0.74, 0.80, 0.88),
		"cloud_mid": Color(0.50, 0.58, 0.68),
		"cloud_shade": Color(0.24, 0.30, 0.42),
		"moonlight": 0.0,
		"galaxy_mode": 0.0,
	}


func _preset_night() -> Dictionary:
	return {
		"sun_dir": Vector3(-0.46, 0.54, 0.70).normalized(),
		"sun_col": MOON_KEY,
		"sky_col": MOON_FILL,
		"haze_col": MOON_HAZE,
		"haze_sun_col": MOON_RIM,
		"air_k": PAL_AIR_K,
		"wind_strength": 0.65,
		"frost": 0.0,
		"wetness": 0.0,
		"dusk": 0.0,
		"clear_day": 0.0,
		"night": 1.0,
		"squall": 0.0,
		"highland": 1.0,
		"cloud_layers": Vector4(0.0, 0.0, 0.0, 0.0),
		"light_color": Color(0.68, 0.80, 1.0),
		"light_energy": 0.62,
		"shadow_opacity": 0.70,
		"zenith_color": Color(0.004, 0.009, 0.055),
		"horizon_color": Color(0.095, 0.23, 0.442),
		"cloud_color": Color(0.42, 0.54, 0.82),
		"cloud_mid": Color(0.22, 0.30, 0.54),
		"cloud_shade": Color(0.08, 0.12, 0.28),
		"moonlight": 1.0,
		"galaxy_mode": 0.0,
	}


func _preset_frost() -> Dictionary:
	var base := _preset_clear_day(11.0)
	base["frost"] = 0.88
	base["clear_day"] = 0.20
	base["cloud_layers"] = Vector4(0.0, 0.0, 0.80, 0.0)
	base["wind_strength"] = 1.35
	return base


func _lerp_preset(a: Dictionary, b: Dictionary, t: float) -> Dictionary:
	var out: Dictionary = {}
	for key in a.keys():
		if not b.has(key):
			out[key] = a[key]
			continue
		var va: Variant = a[key]
		var vb: Variant = b[key]
		if va is Vector3 and vb is Vector3:
			out[key] = (va as Vector3).lerp(vb as Vector3, t)
		elif va is Vector4 and vb is Vector4:
			out[key] = (va as Vector4).lerp(vb as Vector4, t)
		elif va is Color and vb is Color:
			out[key] = (va as Color).lerp(vb as Color, t)
		elif (va is float or va is int) and (vb is float or vb is int):
			out[key] = lerpf(float(va), float(vb), t)
		else:
			out[key] = vb if t >= 0.5 else va
	for key in b.keys():
		if not out.has(key):
			out[key] = b[key]
	if out.has("sun_dir") and out["sun_dir"] is Vector3:
		out["sun_dir"] = (out["sun_dir"] as Vector3).normalized()
	return out


func _sync_player_position(pos: Vector3) -> void:
	if pos.distance_squared_to(_last_player_pos) > 0.0001:
		_last_player_pos = pos
		RenderingServer.global_shader_parameter_set("u_player_pos", pos)


func _on_weather_changed(weather_id: String) -> void:
	if current_atmosphere_mode != "outdoor":
		current_weather = weather_id.strip_edges().to_lower()
		return
	var hour: float = float(_ws.get("time_of_day")) if (_ws != null and is_instance_valid(_ws)) else current_hour
	apply_preset(weather_id, hour)


func _on_time_of_day_changed(hour_val: float) -> void:
	if current_atmosphere_mode != "outdoor":
		current_hour = fposmod(hour_val, 24.0)
		return
	var weather: String = str(_ws.get("current_weather")) if (_ws != null and is_instance_valid(_ws)) else current_weather
	apply_preset(weather, hour_val)


func _on_graphics_tier_changed(new_tier: int) -> void:
	_apply_graphics_tier(new_tier)
	if sun_light and current_atmosphere_mode in ["castle_interior", "cavern"]:
		sun_light.shadow_enabled = new_tier >= 2


## True when the active graphics tier may pay for a sun shadow map.
## GraphicsManager is an autoload at /root/GraphicsManager (the same path this file
## already resolves for its tier sync); Tier.LOW=0, MEDIUM=1, HIGH=2.
func _tier_allows_sun_shadows() -> bool:
	var gm := get_node_or_null("/root/GraphicsManager")
	if gm == null:
		return true
	return int(gm.get("current_tier")) >= 2
