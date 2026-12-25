shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"
#include "res://shaders/windward_valley.gdshaderinc"

// 1:1 Restoration of Small Magic / Qinglan Original Three.js Ground & Surface Craft:
//   - `painterly/ground.ts`: meadow root->tip continuity + two-scale anchored dry-brush `swath` turf wash,
//     warm sunlit apricot-ochre village earth (`#d4a468`) with directional dry-brush washes, hatch & paired pebble chips,
//     folded geological mountain bedding planes + cool slate vs sunlit ochre lips (ZERO Voronoi wire grids!),
//     wind-swept alpine snow pockets & sheltered ledges!
//   - `painterly/riverbed.ts` + `ground.ts` floodplain: rounded multi-tone river gravel pebbles, damp loam rim & shoreline film!
//   - `painterly/paint.ts` (`SOLID_LIGHT`): stoneSkyFill cool shade + warm grass ground bounce + tangent-free micro-brushwork normal relief!
uniform sampler2D mineral : filter_linear_mipmap, repeat_enable;
uniform sampler2D brush_voronoi_tex : filter_linear_mipmap, repeat_enable;
uniform sampler2D cobble_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D earth_path_tex : source_color, filter_linear_mipmap, repeat_enable;

uniform float cliff_scale : hint_range(0.02, 0.5) = 0.056;
uniform float cobble_scale : hint_range(0.05, 0.8) = 0.17;
uniform float path_scale : hint_range(0.05, 0.8) = 0.14;
uniform float cliff_slope_start : hint_range(0.2, 0.9) = 0.62;
uniform float cliff_slope_end : hint_range(0.3, 0.98) = 0.84;
uniform float shore_height : hint_range(-2.0, 5.0) = 1.65;
uniform float snow_height : hint_range(15.0, 120.0) = 42.0;

uniform vec3 cliff_tint : source_color = vec3(0.50, 0.46, 0.49);
uniform vec3 path_tint : source_color = vec3(0.96, 0.90, 0.80);
uniform vec3 cobble_tint : source_color = vec3(0.96, 0.93, 0.88);
uniform vec3 sand_tint : source_color = vec3(0.84, 0.76, 0.56);
uniform float dapple_strength : hint_range(0.0, 1.0) = 0.80;

varying vec3 v_world_pos;
varying vec3 v_world_normal;
varying vec4 v_vert_color;
varying vec3 trail_offset;
varying float v_wet_film;
varying float v_ridge_light;

// Unparametrized Mikkelsen surface-gradient micro-brushwork normal perturbation (zero tangent dependency!)
vec3 terrain_perturb_normal(vec3 n, vec3 world_pos, float height_val, float strength) {
	if (strength <= 0.0005) {
		return n;
	}
	vec3 dpdx = dFdx(world_pos);
	vec3 dpdy = dFdy(world_pos);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	float abs_det = abs(det);
	if (abs_det < 1e-7) {
		return n;
	}
	vec3 surf_grad = sign(det) * (dFdx(height_val) * r1 + dFdy(height_val) * r2);
	vec3 scaled = surf_grad / max(abs_det, 1e-5);
	float g_len = length(scaled);
	if (g_len > 2.0) {
		scaled *= 2.0 / g_len;
	}
	return normalize(n - scaled * strength);
}

// 1:1 `painterly/riverbed.ts` 5-stone rounded gravel pigment palette (linear RGB)
vec3 riverbed_stone_palette(float t) {
	vec3 c0 = vec3(0.195, 0.168, 0.125); // #7a7263 warm river pebble
	vec3 c1 = vec3(0.171, 0.191, 0.195); // #73797a cool river slate
	vec3 c2 = vec3(0.256, 0.217, 0.153); // #8a806d sunlit buff gravel
	vec3 c3 = vec3(0.136, 0.130, 0.119); // #676561 deep creek stone
	vec3 c4 = vec3(0.312, 0.260, 0.165); // #978b71 pale sand cobble
	vec3 col = mix(c0, c1, smoothstep(0.15, 0.30, t));
	col = mix(col, c2, smoothstep(0.35, 0.50, t));
	col = mix(col, c3, smoothstep(0.55, 0.70, t));
	col = mix(col, c4, smoothstep(0.75, 0.90, t));
	return col;
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_normal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_vert_color = COLOR;
	// Ordinary terrain UVs lie in [-64,64]. The spare road band is centred at 256.
	trail_offset = UV.x > 200.0 ? vec3(UV - vec2(256.0),1.0) : vec3(0.0);
}

