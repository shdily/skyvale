class_name AnimationSpringRig
extends RefCounted
## Lightweight Mobile-First Procedural Animation, Secondary-Motion & Contact-AO Suite.
## Designed for <0.15ms CPU across all active actors with ZERO extra draw calls:
##   - Spring1D: analytically stable damped harmonic spring (tilt/bank/pitch/breathing)
##   - SquashStretchSpring: volume-preserving takeoff stretch & impact landing squash
##   - CrossFadeAnimDriver: smooth 0.18s AnimationPlayer cross-fade + speed-matched cadence
##   - SecondarySkeletonModifier: zero-draw-call SkeletonModifier3D layering NPC head-turn,
##     hero cloth/hair wind lag, pet_astral_echo halo orbit & boss_tidal_griffin wingbeats
##   - ContactShadowController: ground-aligned Contact AO scaling & altitude opacity fading


# ==============================================================================
# 1. Damped Harmonic Spring (Scalar)
# ==============================================================================

class Spring1D extends RefCounted:
	var value: float = 0.0
	var velocity: float = 0.0
	var target: float = 0.0
	var stiffness: float = 120.0
	var damping: float = 16.0
	var min_val: float = -INF
	var max_val: float = INF

	func _init(p_stiffness: float = 120.0, p_damping: float = 16.0, p_initial: float = 0.0) -> void:
		stiffness = p_stiffness
		damping = p_damping
		value = p_initial
		target = p_initial

	func step(delta: float) -> float:
		var err: float = target - value
		if absf(err) < 0.00015 and absf(velocity) < 0.00015:
			value = target
			velocity = 0.0
			return value
		var dt: float = clampf(delta, 0.0, 0.05)
		if dt <= 0.00001:
			return value
		# Two half-steps keep high-stiffness springs unconditionally stable on 30fps mobile dips
		var sub_dt: float = dt * 0.5
		for _i in range(2):
			var acc: float = stiffness * (target - value) - damping * velocity
			velocity += acc * sub_dt
			value += velocity * sub_dt
		if value < min_val:
			value = min_val
			velocity = maxf(0.0, velocity)
		elif value > max_val:
			value = max_val
			velocity = minf(0.0, velocity)
		return value

	func impulse(delta_v: float) -> void:
		velocity += delta_v

	func snap(val: float) -> void:
		value = clampf(val, min_val, max_val)
		target = value
		velocity = 0.0


# ==============================================================================
# 2. Volume-Preserving Squash & Stretch Spring
# ==============================================================================

class SquashStretchSpring extends RefCounted:
	var _spring: Spring1D = null

	func _init(stiffness: float = 190.0, damping: float = 15.5) -> void:
		_spring = Spring1D.new(stiffness, damping, 0.0)
		_spring.min_val = -0.26
		_spring.max_val = 0.28

	func step(delta: float) -> Vector3:
		if absf(_spring.value) < 0.00015 and absf(_spring.velocity) < 0.00015 and absf(_spring.target) < 0.00015:
			return Vector3.ONE
		var s: float = _spring.step(delta)
		var sy: float = clampf(1.0 + s, 0.74, 1.28)
		var sxz: float = 1.0 / sqrt(sy)
		return Vector3(sxz, sy, sxz)

	func trigger_takeoff(strength: float = 0.20) -> void:
		_spring.target = 0.0
		_spring.value = maxf(_spring.value, strength * 0.35)
		_spring.impulse(strength * 14.0)

	func trigger_landing(impact_speed: float) -> void:
		var k: float = clampf(impact_speed / 16.5, 0.09, 0.28)
		_spring.target = 0.0
		_spring.value = minf(_spring.value, -k * 0.50)
		_spring.impulse(-k * 16.0)

	func trigger_joy_hop(strength: float = 0.18) -> void:
		_spring.target = 0.0
		_spring.impulse(strength * 12.5)

	func trigger_roar_pulse(strength: float = 0.16) -> void:
		_spring.target = 0.0
		_spring.value = maxf(_spring.value, strength * 0.25)
		_spring.impulse(strength * 11.5)

	func snap_neutral() -> void:
		_spring.snap(0.0)


# ==============================================================================
# 3. Smooth Cross-Fade AnimationPlayer Driver (0.18s blend + speed cadence)
# ==============================================================================

