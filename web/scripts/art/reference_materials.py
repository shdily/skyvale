"""Bake colour from the supplied character boards into the sculpted surfaces.

Input under <Blender output>/References, one 3:4 board per character. Sampling
is in each part's local frame, including folded and back-facing surfaces.
The browser only receives per-vertex albedo, never the boards themselves.
"""
import bpy
from math import sin, cos, exp, pi
from functools import lru_cache
from array import array
from pathlib import Path
import sys


@lru_cache(None)
def board(style):
    if '--' not in sys.argv:
        return
    path = Path(sys.argv[sys.argv.index('--')+1]) / 'References' / (style+'.png')
    if not path.is_file():
        print(f'{style}: no reference board, using the authored palette')
        return
    original = bpy.data.images.load(str(path), check_existing=True)
    w,h = original.size
    pixels = array('f',[0.])*(w*h*4)
    original.pixels.foreach_get(pixels)
    def colour(x,y):
        i=4*((h-1-min(h-1,max(0,int(y*h/1792))))*w+min(w-1,max(0,int(x*w/1344))))
        return [v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in pixels[i:i+3]]
    return colour


def saturate(t):
    return min(1.,max(0.,t))


def marble(t):
    return .5+.32*sin(t*3.17)+.18*cos(t*7.73)


# The two eyes, nose and mouth define an asymmetric profile guide. Skin only:
# the lids, eyebrows, mouths and eyes are separate animated geometry.
landmarks = {
    'alder': [( .05,643,352,170),(.18,631,317,215),(.258,619,294,247),
              (.32,625,278,237),(.404,629,254,240),(.51,628,225,252),(.62,624,197,259)],
    'reef':  [(.05,655,359,160),(.18,647,326,207),(.26,630,306,235),
              (.32,640,293,233),(.404,646,274,250),(.51,644,246,225),(.62,635,226,218)],
    'dusk':  [(.05,780,355,150),(.18,776,332,170),(.26,763,313,184),
              (.32,771,300,190),(.404,774,283,196),(.51,771,263,192),(.62,761,239,191)]
}


def skin(style,sample,x,y,z):
    guide=landmarks[style]
    j=next((i for i in range(1,len(guide)) if guide[i][0]>=y),len(guide)-1)
    a,b=guide[j-1:j+1]
    t=saturate((y-a[0])/(b[0]-a[0]))
    cx,cy,scale=(lo+t*(hi-lo) for lo,hi in zip(a[1:],b[1:]))
    # Attenuate towards the hairline. Keep the nose tip, eyelid creases,
    # orbital shadows and the slight colour shift towards the cheek.
    strength=.54*saturate((z-.268)*10)*saturate((.245-abs(x))*17)*saturate((.545-y)*16)*saturate((y-.067)*20)
    strength*=1-.86*exp(-((y-.174)/.021)**2-(x/.107)**4)
    strength*=1-.97*exp(-((y-.408)/.045)**4-((abs(x)-.151)/.1)**4)
    u=cx+x*scale+(.16*abs(x) if style!='dusk' else .22*abs(x))*scale
    v=cy-x*(53 if style!='dusk' else 69)
    rgb=sample(u,v)
    if rgb[0]<rgb[1]*1.05 or rgb[0]<.11:
        strength*=.46
    return rgb,strength


def swatch(style,sample,label,paint,x,y,z,i):
    if label in ('Alder','Navigator','Xingche'):
        return skin(style,sample,x,y,z)
    if paint=='hair' and label not in ('Brow','Brow hair','Wisp'):
        # Highlights lie along the fibre direction, including the ponytail.
        u,v={'alder':(619,179),'reef':(717,114),'dusk':(775,204)}[style]
        a=x+.48*z+.19*y
        b=y-.32*x
        return sample(u+31*marble(11*a)-16,v+26*marble(9*b)-13),.50
    if style=='alder':
        if label=='Blade':
            t=(i//7)/12
            w=((i%7)/3-1)*sin(pi*t)**.81
            # Map the midrib to the actual petiole and tip of every blade.
            return sample(663+31*t+w*45,476+240*t-18*abs(w)),.41
        if label in ('Loose sleeve','Turned cuff','Linen shirt'):
            return sample(786+72*marble(x*7+z*2),665+89*marble(y*6-x)),.49
        if label in ('Breeches','Gathered knee','Trouser hem'):
            return sample(525+102*marble(5*x+2*z),1193+184*marble(y*5+x)),.62
        if label in ('Boot','Instep','Fold','Satchel','Bracer','Sling'):
            return sample(782+41*marble(x*16+z*5),1523+39*marble(y*7)),.52
        if label=='Rolled hood':
            return sample(690+83*marble(x*4),384+23*marble(7*y+z)),.43
    elif style=='reef':
        if label in ('Flight coat','Flight sleeve'):
            return sample(827+58*marble(x*7),568+96*marble(y*5+x)),.58
        if label in ('Shoulder guard','Guard edge'):
            return sample(772+76*marble(x*6),439+48*marble(y*7)),.53
        if label in ('Gauntlet','Boot','Glove','Instep'):
            return sample(775+49*marble(x*8),1483+72*marble(y*5)),.58
    elif style=='dusk':
        if paint=='trim':
            return sample(881+42*marble(x*7+z),420+63*marble(y*8)),.42
        if label in ('Doublet','Gorget','Silk sleeve','Stocking','Vambrace','Boot'):
            return sample(842+55*marble(11*x+z),1154+112*marble(y*5+x)),.42
        if 'antle' in label or 'ape' in label:
            return sample(1064+59*marble(x*9),700+160*marble(y*3+x)),.5


def painter(key):
    name=key.partition('_')[0]
    if name not in landmarks:
        return
    sample=board(name)
    if sample is None:
        return
    def vertex(obj,paint,pos,i):
        return swatch(name,sample,obj.name.partition('.')[0],paint,*pos,i)
    return vertex
