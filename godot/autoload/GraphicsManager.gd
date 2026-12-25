extends Node
## Mobile-first GPU Hardware Fingerprinting & Closed-Loop DRS Graphics Manager.
##
## Preserves the 3 user-selectable presets (Tier.LOW / Tier.MEDIUM / Tier.HIGH) while
## automatically profiling real Vulkan/Metal/GLES adapters into 4 hardware profiles:
##   - MOBILE_LOW      : Low-end ARM Mali-G3x/G5x/T, Adreno 3xx/4xx/5xx/61x-63x, PowerVR, Software
##   - MOBILE_BALANCED : Mainstream Adreno 640-725, Mali-G68/G77/G78/G610, mid Apple GPU
##   - MOBILE_HIGH     : Flagship Adreno 730+/8xx, Immortalis/Mali-G710+, Apple A15-A19/M, Xclipse 940+
##   - DESKTOP_ULTRA   : Desktop discrete NVIDIA / AMD / Intel Arc / macOS Apple Silicon
##
## On mobile TBDR GPUs, disables expensive hardware MSAA tile resolves by default, adapts to
## 60/90/120 Hz high-refresh displays, and runs a zero-GC closed-loop Dynamic Resolution Scaler
## (DRS) over a 45-frame P85 window (`0.62 .. base_scale`) with automatic post-transition recovery.

enum Tier { LOW = 0, MEDIUM = 1, HIGH = 2 }
enum HardwareProfile {
	MOBILE_LOW = 0,
	MOBILE_BALANCED = 1,
	MOBILE_HIGH = 2,
	DESKTOP_ULTRA = 3,
}

signal tier_changed(new_tier: int)
signal drs_scale_changed(new_scale: float)

const DRS_MIN_SCALE: float = 0.62
const DRS_WINDOW_SIZE: int = 45
const DRS_STEP_DOWN: float = 0.08
const DRS_STEP_UP: float = 0.06
const DRS_UP_STABLE_FRAMES: int = 90
const DRS_DEFAULT_GRACE_FRAMES: int = 25

const TIER_CONFIG: Dictionary = {
	Tier.LOW: {
		"label": "省电流畅",
		"render_scale": 0.68,
		"msaa": Viewport.MSAA_DISABLED,
		"screen_space_aa": Viewport.SCREEN_SPACE_AA_DISABLED,
		"grass_density": 0.38,
		"grass_max_dist": 44.0,
		"planar_reflection": false,
		"reflection_scale": 0.25,
		"shadow_max_distance": 52.0,
		"foliage_shadow_radius": 45.0,
		"active_chunk_radius": 1,
		"mid_chunk_radius": 1,
		"hlod_chunk_radius": 3,
		"target_fps": 30,
	},
	Tier.MEDIUM: {
		"label": "均衡 60 帧",
		"render_scale": 0.85,
		"msaa": Viewport.MSAA_DISABLED,
		"screen_space_aa": Viewport.SCREEN_SPACE_AA_FXAA,
		"grass_density": 0.72,
		"grass_max_dist": 70.0,
		"planar_reflection": false,
		"reflection_scale": 0.35,
		"shadow_max_distance": 82.0,
		"foliage_shadow_radius": 52.0,
		"active_chunk_radius": 1,
		"mid_chunk_radius": 2,
		"hlod_chunk_radius": 4,
		"target_fps": 60,
	},
	Tier.HIGH: {
		"label": "晴岚极致",
		"render_scale": 1.0,
		"msaa": Viewport.MSAA_2X,
		"screen_space_aa": Viewport.SCREEN_SPACE_AA_DISABLED,
		"grass_density": 1.0,
		"grass_max_dist": 100.0,
		"planar_reflection": true,
		"reflection_scale": 0.5,
		"shadow_max_distance": 115.0,
		"foliage_shadow_radius": 72.0,
		"active_chunk_radius": 1,
		"mid_chunk_radius": 2,
		"hlod_chunk_radius": 5,
		"target_fps": 60,
	},
}

const PROFILE_NAMES: Dictionary = {
	HardwareProfile.MOBILE_LOW: "MOBILE_LOW",
	HardwareProfile.MOBILE_BALANCED: "MOBILE_BALANCED",
	HardwareProfile.MOBILE_HIGH: "MOBILE_HIGH",
	HardwareProfile.DESKTOP_ULTRA: "DESKTOP_ULTRA",
}

