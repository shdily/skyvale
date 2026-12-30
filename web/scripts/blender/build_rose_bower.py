"""Build the First Rose coronation bower without linking to a working scene.

blender -b --factory-startup -P web/scripts/blender/build_rose_bower.py
Append -- --library <new.blend> for a self-contained editable Blender scene.
The web version uses the same linked meshes and their split Blender normals.
"""
from contextlib import ExitStack
import json
from math import cos, sin, pi, tau, sqrt
from pathlib import Path
from random import Random
from runpy import run_path
import sys

import bpy
from mathutils import Matrix, Vector


HERE = Path(__file__).resolve()
OUT = HERE.parents[2] / 'src/world/festival/pinkBowerData.ts'
# Use a private copy of the palace builder's mesh tools and material table.
# The carpet threads need finer vertical quantization than the palace masonry.
kit = run_path(str(HERE.with_name('build_rose_palace.py')), run_name='bower_tools')
Form = kit['Form']
oval, sparkle, gem = kit['oval'], kit['sparkle'], kit['cut_gem']
SWATCH = {
    'night': ('19204f', 0), 'ink': ('36133f', 0), 'merlot': ('650d3b', 0),
    'claret': ('960f3c', 0), 'velvet': ('c51542', 0), 'silk': ('ff4269', 0),
    'shell': ('ffd7d6', 0), 'frost': ('c1d4ff', 0), 'sea': ('2a548f', 0),
    'marble': ('fff1df', 1), 'cool': ('ad99bc', 1), 'shadow': ('614164', 1),
    'peach': ('efbcad', 1), 'berry': ('80062f', 2), 'carmine': ('c50738', 2),
    'rose': ('f3184c', 2), 'poppy': ('ff4570', 2), 'salmon': ('ff778e', 2),
    'bud': ('d62e60', 2), 'pink': ('ff98aa', 2), 'blush': ('ffc8ba', 2),
    'bronze': ('864030', 3), 'gilt': ('dc823b', 3), 'honey': ('ffb848', 3),
    'chamfer': ('ffe698', 3), 'pearl': ('fff0c7', 3),
    'opal': ('51ebdd', 4), 'azure': ('4e83ef', 4), 'ruby': ('ff2455', 4),
    'flame': ('ff9341', 5), 'sun': ('ffdb89', 5), 'wick': ('fff3cf', 5),
    'balloon': ('ef3158', 6), 'apricot': ('ffa56d', 6), 'berrymilk': ('ff93bd', 6),
    'sapphire': ('5384e2', 6), 'mint': ('77dfc4', 6),
    'pine': ('103c48', 7), 'jade': ('186651', 7), 'leaf': ('48a275', 7),
    'wine': ('750f37', 8), 'runner': ('ad133b', 8), 'pile': ('d92248', 8),
    'damask': ('ed5262', 8), 'embroidery': ('ffcb72', 8), 'ivory': ('ffedbc', 8),
}
kit['pack'].__globals__.update(SWATCH=SWATCH, COLOURS={k:i for i,k in enumerate(SWATCH)}, QUANTUM=2048)


def put(x=0, y=0, z=0, yaw=0, s=1, pitch=0, roll=0):
    return (x, y, z, yaw, s, s, s, pitch, roll)


def west(u=0, y=0, d=0, s=1, yaw=0, pitch=0, roll=0):
    """Local right, height and depth for the +X-facing processional arch."""
    return put(-6+d, y, -20.5-u, pi/2+yaw, s, pitch, roll)


def canopy_height(y):
    # Leave the crown inside the 55 degree camera framing without narrowing
    # the passage or moving any of the fixtures at hand height.
    return y if y<=3.1 else 3.1+(y-3.1)*.727


def sheet(m, grid, shade, smooth=True):
    """Loft successive rows, keeping an unbroken shading normal within each fold."""
    last = None
    for j,row in enumerate(grid):
        ids = [m.vertex(p) for p in row]
        if last is not None:
            for i in range(1,len(ids)):
                ink = shade(i-1,j-1) if callable(shade) else shade
                m.face(ink,last[i-1],last[i],ids[i],ids[i-1],smooth=smooth)
        last = ids


def arc(u, radius=4.26, rise=2.67, low=3.21):
    return radius*sin(u), low+rise*cos(u)


def pearl(m,x,y,z,r,colour='sun'):
    with m.at(x,y,z):
        m.lathe([(-r,.1*r,colour),(-.48*r,.86*r,colour),(.36*r,r,colour),
                 (.9*r,.4*r,colour)],5,cap=True,base=True)


def drop(m,x,y,z,r):
    """A flame-shaped glass pendant in a faceted gold setting."""
    with m.at(x,y,z):
        m.lathe([(-1.56*r,.074*r,'honey'),(-.53*r,.82*r,'flame'),
                 (.32*r,.98*r,'sun'),(1.22*r,.26*r,'wick'),
                 (1.35*r,.58*r,'bronze'),(1.64*r,.43*r,'honey')],8,False,True,True)


