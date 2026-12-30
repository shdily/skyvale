"""Sculpt the rose palace and export Blender's split normals and linked placements.

blender -b --factory-startup -P web/scripts/blender/build_rose_palace.py
Use -- --library <new.blend> to save an editable collection as well.
No object is linked to the working scene and no external asset is used.
"""
from base64 import b64encode
from contextlib import ExitStack, contextmanager
from math import pi, sin, cos, tau, hypot, sqrt
import json
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Matrix, Vector

DESTINATION = Path(__file__).resolve().parents[2] / 'src/world/render/rosePalaceData.ts'

# Colour chips in sRGB. The second component selects the stone, glazed tile,
# chased gold, backlit glass, glowing silk or cut-jewel treatment in the game.
SWATCH = {
    'marble': ('fff4dc', 1), 'apricot': ('ffd8bd', 1), 'pearl': ('fff2ed', 0),
    'shade': ('bd7484', 1), 'coral': ('ff7da1', 1), 'blush': ('ff9fbd', 1),
    'lilac': ('c8afda', 1), 'heather': ('81527f', 1), 'plum': ('482d5e', 0),
    'slate': ('572853', 2), 'cerise': ('ba225b', 2), 'rose': ('ed3979', 2),
    'pink': ('fb6697', 2), 'orchid': ('a83987', 2), 'azalea': ('ff8da5', 2),
    'honey': ('ffc347', 3), 'chamfer': ('ffeb9b', 3), 'copper': ('bb563b', 3),
    'glass': ('2c588e', 4), 'lagoon': ('059cb8', 4), 'opal': ('64edec', 4),
    'iris': ('863ac6', 4), 'amethyst': ('542296', 4), 'peony': ('f950a9', 4),
    'sun': ('ffd884', 5), 'flame': ('ff8951', 5), 'ice': ('c6fbff', 5),
    'azure': ('32e6eb', 6), 'ruby': ('f62870', 6), 'wine': ('851f52', 0),
    'biscuit': ('ec987a', 0), 'velvet': ('d4276c', 0), 'shell': ('ffe1ed', 0),
}
COLOURS = {key:i for i,key in enumerate(SWATCH)}
QUANTUM = 256


class Form:
    """Author in game metres. Convert to Blender's Z-up at the mesh boundary."""

    def __init__(self, name):
        self.name = name
        self.vertices = []
        self.faces = []
        self.shades = []
        self.frame = (0., 0., 0., 1., 0.)

    def point(self, x, y, z):
        X, Y, Z, c, s = self.frame
        return (X+x*c+z*s, Y+y, Z-x*s+z*c)

    @contextmanager
    def at(self, x=0., y=0., z=0., yaw=0.):
        old = self.frame
        c, s = old[-2:]
        self.frame = (*self.point(x,y,z), c*cos(yaw)-s*sin(yaw), s*cos(yaw)+c*sin(yaw))
        try:
            yield
        finally:
            self.frame = old

    def vertex(self, p):
        x, y, z = self.point(*p)
        i = len(self.vertices)
        self.vertices.append((x,-z,y))
        return i

    def face(self, shade, *ids, smooth=False):
        self.faces.append(ids)
        self.shades.append((COLOURS[shade], smooth))

    def flat(self, shade, *points):
        self.face(shade, *(self.vertex(p) for p in points))

    def block(self, x, y, z, w, h, d, shade, *, ends=True, back=True, lid=True, sole=True):
        """Front faces +Z. Omit permanently buried or adjoining faces."""
        a,b = x-w*.5,x+w*.5
        low,high = y-h*.5,y+h*.5
        f,r = z+d*.5,z-d*.5
        p,q,t,u,v,w,k,l = [self.vertex(pt) for pt in (
            (a,low,f),(b,low,f),(b,high,f),(a,high,f),
            (a,low,r),(b,low,r),(b,high,r),(a,high,r))]
        self.face(shade,p,q,t,u)
        if ends:
            self.face(shade,v,p,u,l)
            self.face(shade,q,w,k,t)
        if back:
            self.face(shade,w,v,l,k)
        if lid:
            self.face(shade,u,t,k,l)
        if sole:
            self.face(shade,q,p,v,w)

    def mould(self, x, y, z, w, h, d, shade):
        self.block(x,y,z,w,h,d,shade,back=False)

    def stripe(self, a, b, depth, thickness, shade):
        x,y = a
        u,v = b
        scale = thickness*.5/hypot(x-u,y-v)
        dx,dy = (y-v)*scale,(u-x)*scale
        self.flat(shade,(x-dx,y-dy,depth),(u-dx,v-dy,depth),
                  (u+dx,v+dy,depth),(x+dx,y+dy,depth))

    def panel(self, shape, z, shade, center=None):
        """A convex outline listed counterclockwise."""
        ids = [self.vertex((x,y,z)) for x,y in shape]
        if center:
            k = self.vertex(center)
            for i,b in enumerate(ids):
                self.face(shade,ids[i-1],b,k)
        else:
            self.face(shade,*ids)

    def trim(self, outer, depth, inner, inset, shade, close=True):
        assert len(outer)==len(inner)
        a = [self.vertex((x,y,depth)) for x,y in outer]
        b = [self.vertex((x,y,inset)) for x,y in inner]
        for i in range(0 if close else 1,len(a)):
            self.face(shade,a[i-1],a[i],b[i],b[i-1])

    def ring(self, x, y, z, outside, inside, projection, shade, n=24):
        self.trim(oval(x,y,outside,outside,n),z,oval(x,y,inside,inside,n),z+projection,shade)

    def lathe(self, levels, n=16, smooth=True, cap=False, base=False):
        """Stack turned rings in (height, radius, glaze[, flute, petal lift]) order."""
        prev = None
        for level in levels:
            y, radius, shade = level[:3]
            rib = level[3] if len(level)>3 else 0.
            raised = level[4] if len(level)>4 else 0.
            points=[]
            for i in range(n):
                a = tau*(i-.5)/n
                r = radius + (rib if i%2 else 0)
                points.append(self.vertex((r*sin(a),y+(raised if i%2 else 0),r*cos(a))))
            if prev:
                for i,k in enumerate(points):
                    self.face(shade,prev[i-1],prev[i],k,points[i-1],smooth=smooth)
            elif base:
                self.face(shade,*reversed(points))
            prev = points
        if cap:
            self.face(levels[-1][2],*points)

    def stem(self, low, high, r, shade, n=10):
        self.lathe([(low,r,shade),(high,r,shade)],n)

    def ray(self, points, width, shade, sides=5):
        """Raised foil follows a curved centre line with round cross section."""
        pts=[Vector(p) for p in points]
        prev = None
        axis = Vector((0,0,1))
        for i,p in enumerate(pts):
            tangent=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
            axis=axis-tangent*tangent.dot(axis)
            if axis.length < .001:
                axis=tangent.orthogonal()
            axis.normalize()
            bitangent=tangent.cross(axis)
            ring=[self.vertex(p+width*(axis*cos(tau*j/sides)+bitangent*sin(tau*j/sides)))
                  for j in range(sides)]
            if prev:
                for j,k in enumerate(ring):
                    self.face(shade,prev[j-1],prev[j],k,ring[j-1],smooth=True)
            prev=ring


