shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_disabled, ambient_light_disabled;

#include "res://shaders/painterly_air.gdshaderinc"
#include "res://shaders/windward_valley.gdshaderinc"

// Small Magic v2.2.1 / Patch. Port of painterly/crowns.ts, grass.ts and flowers.ts.
// MIT License
// Copyright (c) 2026 Patch
// 
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
// 
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
// 
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

vec3 greenRamp(float tone) {
	float t = clamp(tone,0.0,0.999)*4.0;
	const vec3 stops[5] = vec3[5](vec3(0.0047770,0.0684782,0.0423114), vec3(0.0137021,0.1946178,0.0451862), vec3(0.0781874,0.3915725,0.0423114), vec3(0.3467041,0.6307571,0.0512695), vec3(0.7605245,0.8069523,0.1022417));
	int i = int(t);
	return mix(stops[i],stops[i+1],fract(t));
}

vec3 farRamp(float tone) {
	float t = clamp(tone,0.0,0.999)*4.0;
	const vec3 stops[5] = vec3[5](vec3(0.0065121,0.0684782,0.0451862), vec3(0.0185002,0.1559265,0.0512695), vec3(0.0781874,0.3139887,0.0481718), vec3(0.2917706,0.5520114,0.0612461), vec3(0.6866853,0.7454042,0.1169707));
	int i = int(t);
	return mix(stops[i],stops[i+1],fract(t));
}

vec3 pineRamp(float tone) {
	float t = clamp(tone,0.0,0.999)*4.0;
	const vec3 stops[5] = vec3[5](vec3(0.0018212,0.0231534,0.0295568), vec3(0.0040247,0.0512695,0.0395462), vec3(0.0109601,0.1070231,0.0512695), vec3(0.0451862,0.2307400,0.0648033), vec3(0.2383976,0.4341536,0.0802198));
	int i = int(t);
	return mix(stops[i],stops[i+1],fract(t));
}

