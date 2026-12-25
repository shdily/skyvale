shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_disabled, ambient_light_disabled;

// ==============================================================================
// 《晴岚物语》 1:1 Three.js Painterly Meadow Flora Shader (Godot 4.8 Forward Mobile)
// Golden source parity (read-only reference):
//   - painter/grass.ts, painter/flowers.ts, painter/meadowPlacement.ts,
//     painter/meadowDetails.ts, painter/fieldMotion.ts, painter/air.ts
//   - MeadowGrowth.ts, BotanicalFoliage.ts, RiparianDetails.ts, grottoGarden.ts
//
// Modes (uniform int flora_mode):
//   0 = Curved Tapered Meadow Grass Sea (meadow() root-to-tip + gusts + trample + backlight)
//   1 = Sculpted 3D Wildflower Clusters (basal leaves + curved stems + 3D cupped analytic
//       6-species blossoms: poppy, forget-me-not, daisy, buttercup, cosmos, lavender/clover)
//   2 = Riparian Flora (V-folded arching reeds, golden seed spikes, broad-leaf ferns & rock lilies)
//   3 = Meadow Details & Standalone Rock Lilies (grottoGarden white-gold lilies / forest details)
// ==============================================================================

#include "res://shaders/painterly_air.gdshaderinc"

// Render mode selector (0=grass, 1=wildflower cluster, 2=riparian reeds/ferns/lilies, 3=rock lily/detail)
uniform int flora_mode = 0;

// Distance fade (per-instance staggered smooth shrink -> zero hard pop boundary, 1:1 meadowPlacement.ts)
uniform float fade_start : hint_range(10.0, 160.0) = 54.0;
uniform float fade_end : hint_range(16.0, 200.0) = 72.0;
uniform float fade_stagger : hint_range(0.0, 24.0) = 10.0;

// Wind & biomechanical sway parameters
uniform float wind_amp : hint_range(0.0, 1.5) = 0.56;
uniform float flutter_amp : hint_range(0.0, 0.4) = 0.085;
uniform float backlight_strength : hint_range(0.0, 1.6) = 0.62;
uniform float dapple_strength : hint_range(0.0, 1.0) = 0.68;

// Runtime player stride + pet trampling targets (updated via PainterlyMeadowRestorer.update_trample_targets)
// xyz = world position, w = active strength (0..1). Falls back to global u_player_pos when w < 0.01!
uniform vec4 u_trample_pos = vec4(0.0, -1000.0, 0.0, 0.0);
uniform vec4 u_trample_trail = vec4(0.0, -1000.0, 0.0, 0.0);
uniform vec4 u_pet_pos = vec4(0.0, -1000.0, 0.0, 0.0);
uniform vec2 u_mantle = vec2(0.0);
uniform bool use_global_player_trample = true;
uniform float trample_radius : hint_range(0.3, 3.0) = 0.96;
uniform float pet_trample_radius : hint_range(0.2, 2.2) = 0.68;

// Optional biome meadow palette tinting (0.0 = exact Small Magic PAINTER_G1..G4; >0 blends custom sRGB biome swatches)
uniform vec3 palette_g1 : source_color = vec3(0.3373, 0.6980, 0.2275); // #56b23a
uniform vec3 palette_g2 : source_color = vec3(0.5490, 0.7765, 0.2275); // #8cc63a
uniform vec3 palette_g3 : source_color = vec3(0.8118, 0.8157, 0.3451); // #cfd058
uniform vec3 palette_g4 : source_color = vec3(0.1647, 0.5490, 0.2745); // #2a8c46
uniform float palette_blend : hint_range(0.0, 1.0) = 0.0;

// Wildflower biome drift tinting & brightness lift
uniform vec3 flower_tint : source_color = vec3(1.0, 1.0, 1.0);
uniform float lily_glow : hint_range(0.0, 0.6) = 0.14;
uniform float frost_response : hint_range(0.0, 1.0) = 1.0;

// 6-species exact botanical petal linear colors (1:1 flowers.ts uPetal + lavender/clover extension):
//   0: #d95359 Crimson Poppy          (linear ~ 0.694, 0.086, 0.099)
//   1: #5378cc Sky Forget-Me-Not      (linear ~ 0.086, 0.188, 0.604)
//   2: #fff3dc Warm Cream Daisy       (linear ~ 1.000, 0.896, 0.716)
//   3: #ecc15e Sunlit Buttercup       (linear ~ 0.839, 0.533, 0.112)
//   4: #e695c4 Coral-Pink Cosmos      (linear ~ 0.791, 0.301, 0.552)
//   5: #a27ce6 Lavender-Violet / Clover (linear ~ 0.361, 0.202, 0.791)
const vec3 PETAL_POPPY = vec3(0.6939, 0.0865, 0.0999);
const vec3 PETAL_FORGET = vec3(0.0865, 0.1878, 0.6038);
const vec3 PETAL_DAISY = vec3(1.0000, 0.8963, 0.7157);
const vec3 PETAL_BUTTERCUP = vec3(0.8388, 0.5333, 0.1119);
const vec3 PETAL_COSMOS = vec3(0.7913, 0.3005, 0.5520);
const vec3 PETAL_LAVENDER = vec3(0.3613, 0.2016, 0.7913);
const vec3 PETAL_CLOVER = vec3(0.8963, 0.6584, 0.1470);

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying vec4 v_vcol;
varying vec4 v_inst;
varying vec2 v_uv;
varying vec4 v_params; // x = gust, y = height_t, z = cup_sun, w = reserved
varying flat vec2 v_flower_meta; // x = species_norm, y = sub_seed