def lily(m,x,y,z,r,phase):
    """A six-pointed ivory lily with slim alternating recurved tepals."""
    def tip(a,t,v,d):
        return m.vertex((x+r*(t*cos(a)-v*sin(a)),y+r*(t*sin(a)+v*cos(a)),z+r*d))
    for i in range(6):
        a=phase+i*pi/3
        base=tip(a,.06,0,-.13)
        left,right=tip(a,.57,.244,.154),tip(a,.57,-.244,.154)
        spine=tip(a,.49,0,.092)
        end=tip(a,1.01-.212*(i%2),.116,.38-.312*(i%2))
        m.face('peach',base,right,spine)
        m.face('shell',base,spine,left)
        m.face('marble',spine,right,end)
        m.face('pearl',spine,end,left)
    sparkle(m,x,y,z+.166*r,.33*r,'sun',5,1.)


def gate():
    m=Form('Twilight rose arch')
    # Three recessed mouldings sandwich a dark enamel band. Both the eye of
    # the arch and the spaces between its botanical tracery stay open.
    sections=[(-.30,-.22,'night'),(-.30,.17,'bronze'),(-.265,.23,'honey'),
              (-.205,.23,'chamfer'),(-.178,.124,'bronze'),(.185,.124,'night'),
              (.214,.215,'honey'),(.277,.215,'chamfer'),(.332,.136,'gilt'),
              (.332,-.24,'merlot'),(.247,-.28,'honey'),(-.30,-.22,'night')]
    for j,(dr,z,shade) in enumerate(sections[1:]):
        a,b,_=sections[j]
        curves=[[(*arc(-pi/2+pi*i/56,4.26+t,2.67+t),depth) for i in range(57)]
                for t,depth in ((a,b),(dr,z))]
        sheet(m,curves,shade)
    for side in (-1,1):
        with m.at(side*4.26):
            m.lathe([(0,.532,'shadow'),(.083,.58,'shadow'),(.141,.591,'honey'),
                     (.235,.53,'marble'),(.332,.53,'peach'),(.452,.43,'gilt'),
                     (.5,.46,'chamfer'),(.63,.34,'bronze'),(2.69,.31,'night',.048),
                     (2.78,.37,'gilt'),(2.84,.454,'chamfer'),(2.92,.394,'bronze'),
                     (3.05,.48,'marble'),(3.16,.522,'honey'),(3.29,.514,'gilt')],16,False,True)
            for i in range(8):
                with m.at(yaw=tau*i/8):
                    m.ray([(0,.53,.345),(0,1.39,.35),(0,2.78,.331)],.025,'honey',5)
                    gem(m,0,.31,.55,.134,.21,'ruby')
        # Gold lancets drawn in open air, with tiny cabochons at the intersections.
        for j in range(7):
            theta=(j+.5)*pi/14
            x,y=arc(theta,3.96,2.37)
            a,b=arc(theta-.109,3.96,2.37)
            c,d=arc(theta+.109,3.96,2.37)
            hollow=[(side*(a+(c-a)*k/10), b+(d-b)*k/10-.315*sin(pi*k/10)**.71,-.048)
                    for k in range(11)]
            m.ray(hollow,.031,'honey',5)
            m.ray([(side*x,y-.03,-.045),(side*x,y-.21,-.045)],.023,'chamfer',4)
            gem(m,side*x,y-.22,-.043,.126,.191,'opal' if j%2 else 'ruby')
        # Suspended glass drops stop above the main silhouettes.
        for j in range(5):
            a=.163+j*.201
            x,y=arc(a,3.95,2.36)
            lo=y-(.64 if j%2==0 else .93)
            m.ray([(side*x,y,.12),(side*x,lo+.085,.12)],.011,'honey',4)
            drop(m,side*x,lo,.12,.063 if j%2==0 else .084)
            pearl(m,side*x,lo+.212,.12,.038)
        def chain(t):
            return side*(.33+3.47*t),4.812-.974*t-.516*sin(pi*t),.246
        m.ray([chain(i/15) for i in range(16)],.012,'honey',4)
        for i in range(1,6):
            pearl(m,*chain(i/6),.047,'wick')
        for j in range(5):
            t=.34+.248*j
            u,h=arc(t,4.23,2.78)
            lily(m,side*u,h,.683,.124+.029*sin(j*3.1),j*.78)
        for j in range(4):
            lily(m,side*(4.24+.227*sin(2.1*j)),2.119+j*.317,.735,.143,j*.46)
            sprig(m,side*4.262,2.034+j*.276,.502,.413+pi*(j%2),.412,.076)
        # Curling acanthus brackets between the capitals and the inner rail.
        for j in range(2):
            m.ray([(side*(3.93-.72*t-.32*sin(t*tau)),3.12+.84*t+.11*j+.21*sin(1.5*pi*t),
                    .026+.068*j) for t in (k/18 for k in range(19))],.032-j*.013,'gilt' if j else 'honey',5)
    # Pierced jewel over the heart of the arch, with a falling teardrop.
    for side in (-1,1):
        lobe=[(side*x,y,.452) for x,y in (
            (0,4.43),(.33,4.78),(.57,5.04),(.668,5.25),(.636,5.46),
            (.531,5.568),(.375,5.62),(.213,5.59),(.085,5.51),(0,5.32))]
        m.ray(lobe,.059,'honey',8)
        m.ray([(x,y,z+.047) for x,y,z in lobe],.021,'chamfer',5)
        m.ray([(x*1.07,y+.90,z-.33) for x,y,z in lobe[2:]],.036,'gilt',6)
        for j in range(3):
            x=side*(.69+j*.23)
            m.ray([(x,5.86,.193),(x+.12*side,6.18-.10*j,.183)],.026,'honey',5)
            pearl(m,x+.12*side,6.20-.10*j,.183,.062)
    m.ray([(0,5.32,.466),(0,5.15,.466)],.017,'honey',5)
    gem(m,0,5,.456,.465,.58,'ruby')
    sparkle(m,0,6.52,.26,.392,'chamfer',8,1.45)
    gem(m,0,6.52,.424,.31,.43,'opal')
    return m


