shader_type spatial;
// Painterly shader pipeline adapted from Small Magic v2.2.1 (MIT, Copyright (c) 2026 Patch) for Skyvale.
render_mode blend_mix, depth_draw_opaque, cull_back, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"
#include "res://shaders/windward_valley.gdshaderinc"

// quay.ts:10-36 pier lantern rig, contributed on top of the global air lighting
// exactly as air.ts:275 does (`incidentLamps(...) + quayLight(world, face)`).
// Emitted from PainterlyQuay.glsl_source() with the source constants baked in
// and rebased onto this port's breakwater pier; returns vec3(0.0) outside the
// pier window, so every other joinery surface is untouched.
#include "res://shaders/painterly_quay_lamp.gdshaderinc"

// Phase 5A Upgraded 1:1 Port of Small Magic `joinery.ts`:
//  - Fixes Defect 1C: eliminates -30% dark crush on StaticMeshMerger harbor pier beams/planks
//  - Lifts warm chestnut-oak twilight hemisphere bounce & warm lantern point-light diffusion (`quay-water-1080p.png`!)
// finish_mode:
//   0 = timber, 1 = boards, 2 = hull, 3 = plaster, 4 = tile, 5 = rope, 6 = bronze, 7 = lamp
uniform bool living_bark = false;
uniform int finish_mode = 0;
uniform vec3 tint_color : source_color = vec3(0.48, 0.30, 0.17);
uniform vec3 piece_extent = vec3(1.0, 0.25, 0.25);
uniform float piece_seed = 1.0;
uniform float waterline = 0.0;
uniform bool use_vertex_color = true;

varying vec3 v_world;
varying vec3 v_piece;
varying vec3 v_n;
varying vec2 v_uv;
varying vec4 v_vert_color;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_piece = VERTEX;
	v_uv = UV;
	v_vert_color = COLOR;
}