// Compute exact Small Magic + optional biome meadow root/tip swatches
void sample_biome_meadow(vec2 xz, out vec3 root_col, out vec3 tip_col) {
	vec3 g1 = mix(PAINTER_G1, palette_g1, palette_blend);
	vec3 g2 = mix(PAINTER_G2, palette_g2, palette_blend);
	vec3 g3 = mix(PAINTER_G3, palette_g3, palette_blend);
	vec3 g4 = mix(PAINTER_G4, palette_g4, palette_blend);

	float a = aNoise(xz * 0.03 + vec2(3.0, 3.0)) * 0.65 + aNoise(xz * 0.09 + vec2(31.0, 31.0)) * 0.35;
	float lush = aNoise(xz * 0.07 + vec2(17.0, 17.0));
	float dry = aNoise(xz * 0.016 + vec2(40.0, 40.0));

	tip_col = mix(g1, g2, smoothstep(0.28, 0.70, a));
	tip_col = mix(tip_col, g3, smoothstep(0.56, 0.84, dry) * 0.50);
	tip_col = mix(tip_col, g4, smoothstep(0.60, 0.92, lush) * 0.48);
	// Luminous cool-emerald roots rising into sunlit golden-chartreuse tips (zero muddy/black bases!)
	root_col = tip_col * vec3(0.30, 0.54, 0.54);
}

// 1:1 meadowPlacement.ts alpineSnow() for distant snowy highlands
float flora_alpine_snow(vec3 p, float drift) {
	float north = smoothstep(84.0, 148.0, -p.z);
	return north * smoothstep(32.0, 53.0, p.y + drift * 6.0);
}

// 1:1 meadowPlacement.ts LEAN + fieldMotion.ts stride & companion foot trampling
vec2 compute_flora_lean(vec3 root_w, vec4 seed, float time_sec, out float out_gust) {
	float ang = (flora_mode == 1 ? seed.y : seed.z) * 18.849555;
	vec2 face = vec2(cos(ang), sin(ang));
	vec2 own = vec2(-face.y, face.x);

	vec2 wind_dir = normalize(uWind.xy + vec2(0.0001));
	float wind_str = max(uWind.z, u_wind_strength * 0.58);

	// Big rolling meadow gust field + fine blade flutter (meadowPlacement.ts lines 59-61)
	float gust = aNoise(root_w.xz * 0.055 - wind_dir * time_sec * 0.85);
	gust = gust * gust;
	out_gust = gust;

	float wave2 = flora_mode <= 1 ? 0.0 : sin(time_sec * 1.36 + root_w.x * 0.25 + root_w.z * 0.17) * 0.16;
	float flutter = sin(time_sec * (2.3 + seed.w * 1.7) + seed.z * 40.0 + root_w.x * 0.7);

	vec2 lean = face * (flora_mode <= 1 ? 0.16 + 0.26 * seed.w : 0.0) + wind_dir * wind_str * (0.22 + 0.95 * gust + wave2) * wind_amp
		+ own * flutter * flutter_amp * wind_str;

	// Player foot & trailing stride trampling (exact meadowPlacement.ts lines 64-77)
	vec4 foot = u_trample_pos;
	vec4 trail = u_trample_trail;
	if (foot.w < 0.01 && use_global_player_trample) {
		foot = vec4(u_player_pos, 0.92);
		trail = vec4(u_player_pos, 0.0);
	}
	if (foot.w > 0.01) {
		vec2 from_foot = root_w.xz - foot.xz;
		if (dot(from_foot, from_foot) < 36.0) {
			vec2 stride = trail.xz - foot.xz;
			float s_len2 = dot(stride, stride);
			float t = (s_len2 > 0.001) ? clamp(dot(from_foot, stride) / s_len2, 0.0, 1.0) : 0.0;
			vec2 away = from_foot - stride * t;
			float dist = length(away);
			float foot_y = mix(foot.y, trail.y, t);
			float touch = (1.0 - smoothstep(0.45, 1.35, abs(root_w.y - foot_y)))
				* mix(foot.w, max(0.55 * trail.w, 0.35 * foot.w), t);
			float press = touch * (1.0 - smoothstep(0.14, max(trample_radius, 0.25), dist));
			if (press > 0.001) {
				vec2 push = away + 0.07 * own - 0.065 * stride;
				vec2 push_n = push * inversesqrt(max(0.0004, dot(push, push)));
				lean = mix(lean, 1.52 * push_n, press);
			}
		}
	}

	// Companion pet foot trampling (u_pet_pos)
	if (u_pet_pos.w > 0.01) {
		vec2 from_pet = root_w.xz - u_pet_pos.xz;
		float p_dist2 = dot(from_pet, from_pet);
		if (p_dist2 < 16.0) {
			float p_dist = sqrt(p_dist2);
			float p_touch = (1.0 - smoothstep(0.40, 1.20, abs(root_w.y - u_pet_pos.y))) * u_pet_pos.w;
			float p_press = p_touch * (1.0 - smoothstep(0.10, max(pet_trample_radius, 0.22), p_dist));
			if (p_press > 0.001) {
				vec2 p_push = from_pet + 0.06 * own;
				vec2 p_dir = p_push * inversesqrt(max(0.0004, dot(p_push, p_push)));
				lean = mix(lean, 1.38 * p_dir, p_press);
			}
		}
	}

	float ll = length(lean);
	if (ll > 1.5) {
		lean *= 1.5 / ll;
	}
	return lean;
}