var current_tier: int = Tier.HIGH
var hardware_profile: int = HardwareProfile.DESKTOP_ULTRA
var gpu_adapter_name: String = ""
var gpu_vendor_name: String = ""
var gpu_family: String = "unknown"
var cpu_cores: int = 4
var display_refresh_hz: float = 60.0
var is_mobile_device: bool = false
var is_software_gpu: bool = false
var high_refresh_enabled: bool = true

# Closed-loop Adaptive DRS state (zero per-frame allocations)
var drs_enabled: bool = true
var drs_scale: float = 1.0
var drs_base_scale: float = 1.0
var drs_p85_ms: float = 0.0
var drs_step_downs: int = 0
var drs_step_ups: int = 0

var _drs_samples := PackedFloat32Array()
var _drs_scratch := PackedFloat32Array()
var _drs_head: int = 0
var _drs_count: int = 0
var _drs_grace_frames: int = DRS_DEFAULT_GRACE_FRAMES
var _drs_cooldown_frames: int = 0
var _drs_fast_streak: int = 0
var _drs_eval_counter: int = 0
var _effective_target_fps: int = 60
var _qa_mode: bool = false


func _init() -> void:
	_drs_samples.resize(DRS_WINDOW_SIZE)
	_drs_scratch.resize(DRS_WINDOW_SIZE)


func _ready() -> void:
	if _drs_samples.size() != DRS_WINDOW_SIZE:
		_drs_samples.resize(DRS_WINDOW_SIZE)
	if _drs_scratch.size() != DRS_WINDOW_SIZE:
		_drs_scratch.resize(DRS_WINDOW_SIZE)
	_qa_mode = _detect_qa_mode()
	detect_hardware_profile()
	_connect_transition_signals()

	match hardware_profile:
		HardwareProfile.MOBILE_LOW:
			set_tier(Tier.LOW)
		HardwareProfile.MOBILE_BALANCED:
			set_tier(Tier.MEDIUM)
		_:
			set_tier(Tier.HIGH)


func _detect_qa_mode() -> bool:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--qa-capture="):
			return true
	for arg in OS.get_cmdline_args():
		if arg.begins_with("--qa-capture="):
			return true
	return false


func _connect_transition_signals() -> void:
	var tree := get_tree()
	if tree == null or tree.root == null:
		return
	var ws := tree.root.get_node_or_null("WorldState")
	if ws == null:
		return
	if ws.has_signal("sanctuary_transition_requested") and not ws.is_connected("sanctuary_transition_requested", _on_scene_transition_1):
		ws.connect("sanctuary_transition_requested", _on_scene_transition_1)
	if ws.has_signal("sanctuary_exited") and not ws.is_connected("sanctuary_exited", _on_scene_transition_0):
		ws.connect("sanctuary_exited", _on_scene_transition_0)
	if ws.has_signal("teleport_requested") and not ws.is_connected("teleport_requested", _on_scene_transition_2):
		ws.connect("teleport_requested", _on_scene_transition_2)
	if ws.has_signal("castle_hall_toggled") and not ws.is_connected("castle_hall_toggled", _on_scene_transition_2):
		ws.connect("castle_hall_toggled", _on_scene_transition_2)


func _on_scene_transition_0() -> void:
	reset_drs_for_transition(DRS_DEFAULT_GRACE_FRAMES)


func _on_scene_transition_1(_a: Variant) -> void:
	reset_drs_for_transition(DRS_DEFAULT_GRACE_FRAMES)


func _on_scene_transition_2(_a: Variant, _b: Variant) -> void:
	reset_drs_for_transition(DRS_DEFAULT_GRACE_FRAMES)