def cloth():
    m=Form('Gathered garnet silk')
    for sign in (-1,1):
        # Two layers of fabric fall from the arch, narrow into a gold tie and
        # pool at the foot. A curling ivory edge lets the relief read at night.
        for layer in (0,1):
            def drape(u,t):
                bell=(abs(t-.37)/(.37 if t<.37 else .63))**1.25
                w=.37+bell*(1.1 if layer else 1.48)
                wave=cos(tau*(4.5*u+.11*sin(t*pi)))
                x=4.47-.15*t-.43*t*t+.032*(1-layer)+(u-.5)*w
                y=.075+t*(3.77+.89*(1-u))+.072*(1-t)**4*(wave+1)
                d=(.416 if layer else -.11)+(.042+.124*bell)*wave+.05*sin(tau*t)
                return sign*x,y,d
            sheet(m,[[drape(i/18,k/11) for i in range(19)] for k in range(12)],
                  lambda i,k: ('chamfer' if i==0 else 'gilt' if i==17 else
                               ('velvet' if i%4<2 else 'claret') if layer else
                               ('night' if i%4<2 else 'sea')))
            for t in (.038,.965):
                m.ray([drape(i/18,t) for i in range(19)],.023,'honey',4)
        # Soft swags echo the curved opening with a satin highlight on each hem.
        def canopy(t,u):
            x,y=arc(t*pi*.5,4.26,2.67)
            return sign*x, y+.19-u*(.37+.77*sin(t*pi))-.072*sin(5*pi*t)*u, \
                .297+.126*sin(pi*t)+.065*cos(5*pi*u+.7*t)
        sheet(m,[[canopy(i/30,j/13) for i in range(31)] for j in range(14)],
              lambda i,k: 'honey' if k==12 else ('velvet','velvet','claret','merlot','claret')[k%5])
        for u in (.83,.985):
            m.ray([canopy(i/32,u) for i in range(33)],.018,'chamfer',4)
        for i in range(1,16):
            x,y,z=canopy(i/16,1)
            pearl(m,x,y-.04,z,.035)
        # Long folded bow tails and golden piping. Twin upright loops catch the light.
        for hand in (-1,1):
            def ribbon(t,v):
                offset=hand*(.125+.203*t)+.113*sin(1.52*pi*t)
                width=.089+.042*t
                return sign*(4.324+offset+v*width), 1.694-1.46*t+.104*(1-abs(v))*t**8, \
                    .627+.141*sin(tau*t)+.101*t+.052*cos(pi*v)
            sheet(m,[[ribbon(k/10,i/2-1) for i in range(5)] for k in range(11)],
                  lambda i,k: 'shell' if i in (0,3) else 'silk')
            for v in (-1,1):
                m.ray([ribbon(i/10,v) for i in range(11)],.012,'honey',4)
            def loop(a,v):
                return sign*(4.323+hand*(.265+.251*cos(a))), \
                    1.739+.14*cos(a)+.148*sin(a)+v*(.09+.04*cos(a)),.651+.142*sin(a)+.031*(1-v*v)
            sheet(m,[[loop(tau*i/15,j-1) for i in range(16)] for j in range(3)],'silk')
            m.ray([loop(tau*i/15,1) for i in range(16)],.016,'chamfer',4)
    return m


def sprig(m,x,y,z,a,span,width,accent='leaf'):
    """A pointed rose leaf with a raised spine, folded sides and a curling tip."""
    def point(t,v=0):
        w=width*v*sin(pi*t)**.68
        return m.vertex((x+span*t*cos(a)-w*sin(a),y+span*t*sin(a)+w*cos(a),
                         z+.155*span*(sin(pi*t)*(1-abs(v))+.32*t*t)))
    root=point(0)
    tip=point(1)
    mid=[root]+[point(i/4) for i in (1,2,3)]+[tip]
    for v in (-1,1):
        line=[root]+[point(i/4,v) for i in (1,2,3)]+[tip]
        for i in range(4):
            ids=[mid[i],line[i],line[i+1],mid[i+1]]
            m.face('jade' if v<0 else accent,*dict.fromkeys(ids if v<0 else ids[::-1]))