void vertex() {
	vec3 inst_origin = MODEL_MATRIX[3].xyz;
	vec4 seed = INSTANCE_CUSTOM;
	// Graceful fallback if INSTANCE_CUSTOM is zero (e.g. non-MultiMesh single preview MeshInstance3D)
	if (dot(seed, seed) < 0.0001) {
		seed = vec4(
			aHash(inst_origin.xz * 0.37 + vec2(1.3, 4.7)),
			aHash(inst_origin.xz * 0.53 + vec2(7.1, 2.9)),
			aHash(inst_origin.xz * 0.71 + vec2(3.4, 9.2)),
			aHash(inst_origin.xz * 0.91 + vec2(8.6, 5.1))
		);
	}

	// Distance fade with per-instance random stagger (ZERO straight-line grass cutoff!)
	float cam_dist = length(inst_origin - CAMERA_POSITION_WORLD);
	float keep = 1.0 - smoothstep(fade_start, max(fade_end, fade_start + 1.0), cam_dist + (seed.z - 0.5) * fade_stagger);

	// Winter heavy blizzard burial for outdoor meadow grass (MeadowGrowth.ts line 359)
	float frost_squash = 1.0;
	if (flora_mode == 0 && frost_response > 0.01 && u_frost > 0.65) {
		frost_squash = mix(1.0, 0.32, smoothstep(0.65, 0.95, u_frost) * frost_response);
	}

	if (flora_mode == 0) { seed.zw = fract(seed.zw + CUSTOM0.zw); }
	float gust = 0.0;
	vec2 lean = compute_flora_lean(inst_origin, seed, TIME, gust);
	float ll = length(lean);

	vec3 w_pos;
	vec3 w_nrm;
	float h_t = clamp(UV.y, 0.0, 1.0);
	float cup_sun = 0.75;
	// Sweep a tapered capsule from the boots to the swinging hem.
	// Keep roots planted. Compress the full stem before placing the flower head.
	float contact = 0.0;
	if (flora_mode <= 1 && u_trample_pos.w > 0.01) {
		vec2 root_offset = inst_origin.xz - u_trample_pos.xz;
		if (dot(root_offset,root_offset)<4.0) {
			float reach = clamp(dot(root_offset,u_mantle)/max(dot(u_mantle,u_mantle),0.0001),0.0,1.0);
			vec2 away = root_offset - u_mantle * reach;
			float gap = length(away) - mix(0.24,0.39,reach);
			float vertical = abs(inst_origin.y-u_trample_pos.y);
			contact = (1.0-smoothstep(0.005,0.34,gap)) * (1.0-smoothstep(0.17,0.68,vertical));
			lean = mix(lean,normalize(away+vec2(0.001,0.003))*1.36,contact);
			ll = length(lean);
		}
	}
	float sp_id = seed.x;
	float sub_seed = seed.y;

	if (flora_mode == 0) {
		// Small Magic v2.2.1, MIT, Copyright (c) 2026 Patch.
		// grass.ts BLADE. Profile is indexed geometry, including the tip.
		vec3 base = (MODEL_MATRIX * vec4(CUSTOM0.x,0.0,CUSTOM0.y,1.0)).xyz;
		bool fine = COLOR.a > 0.5;
		bool filler = seed.x < 0.0;
		float reach = filler ? 15.2 : 9.55;
		float density = fine ? 1.0-smoothstep(reach*0.62,reach,cam_dist+1.3*(seed.z-0.5)) : 1.0;
		float grow = keep*density*frost_squash*(0.64+0.49*aNoise(base.xz*0.11+vec2(9.0)));
		float height = (fine ? 0.355 : 0.398)*(0.54+0.63*seed.w*seed.w+0.26*seed.z)*grow*length(MODEL_MATRIX[1].xyz);
		float width = (fine ? 0.020 : 0.0195)*(0.78+0.57*seed.z)*(1.0+cam_dist*(fine ? 0.031 : 0.046));
		width *= length(MODEL_MATRIX[0].xyz)*smoothstep(0.0,0.06,height);
		// A leaf grows away from its root and twists around its own axis.
		// Only the distant silhouettes are widened toward the viewer.
		float az = seed.z*18.849555;
		vec2 outward = vec2(cos(az),sin(az));
		vec2 toward = normalize(CAMERA_POSITION_WORLD.xz-base.xz+vec2(0.0001));
		vec2 sq = vec2(-toward.y,toward.x);
		float twist = (seed.y-0.5)*1.85*h_t;
		vec2 own = vec2(-sin(az+twist),cos(az+twist));
		vec2 across = normalize(mix(own,sq*sign(dot(own,sq)+0.0001),0.43*smoothstep(5.0,17.0,cam_dist)));
		float arc = smoothstep(0.0,1.0,h_t);
		lean += outward*(0.16+0.57*seed.y)*(1.0-contact);
		ll = min(1.48,length(lean));
		float section = mix(0.47,1.0,smoothstep(0.0,0.33,h_t))*(1.0-0.64*smoothstep(0.47,1.0,h_t));
		w_pos = base;
		w_pos.xz += lean*(0.12*h_t+0.88*h_t*h_t)*height*(1.0-0.56*contact) + across*UV.x*width*section;
		// Twist around the midrib. The foot is stationary, the last third curls down.
		float curl = arc * (1.0-contact) * (seed.y-0.5);
		w_pos.xz += own * (curl * height * (0.32-0.52*h_t));
		float standing = height*h_t*(1.0-0.29*ll*ll*arc);
		standing -= height*smoothstep(0.68,1.0,h_t)*(fine ? 0.29 : 0.115)*seed.y;
		float folded = min(0.145,height*0.49)*h_t*(1.42-0.42*h_t);
		w_pos.y += mix(standing,folded,contact) - mix(0.048,0.012,contact);
		vec2 lateral = across*UV.x*0.64 + outward*(0.85-1.4*arc);
		w_nrm = normalize(vec3(lateral.x,0.94,lateral.y));
	} else if (flora_mode == 1) {
		int kind = clamp(int(seed.x * 6.0), 0, 5);
		float tall = kind == 0 ? 0.46 : kind == 1 ? 0.42 : kind == 2 ? 0.386 : kind == 3 ? 0.394 : 0.425;
		// Keep the shortest seeds at their perch height. Taller cultivars
		// grow among them using the same mesh, wind and contact response.
		bool cultivar = seed.z < 0.40 && seed.w >= 0.23;
		bool spire = cultivar && kind == 5;
		if (cultivar) {
			tall *= spire ? 1.41 : (kind == 2 || kind == 3 ? 1.22 : 1.10);
		}
		tall *= (0.75 + 0.5 * seed.y) * length(MODEL_MATRIX[1].xyz) * keep;
		vec2 to_eye = normalize(CAMERA_POSITION_WORLD.xz - inst_origin.xz + vec2(0.0001));
		bool head = COLOR.a >= 0.72;
		bool leaf = COLOR.a < 0.25;
		float side = COLOR.a < 0.13 ? -1.0 : 1.0;
		float detail = 1.0-smoothstep(3.15,4.64,cam_dist);
		float tt = head ? 1.0 : (leaf ? 0.45+side*0.145 : h_t);
		w_pos = inst_origin;
		w_pos.xz += lean * (0.42 * tall * tt * tt);
		w_pos.y += mix(tall * (1.0 - 0.12 * ll * ll), min(tall*0.14,0.067),contact) * tt - 0.015 * (1.0 - tt);
		w_nrm = vec3(0.0, 1.0, 0.0);
		if (head) {
			float size = kind == 0 ? 0.085 : kind == 1 ? 0.060 : kind == 2 ? 0.059 : kind == 3 ? 0.051 : 0.070;
			size *= (1.0-0.72*contact) * (0.8 + 0.4 * seed.w) * length(MODEL_MATRIX[0].xyz) * keep;
			vec2 face_dir = vec2(cos(seed.y * 18.85), sin(seed.y * 18.85));
			vec2 facing = 0.44*lean + (0.36+0.79*seed.w)*face_dir - 0.11*uWind.xy;
			vec3 cup = normalize(vec3(facing.x,0.76+0.42*seed.z,facing.y));
			vec3 eye = normalize(CAMERA_POSITION_WORLD-w_pos+vec3(0.00001));
			float far_billboard = smoothstep(5.8,14.0,cam_dist);
			vec3 face = normalize(cup+eye*far_billboard*(0.84-min(0.0,dot(cup,eye))));
			vec3 right = normalize(cross(face,vec3(face_dir.x,0.0,face_dir.y)));
			vec3 tangent = cross(right,face);
			float radial = length(UV);
			// The stalk serves as the hinge for both LODs. Close cups have
			// separate rim and throat rings. These relax before the swap.
			if (spire) {
				vec3 width_dir = normalize(vec3(-to_eye.y,0.0,to_eye.x));
				w_pos += size*(width_dir*UV.x+vec3(lean.x*0.33,1.0,lean.y*0.33)*UV.y*2.05);
				w_nrm = cup;
			} else {
				float rim = smoothstep(0.26,1.0,radial);
				float button = 1.0-smoothstep(0.0,0.25,radial);
				float turn = UV.x*8.7 + UV.y*7.6 + seed.y*25.0;
				float lift = (rim*(0.26+0.21*seed.z+0.095*sin(turn))+0.21*button)*detail;
				vec3 plane = right*UV.x + tangent*UV.y;
				w_pos += size * (cultivar ? 1.17 : 1.0) * (plane+face*lift);
				w_nrm = normalize(face-plane*detail*(0.56+0.23*sin(turn)));
			}
			cup_sun = 0.36 + 0.64 * max(0.0,dot(normalize(u_sun_dir),w_nrm));
			h_t = 1.0;
		} else if (leaf) {
			float axis = seed.y*31.4 + side*1.46;
			vec2 blade = vec2(cos(axis),sin(axis));
			float l = detail * keep * (1.0-contact);
			w_pos.xz += l*(blade*UV.y*0.165+vec2(-blade.y,blade.x)*UV.x*0.038);
			w_pos.y += l*(0.21*UV.y-0.115*UV.y*UV.y-0.021*abs(UV.x));
			w_nrm = normalize(vec3(blade.x*0.56,1.0,blade.y*0.56));
			h_t = 0.3+0.7*UV.y;
		} else {
			w_pos.xz += vec2(-to_eye.y, to_eye.x) * (UV.x * 2.0 - 1.0) * 0.007 * keep;
		}
	} else {
		w_pos = (MODEL_MATRIX * vec4(VERTEX * keep, 1.0)).xyz;
		float bend_h = max(w_pos.y - inst_origin.y, 0.0);
		if (flora_mode == 2) {
			// Riparian reeds, golden spikes & broad-leaf fern fronds
			float t = clamp(UV.y, 0.0, 1.0);
			float stiff = mix(0.36, 0.22, step(0.60, COLOR.a)); // lilies & ferns slightly firmer than tall reeds
			w_pos.xz += lean * (stiff * bend_h * t * t);
			w_pos.y -= bend_h * (0.10 * ll * ll * t * t);
			h_t = t;
		} else {
			// Mode 3: Rock lilies & meadow details gentle breeze breathing
			float t = clamp(UV.y, 0.0, 1.0);
			w_pos.xz += lean * (0.16 * bend_h * t * t);
			h_t = t;
		}

		// Upward-biased botanical dome normal (ZERO dark undersides on any camera angle!)
		vec3 raw_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz + vec3(0.0, 0.001, 0.0));
		float up_bias = (flora_mode == 0) ? 0.76 : (flora_mode == 2 ? 0.48 : 0.56);
		w_nrm = normalize(mix(raw_n, vec3(0.0, 1.0, 0.0), up_bias));
	}

	// Collapse culled vertices cleanly below clip space when keep == 0
	if (keep <= 0.001) {
		w_pos = inst_origin - vec3(0.0, 100.0, 0.0);
	}

	VERTEX = (inverse(MODEL_MATRIX) * vec4(w_pos, 1.0)).xyz;
	NORMAL = normalize((inverse(MODEL_MATRIX) * vec4(w_nrm, 0.0)).xyz);

	v_world_pos = w_pos;
	v_world_normal = w_nrm;
	v_vcol = COLOR;
	v_inst = seed;
	v_uv = UV;
	v_params = vec4(gust, h_t, cup_sun, 0.0);
	v_flower_meta = vec2(sp_id, sub_seed);
}

