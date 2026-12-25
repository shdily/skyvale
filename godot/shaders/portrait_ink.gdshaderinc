// Brushwork in bind-pose UVs. Eye details remain attached to the skinned face.
uniform int finish = 0;
uniform vec3 iris_tint : source_color = vec3(0.13,0.77,0.72);
varying float eyelid;
varying float glance;

float daub(float d, float w) {
	return 1.0 - smoothstep(-w, w, d);
}

vec3 iris_paint(vec2 p, vec3 dye, float aa) {
	float r = length(p);
	float angle = atan(p.y,p.x+0.00001);
	float flecks = 0.94+0.055*sin(27.0*angle+sin(19.0*angle))+0.04*sin(39.0*angle);
	float pool = smoothstep(-0.35,0.94,-p.y)*smoothstep(0.18,0.72,r);
	vec3 deep = vec3(0.016,0.015,0.045);
	vec3 jewel = mix(deep,dye,0.11+0.89*pool*flecks);
	jewel += (dye*0.38+vec3(0.16,0.14,0.055))*daub(abs(r-0.75)-0.04,0.047+aa)*smoothstep(0.3,0.74,-p.y);
	jewel = mix(jewel, vec3(0.009,0.005,0.024),daub(length((p-vec2(0.0,0.065))*vec2(1.16,0.91))-0.515,aa+0.06));
	jewel = mix(jewel,deep*0.55,smoothstep(0.79,0.95,r));
	jewel += vec3(0.052,0.045,0.112)*daub(length((p-vec2(0.06,0.47))*vec2(0.63,1.36))-0.41,aa+0.06);
	float sparkle = daub(length((p-vec2(0.36,0.365))*vec2(0.9,1.13))-0.196,aa);
	sparkle += daub(length(p-vec2(0.14,0.185))-0.061,aa);
	sparkle += 0.87*daub(length(p-vec2(-0.475,-0.37))-0.094,aa);
	sparkle += 0.55*daub(length(p-vec2(0.33,-0.605))-0.052,aa);
	return mix(jewel,vec3(1.55,1.59,1.72),min(sparkle,1.0));
}