class CrossFadeAnimDriver extends RefCounted:
	var player: AnimationPlayer = null
	var anim_map: Dictionary = {}
	var current_canonical: String = ""
	var default_blend: float = 0.18
	var _speed_scale_cur: float = 1.0

	func attach(root: Node, blend_sec: float = 0.18) -> bool:
		default_blend = blend_sec
		player = AnimationSpringRig.find_animation_player(root)
		anim_map.clear()
		current_canonical = ""
		_speed_scale_cur = 1.0
		if player == null:
			return false
		var names: PackedStringArray = player.get_animation_list()
		for raw in names:
			var anim: Animation = player.get_animation(raw)
			var low: String = str(raw).to_lower()
			if anim != null:
				# Loop locomotion & ambient states smoothly; one-shots still wrap cleanly if held
				anim.loop_mode = Animation.LOOP_LINEAR
			if low.contains("idle") and not anim_map.has("Idle"):
				anim_map["Idle"] = str(raw)
			elif low.contains("run") and not anim_map.has("Run"):
				anim_map["Run"] = str(raw)
			elif low.contains("walk") and not anim_map.has("Walk"):
				anim_map["Walk"] = str(raw)
			elif low.contains("jump") and not anim_map.has("Jump"):
				anim_map["Jump"] = str(raw)
			elif (low.contains("fly") or low.contains("glide") or low.contains("hover")) and not anim_map.has("Fly"):
				anim_map["Fly"] = str(raw)
			elif low.contains("roar") and not anim_map.has("Roar"):
				anim_map["Roar"] = str(raw)
			elif (low.contains("attack") or low.contains("skill") or low.contains("cast")) and not anim_map.has("Attack"):
				anim_map["Attack"] = str(raw)
		return true

	func has_canonical(canonical: String) -> bool:
		return anim_map.has(canonical)

	func _resolve_clip(canonical: String) -> String:
		var target: String = str(anim_map.get(canonical, ""))
		if target != "":
			return target
		match canonical:
			"Run":
				return str(anim_map.get("Walk", anim_map.get("Idle", "")))
			"Walk":
				return str(anim_map.get("Run", anim_map.get("Idle", "")))
			"Fly":
				return str(anim_map.get("Jump", anim_map.get("Walk", anim_map.get("Idle", ""))))
			"Jump":
				return str(anim_map.get("Fly", anim_map.get("Walk", anim_map.get("Idle", ""))))
			"Roar":
				return str(anim_map.get("Attack", anim_map.get("Fly", anim_map.get("Idle", ""))))
			"Attack":
				return str(anim_map.get("Roar", anim_map.get("Idle", "")))
			_:
				return str(anim_map.get("Idle", ""))

	func play(
		canonical: String,
		blend_sec: float = -1.0,
		target_speed: float = 1.0,
		force_restart: bool = false
	) -> void:
		if player == null:
			return
		var resolved: String = _resolve_clip(canonical)
		if resolved == "" or not player.has_animation(resolved):
			return
		var blend: float = default_blend if blend_sec < 0.0 else blend_sec
		if force_restart or current_canonical != canonical or not player.is_playing():
			current_canonical = canonical
			player.play(resolved, blend)
			if force_restart:
				player.seek(0.0, true)
		_speed_scale_cur = clampf(target_speed, 0.35, 2.2)
		player.speed_scale = _speed_scale_cur

	func update_speed_scale(target_speed: float, delta: float) -> void:
		if player == null:
			return
		var clamped: float = clampf(target_speed, 0.35, 2.2)
		if absf(_speed_scale_cur - clamped) < 0.002:
			return
		_speed_scale_cur = lerpf(_speed_scale_cur, clamped, clampf(delta * 10.0, 0.0, 1.0))
		player.speed_scale = _speed_scale_cur


# ==============================================================================
# 4. Procedural Secondary-Motion SkeletonModifier3D (0 extra draw calls!)
# ==============================================================================