// Lookup 6-color wildflower palette with natural patch hue variation (flowers.ts lines 114-119)
// `species_norm` is normalized in [0..1] (mobile-safe across UNORM/FP16/FP32 MultiMesh custom data)
vec3 resolve_wildflower_petal(float species_norm, float sub_seed, float gust, float w_seed) {
	int sp = clamp(int(floor(clamp(species_norm, 0.0, 0.999) * 6.0)), 0, 5);
	vec3 tone = PETAL_DAISY;
	if (sp == 0) {
		// Crimson poppy: raspberry to warm coral-scarlet
		tone = mix(vec3(0.428, 0.038, 0.098), PETAL_POPPY + vec3(0.022, 0.081, 0.016), sub_seed);
	} else if (sp == 1) {
		// Sky forget-me-not / cornflower: periwinkle to bright azure
		tone = mix(vec3(0.159, 0.106, 0.47), PETAL_FORGET + vec3(0.023, 0.054, 0.089), sub_seed);
	} else if (sp == 2) {
		// Warm cream meadow daisy
		tone = mix(vec3(0.92, 0.87, 0.74), PETAL_DAISY, sub_seed);
	} else if (sp == 3) {
		// Sunlit golden buttercup
		tone = mix(vec3(0.76, 0.42, 0.06), PETAL_BUTTERCUP + vec3(0.08, 0.10, 0.02), sub_seed);
	} else if (sp == 4) {
		// Coral-pink cosmos
		tone = mix(vec3(0.452, 0.227, 0.284), PETAL_COSMOS + vec3(0.08, 0.06, 0.04), sub_seed);
	} else {
		// Lavender-violet bell / sunlit golden clover (alternating naturally by sub_seed)
		tone = (sub_seed < 0.64)
			? mix(vec3(0.26, 0.14, 0.66), PETAL_LAVENDER + vec3(0.08, 0.06, 0.09), sub_seed * 1.56)
			: mix(vec3(0.82, 0.56, 0.09), PETAL_CLOVER, (sub_seed - 0.64) * 2.77);
	}
	return tone * flower_tint * (0.84 + 0.23 * w_seed + 0.068 * gust);
}