vec3 portrait(vec2 uv, float front) {
	// Millimetres about the bridge of the nose. Feather lines at subpixel scale.
	vec2 q = (uv-0.5)*vec2(300.0,-340.0);
	float x = abs(q.x);
	float y = q.y;
	float aa = clamp(0.60*length(vec2(dFdx(q.x),dFdy(q.y))),0.27,4.5);
	vec3 blush = vec3(1.0,0.345,0.296);
	vec3 base = mix(vec3(1.04,0.67,0.52),vec3(1.15,0.843,0.706),1.0-smoothstep(18.0,116.0,x));
	base = mix(base,blush,0.51*exp(-dot((vec2(x,y)-vec2(68.,-28.))/vec2(28.,15.),(vec2(x,y)-vec2(68.,-28.))/vec2(28.,15.))));
	vec3 skin = mix(base,vec3(0.78,0.34,0.32),.48*smoothstep(24.,87.,y+0.20*x));
	float bridge = length(vec2(x*.68,y+46.0));
	skin = mix(skin,blush,0.39*daub(bridge-6.,9.));
	skin += vec3(0.16,0.17,0.14)*daub(length(vec2(x,y+41.))-2.,1.5+aa);
	skin = mix(skin,vec3(.38,.116,.096),0.48*daub(abs(y+50.5-.36*x)-.72,aa+.5)*daub(x-4.1,aa));
	float lip = y+69.8-5.35*pow(x/19.,2.4)+0.7*sin(x*0.28)+.03*q.x;
	skin = mix(skin,vec3(.96,.32,.30),.38*daub(length(vec2(x*.39,lip+1.))-5.,4.));
	skin = mix(skin,vec3(.23,.043,.048),daub(abs(lip)-1.05+.3*exp(-x*.4),aa+.21)*daub(x-18.,aa+1.7));
	skin += vec3(.06,.15,.113)*daub(abs(lip+3.85)-.8,aa)*daub(x-5.,aa+1.25);
	float brow = (x-49.)/31.;
	float browline = y-(39.-6.*brow*brow+1.6*brow);
	skin = mix(skin,vec3(.101,.023,.032),daub(abs(browline)-2.2+1.25*brow*brow+0.63*brow,aa+.45)*daub(abs(brow)-1.02,.12+aa*.015));
	// A tapered almond aperture. Upper lid travels farther than the lower lid.
	float u = (x-48.0)/31.4;
	float b = max(0.,1.-u*u);
	float high = 21.2*pow(b,.61)+1.4*u;
	float low = -17.65*pow(b,.78)+1.4*u;
	float shut = -7.9*b+1.4*u;
	high = mix(high,shut,eyelid);
	low = mix(low,shut,eyelid);
	float vy = y+.7;
	float across = daub(abs(u)-1.,aa/30.);
	float area = across*daub(vy-high,aa)*daub(low-vy,aa)*(1.-smoothstep(.88,.995,eyelid));
	vec3 sclera=mix(vec3(1.16,1.12,1.063),vec3(.50,.39,.47),smoothstep(high-9.,high+1.,vy));
	vec2 p = vec2((q.x-sign(q.x)*46.0-glance)/20.2,(vy-1.3)/22.4);
	vec3 iris = iris_paint(p,iris_tint,aa*.053);
	vec3 eye = mix(sclera,iris,daub(length(p)-1.,aa*.05));
	skin = mix(skin,vec3(.62,.18,.142),.32*daub(abs(vy-high-1.)-3.9,4.+aa)*across);
	skin = mix(skin,vec3(.49,.157,.129),.44*daub(abs(vy-high-7.)-.69,aa+.57)*daub(abs(u)-.75,.28)*(1.-eyelid));
	skin = mix(skin,eye,area);
	vec3 lash=vec3(.043,.009,.021);
	float lower=daub(abs(vy-low)-(.55+.65*smoothstep(.2,.81,u)),aa+.14)*across;
	skin=mix(skin,lash,lower*(.29+.68*smoothstep(-.10,.92,u)));
	float top=daub(abs(vy-high-1.15)-(1.2+1.66*smoothstep(-.85,.36,u)),aa+.15)*across;
	float sweep = daub(abs(vy-(7.8+(u-.93)*15.))-max(.0,3.45-10.*(u-.90)),aa)*smoothstep(.81,.93,u);
	float flick = daub(abs(vy-(4.1+6.*(u-.95)))-max(0.,2.69-10.*(u-.92)),aa)*smoothstep(.86,.97,u);
	float lashes=max(top,max(sweep,flick)*daub(u-1.24,.06));
	skin=mix(skin,lash,lashes);
	float dot1=length(vec2(x-75.,y+25.));
	skin+=vec3(.20,.24,.17)*daub(dot1-1.55,aa+.26);
	return mix(base,skin,smoothstep(.4,.92,front));
}

// Double running stitch, wind rose motif and tapered gold piping in mantle space.
vec3 brocade(vec3 cloth, vec3 map) {
	vec2 p = vec2(abs(map.x-.5)*2.,map.y);
	float w = max(.003,0.57*length(fwidth(p)));
	float border = min(.982-p.x,.939-p.y);
	float stitch = daub(abs(border-.062)-.006,w)*smoothstep(.07,.21,p.y);
	float braid = daub(abs(border-.036)-.012,w);
	float band = daub(border-.007,w);
	vec2 q = (p-vec2(0.,.47))*vec2(.28,1.);
	float d = q.x+abs(q.y)*.70;
	float crest = daub(abs(d-.079)-.004,w*.48);
	crest=max(crest,daub(abs(d-.056)-.002,w*.42));
	float star=daub(sqrt(q.x)+sqrt(abs(q.y)*.66)-.203,w);
	float feather=abs(q.y-.077+q.x*.64+.021*sin(q.x*26.0));
	crest=max(crest,daub(feather-.005,w*.51)*smoothstep(.05,.08,q.x)*(1.-smoothstep(.13,.186,q.x)));
	float broider = max(max(band,braid),max(stitch,max(star,crest)));
	broider = mix(band,broider,1.0-smoothstep(.039,.101,w));
	vec3 thread = mix(vec3(.65,.251,.055),vec3(1.2,.83,.34),.62+.32*sin(25.*p.x+9.*p.y));
	vec3 silk = mix(cloth,vec3(.17,.010,.046),.38*smoothstep(.62,.93,p.y));
	silk*=.93+.10*sin(19.2*p.x-.4*p.y);
	return mix(cloth,mix(silk,thread,broider),smoothstep(.81,.98,map.b));
}