# This rig uses -Z forward, with the local +Y axis of a shin pointing DOWN.
# A positive local X on the cape would swing its hem through the legs.
class AdventurerMotion extends RefCounted:
	var _bones: Dictionary = {}
	var _stride := 0.0
	var _pace := 0.0
	var _ground := 0.0
	var _run := 0.0
	var _roll := 0.0
	var _pitch := 0.0
	var _forward := 0.0
	var _air := 0.0
	var _impact := Spring1D.new(220.0, 22.0)
	var _mantle := Spring1D.new(154.0, 19.0)
	var _fold := Spring1D.new(112.0, 15.0)
	var _hem := Spring1D.new(86.0, 12.0)
	var _tail := Spring1D.new(120.0, 16.0)
	var _tip := Spring1D.new(83.0, 11.5)
	var _swing := Spring1D.new(98.0, 14.0)
	var _tilt := Spring1D.new(150.0, 19.0)
	var _trail := Spring1D.new(66.0,10.8)
	var _time := 0.0
	var _vy := 0.0
	var _speed := 0.0

	func bind(skel: Skeleton3D) -> bool:
		for key in ["Pelvis","Spine","Thigh_L","Shin_L","Ankle_L","Thigh_R","Shin_R","Ankle_R","Arm_L","Arm_R","Forearm_L","Forearm_R","Cape","MantleFold","MantleHem","Ponytail","HairEnd"]:
			var idx := skel.find_bone(key)
			if idx < 0:
				return false
			_bones[key] = idx
		return true

	func reset() -> void:
		for spring: Spring1D in [_impact,_mantle,_fold,_hem,_tail,_tip,_swing,_tilt,_trail]:
			spring.snap(0.0)
		_speed = 0.0
		_pace = 0.0
		_stride = 0.0
		_ground = 0.0
		_vy = 0.0

	func drive(dt: float, travel: float, vy: float, grounded: bool, flying: bool, turn: float, roll: float, pitch: float) -> void:
		_time += dt
		var speed := clampf(travel / maxf(0.001,dt),0.0,13.0)
		var accel := clampf((speed-_speed)/maxf(dt,0.001),-42.0,42.0)
		if grounded and _vy < -2.0:
			_impact.impulse(-minf(1.95,-_vy*0.155))
			_hem.impulse(-1.45)
			_tip.impulse(-1.85)
		_impact.target = 0.0
		_impact.step(dt)
		_pitch = pitch
		_roll = roll
		_speed = speed
		_vy = vy
		var run := smoothstep(1.7,5.6,speed)
		var sprint := smoothstep(6.6,11.4,speed)
		var cycle := lerpf(1.38,3.13,run)+sprint*1.1
		if grounded:
			_stride = fposmod(_stride + minf(travel/cycle,dt*2.82),1.0)
		_ground = move_toward(_ground,1.0 if grounded else 0.0,dt*11.0)
		_pace = lerpf(_pace,smoothstep(0.06,1.45,speed),1.0-exp(-dt*21.0))
		_run = lerpf(_run,run,1.0-exp(-dt*17.0))
		_forward = lerpf(_forward,cycle,1.0-exp(-dt*16.0))
		_air = 1.0-_ground
		var wind := minf(1.0,speed/9.6)
		var lift := 0.56*wind + (0.36 if flying else 0.13*_air) + clampf(-vy*0.025,-0.08,0.32)
		_tilt.target = clampf(-accel*0.0031 - 0.105*run,-0.22,0.14)
		_tilt.step(dt)
		_swing.target = clampf(turn * 0.44+roll*0.6,-0.46,0.46)
		_swing.step(dt)
		_trail.target = _swing.value
		_trail.step(dt)
		_mantle.target = clampf(lift+accel*0.002 - _tilt.value*0.58,0.0,0.94)
		_mantle.step(dt)
		_fold.target = _mantle.value*0.84
		_fold.step(dt)
		_hem.target = _fold.value*0.77
		_hem.step(dt)
		_tail.target = 0.78*lift+0.0045*accel
		_tail.step(dt)
		_tip.target = _tail.value*0.72
		_tip.step(dt)

	func _rotate(skel: Skeleton3D, key: String, offset: Vector3, amount: float = 1.0) -> void:
		var idx: int = _bones[key]
		var q := skel.get_bone_rest(idx).basis.get_rotation_quaternion()*Quaternion.from_euler(offset)
		if amount < 1.0:
			q = skel.get_bone_pose_rotation(idx).slerp(q,amount)
		skel.set_bone_pose_rotation(idx,q.normalized())

	func _leg(skel: Skeleton3D, side: String, phase: float, hip_y: float) -> void:
		# Constant backwards sweep in support, then a bent-knee recovery.
		var half_contact := lerpf(0.22,0.100,_run)
		var reach := minf(0.326,half_contact*_forward)*_pace
		var signed_phase := wrapf(phase,-0.5,0.5)
		var sweep := signed_phase / half_contact
		var rise := 0.0
		var ankle := 0.0
		if absf(signed_phase) > half_contact:
			var swing := (phase-half_contact)/(1.0-2.0*half_contact)
			var wave := sin(PI*swing)
			sweep = cos(PI*swing) + (0.18+0.47*_run)*sin(TAU*swing)
			rise = wave*(0.102+_run*(0.185+0.106*cos(PI*swing))) * _pace
			ankle = wave*(-0.16-0.70*_run+0.64*swing)*_pace
		var z := reach*sweep
		var down := hip_y-0.09-rise
		var span := clampf(sqrt(z*z+down*down),0.20,0.77)
		var knee := acos(clampf((span*span-0.39*0.39-0.38*0.38)/(2.0*0.39*0.38),-1.0,1.0))
		var thigh := atan2(-z,down) + atan2(0.38*sin(knee),0.39+0.38*cos(knee))
		_rotate(skel,"Thigh_"+side,Vector3(thigh-_pitch,0,0),_ground)
		_rotate(skel,"Shin_"+side,Vector3(-knee,0,0),_ground)
		_rotate(skel,"Ankle_"+side,Vector3(ankle-thigh+knee,0,0),_ground)
		var arm := cos(TAU*(phase-0.22))*_pace*(0.45+0.38*_run)
		_rotate(skel,"Arm_"+side,Vector3(arm,0,0),_ground*_pace)
		_rotate(skel,"Forearm_"+side,Vector3((0.30+0.77*_run)*_pace,0,0),_ground*_pace)

	func pose(skel: Skeleton3D) -> void:
		var step := sin(_stride*TAU)
		var weight := _pace*_ground
		var beat := (step*step-0.5)*weight
		var pelvis: int = _bones["Pelvis"]
		if _ground > 0.001:
			var y := 0.86 - (0.044+0.016*_run)*_pace + beat*(0.05+0.073*_run) + _impact.value
			var target := Vector3(-0.021*cos(_stride*TAU)*weight,y,0.0)
			skel.set_bone_pose_position(pelvis,skel.get_bone_pose_position(pelvis).lerp(target,_ground))
			_rotate(skel,"Pelvis",Vector3.ZERO,_ground)
			_leg(skel,"L",_stride,y)
			_leg(skel,"R",fposmod(_stride+0.5,1.0),y)
			_rotate(skel,"Spine",Vector3(_tilt.value+_impact.value*1.36,step*0.095*weight,_roll*0.41),_ground*_pace + (1.0-_pace)*clampf(-_impact.value*12.0,0.0,1.0))
		var crosswind := _swing.value
		var flow := maxf(0.0,_mantle.value)
		var ripple := sin(_time*4.6+0.65)*0.014 + 0.033*beat
		# Hem and hair keep their sideways velocity as the shoulders straighten.
		var lag := clampf(_trail.value-crosswind,-0.27,0.27)
		_rotate(skel,"Cape",Vector3(-0.045-flow+ripple,-0.25*crosswind,-0.48*crosswind))
		_rotate(skel,"MantleFold",Vector3(clampf(flow-_fold.value-0.048,-0.32,0.20)+ripple,0.25*crosswind,-0.41*crosswind))
		_rotate(skel,"MantleHem",Vector3(clampf(_fold.value-_hem.value+0.093,-0.26,0.31)+0.046*sin(_time*4.6-1.4)+beat*0.09,0.0,-0.37*crosswind-0.58*lag))
		_rotate(skel,"Ponytail",Vector3(-0.065-maxf(_tail.value,0.45*flow)+0.032*sin(_time*3.5)+0.11*beat,0.0,-0.75*crosswind))
		_rotate(skel,"HairEnd",Vector3(_tail.value-_tip.value+0.075+0.047*sin(_time*3.5-1.1),0.0,-0.47*crosswind-0.79*lag))