func detect_hardware_profile() -> Dictionary:
	is_mobile_device = OS.has_feature("android") or OS.has_feature("ios") or OS.has_feature("mobile")
	cpu_cores = maxi(1, OS.get_processor_count())
	gpu_adapter_name = ""
	gpu_vendor_name = ""
	if not DisplayServer.get_name().to_lower().contains("headless"):
		gpu_adapter_name = RenderingServer.get_video_adapter_name()
		gpu_vendor_name = RenderingServer.get_video_adapter_vendor()
		var hz := DisplayServer.screen_get_refresh_rate()
		display_refresh_hz = hz if hz >= 24.0 and hz <= 360.0 else 60.0
	else:
		gpu_adapter_name = "Headless"
		display_refresh_hz = 60.0

	var combined := ("%s %s" % [gpu_vendor_name, gpu_adapter_name]).to_lower()
	is_software_gpu = (
		combined.contains("swiftshader")
		or combined.contains("llvmpipe")
		or combined.contains("lavapipe")
		or combined.contains("software rasterizer")
		or combined.contains("basic render driver")
	)

	if is_software_gpu:
		gpu_family = "software"
		hardware_profile = HardwareProfile.MOBILE_LOW
	elif combined.contains("adreno") or combined.contains("qualcomm"):
		gpu_family = "adreno"
		var model := _extract_first_3digit(gpu_adapter_name)
		if model >= 730 or model >= 800:
			hardware_profile = HardwareProfile.MOBILE_HIGH
		elif model >= 640 or model == 0:
			hardware_profile = HardwareProfile.MOBILE_BALANCED
		else:
			hardware_profile = HardwareProfile.MOBILE_LOW
	elif combined.contains("immortalis") or combined.contains("mali"):
		gpu_family = "mali"
		if combined.contains("immortalis") or _contains_any(combined, ["g710", "g715", "g720", "g725", "g925"]):
			hardware_profile = HardwareProfile.MOBILE_HIGH
		elif _contains_any(combined, ["g68", "g77", "g78", "g610", "g615", "g620"]):
			hardware_profile = HardwareProfile.MOBILE_BALANCED
		else:
			hardware_profile = HardwareProfile.MOBILE_LOW
	elif combined.contains("xclipse"):
		gpu_family = "xclipse"
		var model := _extract_first_3digit(gpu_adapter_name)
		hardware_profile = HardwareProfile.MOBILE_HIGH if model >= 940 else HardwareProfile.MOBILE_BALANCED
	elif combined.contains("powervr") or combined.contains("imagination"):
		gpu_family = "powervr"
		hardware_profile = HardwareProfile.MOBILE_LOW
	elif combined.contains("apple"):
		gpu_family = "apple"
		if not is_mobile_device:
			hardware_profile = HardwareProfile.DESKTOP_ULTRA
		elif _contains_any(combined, ["a15", "a16", "a17", "a18", "a19", "m1", "m2", "m3", "m4"]):
			hardware_profile = HardwareProfile.MOBILE_HIGH
		elif _contains_any(combined, ["a10", "a11", "a12", "a13"]):
			hardware_profile = HardwareProfile.MOBILE_LOW
		else:
			hardware_profile = HardwareProfile.MOBILE_HIGH if cpu_cores >= 6 else HardwareProfile.MOBILE_BALANCED
	else:
		if combined.contains("nvidia") or combined.contains("geforce") or combined.contains("rtx") or combined.contains("gtx"):
			gpu_family = "nvidia"
		elif combined.contains("amd") or combined.contains("radeon") or combined.contains("rdna"):
			gpu_family = "amd"
		elif combined.contains("intel"):
			gpu_family = "intel"
		else:
			gpu_family = "unknown"

		if is_mobile_device:
			hardware_profile = HardwareProfile.MOBILE_BALANCED
		elif gpu_family == "intel" and _contains_any(combined, ["hd graphics 4", "hd graphics 5", "uhd graphics 60"]) and cpu_cores <= 4:
			hardware_profile = HardwareProfile.MOBILE_HIGH
		else:
			hardware_profile = HardwareProfile.DESKTOP_ULTRA

	# Protect low-core mobile SoCs from overheating regardless of driver string
	if is_mobile_device and cpu_cores <= 4 and hardware_profile > HardwareProfile.MOBILE_LOW:
		hardware_profile = HardwareProfile.MOBILE_LOW

	# Allow explicit CLI override for QA/device emulation: --hw-profile=MOBILE_BALANCED
	var override_str := _parse_profile_override()
	match override_str:
		"MOBILE_LOW":
			hardware_profile = HardwareProfile.MOBILE_LOW
		"MOBILE_BALANCED":
			hardware_profile = HardwareProfile.MOBILE_BALANCED
		"MOBILE_HIGH":
			hardware_profile = HardwareProfile.MOBILE_HIGH
		"DESKTOP_ULTRA":
			hardware_profile = HardwareProfile.DESKTOP_ULTRA

	return get_hardware_profile()