def rose(pale):
    """Overlapping, spiralling petals. Each rolled lip turns back on the cup."""
    m=Form('Champagne spray rose' if pale else 'Damask garden rose')
    cols=('bud','poppy','salmon','pink','blush') if pale else ('berry','carmine','rose','poppy','salmon')
    for layer,(num,r,angle,fan) in enumerate(((5,1.,.21,.97),(4,.74,.95,1.13),(3,.44,1.42,1.31))):
        for j in range(num):
            phi=angle+tau*j/num+(.17 if pale else 0.)
            def point(v,t):
                # The cupped sides overlap the next petal. The rim has two
                # soft lobes, with a shallow crease between them.
                a=phi+fan*v*(.55+.45*t)+.37*(t-.39)
                spread=r*(.318+.53*sin(t*pi*.62)+.19*t**6)*(
                    1-.24*v*v+.04*sin(3*pi*v+phi)*t*t)
                lift=(.79-.31*r)*sin(1.71*t)+.19*layer+.15*sin(pi*t)
                d=-.24+lift-.187*v*v*t-.144*t**8+.11*cos(2*pi*v+phi)*t**5
                d+=.083*t*t*sin(1.3*phi)+.084*v*(1-t)
                return spread*cos(a),spread*sin(a),d
            sheet(m,[[point(i*.4-1,t) for i in range(6)] for t in (0,.41,.81,1)],
                  lambda i,k: cols[(0 if k==0 else (1 if k==1 else 2))+
                                   (0 if layer==2 else 1)+(1 if j%3==1 else 0)])
    def spiral(t,v):
        a=11*t
        r=.293*(1-.87*t)*(.63+v*.37)
        return r*cos(a),r*sin(a),.24+.32*v+.14*t-.05*cos(a*2)
    sheet(m,[[spiral(i/17,j) for i in range(18)] for j in (0,1)],cols[2])
    for i in range(3):
        sprig(m,0,0,-.136,tau*i/3+.605,1.29,.255,'jade' if i%2 else 'leaf')
    return m


def flowers():
    red,pale=[],[]
    def bloom(u,y,d,r,k,tilt=0):
        (pale if k%4==1 else red).append(west(u,canopy_height(y),d,r,.38*sin(k*2.71),tilt+.241*cos(k),k*2.336))
    for i in range(27):
        t=(i-13)*pi/26
        u,y=arc(t,4.26+.107*cos(4.6*i),2.67+.13*cos(4.6*i))
        bloom(u,y,.356+.067*sin(2*i),.307+.073*cos(i*1.75),i)
    for s in (-1,1):
        for i in range(7):
            t=(.32+i*.179)*s
            u,y=arc(t,4.58,2.987)
            bloom(u,y,.184,.197+.061*sin(5*i),i+1)
        for i in range(5):
            bloom(s*(4.34+.27*sin(1.83*i)),3.185-.238*i,.524+.067*cos(i),.286-.019*i,9+i)
        bloom(s*4.312,1.691,.749,.265,11)
        for i in range(6):
            a=tau*i/6
            bloom(s*(3.67+.333*cos(a)),1.063+.22*sin(a),.532+.15*cos(1.6*a),
                  .208+.021*sin(a),11+i,-.32)
        bloom(s*3.67,1.064,.75,.274,1,-.21)
    return red,pale


def basket():
    m=Form('Basket of wishes')
    m.lathe([(.014,.282,'bronze'),(.074,.373,'gilt'),(.122,.355,'honey'),
             (.18,.283,'bronze'),(.201,.334,'honey'),(.28,.353,'gilt'),
             (.616,.452,'bronze'),(.732,.47,'gilt'),(.795,.524,'honey'),
             (.837,.526,'chamfer'),(.86,.495,'gilt')],16,True,True)
    for hand in (-1,1):
        for j in range(12):
            a=j*pi/6+.031*hand
            m.ray([((.33+.153*t)*sin(a+hand*t*.59),.201+.55*t,(.33+.153*t)*cos(a+hand*t*.59))
                   for t in (0,.37,.72,1)],.015,'honey' if hand>0 else 'gilt',4)
        m.ray([(.469*cos(a),.768+.782*sin(a),.028*hand+.036*sin(a*9)*hand)
               for a in (i*pi/20 for i in range(21))],.024,'honey' if hand>0 else 'bronze',5)
    for i in range(14):
        with m.at(yaw=i*tau/14):
            sprig(m,0,.794,.331,.34*pi,.48+.14*sin(i*2.7),.128)
            sprig(m,0,.885,.396,1.26*pi,.269,.062,'jade')
            pearl(m,0,.762,.492,.034,'pearl')
    for i in (-1,0,1):
        lily(m,i*.27,.85+.095*abs(i),.515,.095,.3*i)
    return m