def oval(x,y,rx,ry,n):
    return [(x+rx*cos(tau*i/n),y+ry*sin(tau*i/n)) for i in range(n)]


def lancet(x,base,w,h,n=6):
    """Tall double-curved arch with a pointed keystone."""
    r=w*.5
    rise=min(h*.78,w*.81)
    return [(x-r,base),(x+r,base)]+[
        (x+r*cos(pi*i/n),base+h-rise*(1-sin(pi*i/n))**.66) for i in range(n+1)]


def sparkle(m,x,y,z,r,shade='chamfer',points=4,aspect=1.3):
    shape=[]
    for i in range(points*2):
        angle=pi*.5+tau*i/(points*2)
        radius=r*(.346 if i%2 else 1.)
        shape.append((x+radius*cos(angle),y+aspect*radius*sin(angle)))
    m.panel(shape,z,shade,(x,y,z+.24*r))


def cut_gem(m,x,y,z,w,h,shade='azure'):
    shape=oval(x,y,w*.5,h*.5,4)
    m.panel(shape,z,'honey',(x,y,z+.14*w))
    m.panel(oval(x,y,w*.38,h*.39,4),z+.066*w,shade,(x,y,z+.32*w))


def window(m,x,y,z,w,h,pane='sun',fancy=False):
    """Layered inner reveal keeps a bright bevel visible in strong backlighting."""
    def shape(a):
        return lancet(x,y+a*w,w*(1-2*a),h-2*a*w,8 if fancy else 4)
    s1,s2,s3=shape(0.),shape(.07),shape(.135)
    m.trim(s1,z,s2,z+.091*w,'marble' if fancy else 'honey')
    m.trim(s2,z+.091*w,s3,z+.027*w,'plum')
    m.panel(s3,z+.027*w,pane)
    top=y+h
    m.stripe((x,y+.11*w),(x,top-.11*w),z+.042*w,w*.049,'copper')
    lintel=max(y+.64*h,top-.91*w)
    m.stripe((x-.38*w,lintel),(x+.38*w,lintel),z+.043*w,w*.05,'honey')
    if fancy:
        m.mould(x,y-.03*w,z+.07*w,w*1.14,.14*w,.27*w,'apricot')
        m.stripe((x-.37*w,y+h*.36),(x+.37*w,y+h*.36),z+.052*w,.05*w,'copper')
        cut_gem(m,x,lintel+.048*w,z+.071*w,w*.39,w*.62,'azure' if pane=='sun' else 'sun')
        sparkle(m,x,top+.084*w,z+.071*w,w*.145)


def crown_tip(m,y,k):
    """A real, two-sided four-ray north star with an inset heart."""
    with m.at(y=y):
        m.lathe([(0,.52*k,'honey'),(.52*k,.69*k,'chamfer'),(1.1*k,.3*k,'honey'),
                 (1.75*k,.185*k,'honey')],8,base=True,cap=True)
        for a in (0,pi):
            with m.at(yaw=a):
                sparkle(m,0,2.75*k,0,1.20*k,aspect=1.53)
                cut_gem(m,0,2.75*k,.219*k,.79*k,1.31*k)