func _parse_profile_override() -> String:
	for list_args in [OS.get_cmdline_user_args(), OS.get_cmdline_args()]:
		for arg in list_args:
			if arg.begins_with("--hw-profile="):
				return arg.substr("--hw-profile=".length()).strip_edges().to_upper()
	return ""


func _contains_any(haystack: String, needles: Array[String]) -> bool:
	for n in needles:
		if haystack.contains(n):
			return true
	return false


func _extract_first_3digit(text: String) -> int:
	var run := ""
	for i in range(text.length()):
		var ch := text.substr(i, 1)
		if ch >= "0" and ch <= "9":
			run += ch
			if run.length() == 3:
				return int(run)
		else:
			run = ""
	return 0


func _resolve_target_fps(base_target: int) -> int:
	if _qa_mode or not high_refresh_enabled:
		return base_target
	if current_tier == Tier.LOW:
		return base_target
	if hardware_profile == HardwareProfile.MOBILE_BALANCED:
		return 60
	if hardware_profile == HardwareProfile.MOBILE_HIGH:
		return 90 if display_refresh_hz >= 88.0 else 60
	if hardware_profile == HardwareProfile.DESKTOP_ULTRA:
		if display_refresh_hz >= 115.0:
			return 120
		if display_refresh_hz >= 88.0:
			return 90
	return base_target


func set_tier(tier: int) -> void:
	current_tier = clampi(tier, Tier.LOW, Tier.HIGH)
	var cfg: Dictionary = get_config()
	drs_base_scale = float(cfg["render_scale"])
	drs_scale = drs_base_scale
	_effective_target_fps = _resolve_target_fps(int(cfg["target_fps"]))

	var vp := get_viewport()
	if vp:
		vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
		vp.scaling_3d_scale = drs_scale
		vp.msaa_3d = int(cfg["msaa"])
		vp.screen_space_aa = int(cfg["screen_space_aa"])
	Engine.max_fps = _effective_target_fps
	reset_drs_for_transition(DRS_DEFAULT_GRACE_FRAMES)
	tier_changed.emit(current_tier)


func get_config() -> Dictionary:
	var cfg: Dictionary = (TIER_CONFIG[current_tier] as Dictionary).duplicate()
	# Mobile TBDR zero-bandwidth protection: never run hardware MSAA on mobile GPUs
	if is_mobile_device or hardware_profile != HardwareProfile.DESKTOP_ULTRA:
		cfg["msaa"] = Viewport.MSAA_DISABLED
		cfg["screen_space_aa"] = (
			Viewport.SCREEN_SPACE_AA_DISABLED
			if current_tier == Tier.LOW
			else Viewport.SCREEN_SPACE_AA_FXAA
		)
		if current_tier == Tier.HIGH and hardware_profile == HardwareProfile.MOBILE_HIGH:
			cfg["render_scale"] = 0.90
			cfg["reflection_scale"] = 0.35
			cfg["shadow_max_distance"] = 110.0
	cfg["target_fps"] = _effective_target_fps
	cfg["hardware_profile"] = str(PROFILE_NAMES.get(hardware_profile, "DESKTOP_ULTRA"))
	return cfg


func get_hardware_profile() -> Dictionary:
	return {
		"profile": str(PROFILE_NAMES.get(hardware_profile, "DESKTOP_ULTRA")),
		"profile_id": hardware_profile,
		"is_mobile": is_mobile_device or hardware_profile != HardwareProfile.DESKTOP_ULTRA,
		"is_software": is_software_gpu,
		"gpu_adapter": gpu_adapter_name,
		"gpu_vendor": gpu_vendor_name,
		"gpu_family": gpu_family,
		"cpu_cores": cpu_cores,
		"refresh_rate_hz": snappedf(display_refresh_hz, 0.1),
		"target_fps": _effective_target_fps,
		"drs_enabled": drs_enabled,
		"drs_scale": snappedf(drs_scale, 0.01),
		"drs_base_scale": snappedf(drs_base_scale, 0.01),
	}