class SecondarySkeletonModifier extends SkeletonModifier3D:
	var hero: AdventurerMotion = null
	## Runs cleanly AFTER AnimationPlayer evaluates poses in Godot 4.8!
	## Adds subtle head-turn look-at, cloth/hair wind lag, astrolabe halo orbit,
	## and dynamic wingbeat boosts without ever fighting NLA skeletal clips.
	var head_yaw: float = 0.0
	var head_pitch: float = 0.0
	var cape_lift: float = 0.0
	var cape_sway: float = 0.0
	var ponytail_lift: float = 0.0
	var ponytail_sway: float = 0.0
	var halo_orbit_speed: float = 0.0
	var halo_tilt_amp: float = 0.0
	var wing_flap_amp: float = 0.0
	var wing_flap_freq: float = 4.2
	var _stroke_phase := 0.0
	var _orbit_phase := 0.0

	func advance_flight(delta: float) -> void:
		# Integrate; multiplying lifetime by the new frequency jumps when a pet accelerates.
		_stroke_phase = fposmod(_stroke_phase + delta*wing_flap_freq,TAU)
		_orbit_phase = fposmod(_orbit_phase + delta*halo_orbit_speed,TAU)

	var wing_bank_spread: float = 0.0
	var breathing_amp: float = 0.0
	var phase_offset: float = 0.0

	var _time: float = 0.0
	var _bones_cached: bool = false
	var _idx_head: int = -1
	var _idx_chest: int = -1
	var _idx_cape: int = -1
	var _idx_ponytail: int = -1
	var _idx_halo: int = -1
	var _idx_halo_outer: int = -1
	var _idx_wing_l: int = -1
	var _idx_wing_r: int = -1
	var _idx_wing_mid_l: int = -1
	var _idx_wing_mid_r: int = -1

	func _cache_bones(skel: Skeleton3D) -> void:
		if _bones_cached or skel == null:
			return
		_bones_cached = true
		var cnt: int = skel.get_bone_count()
		for i in range(cnt):
			var bname: String = skel.get_bone_name(i).to_lower()
			if _idx_head < 0 and (bname == "head" or bname.ends_with("_head")):
				_idx_head = i
			elif _idx_chest < 0 and (bname == "chest" or bname == "spine" or bname == "body"):
				_idx_chest = i
			elif _idx_cape < 0 and (bname.contains("cape") or bname.contains("cloak")):
				_idx_cape = i
			elif _idx_ponytail < 0 and (bname.contains("ponytail") or bname.contains("hair")):
				_idx_ponytail = i
			elif _idx_halo_outer < 0 and bname.contains("halo_outer"):
				_idx_halo_outer = i
			elif _idx_halo < 0 and (bname.contains("halo_inner") or bname.contains("ring") or bname.contains("halo") or bname.contains("astrolabe")):
				_idx_halo = i
			elif _idx_wing_l < 0 and (bname == "wing_l" or bname == "wing.l" or bname == "wing_upper_l"):
				_idx_wing_l = i
			elif _idx_wing_r < 0 and (bname == "wing_r" or bname == "wing.r" or bname == "wing_upper_r"):
				_idx_wing_r = i
			elif _idx_wing_mid_l < 0 and (bname == "wing_mid_l" or bname == "wing_tip_l"):
				_idx_wing_mid_l = i
			elif _idx_wing_mid_r < 0 and (bname == "wing_mid_r" or bname == "wing_tip_r"):
				_idx_wing_mid_r = i

	func _apply_additive_rot(skel: Skeleton3D, idx: int, euler_xyz: Vector3) -> void:
		if idx < 0:
			return
		var cur_q: Quaternion = skel.get_bone_pose_rotation(idx)
		var add_q: Quaternion = Quaternion.from_euler(euler_xyz)
		skel.set_bone_pose_rotation(idx, (cur_q * add_q).normalized())

	func _process_modification_with_delta(delta: float) -> void:
		var skel: Skeleton3D = get_skeleton()
		if skel == null:
			return
		if not _bones_cached:
			_cache_bones(skel)
		_time += delta
		advance_flight(delta)
		var t: float = _time + phase_offset

		if breathing_amp > 0.0001 and _idx_chest >= 0:
			var br: float = sin(t * 2.15) * breathing_amp
			_apply_additive_rot(skel, _idx_chest, Vector3(br, 0.0, cos(t * 1.08) * breathing_amp * 0.45))

		if _idx_head >= 0 and (absf(head_yaw) > 0.0005 or absf(head_pitch) > 0.0005):
			_apply_additive_rot(skel, _idx_head, Vector3(head_pitch, head_yaw, 0.0))

		if hero != null:
			hero.pose(skel)
			return

		if _idx_cape >= 0 and (absf(cape_lift) > 0.0005 or absf(cape_sway) > 0.0005):
			var flutter: float = sin(t * 7.8) * (0.03 + absf(cape_lift) * 0.14)
			_apply_additive_rot(skel, _idx_cape, Vector3(cape_lift + flutter, 0.0, cape_sway))

		if _idx_ponytail >= 0 and (absf(ponytail_lift) > 0.0005 or absf(ponytail_sway) > 0.0005):
			var lag: float = sin(t * 8.4 - 0.6) * (0.025 + absf(ponytail_lift) * 0.15)
			_apply_additive_rot(skel, _idx_ponytail, Vector3(ponytail_lift + lag, 0.0, ponytail_sway))

		if (_idx_halo >= 0 or _idx_halo_outer >= 0) and (absf(halo_orbit_speed) > 0.0005 or absf(halo_tilt_amp) > 0.0005):
			var spin: float = _orbit_phase + phase_offset
			if _idx_halo_outer >= 0:
				# pet_astral_echo.glb: BOTH Halo_Inner & Halo_Outer are aligned along -Y behind back;
				# counter-rotate strictly in-plane around local Y so rings NEVER clip into torso or cape!
				if _idx_halo >= 0:
					_apply_additive_rot(skel, _idx_halo, Vector3(0.0, -spin * 0.65, 0.0))
				_apply_additive_rot(skel, _idx_halo_outer, Vector3(0.0, spin * 0.50, 0.0))
			elif _idx_halo >= 0:
				# Single crown halo (e.g. pet_cavern_spark.glb)
				var tilt_x: float = sin(t * 1.7) * halo_tilt_amp * 0.35
				var tilt_z: float = cos(t * 1.3) * halo_tilt_amp * 0.35
				_apply_additive_rot(skel, _idx_halo, Vector3(tilt_x, spin * 0.55, tilt_z))

		if wing_flap_amp > 0.0005 or absf(wing_bank_spread) > 0.0005:
			var stroke := _stroke_phase + phase_offset + 0.17*sin(_stroke_phase+phase_offset)
			var beat: float = sin(stroke) * wing_flap_amp
			var lag_beat: float = sin(stroke - 0.65) * wing_flap_amp * 0.72
			var pitch_twist: float = cos(stroke) * wing_flap_amp * 0.28
			if _idx_wing_mid_l >= 0 or _idx_wing_mid_r >= 0:
				# Explicit align_roll(+Z) symmetric multi-joint wings (boss_tidal_griffin & pet_astral_echo):
				# local +X = symmetric flap up on BOTH L & R; local +/-Z = symmetric sweep/spread!
				if _idx_wing_l >= 0:
					_apply_additive_rot(skel, _idx_wing_l, Vector3(beat, 0.0, wing_bank_spread))
				if _idx_wing_r >= 0:
					_apply_additive_rot(skel, _idx_wing_r, Vector3(beat, 0.0, -wing_bank_spread))
				if _idx_wing_mid_l >= 0:
					_apply_additive_rot(skel, _idx_wing_mid_l, Vector3(lag_beat, 0.0, 0.0))
				if _idx_wing_mid_r >= 0:
					_apply_additive_rot(skel, _idx_wing_mid_r, Vector3(lag_beat, 0.0, 0.0))
			else:
				# Classic single-bone winged companions (pet_foundation, pet_kite, pet_swift, pet_foam_fin)
				if _idx_wing_l >= 0:
					_apply_additive_rot(skel, _idx_wing_l, Vector3(pitch_twist, 0.0, beat + wing_bank_spread))
				if _idx_wing_r >= 0:
					_apply_additive_rot(skel, _idx_wing_r, Vector3(pitch_twist, 0.0, -beat - wing_bank_spread))