void fragment() {
	vec3 n = normalize(v_n);
	vec3 an = abs(n);
	vec3 h = max(piece_extent, vec3(0.01));
	vec3 tint = use_vertex_color ? (tint_color * v_vert_color.rgb) : tint_color;

	// Use piece_seed combined with stable plank-sized world cell so merged pier timbers vary organically
	float cell_seed = piece_seed + aHash(floor(v_world.xz * 0.45 + vec2(v_world.y * 0.65, 1.3))) * 17.0;
	vec3 seed = fract(sin(cell_seed * vec3(12.9898, 78.233, 37.719)) * 43758.5453);

	// Detect merged StaticMeshMerger geometry (where v_piece exceeds piece_extent) vs single-piece local boxes
	bool is_merged = any(greaterThan(abs(v_piece), h * 1.15));
	float along;
	float across;
	float edge;
	vec2 uv_p;
	if (is_merged) {
		// World-aligned timber/board axes: horizontal faces run along X/Z, vertical sides run horizontally along beam!
		if (an.y >= an.x && an.y >= an.z) {
			along = v_world.z;
			across = v_world.x;
			uv_p = v_world.xz;
		} else if (an.x >= an.z) {
			along = v_world.z;
			across = v_world.y;
			uv_p = v_world.zy;
		} else {
			along = v_world.x;
			across = v_world.y;
			uv_p = v_world.xy;
		}
		// Modular bevel edge from per-face UV [0..1] so merged pier beams keep crisp subtle bevel seams (ZERO global dark crush!)
		vec2 uv_edge = min(fract(v_uv), 1.0 - fract(v_uv));
		edge = min(uv_edge.x, uv_edge.y) * 0.35;
	} else {
		vec3 e = max(h - abs(v_piece), vec3(0.0));
		edge = max(min(e.x, e.y), min(max(e.x, e.y), e.z));
		vec3 axis = (h.x >= h.y && h.x >= h.z) ? vec3(1.0, 0.0, 0.0) : (h.y >= h.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));
		vec3 norm = abs(v_piece) / max(h, vec3(0.001));
		vec3 face = (norm.x > norm.y && norm.x > norm.z) ? vec3(1.0, 0.0, 0.0) : (norm.y > norm.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));
		along = dot(v_piece, axis);
		across = dot(v_piece, max(vec3(1.0) - axis - face, vec3(0.0)));
		uv_p = face.x > 0.5 ? v_piece.yz : (face.y > 0.5 ? v_piece.xz : v_piece.xy);
	}

	vec3 alb = tint * (0.94 + 0.16 * seed.y);
	float grey = 0.0;

	if (finish_mode <= 1 && !living_bark) {
		// Orient the cross-pier planks along their long side. Use one
		// seed per length of wood rather than a grid cut across the grain.
		vec2 dx = dFdx(v_world.xz), dy = dFdy(v_world.xz);
		vec2 du = dFdx(v_uv), dv = dFdy(v_uv);
		vec2 across_x = du * dy.y - dv * dx.y;
		vec2 across_z = dv * dx.x - du * dy.x;
		if (is_merged && an.y > 0.78 && dot(across_x,across_x) < dot(across_z,across_z) * 0.8) {
			along = v_world.x;
			across = v_world.z;
		}
		float footprint = max(fwidth(across), 0.25 * fwidth(along));
		float close_up = 1.0 - smoothstep(0.009, 0.039, footprint);
		float course = floor(across * 2.0 + 0.002);
		float phase = aHash(vec2(course, piece_seed));
		vec2 plank = vec2(along / 2.8 + phase, across * 2.0);
		vec2 offset = fract(plank) - vec2(0.5, 0.33 + 0.34 * phase);
		float knot = length(offset * vec2(12.0, 5.5));
		float bend = (1.0 - smoothstep(0.0, 1.65, knot)) * (0.10 + offset.y);
		float warp = across + bend * 0.45 + 0.017 * sin(2.7 * along + phase * 14.0);
		float growth = sin(warp * 46.0 + 1.5 * sin(warp * 15.0 + along * 0.76));
		float fiber = sin(warp * 174.0 + growth * 2.0 + along * 0.68);
		float burl = (1.0 - smoothstep(0.22, 0.46, knot)) + 0.50 * (1.0 - smoothstep(0.0, 0.10, abs(knot - 0.62)));
		alb = tint * (0.91 + phase * 0.19 + close_up * (growth * 0.085 + fiber * 0.040 - 0.30 * burl));
		seed.x = phase;
		seed.z = phase;
	}
	if (living_bark) {
		// Individual trunks keep their own vertical grain. Angular growth
		// rings meet without a seam, unlike timber cut across boards.
		float turn = atan(v_piece.z,v_piece.x+0.00001);
		float y = v_piece.y;
		float side = 0.6*sin(turn*5.0+0.83*y)+0.25*sin(turn*3.0-3.2*y);
		float ring = turn*14.0 + side*2.4 + 0.27*y;
		float narrow = 1.0-smoothstep(0.08,0.71,fwidth(ring));
		float flute = sin(ring+0.47*sin(2.4*y+turn*9.0));
		float split = smoothstep(0.40,0.9,flute)*narrow;
		float ridge = smoothstep(0.31,0.98,sin(ring-1.12))*narrow;
		float shag = aNoise(vec2(v_piece.x-v_piece.z,y)*vec2(9.1,1.25));
		alb = tint*(1.08+0.24*side-0.37*split+0.23*ridge+0.31*shag);
		float moss = 1.0-smoothstep(0.13,0.81,y+0.41*shag+0.12*side);
		alb = mix(alb,vec3(0.048,0.121,0.032),0.65*moss);
	} else if (finish_mode == 0) {
		// timber: dressed structural beam with warm chestnut woodgrain & sunlit top chamfer highlight
		float g = (1.0 - smoothstep(0.010, 0.051, fwidth(across))) * sin(across * 42.0 + sin(along * 4.2 + seed.x * 20.0) * 1.45 + seed.z * 30.0);
		float furrow = smoothstep(0.68, 0.95, g);
		alb = mix(alb, tint * 0.66, furrow * 0.44) + tint * 0.135 * smoothstep(0.25, 0.68, g) * (1.0 - furrow);
		// Subtle plank/beam joint & warm chamfer highlight on upper edge
		float seam = 1.0 - smoothstep(0.0, 0.018, edge);
		float bevel_hi = smoothstep(0.018, 0.048, edge) * (1.0 - smoothstep(0.048, 0.095, edge));
		alb *= 1.0 - 0.39 * seam + 0.10 * bevel_hi;
		// Paired oxidised pegs set into the ends of the oak pier boards.
		vec2 end_uv = abs(v_uv - vec2(0.5));
		vec2 screen = max(fwidth(v_uv), vec2(0.0001));
		vec2 near_end = vec2(min(end_uv.x,end_uv.y),max(end_uv.x,end_uv.y));
		vec2 stud = (near_end-vec2(0.268,0.417))*vec2(0.455,5.18);
		float r = length(stud);
		float feather = max(0.0015,0.46*max(screen.x,screen.y)*0.455);
		float deck = step(0.98,n.y)*(1.0-smoothstep(0.012,0.026,abs(v_world.y-1.60)));
		float head = (1.0 - smoothstep(0.018-feather,0.019+feather,r)) * deck * (1.0-smoothstep(0.007,0.019,feather));
		alb = mix(alb, vec3(0.045,0.029,0.017)+vec3(0.21,0.143,0.064)*smoothstep(-0.009,0.011,stud.y),head);
	} else if (finish_mode == 1) {
		// boards: individual 0.22m deck planks with per-plank warm variation & crisp seams
		float pl = across / 0.22;
		float fp = fract(pl);
		alb *= 0.86 + 0.28 * aHash(vec2(floor(pl), seed.z * 50.0));
		alb *= 1.0 - 0.34 * (1.0 - smoothstep(0.0, 0.065, min(fp, 1.0 - fp)));
		float aa = 1.0-smoothstep(0.009,0.034,fwidth(across));
		float line = sin(across*125.0+sin(along*3.8)*1.8);
		float gap = min(fp,1.0-fp);
		float lip = smoothstep(0.038,0.09,gap)*(1.0-smoothstep(0.09,0.14,gap));
		alb *= 0.97+aa*(0.069*line+0.12*lip);
		alb *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.018, edge));
	} else if (finish_mode == 2) {
		// hull: clinker ship strakes + painted teal gunwale + brass rubbing strip + waterline wet band
		float band = abs(v_uv.y - 1.0) * 11.0;
		float row = floor(band);
		float f = fract(band);
		float board = v_uv.x * 1.4 + 0.5 * mod(row, 2.0);
		vec2 screen = max(fwidth(vec2(v_uv.x * 1.4, v_uv.y * 11.0)), vec2(0.0001));
		vec2 joint = abs(fract(vec2(board, band) + 0.5) - 0.5);
		vec2 width = vec2(0.009, 0.044);
		vec2 line = (1.0 - smoothstep(width - 0.5 * screen, width + 0.5 * screen, joint))
			* (1.0 - smoothstep(width * 2.0, width * 12.0, screen));
		float eddy = aNoise(vec2(v_uv.x * 5.0, band * 2.0));
		float fiber = sin(band * 27.0 + eddy * 6.0 + v_uv.x * 9.0);
		alb *= 0.74 + 0.40 * aHash(vec2(row, floor(board)));
		alb *= 0.86 + 0.24 * eddy + 0.12 * fiber * (1.0 - smoothstep(0.03, 0.15, screen.y));
		float brass = 1.0 - smoothstep(0.048, 0.067 + screen.y * 0.48, abs(band - 9.17));
		float stripe = smoothstep(9.19, 9.29, band);
		alb = mix(alb, vec3(0.021, 0.139, 0.156) * (0.85 + 0.26 * eddy), stripe);
		alb = mix(alb, vec3(0.78, 0.41, 0.108), brass * (1.0 - smoothstep(0.16, 0.68, screen.y)));
		alb *= 1.0 - 0.52 * max(line.x, line.y);
		alb += tint * 0.23 * (1.0 - smoothstep(0.09, 0.23, f)) * smoothstep(0.02, 0.095, f)
			* (1.0 - smoothstep(0.12, 0.38, screen.y));
		alb *= mix(vec3(0.45, 0.56, 0.60), vec3(1.0), smoothstep(0.03, 0.85, v_world.y - waterline));
	} else if (finish_mode == 3) {
		// plaster: hand-troweled limewash stucco
		alb *= 0.92 + 0.1 * smoothstep(0.3, 0.7, aNoise(uv_p * 1.7 + seed.xy * 30.0));
		alb *= 0.92 + 0.08 * smoothstep(-0.9, 0.6, n.y);
		alb *= 1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.02, edge));
		grey = 0.3;
	} else if (finish_mode == 4) {
		// tile: curved scalloped terracotta / slate roof shingles
		vec2 tile = vec2(v_uv.x * max(1.0, h.x) * 15.0, v_world.y / 0.3404);
		vec2 pixel = fwidth(tile);
		float row = floor(tile.y);
		tile.x += mod(row,2.0)*0.5;
		vec2 f = fract(tile);
		float bevel = f.y+0.17*pow(abs(f.x-0.5)*2.0,2.0);
		float aa = clamp(pixel.y*0.53,0.012,0.24);
		float patina = aHash(floor(tile));
		vec3 shingle = tint*(0.79+0.38*patina);
		shingle *= 1.0-0.46*smoothstep(0.82-aa,0.92+aa,bevel);
		shingle *= 1.0-0.27*(1.0-smoothstep(0.0,0.064+pixel.x,min(f.x,1.0-f.x)));
		shingle += tint*0.43*(1.0-smoothstep(0.012,0.043+aa,abs(bevel-0.777)));
		shingle *= 0.89+0.19*smoothstep(0.0,0.54,f.x);
		alb = mix(shingle,tint*0.84,smoothstep(0.17,0.83,max(pixel.x,pixel.y)));
	} else if (finish_mode == 5) {
		// rope: twisted hemp strands
		alb *= mix(0.62, 1.15, smoothstep(-0.5, 0.5, sin(v_uv.x * 18.85 + v_uv.y * 75.0)));
	} else if (finish_mode == 6) {
		// bronze: patinated turned sanctuary bronze (braziers, astrolabe rings)
		alb *= mix(0.72, 1.12, smoothstep(0.2, 0.8, aNoise(v_piece.xy * 3.0 + v_world.xz * 0.8)));
	} else {
		// lamp (7): glowing lantern glass / brazier hearth core
		alb *= 1.4 + 1.6 * smoothstep(-0.75, 0.8, n.y);
	}

	// Gentle waterline damp patina ONLY near/below y = waterline (keep upper pier beams bright & warm!)
	if ((finish_mode == 0 || finish_mode == 1) && v_world.y < waterline + 0.65) {
		alb *= mix(vec3(0.60, 0.66, 0.68), vec3(1.0), smoothstep(waterline - 0.35, waterline + 0.55, v_world.y));
	}

	alb *= mix(1.0, 0.84, u_wetness * 0.55);

	ALBEDO = alb;
	ROUGHNESS = finish_mode == 6 ? 0.35 : 0.86;
	SPECULAR = finish_mode == 6 ? 0.55 : 0.08;

	vec3 fill = cloudSky();
	vec3 sky = mix(fill, vec3(dot(fill, vec3(0.3333))), 0.6 * grey);
	vec3 emiss = alb * (sky * (0.76 + 0.50 * (n.y * 0.5 + 0.5)) + vec3(0.08, 0.10, 0.04) * (1.0 - n.y) * 0.8);

	// Warm chestnut-amber shadow-side readability floor for harbor oak piers, X-braces & cottages in twilight!
	if (finish_mode == 0 || finish_mode == 1 || finish_mode == 2 || finish_mode == 5) {
		vec3 warm_bounce = mix(vec3(0.14, 0.095, 0.055), vec3(0.28, 0.165, 0.082), uDusk);
		float water_glow = (1.0 - smoothstep(-0.5, 3.5, v_world.y - waterline)) * (0.55 + 0.45 * (1.0 - abs(n.y)));
		emiss += alb * (warm_bounce * (0.68 + 0.32 * (n.y * 0.5 + 0.5)) + vec3(0.16, 0.105, 0.058) * water_glow * (0.35 + 0.65 * uDusk));
	}

	if (finish_mode == 6) {
		vec3 eye = normalize(CAMERA_POSITION_WORLD - v_world);
		emiss += vec3(0.092, 0.057, 0.032) * smoothstep(0.42, 0.76, 1.0 - abs(dot(n, eye)));
	} else if (finish_mode == 7) {
		emiss += alb;
	}

	EMISSION = emiss;
	// air.ts:275 folds the pier lanterns into the final lighting. Only surfaces
	// inside the rebased pier window pick anything up; elsewhere quayLight()
	// returns zero and this line is a no-op.
	EMISSION += quayLight(v_world, normalize(VIEW)) * emiss;
	FOG = valley_air(v_world, CAMERA_POSITION_WORLD);
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = smoothstep(-0.08, 0.48, ndotl) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun;
		if (finish_mode == 6) {
			float band = dot(reflect(-VIEW, NORMAL), LIGHT);
			float aa = min(0.13, fwidth(band));
			float bright = smoothstep(0.84 - aa, 0.92 + aa, band);
			SPECULAR_LIGHT += vec3(0.93, 0.52, 0.18) * bright * sun;
		}
	} else {
		// Rich warm lantern / brazier wrap diffusion (`lampsOnFace`) so twilight oak piers glow warmly!
		float w = (0.52 + 0.48 * max(ndotl, 0.0)) * ATTENUATION;
		DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR / PI) * w * 1.48;
	}
}