def candelabra():
    m=Form('Honeylight candelabrum')
    m.lathe([(.004,.267,'bronze'),(.058,.303,'gilt'),(.108,.261,'chamfer'),
             (.135,.194,'bronze'),(.21,.142,'night'),(.268,.162,'honey'),
             (.359,.069,'gilt'),(.74,.058,'honey'),(.78,.114,'bronze'),
             (.89,.131,'gilt'),(.987,.075,'chamfer'),(1.34,.056,'honey')],10,True,True)
    for s in (-1,1):
        m.ray([(s*x,y,0) for x,y in ((0,.84),(.19,.75),(.317,.775),(.391,.869),
                                    (.376,.992),(.319,1.091),(.316,1.144))],.038,'gilt',6)
        m.ray([(s*x,y,.011) for x,y in ((.037,.967),(.173,1.04),(.233,.989),(.212,.893),
                                        (.155,.898),(.141,.943))],.017,'honey',5)
    for i in (-1,0,1):
        with m.at(.316*i,1.128 if i else 1.34):
            m.lathe([(-.04,.067,'bronze'),(.007,.141,'gilt'),(.046,.172,'honey',.018,.083),
                     (.058,.131,'chamfer'),(.08,.084,'gilt'),(.371,.081,'shell'),
                     (.397,.077,'pearl',.006,.018)],8,True,True)
            m.ray([(0,.39,0),(0,.438,0)],.012,'ink',4)
            with m.at(y=.429):
                m.lathe([(0,.012,'sun'),(.056,.065,'flame'),(.127,.052,'wick'),
                         (.219,.005,'sun')],7,True,True,True)
    return m


def balloons():
    m=Form('Silken balloon bouquet')
    for i,(x,y,d,r,col) in enumerate((
        (-.233,3.51,.041,.374,'balloon'),(.422,3.86,-.197,.34,'apricot'),
        (-.312,4.36,-.28,.343,'sapphire'),(.182,4.768,.11,.339,'berrymilk'),
        (.442,3.214,.133,.302,'mint'))):
        with m.at(x,y,d):
            m.lathe([(v*r,w*r,col) for v,w in (
                (-1.28,.074),(-.938,.468),(-.535,.786),(-.14,.969),(.27,.988),
                (.711,.793),(.968,.457),(1.051,.092))],12,True,True,True)
            m.lathe([(-1.44*r,.113*r,'gilt'),(-1.31*r,.047*r,'honey'),
                     (-1.25*r,.114*r,'chamfer')],7,True,True,True)
        m.ray([(t*x+.12*sin(t*pi)*cos(i),1.727+t*(y-r*1.39-1.727),t*d+.057*sin(2*pi*t))
               for t in (0,.22,.49,.78,1)],.009,'honey',4)
    m.ray([(0,.11,0),(0,1.726,0)],.028,'gilt',6)
    pearl(m,0,1.746,0,.083)
    return m


def thread(m,points,y,width,colour='embroidery'):
    """Flat woven ribbon, with mitred joins at the turns of the outline."""
    rows=[]
    for i,p in enumerate(points):
        a=Vector(points[max(i-1,0)])
        b=Vector(points[min(i+1,len(points)-1)])
        dx,dz=(b-a).normalized()*(width*.5)
        rows.append([(p[0]-dz,y,p[1]+dx),(p[0]+dz,y,p[1]-dx)])
    sheet(m,rows,colour,False)


def rosette(m,x,z,r,y,shade='ivory'):
    outline=[]
    for j in range(8):
        a=j*pi/4
        f=r*(.312 if j%2 else 1.)
        outline.append((x+f*sin(a),y,z+f*cos(a)))
    point=m.vertex((x,y,z))
    ids=[m.vertex(p) for p in outline]
    for j in range(8):
        m.face(shade,point,ids[j-1],ids[j])


def carpet():
    m=Form('Garnet carpet and loose petals')
    # The entire procession walks on the existing pavement. Only 8 to 16 mm
    # separate these overlaid textile surfaces from the underlying stone.
    last=None
    for r,shade in ((.475,'wine'),(.52,'embroidery'),(.62,'pile'),(.65,'ivory'),
                    (1.057,'wine'),(1.099,'embroidery'),(1.19,'damask'),
                    (2.845,'runner'),(2.875,'pile'),(2.966,'wine'),(3.,'embroidery'),
                    (3.582,'pile'),(3.625,'ivory'),(3.77,'wine'),
                    (3.807,'embroidery'),(4.15,'wine'),(4.21,'embroidery'),(4.31,'runner'),
                    (4.35,'wine')):
        loop=[m.vertex((r*sin(i*tau/96),.0083,r*cos(i*tau/96))) for i in range(96)]
        if last:
            for i in range(96):
                m.face(shade,loop[i-1],loop[i],last[i],last[i-1])
        else:
            m.face(shade,*loop)
        last=loop
    rosette(m,0,0,.448,.0104,'embroidery')
    with m.at(yaw=pi/4):
        rosette(m,0,0,.34,.0118,'ivory')
    # Rolled, asymmetric loose petals. Avoid the centre and the carpet edge.
    rng=Random(2481)
    occupied=[]
    for i in range(225):
        a=rng.random()*tau
        r=rng.uniform(.82,4.12)
        x,z=r*sin(a),r*cos(a)
        s=rng.uniform(.041,.099)
        if any((x-u)**2+(z-v)**2<(s+w)**2 for u,v,w in occupied):
            continue
        occupied.append((x,z,s))
        with m.at(x,0,z,rng.random()*tau):
            points=[(-.028,-.87),(-.65,-.12),(-.708,.49),(-.375,.76),
                    (.021,.632),(.399,.781),(.692,.51),(.632,-.102)]
            ids=[m.vertex((s*u,.01416+.00142*abs(u)+.0002*v,s*v)) for u,v in points]
            centre=m.vertex((0,.01376,s*.135))
            for j in range(len(ids)):
                m.face(('pink','salmon','blush','poppy')[i%4],centre,ids[j-1],ids[j],smooth=True)
    return m