void fragment() {
	vec3 wn = normalize(v_world_normal);
	vec3 face = paintedFaceNormal(v_world_pos, wn);
	vec2 xz = v_world_pos.xz;
	float up = clamp(wn.y, 0.0, 1.0);
	float biome_a = clamp(v_vert_color.a, 0.0, 1.0);
	float cam_dist = length(v_world_pos - CAMERA_POSITION_WORLD);
	float footprint = max(0.001, length(fwidth(v_world_pos)));
	// Keep the chisel on near stone. Distant slopes use interpolated heightfield
	// normals so cliff tint and wetness no longer reveal the coarse grid.
	float far_slope = smoothstep(17.0, 72.0, cam_dist);
	if (dot(face, wn) < 0.0) { face = -face; }
	face = normalize(mix(face, wn, far_slope * 0.96));

	// Biome region weights from WorldHeightfield.sample_biome_tint:
	// 0.0 = Bellwind Start, 0.35 = Silverleaf Forest, 0.70 = Dusk Tide Red Coast, 1.0 = Sky City
	float w_arch = 1.0 - smoothstep(0.14, 0.32, abs(biome_a - 0.35));
	float w_deep = 1.0 - smoothstep(0.14, 0.30, abs(biome_a - 0.70));
	float w_sky = smoothstep(0.80, 0.98, biome_a);

	// Shared world-anchored painterly brush coordinates (`ground.ts:35-36, 141-145`)
	float patchTone = aNoise(xz * 0.085);
	float mark = smoothstep(0.42, 0.57, aNoise(vec2(xz.x * 0.29 + xz.y * 0.16, v_world_pos.y * 0.65) + patchTone));
	vec2 dryUV = mat2(vec2(0.93, 0.36), vec2(-0.36, 0.93)) * xz;
	float dryPixel = max(0.001, length(fwidth(dryUV)));
	float scratches = aNoise(dryUV * vec2(1.35, 4.6) + patchTone * 5.0);
	float wash = smoothstep(0.32, 0.57, aNoise(dryUV * 0.62 + 0.28 * scratches));
	float hatch = smoothstep(0.59, 0.66, scratches) * (1.0 - smoothstep(0.06, 0.22, dryPixel));

	// --------------------------------------------------------------------------
	// 1. 1:1 `ground.ts:232-254` Painterly Meadow Grass Ground (Zero plastic green!)
	// --------------------------------------------------------------------------
	vec3 root_col;
	vec3 tip_col;
	meadow(xz, root_col, tip_col);
	// Bright, velvety Roco-Kingdom sunlit meadow turf harmonizing seamlessly under 3D curved grass tufts
	vec3 turf = mix(root_col * 1.38, tip_col * 0.92, smoothstep(4.0, 38.0, cam_dist));

	// Two-scale anchored gouache dry-brush grass swath with steep-slope triplanar blend (zero vertical streaking on cliffs!)
	// Blend noise values, not projected coordinates. Varying normals otherwise
	// multiply the absolute world offset, producing stripes on distant slopes.
	float steep_w = 1.0 - smoothstep(0.56, 0.90, up);
	vec2 flat_swath = mat2(vec2(0.82, 0.57), vec2(-0.57, 0.82)) * xz + vec2(0.24, -0.32) * v_world_pos.y;
	float clump = aNoise(flat_swath * vec2(0.39, 0.56) + patchTone * 1.1);
	float tuft = aNoise(flat_swath * vec2(1.32, 2.12) + vec2(clump, patchTone) * 1.45);
	if (steep_w > 0.001) {
		float axis = wn.x * wn.x / max(0.001, dot(wn.xz, wn.xz));
		vec2 pitch = vec2(0.37, 0.42);
		float rock_brush = mix(aNoise(v_world_pos.xy * pitch + patchTone),
			aNoise(v_world_pos.zy * pitch + vec2(3.7, 1.3) + patchTone), axis);
		clump = mix(clump, rock_brush, steep_w);
		tuft = mix(tuft, rock_brush, 0.78 * steep_w);
	}
	float flecks = smoothstep(0.54, 0.74, tuft) * (1.0 - smoothstep(0.30, 1.20, dryPixel)) * (1.0 - steep_w * 0.65);
	float lightEdge = smoothstep(0.30, 0.72, clump + 0.14 * flecks);
	vec3 washTurf = mix(turf * vec3(0.68, 0.80, 0.84), turf * vec3(1.16, 1.10, 0.90), lightEdge);
	washTurf += 0.18 * flecks * mix(PAINTER_G2, PAINTER_G3, lightEdge);

	// Crisp fine painterly grass-blade stipple up close (< 16m), damped cleanly on steep rock slopes
	// Two scales of the same mip-filtered field follow the ground, even on a steep bank.
	vec4 fines = texture(mineral, dryUV*0.38);
	vec4 nap = texture(mineral, flat_swath*vec2(1.65,0.41)+vec2(tuft,clump)*0.13);
	float close_blade = clamp(nap.b*0.68+tuft*0.32+(nap.g-0.5)*0.45,0.0,1.0);
	float close_detail = (1.0 - smoothstep(0.04, 0.26, dryPixel)) * smoothstep(0.58, 0.86, up);
	vec3 nearTurf = mix(turf * vec3(0.90, 0.96, 0.96), turf * vec3(1.16, 1.12, 0.92) + 0.055 * PAINTER_G2, smoothstep(0.32, 0.72, close_blade) * close_detail);
	// Keep cool root colour in gaps between tufts. Break the broad
	// brush pattern into shorter, filtered strokes next to the path.
	float tooth = mix(fines.b,nap.a,0.48);
	float stipple = close_detail*(1.0-smoothstep(0.018,0.105,dryPixel));
	nearTurf = nearTurf*vec3(0.82,0.89,1.03)+vec3(0.010,0.018,0.024);
	nearTurf *= 0.93+0.12*clump+close_detail*(0.44*(tooth-0.5)+0.46*(nap.r-nap.g));
	nearTurf += vec3(0.027,0.028,0.004)*close_detail*smoothstep(0.58,0.80,nap.b);
	vec3 grass_col = mix(nearTurf, washTurf, smoothstep(8.0, 32.0, cam_dist));

	// Restrained biome meadow palette harmony
	grass_col = mix(grass_col, grass_col * vec3(0.80, 1.02, 1.12) + vec3(0.008, 0.020, 0.018), w_arch * 0.52);
	grass_col = mix(grass_col, grass_col * vec3(1.20, 0.96, 0.70) + vec3(0.030, 0.018, 0.004), w_deep * 0.50);
	grass_col = mix(grass_col, grass_col * vec3(0.82, 1.05, 1.16) + vec3(0.012, 0.032, 0.044), w_sky * 0.54);

	// --------------------------------------------------------------------------
	// 2. 1:1 `ground.ts:37, 134-154` & `wechat-ground.png` Warm Dry-Brushed Village Earth
	//    Clean sunlit apricot-ochre soil + directional dry-brush washes + paired sunlit/shadow pebble chips
	//    + organic clumpy grass-to-earth edge transition (ZERO blurry cobble mud under physical flagstones!)
	// --------------------------------------------------------------------------
	float above_water = smoothstep(-0.12, 0.52, v_world_pos.y);
	float path_mask = clamp(v_vert_color.r, 0.0, 1.0) * above_water;
	if (trail_offset.z > 0.9) {
		float centre = 1.0 - smoothstep(1.78, 4.36, length(trail_offset.xy));
		path_mask = max(path_mask, centre * above_water * smoothstep(0.90,1.0,trail_offset.z));
	}
	float relief_h = clump * 0.25 + tuft * 0.15;

	if (path_mask > 0.01) {
		// Tight organic grass-clump feathering: lush emerald turf hugs plaza kerbs (r=12.7..15.5m) with zero flat mud band!
		float edge_breakup = (clump - 0.5) * 0.36 + (tuft - 0.5) * 0.20;
		float path_organic = clamp(path_mask + edge_breakup * (1.0 - path_mask * 0.35), 0.0, 1.0);
		float earth_w = smoothstep(0.48, 0.84, path_organic);

		// Refined warm sunlit sandy-buff country path earth (calm mineral tone, zero pinkish-orange clay!)
		vec3 soil_base = mix(vec3(0.36, 0.30, 0.20), vec3(0.52, 0.45, 0.31), patchTone);
		vec3 earth_gold = vec3(0.56, 0.48, 0.32);
		vec3 earth_col = mix(soil_base, earth_gold * (0.86 + 0.28 * smoothstep(0.28, 0.72, aNoise(xz * 1.3))), 0.60);
		// Subtle warm painterly earth texture micro-variation (restrained 16% blend -> zero tiling!)
		vec3 tex_earth = texture(earth_path_tex, xz * path_scale).rgb * path_tint;
		earth_col = mix(earth_col, tex_earth * vec3(0.95, 0.99, 1.03), 0.16);
		// Directional dry-brush ochre wash & raked fine stroke hatch (`ground.ts:144-146`)
		earth_col *= 0.92 + 0.13 * wash + 0.10 * hatch+close_detail*(0.50*(fines.b-0.53)+0.21*(fines.a-0.5)+0.27*(fines.g-fines.r));
		earth_col += vec3(0.034,0.028,0.018)*stipple*smoothstep(0.66,0.87,tooth);

		// Crisp paired sunlit-top / shadow-bottom micro-pebble chips along dry paths (`ground.ts:147-154`)
		vec2 grit = dryUV * vec2(1.7, 2.5);
		float fleckSeed = aHash(floor(grit));
		vec2 center = fract(grit) - 0.5 + 0.27 * vec2(sin(fleckSeed * 92.0), cos(fleckSeed * 238.0));
		float c_edge = max(abs(center.y), abs(center.x) * 0.63 + abs(center.y) * 0.31);
		float c_width = clamp(dryPixel * 1.8, 0.008, 0.08);
		float chip = (1.0 - smoothstep(0.081 - c_width, 0.081 + c_width, c_edge)) * step(0.68, fleckSeed)
			* (1.0 - smoothstep(0.025, 0.095, dryPixel));
		earth_col *= 1.0 + chip * mix(-0.42, 0.38, smoothstep(-0.02, 0.01, center.y));

		// Subtle sun-baked center tread warmth + delicate darker damp root collar along the grass-earth verge
		float verge_collar = smoothstep(0.40, 0.56, path_organic) * (1.0 - smoothstep(0.60, 0.84, path_organic));
		earth_col *= mix(1.0, 0.92, verge_collar * 0.52);
		earth_col *= 1.0 + smoothstep(0.76, 0.96, path_organic) * 0.06;

		grass_col = mix(grass_col, earth_col, earth_w);
		relief_h = mix(relief_h, wash * 0.32 + chip * 0.48, earth_w);
	}

	// --------------------------------------------------------------------------
	// 3. 1:1 `ground.ts:40-132` Folded Geological Cliff Bedding & Painted Bedrock (ZERO Voronoi wire grids!)
	// --------------------------------------------------------------------------
	float slope_cliff = smoothstep(1.0 - cliff_slope_end, 1.0 - cliff_slope_start, 1.0 - up + (patchTone - 0.5) * 0.16);
	float cliff_mask = clamp(max(slope_cliff, v_vert_color.b * 0.85 * smoothstep(0.08, 0.34, 1.0 - up + 0.06)), 0.0, 1.0);
	// Ease the steep ledge mask across distant, widely spaced triangles.
	float broad_grade = 1.0 - up + (aNoise(xz * 0.075) - 0.5) * 0.20;
	float soft_rock = smoothstep(0.03, 0.64, broad_grade);
	cliff_mask = mix(cliff_mask, soft_rock, far_slope * 0.82);
	vec3 base_albedo = grass_col;

	if (cliff_mask > 0.005) {
		// Defect C fix: the old port applied the full-contrast slab/joint/gorgeBed
		// package to EVERY steep slope, producing regular horizontal zebra banding on
		// valley & gorge cliffs (qa_repro15 shot 03). Gate the package to the biome
		// regions that need it. NOTE: an earlier elevation term (`smoothstep(10,30,y)`)
		// caused a horizontal tan banding regression at the coast/waterline in shot 21
		// (flat warm bedrock exposed where the gate faded), so the gate is biome-only —
		// biome_a varies smoothly in XZ and can never draw a horizontal seam.
		float ridge_gate = 0.62 - 0.53 * w_arch;
		float layer = v_world_pos.y * 0.19 + dot(xz, vec2(0.065, -0.094)) + patchTone * 0.76 + clump * 0.23;
		float fold = layer + 0.054 * (mark - 0.5)
			+ 0.26 * (aNoise(xz * 0.021 + vec2(7.31, 2.17)) - 0.5)
			+ 0.10 * (aNoise(xz * 0.085 + vec2(3.71, 1.93)) - 0.5);
		float split = abs(fract(fold) - 0.5);
		float line = clamp(footprint * 0.23, 0.013, 0.16);
		float joint = (1.0 - smoothstep(0.016, 0.069 + line, split)) * min(1.0, 0.063 / line);
		float plane = smoothstep(-0.42, 0.56, dot(face.xz, vec2(0.72, 0.69)));
		float strata = 1.0 - smoothstep(26.0, 94.0, cam_dist);
		float granite = aNoise3(v_world_pos * vec3(0.13, 0.15, 0.12));
		float slab = smoothstep(0.23, 0.74, patchTone * 0.47 + 0.53 * mix(granite, fract(fold + 0.5), strata));
		joint *= strata;

		// Authentic mineral palette: cool sheltered indigo-slate vs warm sunlit travertine/ochre rock
		vec3 cool_rock = vec3(0.135, 0.165, 0.235);
		vec3 warm_rock = vec3(0.410, 0.345, 0.285);
		cool_rock = mix(cool_rock, vec3(0.095, 0.195, 0.245), w_arch * 0.76);
		warm_rock = mix(warm_rock, vec3(0.295, 0.410, 0.435), w_arch * 0.74);
		cool_rock = mix(cool_rock, vec3(0.230, 0.125, 0.185), w_deep * 0.82);
		warm_rock = mix(warm_rock, vec3(0.600, 0.295, 0.195), w_deep * 0.86);
		cool_rock = mix(cool_rock, vec3(0.360, 0.420, 0.540), w_sky * 0.80);
		warm_rock = mix(warm_rock, vec3(0.700, 0.680, 0.640), w_sky * 0.80);

		vec3 bedrock = mix(cool_rock, warm_rock, plane);
		// Defect C: slab/joint/lip/gorgeBed contrast scales with ridge_gate — valley
		// cliffs keep only a subtle geological hint, high ridges keep the full beds.
		bedrock = mix(bedrock, mix(cool_rock * 0.88, warm_rock * 0.96, slab), mix(0.15, 0.44, ridge_gate));
		float tilt = dot(xz, vec2(0.036, 0.051)) - 0.24 * patchTone;
		float schist = mix(granite, aNoise(vec2(tilt * 3.7, fold * 4.1)), 0.66 * strata);
		float vein = smoothstep(0.45, 0.65, schist + 0.14 * mark);
		bedrock = mix(bedrock, warm_rock * vec3(1.12, 0.85, 0.74), 0.32 * vein * plane);
		bedrock *= 0.74 + 0.30 * patchTone + 0.16 * mark + 0.18 * vein - joint * mix(0.13, 0.42, ridge_gate);

		// Sun-catching weathered ochre upper bed lip vs cool sheltered slate (`ground.ts:119-123`)
		vec3 sun_n = normalize(u_sun_dir + vec3(0.0001));
		float facing = dot(normalize(0.7 * wn + 0.3 * face), sun_n);
		float lip = smoothstep(0.39, 0.74, slab * mix(0.5, 1.0, ridge_gate) + 0.17 * vein - 0.12 * joint);
		float ochre = smoothstep(-0.22, 0.42, facing + 0.18 * lip);
		vec3 pigment = mix(vec3(0.66, 0.81, 1.06), vec3(1.28, 1.07, 0.82), ochre);
		bedrock *= mix(vec3(1.0), pigment, (0.45 + 0.55 * uClearDay) * (0.66 + 0.34 * lip));

		// Blend 1:1 `gorgeBed()` sedimentary lamination + lush emerald moss on upward cliff shelves
		vec3 rock_col = mix(bedrock, gorgeBed(v_world_pos, face, bedrock, footprint), mix(0.08, 0.48, ridge_gate) * strata);
		float ledge_moss = smoothstep(0.38, 0.72, up + (aNoise3(v_world_pos * 0.48) - 0.5) * 0.55) * (1.0 - w_deep * 0.72);
		vec3 moss_col = mix(PAINTER_G4, PAINTER_G2, aNoise(xz * 0.85)) * 0.80;
		rock_col = mix(rock_col, moss_col, ledge_moss * (0.72 - 0.38 * far_slope));
		rock_col = mix(rock_col, mix(cool_rock, warm_rock, 0.34 + patchTone * 0.28), far_slope * 0.35);

		base_albedo = mix(base_albedo, rock_col, cliff_mask);
		// Defect C: relief perturbation gated too, so valley cliffs don't re-grow the
		// horizontal banding through normal-perturbation shading stripes.
		relief_h = mix(relief_h, slab * mix(0.15, 0.38, ridge_gate) + vein * 0.24 - joint * mix(0.18, 0.55, ridge_gate), cliff_mask);
	}

	// --------------------------------------------------------------------------
	// 4. 1:1 `riverbed.ts` + `ground.ts:155-188` Shoreline Sand, Damp Floodplain Loam & Rounded River Gravel
	// --------------------------------------------------------------------------
	float rise = v_world_pos.y;
	float shore_noise = (patchTone - 0.5) * 0.48 + (wash - 0.5) * 0.24;
	float submerge_bed = 1.0 - smoothstep(-0.18, 0.32, rise);
	float bank_mask = (1.0 - smoothstep(-0.30, shore_height, rise + shore_noise)) * smoothstep(0.24, 0.66, up);
	bank_mask = clamp(max(bank_mask * (1.0 - smoothstep(0.22, 0.68, path_mask)), submerge_bed), 0.0, 1.0);

	float wet_film = 0.0;
	if (bank_mask > 0.005) {
		// Exact `ground.ts:165-176` damp shoreline loam + capillary tide line
		vec2 drift = vec2(xz.y - 0.24 * xz.x, rise + 0.15 * xz.x);
		float drag = aNoise(drift * vec2(1.7, 9.0) + patchTone * 2.7);
		float gritTone = aNoise(drift * vec2(6.0, 21.0) + drag * 1.6);
		float tide = rise + (wash - 0.5) * 0.14 + (drag - 0.5) * 0.095 + (gritTone - 0.5) * 0.044;
		float shore_wet = 1.0 - smoothstep(0.06, 0.52, tide);
		float rim_band = 1.0 - smoothstep(0.014, 0.055 + footprint, abs(tide - 0.26));

		vec3 sand_bed = mix(gorgeSediment(xz), sand_tint * 0.72, 0.32);
		vec3 loam = mix(vec3(0.18, 0.123, 0.066), vec3(0.46, 0.348, 0.161), 0.32 * wash + 0.68 * smoothstep(0.32, 0.68, drag));
		vec3 shore_col = mix(sand_bed, loam, smoothstep(-0.20, 0.95, rise) * 0.55);
		shore_col = mix(shore_col, shore_col * vec3(0.50, 0.58, 0.62), shore_wet * 0.78);
		shore_col *= 1.0 + 0.24 * rim_band * min(1.0, 0.065 / footprint);

		// 1:1 `riverbed.ts` + `ground.ts:177-185` rounded multi-tone river-gravel pebbles (crisp underwater & along banks!)
		vec2 bedUV = mat2(vec2(0.94, 0.342), vec2(-0.342, 0.94)) * (xz - 0.45 * max(rise, 0.0) * wn.xz) * vec2(3.6, 4.8);
		float pSeed = aHash(floor(bedUV));
		float pHue = aHash(floor(bedUV) + vec2(17.3, 9.1));
		vec2 q = fract(bedUV) - 0.5 + 0.19 * vec2(sin(pSeed * 157.0), cos(pSeed * 73.0));
		float p_rad = length(vec2(q.x, q.y + q.x * (pSeed - 0.5))) + 0.20 * abs(q.x + q.y);
		float p_aa = clamp(0.012 + dryPixel * 2.8, 0.016, 0.14);
		float pebble = (1.0 - smoothstep(0.24 - p_aa, 0.24 + p_aa, p_rad))
			* smoothstep(0.32, 0.88, pSeed + submerge_bed * 0.25)
			* (1.0 - smoothstep(0.016, 0.095, dryPixel));
		vec3 pebble_col = riverbed_stone_palette(pHue) * mix(0.68, 1.24, smoothstep(-0.10, 0.11, q.y));
		shore_col = mix(shore_col, pebble_col, pebble * (0.62 + 0.28 * submerge_bed));

		wet_film = max(shore_wet, u_wetness * smoothstep(0.24, 0.64, 0.67 * drag + 0.33 * wash)) * (1.0 - pebble * 0.5) * bank_mask;
		base_albedo = mix(base_albedo, shore_col * (1.0 - 0.18 * wet_film), bank_mask);
		relief_h = mix(relief_h, drag * 0.28 + pebble * 0.52, bank_mask);
	}

	// --------------------------------------------------------------------------
	// 5. 1:1 `ground.ts:189-207` Wind-Swept Alpine Snow & Sheltered Ledge Frost
	// --------------------------------------------------------------------------
	float high_snow = smoothstep(snow_height - 5.0, snow_height + 9.0, v_world_pos.y + (patchTone - 0.5) * 6.0);
	float snow_amt = clamp(max(u_frost, high_snow * 0.90), 0.0, 1.0);
	if (snow_amt > 0.005) {
		float lee = dot(wn.xz, uWind.xy);
		float streak = aNoise(vec2(dot(xz, uWind.xy) * 0.17, v_world_pos.y * 0.35 + 0.4 * patchTone));
		float pocket = patchTone + 0.25 * lee + 0.35 * (streak - 0.5);
		float shelter = 0.22 + 0.78 * smoothstep(0.17, 0.68, pocket);
		float grade = mix(up, min(up, abs(face.y)), 0.40);
		float hold = smoothstep(0.50, 0.90, grade + 0.24 * (pocket - 0.5));
		float shelf = smoothstep(0.34, 0.76, grade) * smoothstep(0.57, 0.82, streak);
		hold = max(hold, 0.65 * cliff_mask * shelf);
		float coverage = snow_amt * hold * (1.0 - bank_mask * 0.85) * shelter;
		vec3 cold_snow = mix(vec3(0.37, 0.52, 0.74), PAINTER_FROST, smoothstep(0.10, 0.89, pocket));
		vec3 snow_col = mix(PAINTER_FROST, cold_snow, clamp(u_frost + 0.35, 0.0, 1.0)) * (0.82 + 0.16 * aNoise(xz * 2.2 + 3.0));
		base_albedo = mix(base_albedo, snow_col, clamp(coverage * 0.90, 0.0, 1.0));
		wet_film *= (1.0 - coverage);
	}

	float total_wet = clamp(max(wet_film, u_wetness), 0.0, 1.0);
	base_albedo *= mix(1.0, 0.84, u_wetness * 0.60);

	// --------------------------------------------------------------------------
	// 6. Tactile Micro-Brushwork Normal Perturbation & `ground.ts` Hemisphere Illumination
	// --------------------------------------------------------------------------
	float relief_fade = 1.0 - smoothstep(10.0, 52.0, cam_dist);
	vec3 wn_pert = terrain_perturb_normal(wn, v_world_pos, relief_h, 0.13 * relief_fade);
	NORMAL = normalize((VIEW_MATRIX * vec4(wn_pert, 0.0)).xyz);

	ALBEDO = base_albedo;
	ROUGHNESS = mix(0.94, 0.26, total_wet * 0.85);
	SPECULAR = mix(0.0, 0.48, total_wet);

	float sky_factor = 0.38 + 0.62 * (wn_pert.y * 0.5 + 0.5);
	vec3 sky_ambient = mix(lit(base_albedo, 0.0, sky_factor), base_albedo * stoneSkyFill(wn_pert), cliff_mask);

	// Subtle wet shoreline water-film sky sheen (`ground.ts:212-215`)
	if (wet_film > 0.01) {
		vec3 V = normalize(CAMERA_POSITION_WORLD - v_world_pos);
		float grazing = 1.0 - clamp(dot(V, wn_pert), 0.0, 1.0);
		sky_ambient += cloudSky() * wet_film * (0.014 + 0.072 * grazing * grazing);
	}

	EMISSION = sky_ambient;
	FOG = valley_air(v_world_pos, CAMERA_POSITION_WORLD);
	v_wet_film = total_wet;
	v_ridge_light = smoothstep(35.0, 125.0, cam_dist);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float ridge = v_ridge_light;
		float sun = smoothstep(-0.05 - 0.39 * ridge, 0.5 + 0.32 * ridge, ndotl) * ATTENUATION;
		float broad = aNoise((v_world_pos.xz + vec2(TIME * 0.32, TIME * 0.14)) * 0.032 + vec2(4.7, 9.2));
		float dapple = mix(1.0, mix(0.88, 1.12, smoothstep(0.22, 0.82, broad)), dapple_strength);
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun * dapple;
		if (v_wet_film > 0.05) {
			vec3 h = normalize(LIGHT + VIEW);
			float spec = pow(max(dot(NORMAL, h), 0.0), 38.0) * v_wet_film * 0.36 * ATTENUATION;
			SPECULAR_LIGHT += cloudSun() * spec;
		}
	} else {
		float w = (0.4 + 0.6 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w;
	}
}
