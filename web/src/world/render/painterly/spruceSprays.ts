// Shared by the view, reflection and depth programs. Only the *length*
// of a shoot changes at the row boundary. Its quartic taper and its first
// derivative are zero there, leaving one continuous spine between shoots.
export const needleSpray = /* glsl */ `
    float side = sign(dP.x);
    float width = abs(dP.x);
    float rise = dP.y + width*(.35 + .28*dSeed) + .14*width*width;
    float pitch = (rise+.87)*(5.53+1.01*dSeed+.42*rise*side) + dSeed*.86 + side*.24;
    // Alternate close pairs and longer gaps without losing the fine tips.
    float pair = fract(.411*pitch+.59*dSeed);
    float row = pitch + 1.16*pair*(1.-pair);
    float seed = fract(floor(row)*(.597+.09*dSeed) + dSeed*13.71 + side*.21);
    float f = fract(row);
    float tuft = 4.*f*(1.-f);
    float reach = (.332+(.241+.4*seed)*tuft*tuft)*(1.-.51*smoothstep(.105,.95,rise));
    dR = length(vec2(width/reach, (dP.y+.145*width-.016)/.964));
    dTone = (.32+.35*seed)*tuft*tuft*width + .42*width - .31 + .13*dP.y;
`;

// Broad overlapping skirts share the bough's bend. The pendent curls
// round off into the neighbouring ones instead of forming sharp notches.
export const spruceSkirt = /* glsl */ `
    float x = dP.x;
    float ledge = dP.y+(.28+.22*dSeed)*x*x-.105*sin((6.+4.*dSeed)*x+17.*dSeed);
    float f = fract((5.52+1.13*dSeed+.54*x)*x+dSeed+.24*ledge);
    float curl = 4.*f*(1.-f);
    float b = ledge < 0. ? .594+.178*curl*curl : .562+.068*curl*curl;
    dR = length(vec2(x*1.075,ledge/b));
    crest = ledge;
    dTone = .27*ledge - .11*curl*curl - .08;
`;