def love_knot():
    """One of twelve embroidered red roses, the traditional dozen for devotion."""
    m=Form('The twelve vows')
    for side in (-1,1):
        outer=[(side*x,z) for x,z in (
            (0,1.219),(.085,1.48),(.28,1.804),(.473,2.134),(.514,2.371),
            (.447,2.533),(.316,2.599),(.164,2.576),(.052,2.461),(0,2.312))]
        thread(m,outer,.0103,.036)
        inner=[(side*x,z) for x,z in (
            (0,1.371),(.043,1.625),(.186,1.927),(.359,2.179),(.378,2.348),
            (.283,2.415),(.18,2.386),(.109,2.29),(.119,2.171))]
        thread(m,inner,.0112,.021,'damask')
        # Slender leaves transition into paired scrolls on the outer border.
        thread(m,[(side*(.11+t*.581),2.736+.428*t+.12*sin(pi*t))
                  for t in (k/10 for k in range(11))],.0103,.024)
        thread(m,[(side*(.459+.238*(1-t*.78)*cos(4.9*t)),3.223+.213*(1-t*.73)*sin(4.9*t))
                  for t in (k/12 for k in range(13))],.0103,.021)
        for j in range(3):
            x=side*(.639+.11*j)
            z=3.901+.036*j
            m.flat('embroidery',(x-.044,.0103,z),(x,.0103,z+.069),
                   (x+.044,.0103,z),(x,.0103,z-.069))
    for r,scale in ((.851,.112),(2.736,.113),(3.991,.159)):
        rosette(m,0,r,scale,.0117)
    # The concentric petals of each woven bloom form an open, spiral bud.
    for j in range(5):
        a=j*tau/5
        pts=[]
        for k in range(8):
            t=k/7
            u=a+t*1.61
            r=.167+.129*sin(t*pi)
            pts.append((r*sin(u),3.278+r*cos(u)))
        thread(m,pts,.0111,.032,'embroidery')
    thread(m,[((.03+.137*t)*sin(7.94*t),3.278+(.03+.137*t)*cos(7.94*t))
              for t in (k/17 for k in range(18))],.0111,.022,'ivory')
    for k in (-2,-1,1,2):
        with m.at(yaw=.101*k):
            rosette(m,0,3.984,.07,.0117,'embroidery')
    return m


def steps():
    m=Form('Ivory threshold')
    # Follow ten segments of the round carpet exactly, then fan out gently
    # to the full width of the stair runner. Keep the ballroom marker clear.
    def runner(u,t):
        a=u*5*tau/96
        return (4.35*sin(a)*(1-t)+3.31*u*t, .0083, (6.1-4.35*cos(a))*(1-t)+.014*t)
    sheet(m,[[runner(i/5,t) for i in range(-5,6)] for t in (0,1)],'runner')
    for side in (-1,1):
        for lane,width in ((.961,.067),(.827,.032)):
            ends=[runner(side*lane,t) for t in (0,1)]
            thread(m,[(x,z) for x,y,z in ends],.0107,width)
        for j in range(5):
            x,y,z=runner(.894*side,.113+.185*j)
            rosette(m,x,z,.057+j*.008,.0122)
        for j in range(2):
            thread(m,[(0,.59+.472*j),(side*.232,.867+.472*j),(side*.328,.881+.472*j)],
                   .0112,.032,'embroidery')
    rosette(m,0,.974,.178,.0122)
    for i in range(10):
        front=-i*.31
        top=.161*(i+1)
        span=14.52-i*.161
        m.block(0,top*.5,front-.155,span,top,.31,'peach',back=False,sole=False)
        m.block(0,top-.022,front-.141,span+.016,.058,.344,'marble',back=False,sole=False)
        m.mould(0,top-.065,front+.006,span-.031,.019,.027,'honey')
        # The runner wraps over the lip and down each riser, including both
        # gold edge bands and a row of alternating small quatrefoils.
        for a,b,shade in ((-3.31,-3.177,'wine'),(-3.177,-3.09,'embroidery'),
                          (-3.09,-2.76,'runner'),(-2.76,-2.713,'ivory'),
                          (-2.713,2.713,'runner'),(2.713,2.76,'ivory'),
                          (2.76,3.09,'runner'),(3.09,3.177,'embroidery'),(3.177,3.31,'wine')):
            m.flat(shade,(a,top-.157,front+.041),(b,top-.157,front+.041),
                   (b,top+.014,front+.041),(a,top+.014,front+.041))
            m.flat(shade,(a,top+.014,front+.041),(b,top+.014,front+.041),
                   (b,top+.014,front-.287),(a,top+.014,front-.287))
        for s in (-1,1):
            rosette(m,s*2.925,front-.123,.119,top+.017,'embroidery')
            gem(m,s*2.925,top-.076,front+.045,.138,.119,'ruby')
            m.block(s*5.96,top+.053,front-.155,.565,.111,.31,'cool',back=False,sole=False)
            m.block(s*5.96,top+.116,front-.144,.596,.063,.332,'marble',back=False,sole=False)
    for s in (-1,1):
        for i in (0,3,6,9):
            with m.at(s*5.96,.161*(i+1)+.147,-.155-.31*i):
                m.lathe([(0,.234,'peach'),(.116,.226,'marble'),(.165,.201,'gilt'),
                         (.225,.109,'marble'),(.401,.169,'cool'),(.51,.194,'marble'),
                         (.594,.111,'peach'),(.626,.093,'honey'),(.884,.106,'marble'),
                         (.939,.197,'gilt'),(1.017,.217,'marble')],10,True,True)
        for y,r,shade in ((1.315,.103,'marble'),(1.418,.04,'honey')):
            m.ray([(s*5.96,y,-.075),(s*5.96,y+1.53,-3.079)],r,shade,8)
        # Short swags between the marble balusters. Their lower hems stay
        # off the treads and to the outside of all the scripted viewpoints.
        for bay in range(3):
            def drape(t,v):
                q=bay+t
                return s*(5.837-.085*sin(pi*t)-.053*sin(5*pi*v)), \
                    1.267+.483*q-v*(.174+.335*sin(pi*t)), -.155-.93*q
            sheet(m,[[drape(i/8,j/5) for i in range(9)] for j in range(6)],
                  lambda i,j: 'honey' if j==4 else 'velvet' if j%2 else 'claret')
        # The glowing enamel lights frame the threshold without cutting across
        # the sky shot that starts just above these stairs.
        with m.at(s*5.96,2.755,-2.944):
            m.lathe([(0,.18,'bronze'),(.122,.136,'gilt'),(.201,.327,'honey'),
                     (.308,.255,'night'),(.488,.324,'flame'),(1.054,.292,'sun'),
                     (1.269,.219,'ruby'),(1.292,.344,'honey'),(1.473,.146,'night'),
                     (1.573,.043,'chamfer')],8,False,True,True)
            for j in range(8):
                with m.at(yaw=j*pi/4):
                    m.ray([(0,.297,.234),(0,.483,.314),(0,1.058,.286),(0,1.28,.213)],.021,'gilt',4)
                    if not j%2:
                        gem(m,0,.785,.313,.238,.418,'opal')
            sparkle(m,0,1.797,0,.193,'chamfer',4,1.41)
    return m