def spire(m,start,r,h,high=False):
    """Pink porcelain hood with a cupped brim, gold piping and a pinched neck."""
    n=24 if high else 16
    def profile(k,y,mat,flare=0,lift=0):
        return (start+y*h,r*k,mat,flare*r,lift*h)
    m.lathe([profile(.76,0,'slate'),profile(.98,.006,'copper'),
             profile(1,.022,'honey',.028,.026),profile(.981,.039,'chamfer',.018,.023)],n,False)
    m.lathe([profile(.981,.039,'cerise',.018,.023),profile(.84,.082,'cerise',.045,.018),
             profile(.716,.143,'rose',.04),profile(.53,.29,'pink',.048),
             profile(.332,.53,'rose',.025),profile(.21,.74,'cerise',.014),
             profile(.135,.92,'orchid',.009),profile(.068,1.,'honey')],n,True)
    m.lathe([profile(.416,.46,'copper'),profile(.432,.472,'honey'),
             profile(.391,.483,'chamfer')],n)
    m.lathe([profile(.173,.86,'copper'),profile(.193,.869,'chamfer'),
             profile(.099,.957,'honey'),profile(.08,.999,'chamfer')],n//2,True,cap=True)
    if high:
        for i in range(0,n,4):
            a=(i+.5)*tau/n
            m.ray([(k*r*sin(a),start+y*h,k*r*cos(a)) for k,y in (
                (1.003,.065),(.884,.1),(.752,.143),(.578,.29),(.357,.53),(.225,.74),(.154,.871)
            )],.014*r,'honey',4)
    crown_tip(m,start+h-.18,r*.132)


def tower():
    """Five-metre shaft. Arcaded watchroom underneath the broad pink roof."""
    m=Form('Watchtower')
    m.lathe([(-.34,4.93,'heather'),(.58,4.93,'heather'),(.81,4.84,'shade'),
             (1.08,4.91,'marble'),(1.26,4.81,'honey'),(1.67,4.39,'apricot')],16,False)
    # The deep foundation passes behind the row of narrow lancets.
    m.lathe([(1.65,4.34,'blush'),(7.86,4.34,'blush'),(8.21,4.61,'shade'),
             (8.61,4.68,'marble'),(8.81,4.59,'honey'),(9.26,4.27,'apricot'),
             (17.36,4.27,'marble'),(17.82,4.86,'shade')],12,False)
    for i in range(12):
        a=tau*i/12
        with m.at(4.34*cos(pi/12)*sin(a),0,4.34*cos(pi/12)*cos(a),a):
            window(m,0,2.09,.019,1.3,4.62,'glass' if i%3 else 'lagoon',True)
            window(m,0,10.8,-.05,1.65,5.34,'sun' if i%3 else 'flame',True)
        with m.at(4.27*sin(a+pi/12),9,4.27*cos(a+pi/12)):
            m.stem(-.17,8.57,.215,'apricot',6)
    m.lathe([(17.8,4.84,'shade'),(18.08,4.92,'copper'),(18.17,5.12,'honey'),
             (18.4,5.21,'marble'),(18.74,5.28,'apricot'),(19.07,5.2,'chamfer'),
             (19.41,5.05,'coral'),(19.66,4.81,'rose')],16,False)
    m.lathe([(19.56,4.93,'slate'),(20.5,4.93,'coral'),(20.69,5.08,'marble'),
             (21.1,4.93,'honey'),(26.1,4.93,'blush'),(26.34,5.19,'marble'),
             (26.59,5.30,'copper'),(26.76,5.32,'honey')],12,False)
    for i in range(12):
        a=tau*i/12
        with m.at(4.93*cos(pi/12)*sin(a),0,4.93*cos(pi/12)*cos(a),a):
            window(m,0,21.39,.017,2.23,4.39,('sun','ice','sun','lagoon')[i%4])
        with m.at(4.89*sin(a+pi/12),19.5,4.89*cos(a+pi/12)):
            m.stem(-.08,7.11,.29,'marble',6)
    spire(m,26.62,5.74,17.44,True)
    return m


def turret():
    """Pale slender needle with a turquoise lantern and two petalled eaves."""
    m=Form('Porcelain pinnacle')
    m.lathe([(-.12,2.35,'heather'),(.79,2.35,'apricot'),(1.03,2.29,'marble'),
             (1.33,2.04,'honey'),(11.56,2.04,'marble'),(11.91,2.35,'shade'),
             (12.14,2.46,'honey'),(12.65,2.11,'pink'),(13.18,1.92,'rose'),
             (17.7,1.92,'blush'),(18.1,2.18,'copper'),(18.22,2.22,'honey')],10,False)
    for i in range(10):
        a=tau*i/10
        with m.at(1.93*sin(a),0,1.93*cos(a),a):
            if not i%2:
                window(m,0,3.87,.023,1.09,5.71,'glass')
            window(m,0,13.38,-.087,.97,4.03,'lagoon' if i%3 else 'sun')
    spire(m,18.01,2.45,10.66)
    return m


def summit():
    """An open coronet around the lantern above the nave. Highest point 99 m."""
    m=Form('Heart of the dawn')
    m.lathe([(19.,10.,'shade'),(28.,10.,'marble'),(29.25,10.32,'apricot'),
             (30.4,10.71,'honey'),(30.72,11.24,'chamfer'),(31.2,10.4,'copper'),
             (31.93,10.71,'marble'),(36.31,10.71,'blush'),(36.54,11.13,'honey'),
             (36.93,11.5,'marble')],16,False,base=True)
    for i in range(16):
        a=tau*i/16
        with m.at(10.53*sin(a),0,10.53*cos(a),a):
            window(m,0,32.3,0,2.43,3.6,'sun' if i%2 else 'ice')
    # Radial folds run across both layers of the tulip dome.
    m.lathe([(36.87,11.29,'slate'),(37.21,12.18,'honey'),(37.6,12.52,'chamfer'),
             (38.29,12.29,'cerise',.45,.48),(41.,11.47,'rose',.70),
             (44.35,9.34,'pink',.69),(47.1,6.83,'azalea',.4),
             (49.34,5.2,'rose',.22),(50.05,4.96,'orchid')],32)
    for i in range(16):
        a=tau*(i+.25)/16
        with m.at(yaw=a):
            m.ray([(0,y,r) for y,r in ((37.5,12.52),(38.8,12.73),(41.,12.16),
                    (44.35,10.03),(47.1,7.23),(49.34,5.42),(50.,5.))],.127,'honey',5)
    # Set the chamber well inside the diadem so sky is visible between its teeth.
    m.lathe([(49.93,5.43,'honey'),(50.41,5.94,'chamfer'),(51.01,4.75,'copper'),
             (51.52,4.28,'marble'),(65.2,4.28,'coral'),(65.7,4.53,'marble'),
             (66.31,4.90,'honey'),(66.74,5.43,'chamfer')],12,False)
    for i in range(12):
        a=tau*i/12
        with m.at(4.16*sin(a),0,4.16*cos(a),a):
            window(m,0,54.37,0,1.83,8.7,'sun',True)
    # Each tooth has a warm outer face, darker back and an inset glass cut.
    for i in range(12):
        with m.at(yaw=tau*i/12):
            h=61.8 if not i%3 else 64.87
            a=(-1.54,51.,5.7)
            b=(1.54,51.,5.7)
            c=(0,h,8.24)
            d=(0,54.6,7.18)
            m.flat('honey',a,b,d)
            m.flat('chamfer',b,c,d)
            m.flat('honey',c,a,d)
            m.flat('copper',c,b,a)
            cut_gem(m,0,54.23,7.29,1.07,2.46,'ruby')
            with m.at(0,h,8.24):
                m.lathe([(-.6,.09,'copper'),(0,.61,'honey'),(.89,.016,'chamfer')],8,cap=True)
    spire(m,66.39,6.23,28.22,True)
    return m


def rose_window():
    """A double rosette with enamel petals, beads and a ruby compass needle."""
    m=Form('Window of first light')
    m.ring(0,0,.018,6.65,6.07,.59,'marble',48)
    m.ring(0,0,.608,6.07,5.85,.10,'chamfer',48)
    m.ring(0,0,.708,5.85,5.57,-.38,'copper',48)
    m.ring(0,0,.328,5.57,5.17,-.26,'plum',48)
    m.panel(oval(0,0,5.18,5.18,48),.067,'amethyst')
    for i in range(12):
        t=tau*i/12
        def transform(shape):
            return [(x*cos(t)+y*sin(t),y*cos(t)-x*sin(t)) for x,y in shape]
        def petal(a,b,w):
            return transform([(0,a),(.63*w,a+.26*(b-a)),(w,a+.61*(b-a)),
                              (.75*w,a+.86*(b-a)),(0,b),(-.75*w,a+.86*(b-a)),
                              (-w,a+.61*(b-a)),(-.63*w,a+.26*(b-a))])
        m.trim(petal(1.2,5.04,.95),.10,petal(1.45,4.88,.81),.37,'honey')
        m.panel(petal(1.45,4.88,.81),.37,'peony' if i%2 else 'opal',
                (3.43*sin(t),3.43*cos(t),.68))
        m.panel(petal(1.91,4.35,.436),.68,'iris' if i%2 else 'lagoon',
                (3.71*sin(t),3.71*cos(t),.88))
        cut_gem(m,4.66*sin(t+pi/12),4.66*cos(t+pi/12),.129,.48,.54,'sun')
        cut_gem(m,6.16*sin(t),6.16*cos(t),.631,.52,.62,'ruby')
    m.ring(0,0,.55,2.22,1.85,.36,'chamfer',24)
    m.panel(oval(0,0,1.86,1.86,24),.91,'lagoon',(0,0,1.08))
    sparkle(m,0,0,1.05,1.73,'sun',8,1.)
    cut_gem(m,0,0,1.42,1.26,1.79,'ruby')
    return m


def portico(m,x,depth,height=9.):
    """Matching paired shafts with bulb capitals and flared bases."""
    with m.at(x,0,depth):
        m.lathe([(-.13,.93,'heather'),(.37,.93,'shade'),(.6,.88,'apricot'),
                 (.83,.874,'honey'),(1.28,.646,'marble'),(1.48,.577,'apricot'),
                 (height-1.2,.48,'marble'),(height-.82,.733,'honey'),
                 (height-.41,.72,'blush'),(height-.23,.91,'chamfer'),
                 (height,.89,'marble')],12,True,cap=True)
        cut_gem(m,0,height-1.13,.609,.692,1.013,'azure')


def arch(r,root,rise,n=20):
    return [(r*cos(tau*i/(n*2)),root+rise*sin(tau*i/(n*2))) for i in range(n+1)]


def voussoir(m,base,r,rise,z,band):
    """True voussoirs instead of a texture across a doorway."""
    prev=None
    for extension,face,colour in band:
        points=arch(r+extension,base,rise+extension)
        if prev:
            m.trim(points,z+face,prev,z+offset,colour,False)
        prev,offset=points,face


def roof_strip(m,y,z0,z1,rise,w,shade):
    # Half roof and skirt. The neighbouring bay picks up the same cross section.
    profile=[(z0-.16,y,'slate'),(z0+.22,y+.07,'copper'),
             (z0+.29,y+.22,'honey'),(z0+.21,y+.32,'chamfer'),
             (z0-.35,y+.58,'cerise'),(z1,y+rise,shade)]
    for (z,low,_),(v,high,c) in zip(profile,profile[1:]):
        m.flat(c,(-w*.5,low,z),(w*.5,low,z),(w*.5,high,v),(-w*.5,high,v))


def gateway():
    m=Form('Sunrise gate')
    root,r,rise,deep=8.26,8.67,7.93,3.34
    top=18.27
    curve=arch(r,root,rise)
    # Only the sections above the springer are solid. The face normals of
    # the vault point into the clear opening so it reads from both directions.
    for j,((x,y),(u,v)) in enumerate(zip(curve,curve[1:])):
        shade='marble' if j%2 else 'apricot'
        m.flat(shade,(x,y,deep),(u,v,deep),(u,v,-deep),(x,y,-deep))
    for i in (-1,1):
        m.block(i*(14+r)/2,top/2,0,14-r,top,2*deep,'coral',sole=False)
    for a in (0,pi):
        with m.at(yaw=a):
            for (x,y),(u,v) in zip(curve,curve[1:]):
                m.flat('blush',(x,y,deep),(x,top,deep),(u,top,deep),(u,v,deep))
            voussoir(m,root,r,rise,deep,[
                (0,0,'shade'),(.17,.20,'chamfer'),(.62,.36,'marble'),
                (.91,.57,'apricot'),(1.24,.52,'honey'),(1.46,.34,'pearl'),
                (1.76,.075,'marble'),(1.89,0,'copper')])
            for j in range(13):
                a=(j+1)*pi/14
                x,y=(r+1.075)*cos(a),root+(rise+1.075)*sin(a)
                cut_gem(m,x,y,deep+.583,.54,.63,'ruby' if j%2 else 'azure')
            for s in (-1,1):
                portico(m,s*9.49,deep-.144,root+.12)
                m.mould(s*9.27,4.11,deep+.016,.91,8.22,.24,'apricot')
                m.mould(s*8.845,4.11,deep+.12,.22,8.22,.24,'honey')
                # The crest is shouldered by two little flying buttresses.
                m.ray([(s*x,y,deep+.26) for x,y in
                       ((3.02,19.22),(5.89,18.90),(7.62,17.32),(8.16,15.81))],.145,'chamfer')
                m.ray([(s*x,y,deep+.30) for x,y in
                       ((2.73,21.32),(4.55,20.75),(7.12,20.44),(10.5,21.28))],.195,'honey')
                sparkle(m,s*6.25,20.95,deep+.32,.78)
            # Sloping attic behind the roundel.
            m.flat('blush',(-12,top,deep),(12,top,deep),(12,20.02,deep),
                   (0,25.11,deep),(-12,20.02,deep))
            for s in (-1,1):
                m.ray([(0,25.19,deep+.16),(s*12,20.07,deep+.16)],.31,'marble',6)
                m.ray([(0,24.58,deep+.13),(s*12,19.46,deep+.13)],.07,'honey')
                window(m,s*4.23,18.31,deep+.026,1.46,3.42,'lagoon')
            m.ray([(-3.,18.86,deep+.45),(0,18.04,deep+.45),(3.,18.86,deep+.45)],
                  .128,'honey')
            cut_gem(m,0,17.61,deep+.65,1.19,2.36)
            m.flat('cerise',(0,25.29,deep+.17),(12.4,20.06,deep+.17),
                   (12.4,20.06,-deep-.17),(0,25.29,-deep-.17))
    for z in (-1.75,0,1.75):
        with m.at(z=z):
            voussoir(m,root,r-.062,rise-.062,0,[(-.03,-.083,'pearl'),(.143,-.081,'apricot')])
            m.ray([(x,y,0) for x,y in arch(r-.034,root,rise-.034)],.087,'honey',5)
            for s in (-1,1):
                m.block(s*8.66,4.13,0,.234,8.26,.236,'apricot',lid=False,sole=False)
    return m


def gallery():
    """Arcades frame warm stained glass on the garden side and the outer walls."""
    m=Form('Orangery')
    for a,b,depth,mat in ((-.24,.42,2.47,'heather'),(.42,.88,2.38,'apricot'),
                           (.88,1.08,2.28,'marble'),(1.08,1.25,2.25,'honey'),
                           (1.25,8.14,2.01,'blush'),(8.14,8.54,2.21,'marble'),
                           (8.54,8.67,2.43,'honey'),(8.67,9.1,2.48,'apricot')):
        m.block(0,(a+b)/2,0,8,b-a,depth*2,mat,ends=False,
                lid=depth>2.01,sole=a>8.)
    for i,a in enumerate((0,pi)):
        with m.at(yaw=a):
            # Rounded shafts sit across adjoining modules.
            with m.at(-4,0,2.07):
                m.lathe([(.86,.49,'pearl'),(1.67,.454,'apricot'),(1.92,.35,'honey'),
                         (7.41,.35,'marble'),(7.98,.524,'apricot'),(8.33,.524,'marble')],8)
            window(m,0,1.76,2.033,4.27,5.97,'sun' if not i else 'lagoon',True)
            for x in (-2.94,2.94):
                m.mould(x,4.43,2.062,.24,5.78,.17,'coral')
                cut_gem(m,x,6.46,2.19,.54,.93,'opal')
            m.stripe((-3.97,7.91),(3.97,7.91),2.048,.14,'chamfer')
            roof_strip(m,9.04,2.55,0,2.95,8,'rose' if i else 'pink')
    m.block(0,12.005,0,8,.21,.18,'honey',ends=False,sole=False)
    return m


def gable(m,width,bottom,height,half_depth):
    """Twin roof planes and projecting verge stones on a steep gable."""
    for a in (0,pi):
        with m.at(yaw=a):
            m.flat('blush',(-width,bottom,half_depth),(width,bottom,half_depth),
                   (0,height,half_depth))
            for s in (-1,1):
                m.ray([(0,height-.17,half_depth+.18),(s*width,bottom-.17,half_depth+.18)],
                      .44,'marble',6)
                m.ray([(0,height-.96,half_depth+.18),(s*width,bottom-.96,half_depth+.18)],
                      .143,'honey',6)
            b=half_depth+.39
            for y,r,t,q,shade in [(height+.23,0.,bottom+.17,width,'rose'),
                                   (bottom+.17,width,bottom-.54,width+.63,'cerise'),
                                   (bottom-.54,width+.63,bottom-.84,width+.72,'honey')]:
                m.flat(shade,(r,y,b),(q,t,b),(q,t,-b),(r,y,-b))


def nave():
    m=Form('Hall of the year')
    # Three graduated courses at the sill and two projecting imposts.
    for low,high,w,depth,col in ((-.3,.62,31.72,24.65,'shade'),
           (.62,.89,31.45,24.46,'apricot'),(.89,1.12,31.21,24.31,'honey'),
           (1.12,13.3,31.,24.,'blush'),(13.3,13.68,31.69,24.62,'honey'),
           (13.68,14.47,31.88,24.83,'marble'),(14.47,21.3,31.,24.,'coral')):
        m.block(0,(low+high)/2,0,w,high-low,depth,col,lid=w>31,sole=low>=13)
    gable(m,15.5,21.3,35.51,12.)
    for s in (-1,1):
        # Close the apartment ridge where it rises above the pitched nave.
        with m.at(15.49*s,0,-2,-s*pi/2):
            m.flat('blush',(-4.,20.,0),(4.,20.,0),(0.,22.84,0))
    for a in (0,pi):
        with m.at(yaw=a):
            # Recessed oak double doors patterned with gilded sunbeams.
            m.panel(lancet(0,1.1,10.52,11.93,16),12.047,'plum')
            m.trim(lancet(0,1.1,10.52,11.93,16),12.06,lancet(0,1.18,9.79,11.37,16),12.51,'honey')
            m.trim(lancet(0,1.18,9.79,11.37,16),12.51,lancet(0,1.44,9.13,10.56,16),12.27,'wine')
            m.panel(lancet(0,1.44,9.13,10.56,16),12.262,'cerise')
            m.mould(0,5.89,12.317,.24,8.89,.15,'copper')
            for s in (-1,1):
                for y in (2.24,6.04):
                    m.mould(s*2.18,y,12.331,4.08,.153,.19,'honey')
                for j in (1,2,3,4):
                    m.stripe((s*j*.91,2.25),(s*j*.91,7.17),12.274,.04,'copper')
                cut_gem(m,s*.63,4.46,12.433,.62,1.22)
                m.ray([(s*.31,6.38,12.44),(s*2.56,7.2,12.44),(s*3.64,6.82,12.44)],
                      .083,'chamfer')
                portico(m,s*6.29,11.976,13.44)
                window(m,s*9.28,2.09,12.038,3.31,10.04,'sun',True)
                window(m,s*8.61,14.89,12.03,2.26,6.95,'lagoon',True)
                m.mould(s*7.12,19.35,12.062,.33,9.6,.22,'apricot')
                cut_gem(m,s*7.13,24.1,12.27,1.24,2.2,'azure')
            sparkle(m,0,9.09,12.505,1.87,'chamfer',8,1.13)
            # Moulded stone archivolt around the large rose window.
            voussoir(m,22,6.72,6.72,12.,[
                (0.,.14,'coral'),(.25,.45,'apricot'),(.63,.32,'marble'),
                (.84,.25,'honey'),(1.1,.03,'coral')])
            cut_gem(m,0,30.04,12.39,1.54,2.71)
            for s in (-1,1):
                sparkle(m,s*1.95,30.43,12.04,.54)
                sparkle(m,s*3.03,29.25,12.04,.23)
            # Stepped limestone sill stays inside the blocked wall footprint.
            for i,col in enumerate(('shade','apricot','marble','apricot')):
                front=12.94-.17*i
                m.mould(0,.129+.256*i,(front+12.)*.5,11.62-.27*i,.256,front-12.,col)
            m.mould(0,1.15,12.175,11.23,.34,.52,'apricot')
    return m


def manor():
    """The apartments are two storeys deep. One linked unit spans a full bay."""
    m=Form('East and west apartments')
    for a,b,z,shade in ((-.32,.75,9.32,'shade'),(.75,1.08,9.24,'honey'),
                 (1.08,8.14,9.,'coral'),(8.14,8.38,9.36,'apricot'),
                 (8.38,8.84,9.46,'marble'),(8.84,9.07,9.37,'honey'),
                 (9.07,16.15,9.,'blush'),(16.15,16.61,9.52,'marble'),
                 (16.61,16.88,9.61,'honey')):
        m.block(0,(a+b)/2,0,8,b-a,z*2,shade,ends=False,sole=a>=8,lid=z>9.01)
    for a in (0,pi):
        with m.at(yaw=a):
            window(m,0,1.88,9.024,4.24,5.58,'lagoon',True)
            window(m,-1.56,9.91,9.024,2.24,5.44,'sun',True)
            window(m,1.56,9.91,9.024,2.24,5.44,'flame',True)
            with m.at(-4,0,9.104):
                m.lathe([(1.,.56,'marble'),(1.41,.46,'honey'),(7.61,.36,'marble'),
                         (8.27,.59,'apricot'),(8.47,.61,'honey')],8,True)
                m.stem(8.83,16.58,.46,'apricot',8)
            roof_strip(m,16.79,9.64,0,6.04,8,'pink')
    return m


def ribbon():
    """A split silk pennant with a stitched diamond and a rolled gilded rail."""
    m=Form('Jubilee pennant')
    m.ray([(-1.54,0,.02),(1.54,0,.02)],.097,'honey',8)
    for x in (-1.13,1.13):
        m.ray([(x,0,-1.07),(x,0,0)],.085,'copper',6)
        cut_gem(m,x,0,.126,.27,.37,'ruby')
    def surface(x,y):
        return x,y,.15+.16*cos(4.97*x+.09*y)-.04*y
    for a,b,shade in ((-1.23,-1.132,'chamfer'),(-1.132,-.74,'velvet'),(-.74,-.36,'velvet'),
                       (-.36,0,'wine'),(0,.36,'velvet'),(.36,.74,'wine'),
                       (.74,1.132,'velvet'),(1.132,1.23,'chamfer')):
        lo=lambda x: -5.63+abs(x)*.89
        a0,b0=surface(a,lo(a)),surface(b,lo(b))
        a1,b1=surface(a,lo(a)+.17),surface(b,lo(b)+.17)
        m.flat('honey',a0,b0,b1,a1)
        m.flat(shade,a1,b1,surface(b,0),surface(a,0))
    sparkle(m,0,-2.49,.487,.859)
    cut_gem(m,0,-2.49,.682,.6,.96,'azure')
    return m


def gable_end():
    m=Form('Mansard gable')
    m.flat('blush',(-9,0,0),(9,0,0),(9,16.84,0),(0,22.84,0),(-9,16.84,0))
    for s in (-1,1):
        m.ray([(s*9.43,16.95,0),(0,22.94,0)],.32,'honey',5)
    window(m,0,12.43,.036,3.64,7.43,'sun',True)
    for x in (-4.5,4.5):
        window(m,x,11.01,.036,2.41,5.47,'opal')
    return m


def crest():
    """A suspended jewel at the centre of a raised, hollow heart."""
    m=Form('Wish locket')
    for s in (-1,1):
        outline=[(s*x,y,0.) for x,y in (
            (0.,0.),(.59,.78),(1.88,1.91),(2.53,2.73),(2.82,3.44),
            (2.74,4.21),(2.37,4.68),(1.76,4.94),(1.20,4.91),
            (.61,4.61),(.21,4.13),(0.,3.66))]
        m.ray(outline,.238,'honey',8)
        m.ray([(x,y,.172) for x,y,z in outline],.084,'chamfer',6)
        m.ray([(s*1.13,1.25,0),(s*2.6,1.67,0),(s*3.23,2.46,0),(s*4.23,2.53,0)],
              .105,'honey',6)
    m.stem(2.29,3.75,.068,'honey',6)
    with m.at(0,2.28,0):
        m.lathe([(-1.06,.076,'honey'),(-.12,.74,'ruby'),(.1,.74,'peony'),(.734,.21,'ruby'),
                 (.817,.068,'honey')],8,False,cap=True,base=True)
    with m.at(0,4.96,0):
        m.lathe([(-.36,.041,'chamfer'),(0,.35,'honey'),(.96,.018,'chamfer')],6,False,cap=True)
    return m


def design():
    """Linked mesh instances. Placements are recorded in X, Y, Z, yaw, sx, sy, sz."""
    def put(x=0,y=0,z=0,yaw=0,s=1,h=None,width=None):
        return (x,y,z,yaw,width or s,h or s,s)
    towers=[]
    turrets=[]
    cloisters=[]
    wings=[]
    seals=[]
    flags=[]
    for s in (-1,1):
        towers.extend([
            put(s*14,0,52,0,1.,.966), put(s*54,0,52,.22*s,1.25,1.16),
            put(s*54,0,0,.13*s,1.18,.98), put(s*54,0,-52,.23*s,1.25,1.24),
            put(s*17,0,-36,.12*s,1.32,1.48), put(s*38,0,-36,.15*s,.976,1.066),
        ])
        turrets.extend([
            put(s*7.85,18.72,52,0,.625,.628),put(s*30,9.3,52,0,.89,.681),
            put(s*26,16.,-43,0,.95,1.021),
            put(s*7.74,40.61,-49.2,0,.835,1.016),
            put(s*8.3,40.31,-41.1,0,.718,.823),
        ])
        flags.extend([
            put(s*14,16.85,56.49,0,1.24),put(s*14,16.85,47.51,pi,1.24),
            put(s*6.31,13.36,-29.,0,1.44),
            put(s*17,24.83,-30.02,0,1.81),put(s*38,18.04,-31.54,0,1.20),
        ])
        seals.append(put(s*52.51,0,-44.,s*pi/2))
        for j in range(4):
            cloisters.append(put(s*(21.5 if not j else 22+8*j),0,52,width=1.125 if not j else 1))
            wings.append(put(s*(15.5+9.25*(j+.5)),0,-44.,width=9.25/8))
        for side in (-1,1):
            turrets.append(put(s*54,9.25,side*26,0,.84,.815))
            flags.append(put(s*47.83,20.4,side*52,-s*pi/2,1.35))
            flags.append(put(s*54,20.4,side*58.1,0 if side>0 else pi,1.56))
            for z,w in ((8.45,9.3),(17.4,8.6),(26.,8.6),(34.6,8.6),(43.325,8.85)):
                cloisters.append(put(s*54,0,side*z,-s*pi/2,width=w/8))
    yield tower(),towers
    yield turret(),turrets
    yield gallery(),cloisters
    yield manor(),wings
    yield gable_end(),seals
    yield gateway(),[put(0,0,52)]
    yield nave(),[put(0,0,-42)]
    yield summit(),[put(0,0,-44)]
    yield rose_window(),[
        put(0,21.92,-29.974),put(0,21.92,-54.026,pi),
        put(0,20.92,55.365,0,.385),put(0,20.92,48.635,pi,.385),
    ]
    yield crest(),[put(0,24.76,52),put(0,35.14,-31.1,0,1.1)]
    yield ribbon(),flags


def linear(x):
    c=x/255.
    return c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4


def pigments(cleanup):
    result=[]
    for name,(hex_code,finish) in SWATCH.items():
        col=tuple(linear(x) for x in bytes.fromhex(hex_code))+(1.,)
        material=bpy.data.materials.new('Rose palace - '+name)
        cleanup.callback(bpy.data.materials.remove,material)
        material.diffuse_color=col
        if not material.node_tree:
            material.use_nodes=True
        node=next(n for n in material.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        node.inputs['Base Color'].default_value=col
        node.inputs['Roughness'].default_value=.28 if finish in (2,3,4,6) else .68
        if finish==3:
            node.inputs['Metallic'].default_value=.72
        if finish in (4,5,6):
            node.inputs['Emission Color'].default_value=col
            node.inputs['Emission Strength'].default_value={4:.51,5:1.1,6:.73}[finish]
        result.append(material)
    return result


def expose(form,poses,palette,collection,cleanup):
    mesh=bpy.data.meshes.new(form.name)
    cleanup.callback(bpy.data.meshes.remove,mesh)
    mesh.from_pydata(form.vertices,[],form.faces)
    for material in palette:
        mesh.materials.append(material)
    for poly,(shade,smooth) in zip(mesh.polygons,form.shades):
        poly.material_index=shade
        poly.use_smooth=smooth
    assert not mesh.validate(),form.name
    mesh.update()
    mesh.calc_loop_triangles()
    for i,(x,y,z,a,sx,sy,sz) in enumerate(poses):
        obj=bpy.data.objects.new(f'{form.name} {i+1:02}',mesh)
        cleanup.callback(bpy.data.objects.remove,obj,do_unlink=True)
        collection.objects.link(obj)
        obj.location=(x,-z,y)
        obj.rotation_euler.z=a
        obj.scale=(sx,sz,sy)
    return mesh


def pack(mesh):
    """256 units per metre, split signed-byte normals and one pigment index."""
    vertices={}
    faces=[]
    normals=mesh.corner_normals
    for tri in mesh.loop_triangles:
        ids=[]
        for i in tri.loops:
            p=mesh.vertices[mesh.loops[i].vertex_index].co
            n=normals[i].vector
            xyz=tuple(round(x*QUANTUM) for x in (p.x,p.z,-p.y))
            normal=tuple(round(x*127) for x in (n.x,n.z,-n.y))
            key=(*xyz,*normal,tri.material_index)
            ids.append(vertices.setdefault(key,len(vertices)))
        assert tri.area>1e-6 and len(set(ids))==3,(mesh.name,tri.polygon_index,tri.area)
        faces.extend(ids)
    assert len(vertices)<65536
    # Contiguous streams upload directly. Keep the index stream 16-bit aligned.
    colours=[tuple(round(linear(k)*255) for k in bytes.fromhex(code))
             for code,_ in SWATCH.values()]
    kinds=[kind for _,kind in SWATCH.values()]
    body=bytearray()
    for vertex in vertices:
        body.extend(struct.pack('<hhh',*vertex[:3]))
    for vertex in vertices:
        body.extend(struct.pack('<bbb',*vertex[3:6]))
    for vertex in vertices:
        body.extend(colours[vertex[6]])
    body.extend(kinds[vertex[6]] for vertex in vertices)
    if len(body)%2:
        body.append(0)
    body.extend(struct.pack('<%dH'%len(faces),*faces))
    # Reproduce Three's bounds on the final quantized points, once offline.
    lo=[min(v[j] for v in vertices) for j in range(3)]
    hi=[max(v[j] for v in vertices) for j in range(3)]
    mid=[(a+b)*.5 for a,b in zip(lo,hi)]
    squared=max(sum((v[j]-mid[j])**2 for j in range(3)) for v in vertices)
    bounds=[x/QUANTUM for x in lo+hi+[sqrt(squared)]]
    return len(vertices),len(faces)//3,b64encode(body).decode('ascii'),bounds


def presentation(collection,cleanup):
    # A separate scene means opening the .blend directly also works. It is
    # never assigned to a live Blender window and leaves the active file alone.
    scene=bpy.data.scenes.new('First Rose')
    cleanup.callback(bpy.data.scenes.remove,scene)
    scene.collection.children.link(collection)
    sky=bpy.data.worlds.new('Festival morning')
    cleanup.callback(bpy.data.worlds.remove,sky)
    sky.color=(.28,.37,.68)
    scene.world=sky
    if sky.node_tree:
        background=next(n for n in sky.node_tree.nodes if n.type=='BACKGROUND')
        background.inputs['Color'].default_value=(.28,.37,.68,1)
        background.inputs['Strength'].default_value=.93
    def aim(label,datablock,point,focus):
        obj=bpy.data.objects.new(label,datablock)
        cleanup.callback(bpy.data.objects.remove,obj,do_unlink=True)
        scene.collection.objects.link(obj)
        obj.location=point
        z=(Vector(point)-Vector(focus)).normalized()
        x=Vector((0,0,1)).cross(z).normalized()
        obj.rotation_euler=Matrix((x,z.cross(x),z)).transposed().to_euler()
        return obj
    camera=bpy.data.cameras.new('South gate')
    cleanup.callback(bpy.data.cameras.remove,camera)
    camera.lens=25
    camera.clip_end=1000
    scene.camera=aim('South gate',camera,(9.,-144.,8.2),(0.,0.,32.))
    types=bpy.data.lights.bl_rna.functions['new'].parameters['type'].enum_items
    sun=bpy.data.lights.new('Peach dawn',next(t.identifier for t in types if t.name=='Sun'))
    cleanup.callback(bpy.data.lights.remove,sun)
    sun.color=(1.,.844,.668)
    sun.energy=3.1
    sun.angle=.072
    aim('Morning sun',sun,(45.,-82.,90.),(0,0,0))
    return scene


def generate(library=None):
    destination=Path(library).resolve() if library else None
    if destination:
        assert destination.suffix=='.blend' and not destination.exists()
        destination.parent.mkdir(parents=True,exist_ok=True)
    groups=(bpy.data.collections,bpy.data.materials,bpy.data.meshes,bpy.data.objects,
            bpy.data.scenes,bpy.data.cameras,bpy.data.lights,bpy.data.worlds)
    before=tuple(map(len,groups))
    rows=[]
    triangles=0
    with ExitStack() as cleanup:
        collection=bpy.data.collections.new('Palace of the First Rose')
        cleanup.callback(bpy.data.collections.remove,collection)
        palette=pigments(cleanup)
        for shape,poses in design():
            mesh=expose(shape,poses,palette,collection,cleanup)
            count,n,encoded,bounds=pack(mesh)
            rows.append([shape.name,count,encoded,poses,bounds])
            triangles+=n*len(poses)
            print(shape.name,count,n,len(poses),n*len(poses))
        if destination:
            scene=presentation(collection,cleanup)
            bpy.data.libraries.write(str(destination),{scene},fake_user=True,compress=True)
            with bpy.data.libraries.load(str(destination),link=False) as (saved,_):
                assert len(saved.scenes)==len(saved.cameras)==len(saved.lights)==1
                assert len(saved.meshes)==len(rows) and len(saved.objects)==len(collection.objects)+2
                print('Library read back',len(saved.meshes),len(saved.objects),len(saved.materials))
    assert before==tuple(map(len,groups))
    def js(value):
        return json.dumps(value,separators=(',',':'))
    head='// Generated in Blender by web/scripts/blender/build_rose_palace.py.\n'
    head+='// Local XYZ (1/256 m), corner normals, linear colours, finish and uint16 triangles.\n'
    head+='export const palaceParts: [string, number, string, number[][], number[]][] = [\n'
    def row(name,count,encoded,poses,bounds):
        body='+\n    '.join(js(encoded[i:i+1024]) for i in range(0,len(encoded),1024))
        return f'  [{js(name)},{count},\n    {body},\n    {js(poses)},{js(bounds)}],\n'
    data=head+''.join(row(*part) for part in rows)+'];\n'
    print('Prepared',len(data),'characters',triangles,'triangles',len(rows),'draws')
    if not DESTINATION.exists() or DESTINATION.read_text(encoding='utf-8')!=data:
        DESTINATION.write_text(data,encoding='utf-8',newline='\n')


if __name__=='__main__':
    location=None
    if '--library' in sys.argv:
        location=sys.argv[sys.argv.index('--library')+1]
    generate(location)