vec3 crownPigment(vec3 n, vec4 variation, vec3 restColour) {
    float rampId = abs(variation.x);
    if (rampId < 0.5) return restColour;
    float sun = 0.5 + 0.5 * dot(n, normalize(vec3(-0.5, 0.56, -0.66)));
    if (rampId > 2.5) return pineRamp(variation.y * (0.7 + 0.3 * sun));
    float tone = 0.2 + 0.5 * sun + 0.22 * (n.y * 0.5 + 0.5) + variation.y;
    vec3 c = rampId > 1.5 ? farRamp(tone) : greenRamp(tone);
    if (tone > 0.7 && variation.x < 0.0) c = mix(c, rampId > 1.5 ? vec3(0.8387990,0.6724432,0.0975873) : vec3(0.9046612,0.6866853,0.0684782), 0.5);
    // THREE.Color.offsetHSL in linear working space.
    float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
    float delta = hi - lo, lum = (hi + lo) * 0.5;
    float sat = delta / max(1e-8, 1.0 - abs(2.0 * lum - 1.0));
    float hue = hi == c.r ? (c.g - c.b) : hi == c.g ? (c.b - c.r) + 2.0 * delta : (c.r - c.g) + 4.0 * delta;
    hue = hue / max(6.0 * delta, 1e-8) + variation.z;
    lum = clamp(lum + variation.w, 0.0, 1.0);
    vec3 wheel = clamp(abs(fract(hue + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    return lum + (wheel - 0.5) * (1.0 - abs(2.0 * lum - 1.0)) * sat;
  }

varying vec2 v_c;
varying flat vec4 v_dab;
varying flat vec3 v_crown;
varying flat vec3 v_centre;
varying flat vec4 v_colour;

void vertex() {
	vec3 w_centre = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 tree_up = normalize(MODEL_MATRIX[1].xyz);
	v_crown = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_c = UV;

	float turn = CUSTOM0.x;
	float d_seed = CUSTOM0.y;
	float d_kind = CUSTOM0.z;
	float d_sway = CUSTOM0.w;

	// Small Magic gusting wind sway on each brush dab
	float w_str = max(uWind.z, u_wind_strength * 0.55);
	float d_gust = aNoise(w_centre.xz * 0.05 - uWind.xy * TIME * 0.85);
	vec3 sway_off = vec3(0.0);
	sway_off.xz = uWind.xy * w_str * d_sway * (0.05 + 0.28 * d_gust * d_gust)
		* (0.6 + 0.4 * sin(TIME * 1.3 + w_centre.y * 0.7 + d_seed * 6.0));
	sway_off.y = d_sway * 0.03 * sin(TIME * 2.1 + d_seed * 40.0) * w_str;
	w_centre += sway_off;
	v_centre = w_centre;

	// Snow deposit weight passed in v_dab.w for winter spruce sprays
	float snow_w = 0.0;
	if (d_kind > 0.5 && CUSTOM1.w > 0.5 && u_frost > 0.001) {
		float lee = 0.5 - 0.5 * dot(v_crown.xz, uWind.xy);
		snow_w = clamp(u_frost * (0.20+0.79*CUSTOM1.z)*(0.75+0.25*smoothstep(0.72,0.99,CUSTOM1.w)) * (0.79 + 0.43 * lee), 0.0, 1.0);
	}

	// Billboard angle aligned with tree vertical axis in view space
	float a = turn + d_sway * 0.16 * sin(TIME * 1.7 + d_seed * 30.0) * w_str;
	vec2 up_v = (VIEW_MATRIX * vec4(tree_up, 0.0)).xy;
	if (dot(up_v, up_v) > 1e-4) {
		a += atan(-up_v.x, up_v.y);
	}
	if (d_kind > 0.5 && CUSTOM1.w > 0.5) {
		vec3 arm = v_crown - tree_up * dot(v_crown, tree_up);
		float bearing = (VIEW_MATRIX * vec4(arm, 0.0)).x;
		if (d_kind < 1.5) {
			a -= 1.97 * bearing;
		} else if (d_kind > 2.5) {
			a += 1.06 * CUSTOM1.y * bearing;
		}
	}

	vec2 scale_xy = vec2(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz));
	vec2 o = UV * UV2 * scale_xy * (1.0 - smoothstep(d_seed - 0.04,d_seed + 0.04,0.0));

	// Refined near-camera size cap (CROWN_VIEW): keeps close-up branches airy & crisp, full size in ortho shadow pass
	vec4 mv_pos = VIEW_MATRIX * vec4(w_centre, 1.0);
	if (PROJECTION_MATRIX[3][3] < 0.5) {
		float depth = max(0.0, -mv_pos.z);
		float projected = max(abs(o.x), abs(o.y)) * abs(PROJECTION_MATRIX[1][1]);
		float cap = depth * mix(0.048, 0.195, smoothstep(1.2, 5.2, depth));
		o *= mix(min(1.0, cap / max(0.0001, projected)), 1.0, smoothstep(5.2, 7.8, depth));
	}

	vec2 across = vec2(cos(a), sin(a));
	vec2 off2 = across * o.x + vec2(-across.y, across.x) * o.y;

	vec3 cam_right = normalize(INV_VIEW_MATRIX[0].xyz);
	vec3 cam_up = normalize(INV_VIEW_MATRIX[1].xyz);
	// Anchor close sprays to the branch, including a bend in depth.
	// Return to the source painterly silhouette beyond the first trees.
	float close_weight = 1.0-smoothstep(7.0,24.0,distance(w_centre,CAMERA_POSITION_WORLD));
	vec3 plane_offset = cam_right * off2.x + cam_up * off2.y;
	if (close_weight > 0.001) {
		vec3 radial = v_crown + vec3(0.13*sin(d_seed*19.0),0.0,0.13*cos(d_seed*19.0));
		vec3 axis = normalize(vec3(radial.z,0.0001,-radial.x));
		float variation = fract(d_seed*9.61)-0.5;
		vec3 shoot = normalize(radial*(1.02+0.61*variation) + tree_up*(0.31+0.48*variation)+axis*variation*0.81);
		if (d_kind<0.5) {
			vec3 p = cross(axis,shoot);
			shoot = normalize(shoot+0.68*p*sin(turn*3.0+d_seed*11.0));
		}
		vec3 branch_offset = 1.13*(axis*o.x+shoot*o.y);
		branch_offset += cross(axis,shoot)*UV.x*UV.y*min(abs(o.x),abs(o.y))*0.26;
		// Fade by seed so adjacent sprays change at different distances.
		close_weight = smoothstep(0.02+0.26*fract(d_seed*9.6),0.89,close_weight);
		// Preserve the core of each bough. Its outer sprays have
		// fixed growth axes instead of tracking every camera turn.
		float attachment = d_kind>1.5 ? 0.18 : (variation>0.16 ? 0.29 : 1.0);
		plane_offset = mix(plane_offset,branch_offset,close_weight*attachment);
	}
	vec3 w_final = w_centre+plane_offset;

	VERTEX = (inverse(MODEL_MATRIX) * vec4(w_final, 1.0)).xyz;
	v_dab = vec4(across.y, d_seed, d_kind, snow_w);
	v_colour = vec4(crownPigment(v_crown,CUSTOM1,CUSTOM2.rgb),CUSTOM2.a);
}

void fragment() {

  vec2 dP = v_c; float dSeed = fract(v_dab.y), dK = v_dab.z, dR = 2.0, dTone = 0.0;
  float crest=0.0, mantle=2.0;
  float roll=0.0;
  float vein=0.0;
  float leaf_px = max(fwidth(dP.x),fwidth(dP.y));
  vec2 twig = dP;
  if (dK > 0.5 && dK < 1.5 && v_dab.w > 0.001) {
    // Keep the deposit level as the spray bends out over the slope.
    float ca = sqrt(max(0.0,1.0-v_dab.x*v_dab.x));
    twig = vec2(ca*dP.x-v_dab.x*dP.y,ca*dP.y+v_dab.x*dP.x);
  }
  if (dK < 0.5) {
    // leaves: four to seven of them, each pointed at both ends and a little bent
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      if (fi > 3.5 + dSeed * 3.5) break;
      vec3 h = fract(sin(vec3(fi * 12.9898 + dSeed * 91.7, fi * 78.233 + dSeed * 47.3, fi * 37.719 + dSeed * 13.1)) * 43758.5453);
      vec2 q = dP - (h.xy - 0.5) * 1.05;
      float a = (h.z - 0.5) * 1.9, ca = cos(a), sa = sin(a);
      q = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);
      float s = 0.34 + 0.16 * h.x, y = q.y / s;
      float r = abs(y) < 1.0 ? abs(q.x + 0.1 * s * sin(y * 2.5 + h.y * 9.0)) / (s * 0.51 * pow(1.0 - y * y, 0.58) + 0.004) : 2.0;
      if (r < dR) {
        dR = r;
        roll = sign(q.x)*r;
        dTone = h.z * 1.3 - 0.63 + 0.47*y + 0.61*roll;
        vein = 1.0 - smoothstep(0.0,0.10+leaf_px,r);
      }
    }
  } else if (dK < 1.5) {
    // Solve each pair of side shoots in twig coordinates. Their shared
    // taper joins the stem. A broken silhouette survives even at low LOD.
    float side = sign(dP.x);
    float width = abs(dP.x);
    float rise = dP.y + width*(0.38+0.29*dSeed) + (0.22+side*0.06)*width*width;
    rise += 0.064*sin(5.0*width+dSeed*19.0+side*1.7);
    float row = (rise + 0.87)*(3.67+1.25*dSeed) + dSeed*0.86 + side*0.24;
    float tuft = floor(row);
    float seed = fract(tuft*0.618 + dSeed*13.71 + side*0.21);
    float f = fract(row) - 0.5;
    float lengthX = (0.50+0.36*seed)*(1.0-0.61*smoothstep(0.12,0.97,rise));
    float spread = max(0.02,lengthX);
    float t = width / spread;
    float extent = abs(rise-0.015) / 0.88;
    float spine = max(abs(dP.y)/0.91, width/(0.061-0.024*dP.y));
    float blade = abs(f+0.19*(seed-0.5))/(0.67-0.44*min(t*t,1.0));
    blade = mix(blade,length(vec2(0.87*blade,t)),0.48*smoothstep(0.62,1.0,t));
    roll = f*1.75;
    vein = (1.0-smoothstep(0.015,0.14+leaf_px,abs(f)))*t;
    dR = min(spine,max(max(t,extent),blade));
    dTone = 0.8*seed + 0.94*min(t,1.0) + 0.53*roll - 0.72;
    if (v_dab.w > 0.001) {
      // Small mounds connected by a loaded twig, with interrupted drips
      // under the lip. In the shadow pass use the identical contour.
      float scallop = fract(dSeed*15.71);
      float x = twig.x + (dSeed-0.5)*0.29;
      float crust = twig.y + (0.19+0.28*scallop)*x*x - 0.075
                  + 0.039*sin(x*13.0+dSeed*52.0) + (dSeed-0.5)*0.19*x;
      float radius = 0.16 + (0.29+0.39*scallop)*v_dab.w;
      float thick = 0.045+(0.108+0.16*dSeed)*v_dab.w;
      float shelf = length(vec2(x/radius,crust/thick));
      float cap = length(vec2((x+radius*(dSeed-0.5)*1.5)/(0.5*radius),
        (crust-0.12*scallop)/(0.82*thick)));
      mantle = min(shelf,cap);
      crest = crust-0.04*scallop;
      dR = min(dR,mantle+1.0-smoothstep(0.14,0.63,v_dab.w));
    }
  } else if (dK > 2.5) {
    // The shadowed underside is a drooping, serrated bough. Its outline
    // used to be a horizontal oval even when the supporting wood rose.
    float x = dP.x;
    float ledge = dP.y+0.48*x*x-0.094*sin(9.0*x+17.0*dSeed);
    float teeth = abs(fract(6.0*x+dSeed+0.31*ledge)-0.5);
    float b = ledge < 0.0 ? 0.53+0.58*teeth : 0.55+0.14*teeth;
    dR = length(vec2(x*1.08,ledge/b));
    crest = ledge;
    dTone = 0.32*ledge - 0.67*teeth;
  } else {
    // a soft ragged mass
    float ang = atan(dP.y, dP.x);
    dR = length(dP) * (1.0 + 0.14 * sin(ang * 3.0 + dSeed * 40.0) + 0.08 * sin(ang * 5.0 + dSeed * 91.0));
  }
	float aa = min(0.63,fwidth(dR)+0.0001);
	float coverage = 1.0-smoothstep(1.0-aa,1.0+aa,dR);
	// Opaque MSAA-independent fallback. Keep a subpixel fringe in the distance.
	if (coverage < 0.37) { discard; }
	float close_detail = 1.0-smoothstep(0.05,0.34,leaf_px);
	vec3 spray_normal = normalize(v_crown+vec3(0.23*roll,0.31*dP.y,-0.14*roll)*close_detail);
	NORMAL = normalize((VIEW_MATRIX*vec4(spray_normal,0.0)).xyz);
	float inner = v_colour.a;
	float sky = (0.3 + 0.7 * (v_crown.y * 0.5 + 0.5)) * inner;
	vec3 pigment = v_colour.rgb;
	vec3 albedo = pigment * (1.0+0.24*dTone+close_detail*(0.16*vein-0.11*dR));
	float fresh = smoothstep(-0.42,0.89,v_crown.y+0.25*dTone+0.24*dP.y);
	albedo = albedo*mix(vec3(0.87,0.96,1.09),vec3(1.14,1.04,0.87),fresh);
	if (dK>0.5 && dK<1.5) {
		albedo += vec3(0.009,0.021,0.017)+vec3(0.047,0.083,0.026)*fresh*fresh;
	}
	if (u_frost > 0.001) {
		vec3 snow_tint = PAINTER_FROST;
		float dust = smoothstep(-0.24, 0.53, v_crown.y + 0.36 * (dSeed - 0.5));
		float cap = (0.12 + 0.84 * dust) * (0.36 + 0.64 * inner);
		if (v_dab.w > 0.0) {
			float rim = smoothstep(-0.078, 0.085, crest);
			float snow = smoothstep(0.14, 0.78, v_dab.w) * (0.87 + 0.13 * dSeed);
			float pillow = 1.0 - smoothstep(0.75, 1.04, mantle);
			float mass = dK > 2.5 ? 0.57 * rim : 0.075 * rim + pillow * (0.62 + 0.37 * rim);
			albedo *= mix(vec3(1.0), vec3(0.59, 0.75, 0.82), u_frost);
			cap = min(1.0, snow * mass * (0.90 + 0.16 * inner));
			snow_tint = mix(vec3(0.26, 0.41, 0.64), vec3(0.92, 0.967, 1.0), rim);
			albedo *= 1.0 - 0.33 * snow * (1.0 - rim) * smoothstep(-0.5, -0.15, crest);
		} else {
			if (dK > 1.5) {
				cap *= 0.025 + 0.21 * smoothstep(-0.46, 0.29, dP.y + 0.38 * (dSeed - 0.5));
			}
			cap *= u_frost;
		}
		albedo = mix(albedo, snow_tint, cap);
	}

	ALBEDO = albedo;
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;

	float back = pow(max(dot(normalize(v_centre - CAMERA_POSITION_WORLD), normalize(u_sun_dir + vec3(0.0001))), 0.0), 3.0);
	
	vec3 emiss = lit(albedo, 0.0, sky);
	emiss += albedo * cloudSun() * vec3(1.0, 0.93, 0.34) * back * (inner * inner * 0.9);
	EMISSION = emiss;
	FOG = valley_air(v_centre, CAMERA_POSITION_WORLD);
}

void light() {
	float inner = v_colour.a;
	if (LIGHT_IS_DIRECTIONAL) {
	float facing = smoothstep(-0.45,0.70,dot(NORMAL,LIGHT));
	float sun = facing * mix(0.5,1.0,ATTENUATION)*(0.35+0.65*inner);
	DIFFUSE_LIGHT += ALBEDO * cloudSun() * sun;
	} else {
	DIFFUSE_LIGHT += ALBEDO * (LIGHT_COLOR/PI) * ATTENUATION;
	}
}