func reset_drs_for_transition(grace_frames: int = DRS_DEFAULT_GRACE_FRAMES) -> void:
	_drs_head = 0
	_drs_count = 0
	_drs_cooldown_frames = 0
	_drs_fast_streak = 0
	_drs_eval_counter = 0
	_drs_grace_frames = maxi(0, grace_frames)
	drs_p85_ms = 0.0
	if not is_equal_approx(drs_scale, drs_base_scale):
		drs_scale = drs_base_scale
		var vp := get_viewport()
		if vp:
			vp.scaling_3d_scale = drs_scale
		drs_scale_changed.emit(drs_scale)


func _process(delta: float) -> void:
	if not drs_enabled or _qa_mode:
		return
	var frame_ms := delta * 1000.0
	if frame_ms <= 0.1 or frame_ms > 200.0:
		return
	if _drs_grace_frames > 0:
		_drs_grace_frames -= 1
		return

	_drs_samples[_drs_head] = frame_ms
	_drs_head = (_drs_head + 1) % DRS_WINDOW_SIZE
	if _drs_count < DRS_WINDOW_SIZE:
		_drs_count += 1
	if _drs_cooldown_frames > 0:
		_drs_cooldown_frames -= 1

	var budget_ms := 1000.0 / float(maxi(30, _effective_target_fps))
	var up_thresh := budget_ms * 1.03
	if frame_ms <= up_thresh:
		_drs_fast_streak += 1
	else:
		_drs_fast_streak = 0

	if _drs_count < DRS_WINDOW_SIZE or _drs_cooldown_frames > 0:
		return

	_drs_eval_counter += 1
	if _drs_eval_counter < 15:
		return
	_drs_eval_counter = 0

	for i in range(DRS_WINDOW_SIZE):
		_drs_scratch[i] = _drs_samples[i]
	_drs_scratch.sort()
	var p85_idx := mini(DRS_WINDOW_SIZE - 1, int(floor(float(DRS_WINDOW_SIZE - 1) * 0.85)))
	drs_p85_ms = _drs_scratch[p85_idx]

	var down_thresh := budget_ms * (1.08 if (is_mobile_device or hardware_profile != HardwareProfile.DESKTOP_ULTRA) else 1.28)
	if drs_p85_ms > down_thresh and drs_scale > DRS_MIN_SCALE + 0.005:
		drs_scale = maxf(DRS_MIN_SCALE, snappedf(drs_scale - DRS_STEP_DOWN, 0.01))
		drs_step_downs += 1
		_drs_fast_streak = 0
		_drs_cooldown_frames = DRS_WINDOW_SIZE
		_apply_drs_scale()
	elif _drs_fast_streak >= DRS_UP_STABLE_FRAMES and drs_scale < drs_base_scale - 0.005 and drs_p85_ms <= budget_ms * 1.03:
		drs_scale = minf(drs_base_scale, snappedf(drs_scale + DRS_STEP_UP, 0.01))
		drs_step_ups += 1
		_drs_fast_streak = 0
		_drs_cooldown_frames = DRS_WINDOW_SIZE
		_apply_drs_scale()


func _apply_drs_scale() -> void:
	var vp := get_viewport()
	if vp:
		vp.scaling_3d_scale = drs_scale
	drs_scale_changed.emit(drs_scale)


func get_metrics() -> Dictionary:
	var cfg := get_config()
	var msaa_val := int(cfg["msaa"])
	var msaa_label := "OFF" if msaa_val == Viewport.MSAA_DISABLED else ("2X" if msaa_val == Viewport.MSAA_2X else "4X")
	return {
		"fps": Performance.get_monitor(Performance.TIME_FPS),
		"frame_ms": Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0,
		"draw_calls": int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)),
		"primitives": int(Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)),
		"vram_mb": Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / (1024.0 * 1024.0),
		"static_mem_mb": Performance.get_monitor(Performance.MEMORY_STATIC) / (1024.0 * 1024.0),
		"tier_label": str(cfg["label"]),
		"hardware_profile": str(PROFILE_NAMES.get(hardware_profile, "DESKTOP_ULTRA")),
		"gpu_adapter": gpu_adapter_name,
		"refresh_rate_hz": snappedf(display_refresh_hz, 0.1),
		"target_fps": _effective_target_fps,
		"msaa_mode": msaa_label,
		"drs_scale": snappedf(drs_scale, 0.01),
		"drs_p85_ms": snappedf(drs_p85_ms, 0.02),
		"drs_step_downs": drs_step_downs,
		"drs_step_ups": drs_step_ups,
	}