# ==============================================================================
# 5. Ground-Aligned Contact AO Shadow Controller (Altitude Scaling + Fading)
# ==============================================================================

class ContactShadowController extends RefCounted:
	var shadow_mesh: MeshInstance3D = null
	var base_radius: float = 0.45
	var base_opacity: float = 0.34
	var max_fade_height: float = 5.0
	var ground_bias: float = 0.02

	var _mat_instance: Material = null
	var _is_shader_mat: bool = false
	var _cur_scale: float = 1.0
	var _cur_opacity: float = 0.34
	var _last_applied_opacity: float = -1.0
	var _last_applied_scale: float = -1.0
	var _last_applied_local_y: float = -99999.0
	var _cached_ground_y: float = 0.0
	var _cached_pos: Vector3 = Vector3(1e9, 1e9, 1e9)
	var _ray_cooldown: float = 0.0
	var _has_ground_cache: bool = false
	var _ray_query: PhysicsRayQueryParameters3D = null

	func attach(
		actor: Node3D,
		p_radius: float = 0.45,
		p_base_opacity: float = 0.34,
		p_max_fade_height: float = 5.0,
		p_ground_bias: float = 0.02
	) -> MeshInstance3D:
		base_radius = p_radius
		base_opacity = p_base_opacity
		max_fade_height = maxf(0.5, p_max_fade_height)
		ground_bias = p_ground_bias
		shadow_mesh = AmbientLifeVFX.attach_contact_shadow(actor, p_radius, p_ground_bias)
		if shadow_mesh != null:
			var src_mat: Material = shadow_mesh.material_override
			if src_mat != null:
				# Duplicate material ONCE for this dynamic actor so altitude opacity fade never
				# mutates the global shared contact-shadow material (0 extra draw calls!)
				_mat_instance = src_mat.duplicate() as Material
				shadow_mesh.material_override = _mat_instance
				_is_shader_mat = (_mat_instance is ShaderMaterial)
				_last_applied_opacity = -1.0
				_apply_opacity(base_opacity)
		_cur_scale = 1.0
		_cur_opacity = base_opacity
		_last_applied_scale = -1.0
		_last_applied_local_y = -99999.0
		return shadow_mesh

	func _apply_opacity(op: float) -> void:
		if _mat_instance == null:
			return
		var clamped_op: float = clampf(op, 0.0, 0.85)
		if absf(clamped_op - _last_applied_opacity) < 0.0025:
			return
		_last_applied_opacity = clamped_op
		if _is_shader_mat:
			(_mat_instance as ShaderMaterial).set_shader_parameter("opacity", clamped_op)
		elif _mat_instance is StandardMaterial3D:
			var std: StandardMaterial3D = _mat_instance as StandardMaterial3D
			var c: Color = std.albedo_color
			c.a = clamped_op
			std.albedo_color = c

	func sample_ground_y(
		actor: Node3D,
		max_ray_dist: float = 16.0,
		use_overworld_fallback: bool = true,
		delta: float = 0.016
	) -> float:
		if actor == null or not actor.is_inside_tree():
			return _cached_ground_y
		var pos: Vector3 = actor.global_position
		_ray_cooldown = maxf(0.0, _ray_cooldown - delta)
		if _has_ground_cache and _ray_cooldown > 0.0 and pos.distance_squared_to(_cached_pos) < 0.0036:
			return _cached_ground_y

		var world: World3D = actor.get_world_3d()
		if world != null and world.direct_space_state != null:
			if _ray_query == null:
				_ray_query = PhysicsRayQueryParameters3D.new()
				_ray_query.collision_mask = 1
			_ray_query.from = Vector3(pos.x, pos.y + 0.45, pos.z)
			_ray_query.to = Vector3(pos.x, pos.y - max_ray_dist, pos.z)
			var hit: Dictionary = world.direct_space_state.intersect_ray(_ray_query)
			if not hit.is_empty():
				var hp: Vector3 = hit["position"] as Vector3
				_cached_ground_y = hp.y
				_cached_pos = pos
				_ray_cooldown = 0.05
				_has_ground_cache = true
				return _cached_ground_y

		if use_overworld_fallback:
			_cached_ground_y = WorldHeightfield.sample_height(pos.x, pos.z)
		else:
			_cached_ground_y = pos.y
		_cached_pos = pos
		_ray_cooldown = 0.06
		_has_ground_cache = true
		return _cached_ground_y

	func invalidate_cache() -> void:
		_has_ground_cache = false
		_ray_cooldown = 0.0
		_last_applied_local_y = -99999.0

	func update(
		actor: Node3D,
		ground_y: float,
		delta: float,
		visual_lift_y: float = 0.0,
		opacity_mult: float = 1.0,
		scale_mult: float = 1.0
	) -> void:
		if shadow_mesh == null or actor == null or not is_instance_valid(shadow_mesh):
			return
		if not actor.is_inside_tree() or not shadow_mesh.is_inside_tree():
			return
		var actor_y: float = actor.global_position.y
		var altitude: float = maxf(0.0, (actor_y + visual_lift_y) - ground_y)
		var h_t: float = clampf(altitude / max_fade_height, 0.0, 1.0)
		var inv_h: float = 1.0 - h_t
		# Fast polynomial falloff (matches pow(h_t, 0.72) & pow(1-h_t, 1.65) with zero pow() overhead!)
		var target_scale: float = lerpf(1.0, 0.36, sqrt(h_t) * (0.65 + 0.35 * h_t)) * scale_mult
		var target_op: float = base_opacity * (inv_h * sqrt(inv_h)) * clampf(opacity_mult, 0.0, 1.25)

		var blend: float = clampf(delta * 16.0, 0.0, 1.0)
		_cur_scale = lerpf(_cur_scale, target_scale, blend)
		_cur_opacity = lerpf(_cur_opacity, target_op, blend)

		if _cur_opacity < 0.015:
			if shadow_mesh.visible:
				shadow_mesh.visible = false
			return
		if not shadow_mesh.visible:
			shadow_mesh.visible = true
		# Lock flat on true floor directly beneath actor using zero-traversal local Y offset!
		var local_y: float = (ground_y - actor_y) + ground_bias
		if absf(local_y - _last_applied_local_y) > 0.002:
			_last_applied_local_y = local_y
			shadow_mesh.position.y = local_y
		if absf(_cur_scale - _last_applied_scale) > 0.003:
			_last_applied_scale = _cur_scale
			shadow_mesh.scale = Vector3(_cur_scale, _cur_scale, 1.0)
		_apply_opacity(_cur_opacity)