def design():
    for m in (gate(),cloth()):
        m.vertices=[(x,z,canopy_height(y)) for x,z,y in m.vertices]
        yield m,[west()]
    red,pale=flowers()
    yield rose(False),red
    yield rose(True),pale
    yield basket(),[west(s*3.67,.002,.395) for s in (-1,1)]
    yield candelabra(),[west(s*4.935,.003,.626) for s in (-1,1)]+[
        put(s*5.96,1.343,-26.747,0,.764) for s in (-1,1)]
    yield balloons(),[west(s*4.73,.001,-.474,1,0 if s>0 else pi) for s in (-1,1)]
    yield carpet(),[put(z=-20.5)]
    yield love_knot(),[put(z=-20.5,yaw=i*pi/6) for i in range(12)]
    yield steps(),[put(z=-26.6)]


def gallery(collection,cleanup):
    """A private moonlit preview scene. The active scene and camera never change."""
    scene=kit['presentation'](collection,cleanup)
    scene.name='Juliet garden'
    engine=next(e.bl_idname for e in bpy.types.RenderEngine.__subclasses__()
                if getattr(e,'bl_label','')=='Cycles')
    if scene.render.engine!=engine:
        try:
            scene.render.engine=engine
        except TypeError as ex:
            raise RuntimeError('The preview scene needs Cycles') from ex
    devices=scene.cycles.bl_rna.properties['device'].enum_items
    scene.cycles.device=next(d.identifier for d in devices if d.name=='CPU')
    scene.cycles.samples=48
    scene.render.resolution_x=1680
    scene.render.resolution_y=945
    scene.render.resolution_percentage=100
    world=scene.world
    world.name='Midnight sapphire'
    world.color=(.017,.026,.096)
    if world.node_tree:
        bg=next(n for n in world.node_tree.nodes if n.type=='BACKGROUND')
        bg.inputs['Color'].default_value=(.017,.026,.096,1.)
        bg.inputs['Strength'].default_value=.63
    camera=scene.camera
    camera.name=camera.data.name='The court'
    camera.data.lens=33
    camera.location=(10.44,21.33,5.918)
    camera.rotation_euler=(Vector((-2.55,20.5,1.78))-camera.location).to_track_quat('-Z','Y').to_euler()
    key=next(o for o in scene.objects if o.type=='LIGHT')
    key.name=key.data.name='Winter moon'
    key.data.color=(.48,.59,1.)
    key.data.energy=1.53
    key.data.angle=.096
    kinds=bpy.data.lights.bl_rna.functions['new'].parameters['type'].enum_items
    area=next(k.identifier for k in kinds if k.name=='Area')
    for i,(x,z,y,power,colour) in enumerate((
        (-4.4,15.61,2.58,168,(1.,.367,.107)),
        (-4.4,25.39,2.58,168,(1.,.367,.107)),
        (.94,19.84,7.46,1250,(1.,.677,.48)),
        (-7.59,20.5,5.76,807,(.436,.585,1.)))):
        data=bpy.data.lights.new('Honey spill '+str(i+1),area)
        cleanup.callback(bpy.data.lights.remove,data)
        data.color=colour
        data.energy=power
        shapes=data.bl_rna.properties['shape'].enum_items
        data.shape=next(k.identifier for k in shapes if k.name=='Disk')
        data.size=1.25 if i<2 else 5.16
        lamp=bpy.data.objects.new(data.name,data)
        cleanup.callback(bpy.data.objects.remove,lamp,do_unlink=True)
        scene.collection.objects.link(lamp)
        lamp.location=(x,z,y)
        target=Vector((-6,z,1.52)) if i<2 else Vector((-3.5,20.5,2.67))
        lamp.rotation_euler=(target-lamp.location).to_track_quat('-Z','Y').to_euler()
    return scene


