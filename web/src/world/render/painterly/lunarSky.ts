// Sky for the tidal hall. World directions give the main and reflected
// cameras the same stars, dust lanes and moving point on the meteor trail.
export const LUNAR_SKY = /* glsl */ `
vec3 starLayer(vec2 p, float chance, float radius, float clock) {
  vec2 cell = floor(p);
  float dice = sh(cell+13.1);
  vec2 jitter = vec2(sh(cell+7.3),sh(cell+19.1)) - .5;
  vec2 q = fract(p)-.5-.71*jitter;
  float lum = sh(cell+88.4);
  float core = radius*(.46+.61*lum*lum);
  float pixel = max(.001,max(length(dFdx(p)),length(dFdy(p))));
  // Integrate over a pixel as the little stars recede in the water.
  float spread = core*core+.21*pixel*pixel;
  float light = exp(-dot(q,q)/spread)*core*core/spread;
  float flare = max(0.,1.-length(q)*2.5);
  light += smoothstep(.953,1.,lum)*pow(flare,2.)*.54
    * (1.-smoothstep(.0,.016+pixel*.4,min(abs(q.x),abs(q.y))));
  float twinkle = .87+.13*sin(clock*(.85+lum)+dice*415.);
  vec3 color = mix(vec3(.37,.68,1.35),vec3(1.32,.94,.72),sh(cell+43.));
  return color * light * smoothstep(1.-chance-.018,1.-chance,dice) * twinkle
      * (1.-smoothstep(.33,.85,pixel));
}

vec3 tidalSky(vec3 d, float clock) {
  float up = max(d.y,0.);
  vec3 sea = vec3(.045,.082,.185);
  vec3 dusk = mix(vec3(.091,.148,.48),vec3(.58,.174,.307),pow(max(0.,-d.z),7.));
  vec3 c = mix(dusk,vec3(.009,.059,.267),smoothstep(.075,.306,up));
  c = mix(c,vec3(.002,.006,.057),smoothstep(.235,.77,up));
  vec2 pole = d.xz/(1.+up);
  float haze = sn(pole*7.)*.69+sn(pole*19.+.43)*.31;
  c += vec3(.012,.025,.146)*smoothstep(.29,.79,haze);
  // A diffuse, thin aurora on either side of the vault.
  vec2 az = d.xz/max(.001,length(d.xz));
  float curtain = sn(az*4.7+clock*.023);
  float flute = sn(vec2(dot(az,vec2(19.,-9.))-.073*clock,2.1*curtain+up*3.));
  float veil = up-.21-.38*curtain+.04*flute;
  c += mix(vec3(.006,.242,.324),vec3(.153,.049,.407),.5+.5*d.x)
      * (.18+.64*flute)*exp(-abs(veil)*15.)*smoothstep(.25,.74,abs(d.x));

  // Two scales of stars use a stereographic chart, continuous at the north
  // pole and across the rear seam. No camera-space noise or scrolling sky.
  vec3 axis = normalize(vec3(1.,-.59,-.084));
  float side = dot(d,axis);
  float arc = dot(d,normalize(vec3(.59,1.,0.)));
  vec2 dust = vec2(arc,side);
  float ridge = 0.;
  if(abs(side)<.356) {
    float knots = sn(dust*vec2(6.,13.)+7.);
    float eddy = sn(dust*vec2(15.,32.)+knots*1.8);
    float run = side + (knots-.5)*.124 + (eddy-.5)*.049;
    float width = .055+.081*haze+.023*knots;
    vec2 strand = vec2(arc+.22*run,run);
    float wash = sn(strand*vec2(45.,89.)+knots*3.);
    float grit = sn(strand*vec2(123.,186.)+eddy*2.6);
    float glow = exp(-run*run/(width*width))*(1.-smoothstep(.225,.356,abs(side)));
    float fissure = run+.029*(wash-.5)+.009*(grit-.5);
    float shadow = 1.-.75*exp(-1450.*fissure*fissure);
    float filament = smoothstep(.36,.84,wash*.53+.28*grit+.19*eddy);
    ridge = glow*(.18+filament)*shadow;
    vec3 gas = mix(vec3(.028,.165,.836),vec3(.783,.157,.381),
      smoothstep(.32,.74,knots+.16*(wash-.5)+.34*side));
    float grains = sn(strand*vec2(367.,441.)+.61*wash);
    float dustLight = .63*filament+.32*grit+.41*grains-.19;
    c += gas*ridge*(.71+.45*grains) + vec3(.81,.64,.71)*ridge*dustLight;
    c += vec3(.11,.042,.231)*glow*glow;
    c += vec3(.71,.336,.16)*exp(-531.*side*side-211.*(arc-.132)*(arc-.132));
  }

  // A sea-blue shooting star sweeps the western opening. The tail is
  // narrow at its source, diffuses with age and fades before the next pass.
  vec2 plane = d.xy/max(.12,-d.z);
  float path = plane.y-(.146-.228*plane.x+.243*plane.x*plane.x);
  float head = fract(clock*.047+.71)*1.68-1.28;
  float trail = head-plane.x;
  float pw = clamp(fwidth(path),.0006,.012);
  float radius = .0012+.014*max(0.,trail)+.36*pw;
  float cut = smoothstep(-.002,.014,trail)*(1.-smoothstep(.08,.79,trail));
  float core = exp(-path*path/(radius*radius));
  float tail = exp(-abs(path)*37.);
  float wake = (1.-smoothstep(.006,.05,abs(path+trail*.018)))*.19;
  float gate = smoothstep(.33,.68,-d.z)*smoothstep(-1.28,-.89,head)*(1.-smoothstep(.025,.39,head));
  c += gate*(cut*(vec3(.073,.69,1.38)*core+vec3(.017,.096,.48)*(tail+wake))
            + vec3(1.9,2.7,3.1)*exp(-length(vec2(trail,path))*154.));

  float moon = max(dot(d,normalize(vec3(-.14,.34,-.93))),0.);
  float disc = smoothstep(.9969-.57*fwidth(moon),.9969+.57*fwidth(moon)+.00001,moon);
  vec3 lights = starLayer(pole*151.,.02+.09*ridge,.096,clock)*2.33;
  lights += starLayer(pole*452.+12.,.039+.68*ridge,.117,clock*.64)*(.92+1.46*ridge);
  c += lights*smoothstep(.055,.18,up);
  float mares = sn(d.xy*31.)*.61+sn(d.xy*88.)*.25+sn(d.xy*217.)*.14;
  c += vec3(.212,.477,.87)*(.139*pow(moon,190.)+.21*pow(moon,474.));
  c = mix(c,mix(vec3(.446,.627,.94),vec3(1.22,1.28,1.36),smoothstep(.26,.72,mares)),disc);
  // Preserve the water plane's limiting colour at and below the horizon.
  return mix(sea,c,smoothstep(.004,.124,up));
}
`;