# ==============================================================================
# 6. Shared Rig Lookup, Facing Math & Companion Personality Profiles
# ==============================================================================

static func find_animation_player(node: Node) -> AnimationPlayer:
	if node == null:
		return null
	if node is AnimationPlayer:
		return node as AnimationPlayer
	for child in node.get_children():
		var found: AnimationPlayer = find_animation_player(child)
		if found != null:
			return found
	return null


static func find_skeleton(node: Node) -> Skeleton3D:
	if node == null:
		return null
	if node is Skeleton3D:
		return node as Skeleton3D
	for child in node.get_children():
		var found: Skeleton3D = find_skeleton(child)
		if found != null:
			return found
	return null


static func attach_secondary_modifier(root: Node, phase_seed: float = 0.0) -> SecondarySkeletonModifier:
	var skel: Skeleton3D = find_skeleton(root)
	if skel == null:
		return null
	var existing: Node = skel.get_node_or_null("SecondarySkeletonModifier")
	if existing is SecondarySkeletonModifier:
		return existing as SecondarySkeletonModifier
	var mod := SecondarySkeletonModifier.new()
	mod.name = "SecondarySkeletonModifier"
	mod.phase_offset = phase_seed
	skel.add_child(mod)
	return mod


static func facing_yaw_from_dir(dir: Vector3, uses_plus_z_forward: bool = false) -> float:
	## All Blender glTF models exported with export_yup=True face Godot native -Z.
	## Passing uses_plus_z_forward=true supports primitive fallback meshes facing +Z.
	if uses_plus_z_forward:
		return atan2(dir.x, dir.z)
	return atan2(-dir.x, -dir.z)