def export_data(rows):
    def js(value):
        return json.dumps(value,separators=(',',':'),allow_nan=False)
    lines=['// Generated in Blender by web/scripts/blender/build_rose_bower.py.',
           '// XYZ at 1/2048 m, split normals, linear colours, finish and uint16 triangles.',
           'export const bowerParts: [string, number, string, number[][], number[]][] = [']
    for name,count,encoded,poses,bounds in rows:
        body='+\n    '.join(js(encoded[i:i+1024]) for i in range(0,len(encoded),1024))
        lines.append(f'  [{js(name)},{count},\n    {body},\n    {js(poses)},{js(bounds)}],')
    return '\n'.join(lines+ ['];',''])


def generate(library=None):
    destination=Path(library).absolute() if library else None
    if destination:
        if destination.suffix!='.blend' or destination.exists() or destination.is_symlink():
            raise ValueError('Supply a new .blend library path')
        if not destination.parent.is_dir():
            raise ValueError('Expected an existing library folder')
    pools=(bpy.data.collections,bpy.data.materials,bpy.data.meshes,bpy.data.objects,
           bpy.data.scenes,bpy.data.cameras,bpy.data.lights,bpy.data.worlds)
    before=tuple(map(len,pools))
    window=bpy.context.scene
    rows=[]
    triangles=0
    with ExitStack() as cleanup:
        collection=bpy.data.collections.new('The First Rose · coronation')
        cleanup.callback(bpy.data.collections.remove,collection)
        palette=kit['pigments'](cleanup)
        for mat,(name,(_,finish)) in zip(palette,SWATCH.items()):
            mat.name='Coronation · '+name
            shader=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
            if finish in (0,2,8):
                shader.inputs['Sheen Weight'].default_value=.125
                shader.inputs['Roughness'].default_value=.41 if finish==2 else .76
            if finish==6:
                shader.inputs['Coat Weight'].default_value=.34
                shader.inputs['Emission Strength'].default_value=.11
        for form,poses in design():
            start=len(collection.objects)
            mesh=kit['expose'](form,[p[:7] for p in poses],palette,collection,cleanup)
            low=[]
            for obj,pose in zip(list(collection.objects)[start:],poses):
                x,y,z,a,s,_,_,pitch,roll=pose
                rotation=Matrix.Rotation(a,3,'Z')@Matrix.Rotation(pitch,3,'X')@Matrix.Rotation(-roll,3,'Y')
                obj.rotation_euler=rotation.to_euler()
                if x<-4.8 and z>-26.6:
                    for vertex in mesh.vertices:
                        p=rotation@(vertex.co*s)
                        if p.z+y < 2.6:
                            low.append((p.x+x,abs(-p.y+z+20.5)))
            count,n,encoded,bounds=kit['pack'](mesh)
            rows.append((form.name,count,encoded,poses,bounds))
            triangles+=n*len(poses)
            span=[round(f(v[j] for v in low),4) for j in (0,1) for f in (min,max)] if low else []
            if span and not (-7.05 < span[0] < span[1] < -4.95 and 3.05 < span[2] < span[3] < 5.45):
                raise ValueError(f'Outside the reserved footprints: {form.name}, {span}')
            print(form.name,count,n,len(poses),n*len(poses),span)
        assert triangles<=70000 and len(rows)<=10
        data=export_data(rows)
        if destination:
            scene=gallery(collection,cleanup)
            bpy.data.libraries.write(str(destination),{scene},fake_user=True,compress=True)
            with bpy.data.libraries.load(str(destination),link=False) as (saved,_):
                assert len(saved.scenes)==len(saved.cameras)==1 and len(saved.lights)==5
                assert len(saved.meshes)==len(rows) and len(saved.objects)==len(collection.objects)+6
                print('Library read back',len(saved.meshes),len(saved.objects),len(saved.materials))
    assert before==tuple(map(len,pools)) and bpy.context.scene==window
    if OUT.is_symlink():
        raise ValueError('Expected a regular data module')
    if not OUT.exists() or OUT.read_text(encoding='utf8')!=data:
        OUT.write_text(data,encoding='utf8',newline='\n')
    return {'triangles':triangles,'draws':len(rows),'bytes':len(data)}


if __name__=='__main__':
    path=sys.argv[sys.argv.index('--library')+1] if '--library' in sys.argv else None
    print('Coronation bower',generate(path))