void fragment() {
	// Override Godot's cull_disabled backface normal flip -> velvety sunlit shading from ALL 360 angles!
	vec3 wn = normalize(v_world_normal);
	if (wn.y < 0.12) {
		wn = normalize(vec3(wn.x, abs(wn.y) + 0.38, wn.z));
	}
	NORMAL = normalize((VIEW_MATRIX * vec4(wn, 0.0)).xyz);

	vec3 alb = vec3(0.2, 0.5, 0.15);
	float sky_f = 0.55;
	float extra_emiss = 0.0;

	if (flora_mode == 0) {
		// ==================================================================
		// Root and tip share the ground palette. No cutout or blade-edge specular.
		float t = clamp(v_params.y,0.0,1.0);
		vec3 g_root;
		vec3 g_tip;
		sample_biome_meadow(v_world_pos.xz,g_root,g_tip);
		g_tip *= 0.86+0.30*v_inst.w;
		g_tip = mix(g_tip,mix(PAINTER_G3,palette_g3,palette_blend)*1.05,step(0.94,v_inst.z)*0.7);
		// Display transform for Mobile's warm outdoor light.
		g_tip = g_tip*vec3(0.64,0.92,1.11) + vec3(0.010,0.022,0.033);
		float fold = v_uv.x;
		if (v_vcol.a>0.5 && t>0.80) {
			vec2 tip = vec2(fold, (t-0.8)*5.0);
			if (dot(tip,tip)>1.0) { discard; }
		}
		float midrib = 1.0-smoothstep(0.014,0.12+min(fwidth(fold),0.65),abs(fold));
		float blade_fade = 1.0-smoothstep(0.22,0.87,fwidth(fold));
		g_root = g_root*vec3(0.81,0.91,0.98)+vec3(0.003,0.011,0.009);
		g_tip = mix(g_tip,vec3(0.49,0.71,0.16),0.21*v_inst.y);
		alb = mix(g_root,g_tip,smoothstep(0.04,0.93,t));
		alb *= 0.87+0.15*t+blade_fade*(0.11*midrib+fold*0.105);
		alb += vec3(0.024,0.028,0.007)*smoothstep(0.77,1.0,abs(fold))*blade_fade;

		// Rain wetness & alpine/blizzard frost tip dusting (exact grass.ts lines 56-69)
		alb *= mix(1.0, 0.68, u_wetness);
		if (frost_response > 0.01) {
			float drift = 0.0;
			if (u_frost > 0.001 || (v_world_pos.z < -84.0 && v_world_pos.y > 26.0)) {
				drift = aNoise(v_world_pos.xz * 0.085);
			}
			float altitude = flora_alpine_snow(v_world_pos, drift);
			float dust = max(u_frost, altitude) * frost_response;
			if (dust > 0.001) {
				alb *= mix(vec3(1.0), vec3(0.55, 0.69, 0.82), dust);
				float catchment = smoothstep(0.25, 0.83, drift);
				float tips = smoothstep(0.50 - 0.34 * catchment, 0.96 - 0.20 * catchment, t);
				alb = mix(alb, PAINTER_FROST, dust * max(tips, 0.36 * altitude) * (0.63 + 0.32 * catchment));
			}
		}

		sky_f = 0.30 + 0.70 * t;
	} else if (flora_mode == 1) {
		// ==================================================================
		// MODE 1: 1:1 Sculpted 3D Wildflower Clusters (flowers.ts HEAD + stems + basal leaves)
		// ==================================================================
		if (v_vcol.a >= 0.72) {
			// --- Analytic 6-Species Botanical Blossom Head (ZERO black cutout halo!) ---
			vec2 vc = v_uv; // [-1, 1] x [-1, 1]
			float f_rad = length(vc);
			float f_ang = atan(vc.y, vc.x + 0.00001);
			float sp_norm = v_flower_meta.x;
			float sub_s = v_flower_meta.y;
			int sp = clamp(int(floor(clamp(sp_norm, 0.0, 0.999) * 6.0)), 0, 5);
			// Petal count per species: Poppy=4, Forget-Me-Not=8, Daisy=13, Buttercup=5, Cosmos=tuft, Lavender/Clover=1 (6-floret tuft!)
			float f_n = (sp == 0) ? 4.0 : (sp == 1) ? 8.0 : (sp == 2) ? 13.0 : (sp == 3) ? 5.0 : 1.0;

			// Alternate silhouettes in the six existing seed families. No
			// additional material, atlas or geometry at any graphics tier.
			bool cultivar = v_inst.z < 0.40 && v_inst.w >= 0.23;
			if (cultivar) {
				f_n = sp == 0 ? 7.0 : sp == 1 ? 5.0 : sp == 2 ? 9.0 : sp == 3 ? 15.0 : sp == 4 ? 6.0 : 1.0;
			}
			float f_r = 2.0;
			float f_tone = 0.0;
			float f_eye = 0.0;
			if (cultivar && sp == 5) {
				// Two staggered rows of violet florets on a tapering spike.
				for (int i = 0; i < 2; i++) {
					float side = float(i) * 2.0 - 1.0;
					float row = clamp(round((vc.y + 0.78 - side * 0.073) * 3.0), 0.0, 4.0);
					float taper = 1.0 - row * 0.137;
					vec2 pos = vec2(side * 0.32 * taper, row / 3.0 - 0.78 + side * 0.073);
					vec2 offset = vc - pos;
					offset.y -= offset.x * side * 0.24;
					float petal = length(offset / vec2(0.48 * taper, 0.22 - 0.014 * row));
					f_r = min(f_r, petal);
				}
				f_tone = 2.0 * f_r - 1.0;
			} else if (f_n < 1.5) {
				// 1:1 flowers.ts multi-floret botanical tuft (lavender spike / golden clover head!)
				for (int i = 0; i < 6; i++) {
					float fi = float(i);
					vec2 h = fract(sin(vec2(
						fi * 12.9898 + sub_s * 91.7,
						fi * 78.233 + sub_s * 47.3
					)) * 43758.5453);
					float r = length(vc - (h - 0.5) * 1.05) / 0.43;
					if (r < f_r) {
						f_r = r;
						f_tone = h.x * 2.0 - 1.0;
					}
				}
			} else {
				// 1:1 flowers.ts scalloped multi-petal botanical SDF
				float turn = f_ang / 6.2831853 * f_n + sub_s;
				float k = abs(fract(turn) - 0.5) * 2.0;
				float scallop = sqrt(max(0.0, 1.0 - k * k));
				float l_rad = (f_n > 9.5)
					? 0.78 + 0.20 * fract(sin(floor(turn) * 91.3 + sub_s * 7.0) * 437.5)
					: (f_n > 6.5)
						? 0.554 + 0.41 * scallop
						: 0.651 + 0.334 * scallop - 0.046 * (1.0 - smoothstep(0.01, 0.19, k));
				if (cultivar && (sp == 1 || sp == 4)) {
					l_rad = 0.49 + 0.49 * (1.0 - k) * (1.0 - 0.4 * k);
				} else if (cultivar && sp == 2) {
					l_rad = 0.46 + 0.51 * scallop - 0.13 * (1.0 - smoothstep(0.0, 0.22, k));
				}
				float wide = (f_n > 9.5) ? 0.70 * sin(3.1415926 * clamp(f_rad / max(l_rad, 0.001), 0.0, 1.0)) + 0.10 : 2.0;
				f_r = max(f_rad / max(l_rad, 0.001), k / wide);
				f_tone = k * 2.0 - 1.0;
				f_eye = step(f_rad, f_n > 9.5 ? 0.30 : 0.20);
				if (f_eye > 0.5) {
					f_r = f_rad;
				}
			}

			// Razor-sharp derivative AA clip — opaque depth write, ZERO black fringe halo!
			float pixel = max(0.002, max(fwidth(vc.x), fwidth(vc.y)));
			float f_aa = clamp(0.66 * fwidth(f_r), min(0.37 * pixel, 0.40), 0.46);
			float f_a = 1.0 - smoothstep(1.0 - f_aa, 1.0 + f_aa, f_r);
			if (f_a < 0.44) {
				discard;
			}

			vec3 base_col = resolve_wildflower_petal(sp_norm, sub_s, v_params.x, v_inst.w);

			// Exact flowers.ts lines 128-145: painted petal fold, velvety throat, radial veins, rim sheen & golden pollen core!
			float fine = 1.0 - smoothstep(0.048, 0.23, pixel);
			float sheen = 0.5 + 0.5 * (vc.y - 0.35 * vc.x);
			float edge = smoothstep(0.60, 0.93, f_r);
			float fold = smoothstep(0.33, 0.94, f_tone);
			float throat = 1.0 - smoothstep(0.165, 0.72, f_rad);
			float vein = (1.0 - smoothstep(0.013, 0.08 + pixel, abs(f_tone + 0.634 + 0.147 * f_rad))) * fine;

			if (cultivar) {
				// Blush picotee, ice star, peach cosmos, sun disk, lilies and lupine.
				if (sp == 0) {
					base_col = mix(vec3(1.0,0.31,0.41), vec3(1.0,0.85,0.71), smoothstep(0.53,0.94,f_r));
				} else if (sp == 1) {
					base_col = mix(vec3(0.15,0.28,0.88), vec3(0.66,0.96,1.0), smoothstep(0.14,0.68,f_rad));
				} else if (sp == 2) {
					base_col = mix(vec3(0.93,0.21,0.075), vec3(1.0,0.62,0.42), f_r);
				} else if (sp == 3) {
					base_col = mix(vec3(0.94,0.24,0.02), vec3(1.0,0.81,0.15), f_r);
				} else if (sp == 4) {
					base_col = mix(vec3(1.0,0.60,0.13), vec3(1.0,0.97,0.79), smoothstep(0.21,0.51,f_rad));
				} else {
					base_col = mix(vec3(0.23,0.046,0.69), vec3(0.92,0.61,1.0), clamp(0.56 + 0.46 * vc.y - f_r * 0.22,0.0,1.0));
				}
			}
			float rib = sin(f_ang*max(f_n,4.0)*3.0 + 1.7*f_rad + sub_s);
			float velvet = 0.91-0.23*fold+0.15*sheen + fine*(0.15*vein+0.045*rib);
			alb = base_col * velvet;
			alb = mix(alb, alb * vec3(0.84, 0.52, 0.66), throat * 0.72);
			alb += vec3(0.145, 0.105, 0.088) * edge * sheen;

			if (f_n > 1.5) {
				float core = (f_n > 9.5) ? 0.282 : (f_n > 6.5) ? 0.232 : 0.194;
				float eye = 1.0 - smoothstep(core - 0.42 * pixel, core + 0.63 * pixel, f_rad);
				vec3 heart = (f_n > 9.5)
					? vec3(0.790, 0.352, 0.031)    // Daisy warm amber button
					: (f_n > 6.5)
						? vec3(0.054, 0.074, 0.220) // Forget-me-not deep indigo eye
						: (f_n > 4.5)
							? vec3(0.570, 0.162, 0.022) // Buttercup/Cosmos honey-gold center
							: vec3(0.190, 0.025, 0.058); // Poppy velvety dark maroon heart
				if (cultivar) {
					heart = sp == 3 ? vec3(0.16,0.039,0.012) : vec3(1.0,0.51,0.055);
				}
				float pollen = max(0.0, sin(f_ang * 10.0 + sub_s * 13.0)) * fine;
				float halo = 1.0 - smoothstep(0.012, 0.067 + pixel, abs(f_rad - core + 0.031));
				float dome = 1.0-smoothstep(0.02,core,f_rad);
				heart *= 0.58 + 0.52*dome + 0.24*sheen + 0.13*pollen;
				alb = mix(alb,heart,eye) + vec3(0.67,0.36,0.061)*halo*(0.18+0.82*pollen);
			} else {
				// Subtle golden stamen flecks inside multi-floret clover / lavender clusters
				alb += vec3(0.16, 0.11, 0.04) * (1.0 - smoothstep(0.15, 0.75, f_r)) * sheen;
			}

			sky_f = 0.71+0.17*v_params.z;
			extra_emiss = 0.018;
		} else if (v_vcol.a >= 0.25) {
			// --- Curved Botanical Emerald Stem (exact flowers.ts line 91) ---
			float t = clamp(v_params.y, 0.0, 1.0);
			vec3 g4_col = mix(PAINTER_G4, palette_g4, palette_blend);
			alb = mix(g4_col,vec3(0.14,0.35,0.036),0.55) * (0.71+0.61*t+0.13*v_uv.x);
			sky_f = 0.42 + 0.58 * t;
		} else {
			// --- Lush Folded Green Basal Leaves ---
			float t = clamp(v_params.y, 0.0, 1.0);
			vec3 g_root;
			vec3 g_tip;
			sample_biome_meadow(v_world_pos.xz, g_root, g_tip);
			alb = mix(g_root * 1.15, g_tip * 0.88, smoothstep(0.0, 0.90, t)) * mix(vec3(1.0), v_vcol.rgb, 0.50);
			float ridge = 1.0-smoothstep(0.01,0.11+fwidth(v_uv.x),abs(v_uv.x));
			alb *= vec3(0.63,0.88,1.06)*(0.87+0.18*v_uv.x+0.11*ridge);
			sky_f = 0.36 + 0.54 * t;
		}

		if (frost_response > 0.01 && u_frost > 0.005) {
			alb = mix(alb, PAINTER_FROST, u_frost * frost_response * 0.52);
		}
	} else {
		// ==================================================================
		// MODE 2 & 3: Riparian Reeds, Golden Seed Spikes, Broad-Leaf Ferns & White-Gold Rock Lilies
		// (1:1 RiparianDetails.ts + BotanicalFoliage.ts + grottoGarden.ts)
		// ==================================================================
		alb = v_vcol.rgb;
		float t = clamp(v_params.y, 0.0, 1.0);
		// Subtle per-instance warmth/value variation so banks look hand-painted & organic
		alb *= 0.90 + 0.20 * v_inst.w;

		// Soft moisture richness along damp shorelines (RiparianDetails.ts)
		alb *= mix(1.0, 0.78, u_wetness * 0.65);

		if (frost_response > 0.01 && u_frost > 0.005) {
			alb = mix(alb, PAINTER_FROST, u_frost * frost_response * (0.35 + 0.45 * t));
		}

		sky_f = 0.38 + 0.62 * (wn.y * 0.5 + 0.5);
		// Luminous white-gold rock lily petals & glowing amber stamens (v_vcol.a > 0.72) read clearly even in dim grottoes!
		if (v_vcol.a > 0.72) {
			extra_emiss = lily_glow * smoothstep(0.72, 0.95, v_vcol.a);
		}
	}

	ALBEDO = alb;
	ROUGHNESS = 0.88;
	SPECULAR = 0.0;

	// Painterly hemisphere sky ambient (zero double-ambient due to ambient_light_disabled)
	EMISSION = lit(alb, 0.0, sky_f) + alb * extra_emiss;
	FOG = air_fog(v_world_pos, CAMERA_POSITION_WORLD);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		vec3 s_col = cloudSun();
		float broad = aNoise((v_world_pos.xz + vec2(TIME * 0.32, TIME * 0.14)) * 0.032 + vec2(4.7, 9.2));
		float dapple = mix(1.0, mix(0.88, 1.12, smoothstep(0.22, 0.82, broad)), dapple_strength);

		if (flora_mode == 0) {
			// Exact grass.ts BLADE_FRAGMENT sunlight + warm backlit chartreuse subsurface translucency!
			float t = clamp(v_params.y, 0.0, 1.0);
			float sun_f = ATTENUATION * (0.39 + 0.61*t) * (0.58+0.54*smoothstep(-0.55,0.96,ndotl));
			DIFFUSE_LIGHT += ALBEDO * s_col * sun_f * dapple;

			float back = pow(max(dot(-VIEW, LIGHT), 0.0), 1.9);
			DIFFUSE_LIGHT += ALBEDO * s_col * vec3(0.85, 1.0, 0.3) * back * t * 0.3 * ATTENUATION;
		} else if (flora_mode == 1) {
			// Exact flowers.ts blossom cup sunlight + warm backlit petal glow
			float cup_factor = (v_vcol.a >= 0.72) ? (0.56 + 0.38 * v_params.z) : (0.52 + 0.48 * v_params.y);
			float sun_f = ATTENUATION * cup_factor;
			DIFFUSE_LIGHT += ALBEDO * s_col * sun_f * dapple;

			float through = max(dot(-VIEW, LIGHT), 0.0);
			float back_w = (v_vcol.a >= 0.72) ? 0.46 : 0.28;
			DIFFUSE_LIGHT += ALBEDO * s_col * vec3(1.06, 1.02, 0.84) * (back_w * through * through * (0.44 + 0.56 * ATTENUATION));
		} else {
			// Exact BotanicalFoliage.ts / RiparianDetails.ts sunlit frond + golden subsurface glow
			float sun_f = smoothstep(-0.45, 0.70, ndotl) * mix(0.45, 1.0, ATTENUATION);
			DIFFUSE_LIGHT += ALBEDO * s_col * sun_f * dapple;

			float back = pow(max(dot(-VIEW, LIGHT), 0.0), 3.0);
			DIFFUSE_LIGHT += ALBEDO * s_col * vec3(1.0, 0.92, 0.32) * back * 0.75 * (0.35 + 0.65 * ATTENUATION);
		}
	} else {
		// Warm town lantern / cave brazier local lamp bounce (matches local lamps() in air.ts!)
		float w = (0.48 + 0.52 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w;
	}
}