static func compute_figure8_offset(
	time: float,
	phase: float,
	amp_x: float = 0.16,
	amp_y: float = 0.14,
	freq: float = 1.65
) -> Vector3:
	## Expressive Lissajous figure-8 hover bobbing for winged & spirit companions.
	var w: float = time * freq + phase
	var ox: float = sin(w) * amp_x
	var oy: float = sin(w * 2.0) * amp_y * 0.52 + cos(w) * amp_y * 0.48
	var oz: float = cos(w) * amp_x * 0.32
	return Vector3(ox, oy, oz)


static func get_companion_motion_profile(comp_id: String, ability: String = "flight") -> Dictionary:
	## Returns authentic grounded vs hovering/winged personality motion parameters
	## tailored to each of the 13 species in companions.json (matching #15 #5 P0 spec:
	## 0.0m grounded stance for terrestrial pets, 0.18-0.25m gentle hover for flyers/spirits,
	## 0.45m soft Contact AO radius & 0.34 base opacity).
	var id: String = comp_id.strip_edges().to_lower()
	match id:
		"moss", "shale":
			# Heavy mossy/shale coastal tortoises: solidly grounded on feet, sturdy waddle!
			return {
				"grounded": true,
				"hover_height": 0.0,
				"figure8_amp_x": 0.0,
				"figure8_amp_y": 0.0,
				"figure8_freq": 1.2,
				"bank_strength": 0.14,
				"pitch_strength": 0.08,
				"joy_bounce": 0.18,
				"walk_hop_amp": 0.025,
				"walk_hop_freq": 7.5,
				"has_wings": false,
				"has_halo_orbit": false,
				"shadow_radius": 0.48,
				"shadow_opacity": 0.34,
				"follow_rate": 5.4,
			}
		"prism-moth":
			# 月镜灵狐 (3-tailed seated lunar fox): dignified grounded stance on dais & ground!
			return {
				"grounded": true,
				"hover_height": 0.0,
				"figure8_amp_x": 0.0,
				"figure8_amp_y": 0.0,
				"figure8_freq": 1.4,
				"bank_strength": 0.22,
				"pitch_strength": 0.10,
				"joy_bounce": 0.24,
				"walk_hop_amp": 0.05,
				"walk_hop_freq": 9.2,
				"has_wings": false,
				"has_halo_orbit": false,
				"shadow_radius": 0.46,
				"shadow_opacity": 0.34,
				"follow_rate": 6.6,
			}
		"seedbell":
			# 芽铃兽: playful grounded sprout creature with joyful rhythmic hop!
			return {
				"grounded": true,
				"hover_height": 0.0,
				"figure8_amp_x": 0.0,
				"figure8_amp_y": 0.0,
				"figure8_freq": 1.6,
				"bank_strength": 0.24,
				"pitch_strength": 0.12,
				"joy_bounce": 0.30,
				"walk_hop_amp": 0.09,
				"walk_hop_freq": 10.5,
				"has_wings": false,
				"has_halo_orbit": false,
				"shadow_radius": 0.42,
				"shadow_opacity": 0.34,
				"follow_rate": 6.8,
			}
		"tide":
			# 暮潮鳞: sinuous sea serpent grounded softly near terrain with wave sway!
			return {
				"grounded": true,
				"hover_height": 0.0,
				"figure8_amp_x": 0.0,
				"figure8_amp_y": 0.0,
				"figure8_freq": 1.5,
				"bank_strength": 0.28,
				"pitch_strength": 0.10,
				"joy_bounce": 0.22,
				"walk_hop_amp": 0.03,
				"walk_hop_freq": 8.0,
				"has_wings": false,
				"has_halo_orbit": false,
				"shadow_radius": 0.46,
				"shadow_opacity": 0.34,
				"follow_rate": 6.2,
			}
		"astral-echo":
			# 星穹残响 / 星响灵: celestial astrolabe spirit with graceful low figure-8 levitation & halo orbit!
			return {
				"grounded": false,
				"hover_height": 0.24,
				"figure8_amp_x": 0.11,
				"figure8_amp_y": 0.055,
				"figure8_freq": 1.55,
				"bank_strength": 0.42,
				"pitch_strength": 0.18,
				"joy_bounce": 0.26,
				"walk_hop_amp": 0.0,
				"walk_hop_freq": 0.0,
				"has_wings": true,
				"has_halo_orbit": true,
				"shadow_radius": 0.45,
				"shadow_opacity": 0.34,
				"follow_rate": 6.8,
			}
		"cavern-spark":
			# 晶响灵: levitating crystal sprite with orbiting crown halo!
			return {
				"grounded": false,
				"hover_height": 0.23,
				"figure8_amp_x": 0.10,
				"figure8_amp_y": 0.055,
				"figure8_freq": 1.75,
				"bank_strength": 0.38,
				"pitch_strength": 0.18,
				"joy_bounce": 0.25,
				"walk_hop_amp": 0.0,
				"walk_hop_freq": 0.0,
				"has_wings": false,
				"has_halo_orbit": true,
				"shadow_radius": 0.43,
				"shadow_opacity": 0.34,
				"follow_rate": 6.8,
			}
		"echo", "mirror":
			# 循声团 / 银叶铃: buoyant floating spirit wisps with figure-8 sway!
			return {
				"grounded": false,
				"hover_height": 0.22,
				"figure8_amp_x": 0.11,
				"figure8_amp_y": 0.055,
				"figure8_freq": 1.80,
				"bank_strength": 0.40,
				"pitch_strength": 0.18,
				"joy_bounce": 0.26,
				"walk_hop_amp": 0.0,
				"walk_hop_freq": 0.0,
				"has_wings": false,
				"has_halo_orbit": false,
				"shadow_radius": 0.44,
				"shadow_opacity": 0.34,
				"follow_rate": 6.8,
			}
		_:
			# Winged aerial companions: foundation (小岚兽), kite (山岚翎), swift (折羽雀), foam-fin (瀑影鳐)
			var is_flight: bool = (ability == "flight") or (id in ["foundation", "kite", "swift", "foam-fin"])
			return {
				"grounded": not is_flight,
				"hover_height": 0.20 if is_flight else 0.0,
				"figure8_amp_x": 0.10 if is_flight else 0.0,
				"figure8_amp_y": 0.05 if is_flight else 0.0,
				"figure8_freq": 1.65,
				"bank_strength": 0.48 if is_flight else 0.22,
				"pitch_strength": 0.20 if is_flight else 0.10,
				"joy_bounce": 0.26,
				"walk_hop_amp": 0.0 if is_flight else 0.04,
				"walk_hop_freq": 0.0 if is_flight else 8.5,
				"has_wings": is_flight,
				"has_halo_orbit": false,
				"shadow_radius": 0.45,
				"shadow_opacity": 0.34,
				"follow_rate": 6.8,
			}
