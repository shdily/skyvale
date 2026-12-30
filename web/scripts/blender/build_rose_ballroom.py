"""The Aster Ballroom. Each component uses the metre axes of the playable hall.

blender -b --factory-startup -P web/scripts/blender/build_rose_ballroom.py
Append -- --library <unused.blend> to also save the editable interior.
A temporary datablock collection is never linked into the active window's scene.
"""
from contextlib import ExitStack
from math import cos, pi, sin, sqrt, tau
import json
from pathlib import Path
from runpy import run_path
import sys
from types import SimpleNamespace

import bpy
from mathutils import Vector

SOURCE=Path(__file__).resolve()
DEST=SOURCE.parents[2]/'src/world/festival/pinkBallroomData.ts'
P=SimpleNamespace(**run_path(str(SOURCE.with_name('build_rose_palace.py')),run_name='ballroom_tools'))
Form=P.Form
sparkle=P.sparkle

# Linear vertex colours and one byte of finish survive the linked-library bake.
# 0 velvet, 1 alabaster, 2 lacquer, 3 chased gold, 4 enamel, 5 backlit glass, 6 gems.
P.SWATCH.clear()
P.SWATCH.update({
    'ink':('211636',0),'dusk':('372249',0),'umber':('572745',0),
    'wine':('841742',0),'velvet':('ba2664',0),'orchid':('e65390',0),
    'floor':('937897',1),'mauve':('91496b',1),'pink':('de768c',1),
    'apricot':('ffc99e',1),'shell':('fda8b1',1),'pearl':('ffe6d7',1),
    'cream':('ffeecc',1),'lilac':('b97ab1',1),'heather':('786299',1),
    'plum':('522667',2),'navy':('302467',2),'azure':('304a99',2),
    'lacquer':('b12059',2),'rose':('e03e7a',2),'glaze':('235b89',2),
    'bronze':('ac5036',3),'honey':('ffa346',3),'chamfer':('ffda82',3),
    'copper':('d47144',3),'silver':('bacaf8',3),
    'cerulean':('328fdb',4),'violet':('7142bb',4),'sapphire':('3654bd',4),
    'iris':('9958e3',4),'lagoon':('219db1',4),'magenta':('d7368d',4),
    'moon':('ffe6a0',5),'sun':('ffc050',5),'coral':('ff776f',5),
    'peony':('ff69be',5),'ice':('89e3ff',5),'opal':('38dcdb',5),
    'ruby':('fc3861',6),'aqua':('41e2eb',6),'irisgem':('b173ff',6),
})
P.COLOURS.clear()
P.COLOURS.update({name:i for i,name in enumerate(P.SWATCH)})


def pointed(x,y,w,h,rise,n=10):
    """A pointed arch, including the sill. The second half mirrors the first."""
    return [(x-w/2,y),(x+w/2,y)]+[
        (x+w*.5*u,y+h-rise+rise*sqrt(max(0,1-abs(u)))) for u in (1-2*j/n for j in range(n+1))]


def dock(m,x,y,width,height,rise,depth=.048,thick=.21):
    """Stepped surround. Each lip reveals a darker glaze underneath."""
    def edge(t):
        return pointed(x,y+t,width-t*2,height-t*2,rise-t)
    a=edge(0)
    for amount,d,col in ((.25,.119,'bronze'),(.47,.144,'chamfer'),
                         (.68,.079,'honey'),(1.,.021,'ink')):
        b=edge(thick*amount)
        m.trim(a,depth,b,d,col)
        a,depth=b,d
    return a


def ray_cell(m,x,y,z,a,r0,r1,w,col,lead='honey',shine=False):
    """A convex lancet petal, a metal leading and four faceted glass panes."""
    ca,sa=cos(a),sin(a)
    mid=r0+(r1-r0)*.61
    def xy(r,u=0.):
        return (x+r*ca-u*sa,y+r*sa+u*ca)
    def edge(k):
        return [xy(r0+(1-k)*(mid-r0)),xy(mid-.13*(r1-r0),-w*k),
                xy(mid+.15*(r1-r0),-.82*w*k),xy(r1-(1-k)*(r1-mid)),
                xy(mid+.15*(r1-r0),.82*w*k),xy(mid-.13*(r1-r0),w*k)]
    inner=edge(.83)
    m.trim(edge(1.),z,inner,z+.018,lead)
    for i,p in enumerate(inner):
        m.flat(col if i<4 else ('moon' if shine else 'opal'),(*inner[i-1],z+.018),
               (*p,z+.018),(*xy(mid),z+.051))


def cabochon(m,x,y,z,r,col='aqua'):
    m.ring(x,y,z,r,r*.73,.025,'chamfer',8)
    m.panel(P.oval(x,y,.733*r,.733*r,8),z+.025,col,(x,y,z+.093))


def florets(m,x,y,z,r,n=6):
    m.panel(P.oval(x,y,r,r,16),z,'ink')
    m.ring(x,y,z+.006,r,r*.891,.031,'honey',16)
    for j in range(n):
        ray_cell(m,x,y,z+.043,tau*j/n,.093*r,.884*r,.215*r,
                 'peony' if j%2 else 'iris',lead='chamfer',shine=not j%2)
    cabochon(m,x,y,z+.087,r*.233,'sun')


def blade(m,x,y,z,w,h,s):
    """Tripartite glass with a coloured centre, tapering shoulders and gold quarries."""
    rim=pointed(x,y,w,h,w*.84,8)
    aperture=pointed(x,y+.131,w-.262,h-.262,w*.697,8)
    m.trim(rim,z,aperture,z+.04,'chamfer')
    m.panel(aperture,z+.043,'sapphire')
    for j,col in enumerate(('cerulean','violet','iris')):
        base=y+.16+j*(h-1.12)/3
        top=y+.16+(j+1)*(h-1.12)/3-.042
        m.flat(col,(x-w*.39,base,z+.054),(x+w*.39,base,z+.054),
               (x+w*.39,top,z+.054),(x-w*.39,top,z+.054))
    ray_cell(m,x,y,z+.069,pi/2,.38,h-.34,w*.344,'ice' if s else 'peony','honey')
    ray_cell(m,x,y,z+.135,pi/2,1.13,h-.9,w*.172,'lagoon' if s else 'magenta','moon')
    for j in (-1,1):
        m.stripe((x,y+.93),(x+j*w*.376,y+1.91),z+.168,.041,'chamfer')
        m.stripe((x+j*w*.376,y+1.91),(x,y+2.83),z+.169,.041,'chamfer')
    sparkle(m,x,y+1.95,z+.175,w*.144,'moon')


def window_wall():
    """A single eight-metre bay, viewed from the dance floor and the upper loggia."""
    m=Form('Iris lancets')
    for y,h,d,col in ((.29,.56,.279,'dusk'),(.635,.14,.311,'honey'),
                       (.788,.164,.257,'pink'),(4.023,.207,.243,'bronze'),
                       (4.23,.23,.319,'cream'),(4.385,.114,.299,'honey'),
                       (5.31,.242,.216,'mauve'),(5.476,.103,.28,'chamfer'),
                       (14.995,.162,.19,'honey'),(15.305,.48,.263,'pink'),
                       (15.681,.275,.345,'apricot'),(15.89,.151,.33,'chamfer'),
                       (16.286,.631,.198,'plum')):
        m.block(0,y,d*.5,8,h,d,col,ends=False,back=False)
    m.block(0,2.391,.035,8,3.06,.058,'wine',ends=False,back=False)
    for j in (-2,0,2):
        panel=pointed(j,1.039,1.85,2.682,.71,6)
        inset=pointed(j,1.112,1.71,2.528,.651,6)
        m.trim(panel,.08,inset,.125,'honey')
        m.panel(inset,.12,'lacquer')
        ray_cell(m,j,1.318,.136,pi/2,.018,1.992,.445,'rose','bronze')
        sparkle(m,j,2.29,.204,.242,'chamfer')
    main=dock(m,0,5.568,6.29,9.268,3.736,thick=.281)
    m.panel(main,.024,'ink')
    for s in (-1,1):
        blade(m,s*1.344,5.933,.045,2.513,5.865,s>0)
        m.mould(s*3.722,7.866,.083,.52,14.126,.156,'mauve')
        m.mould(s*3.711,7.827,.2,.274,14.112,.135,'shell')
        m.mould(s*3.703,7.91,.266,.081,14.07,.071,'honey')
        for y in (1.,4.738,14.622):
            m.mould(s*3.706,y,.172,.563,.319,.319,'chamfer')
        # The interstices close above the paired lancets.
        m.ray([(s*.002,9.41,.153),(s*.288,10.643,.153),(s*.801,11.49,.153),
               (s*1.352,11.89,.153),(s*1.816,11.93,.153),
               (s*2.187,11.694,.153),(s*2.211,11.372,.153)],.059,'honey',5)
        P.cut_gem(m,s*2.54,12.083,.133,.376,.701,'aqua')
        sparkle(m,s*2.91,13.82,.104,.264)
    florets(m,0,12.411,.074,1.36,6)
    m.mould(0,8.391,.109,.126,5.212,.118,'honey')
    m.mould(0,5.597,.156,6.307,.121,.312,'pearl')
    for i in (-3,-1,1,3):
        P.cut_gem(m,i,16.254,.215,.35,.5,'ruby' if i%3 else 'aqua')
    return m


def pillar():
    """Festoon ring at 8.14. All flared capital stones stay within 1.05 m."""
    m=Form('Aster column')
    m.lathe([(-.111,.943,'dusk'),(.211,.943,'navy'),(.267,.914,'chamfer'),
             (.496,.85,'plum'),(.679,.831,'pink'),(.806,.874,'honey'),
             (.897,.92,'pearl'),(1.022,.898,'bronze'),(1.134,.764,'apricot'),
             (1.26,.703,'shell'),(1.347,.694,'honey'),(1.505,.622,'chamfer')],12,False,False,True)
    m.lathe([(1.482,.602,'pearl'),(2.368,.566,'shell'),(6.334,.503,'pearl'),
             (7.935,.542,'shell'),(8.014,.625,'bronze'),(8.083,.672,'honey'),
             (8.192,.666,'chamfer'),(8.255,.624,'bronze'),(8.502,.642,'pink'),
             (8.616,.747,'apricot'),(8.789,.716,'honey')],16,True)
    for j in range(8):
        with m.at(yaw=tau*j/8):
            m.ray([(0,1.472,.61),(0,2.26,.573),(0,6.334,.512),(0,7.94,.55)],
                  .046,'cream' if j%2 else 'honey',5)
            # A folded acanthus leaf curves up and out below the capital.
            a=(0,8.48,.682)
            b=(-.231,9.18,.714)
            c=(0,9.691,.985)
            d=(.231,9.18,.714)
            e=(0,9.136,.852)
            m.flat('rose',a,e,b)
            m.flat('shell',b,e,c)
            m.flat('chamfer',c,e,d)
            m.flat('apricot',d,e,a)
            m.ray([a,e,c],.029,'honey',4)
            if not j%2:
                P.cut_gem(m,0,.485,.846,.28,.331,'ruby')
                cabochon(m,0,8.409,.656,.121)
                sparkle(m,0,1.873,.613,.164,'honey')
    m.lathe([(8.749,.608,'mauve'),(9.245,.73,'pink'),(9.586,.849,'apricot'),
             (9.743,.924,'bronze'),(9.843,.983,'chamfer'),(9.969,1.023,'pearl'),
             (10.108,1.023,'honey'),(10.19,.886,'mauve')],12,False,True)
    return m


def arc_curve(r,base,rise,n=16):
    return [(r*u,base+rise*sqrt(max(0,1-abs(u)))) for u in (1-2*j/n for j in range(n+1))]


def arcade():
    """Walk beneath the arcades. Their upper balustrades are seen through the arches."""
    m=Form('Gallery arches')
    curve=arc_curve(3.66,10.052,3.617)
    depth=.317
    for (x,y),(u,v) in zip(curve,curve[1:]):
        m.flat('lilac',(x,y,depth),(u,v,depth),(u,v,-depth),(x,y,-depth))
    for s in (-1,1):
        m.block(s*3.83,12.184,0,.34,4.288,.634,'plum',ends=False,lid=False,sole=False)
    for a in (0,pi):
        with m.at(yaw=a):
            for (x,y),(u,v) in zip(curve,curve[1:]):
                m.flat('plum',(x,y,depth),(x,14.356,depth),(u,14.356,depth),(u,v,depth))
            line=curve
            z=depth
            for k,d,col in ((.096,.424,'chamfer'),(.289,.469,'pearl'),
                            (.381,.41,'bronze'),(.505,.461,'honey'),(.633,.329,'rose')):
                next_line=arc_curve(3.66+.5*k,10.052,3.617+k)
                m.trim(next_line,d,line,z,col,close=False)
                line,z=next_line,d
            for s in (-1,1):
                # Tracery and pierced small roses in each spandrel.
                x=s*2.964
                m.ring(x,13.211,.343,.757,.632,.114,'shell',12)
                m.panel(P.oval(x,13.211,.624,.624,12),.39,'ink')
                for i in range(6):
                    ray_cell(m,x,13.211,.407,tau*i/6,.043,.602,.148,'iris','honey')
                cabochon(m,x,13.211,.46,.155,'sun')
                m.ray([(s*.18,14.199,.373),(s*1.88,14.056,.371),
                       (s*2.26,13.879,.365),(s*2.345,13.516,.382)],.043,'chamfer')
            m.mould(0,14.657,.451,7.994,.262,.37,'apricot')
            m.mould(0,14.854,.488,7.996,.122,.241,'honey')
            m.mould(0,16.262,.403,7.987,.163,.258,'honey')
            for j in (-3,-1,1,3):
                m.stripe((j-.92,15.559),(j,16.213),.408,.075,'honey')
                m.stripe((j,16.213),(j+.92,15.559),.408,.075,'honey')
                m.stripe((j+.92,15.559),(j,14.909),.408,.075,'honey')
                m.stripe((j,14.909),(j-.92,15.559),.408,.075,'honey')
                P.cut_gem(m,j,15.557,.438,.454,.749,'ruby' if j<0 else 'aqua')
                sparkle(m,j,18.95,.361,.241,'moon',4)
    # Solid slabs hold an openwork parapet. No horizontal wall cuts the ground floor.
    m.block(0,14.477,0,7.996,.281,.989,'bronze',ends=False)
    m.block(0,14.803,0,7.996,.134,1.17,'pink',ends=False)
    m.block(0,16.214,0,7.996,.195,1.076,'rose',ends=False)
    for i in (-4,-2,0,2):
        m.block(i+.093,15.557,0,.169,1.302,.268,'pink')
    m.block(0,19.361,0,7.998,1.476,.628,'navy',ends=False)
    m.block(0,18.567,0,7.999,.189,.792,'honey',ends=False)
    for j in range(4):
        with m.at(x=-3.+2*j):
            m.block(-.827,17.334,0,.216,2.25,.522,'shell')
            m.block(-.827,18.071,0,.339,.263,.623,'honey')
            for a in (0,pi):
                with m.at(yaw=a):
                    m.trim(arc_curve(1.,17.618,.929,6),.241,
                           arc_curve(.832,17.618,.767,6),.356,'chamfer',close=False)
    return m


def shell():
    """Continuous floor, walls and vault. The open square of the crossing is
    closed by four pendentives tangent to a circular stained-glass dome."""
    m=Form('Star vault')
    m.flat('floor',(-21,0,24),(21,0,24),(21,0,-30),(-21,0,-30))
    def high(u):
        return 20.1+4.32*sqrt(max(0,1-u*u))
    def side(t):
        return 20.1-3.5*t+1.093*sin(pi*t)
    def spring(x):
        # Terminate the ribs inside the plaster cornice, not outside the walls.
        return max(-20.81,min(20.81,x))
    # The four edges use the same angular samples as the radial transition.
    root=[sin(i*tau/48)/cos(i*tau/48) for i in range(-6,7)]
    middle=[(11*u,high(u)) for u in root]
    aisle=[(11+10*i/6,side(i/6)) for i in range(1,7)]
    slope=[(-x,y) for x,y in reversed(aisle)]+middle+aisle
    for end in (-30,24):
        with m.at(z=end,yaw=0 if end<0 else pi):
            for (x,y),(u,v) in zip(slope,slope[1:]):
                m.flat('dusk',(x,0,0),(u,0,0),(u,v,0),(x,y,0))
    for wall in (-21,21):
        with m.at(wall,0,-3,pi/2 if wall<0 else -pi/2):
            m.flat('dusk',(-27,0,0),(27,0,0),(27,16.6,0),(-27,16.6,0))
    for i,((x,y),(u,v)) in enumerate(zip(slope,slope[1:])):
        inner=6<=i<18
        runs=((-30,-21.5),(-21.5,-13),(9,16.5),(16.5,24)) if inner else (
            (-30,-24),(-24,-16),(-16,-8),(-8,0),(0,8),(8,16),(16,24))
        for j,(z0,z1) in enumerate(runs):
            col=('azure','navy','plum','navy')[(i+2*j)%4] if inner else ('plum','navy')[(i+j)%2]
            m.flat(col,(x,y,z0),(u,v,z0),(u,v,z1),(x,y,z1))
            if not i%2:
                m.ray([(spring(x),y-.081,z0),(spring(x),y-.081,z1)],.059,'bronze',4)
    # Folded ribs carry the gold line from shoulder to shoulder.
    for z in (-29.72,-24,-16,-8,0,8,16,23.71):
        strips=[slope[:7],slope[-7:]] if -13<z<9 else [slope]
        for band in strips:
            m.ray([(spring(x),y-.169,z) for x,y in band],.184,'pink',6)
            m.ray([(spring(x),y-.332,z) for x,y in band],.073,'honey',5)
    for s in (-1,1):
        for z in (-24,-16,-8,0,8,16):
            for a in (-1,1):
                m.ray([(spring(s*(11+10*t)),side(t)-.19,z+a*(1 if z!=-24 or a>0 else .75)*sin(pi*t)*3.46)
                       for t in (0,.167,.333,.5,.667,.833,1)],.062,'honey',4)
            for x,k in ((13.27,'chamfer'),(18.76,'honey')):
                y=side((x-11.)/10)
                m.ray([(x*s,y-.079,z-3.56),(x*s,y-.079,z+3.56)],.08,k,5)
    def edge(t):
        a=tau*t/48
        x,z=sin(a),cos(a)
        scale=max(abs(x),abs(z))
        u=x/scale
        return (11*u,high(u),11*z/scale-2)
    def curve(t,r,h):
        a=tau*t/48
        return r*sin(a),h,r*cos(a)-2
    def dome(t,e,lift=0):
        return curve(t,10*cos(e*pi*.5),24.9+7.3*sin(e*pi*.5)-lift)
    for i in range(48):
        a=edge(i)
        b=edge(i+1)
        c=curve(i+1,10,24.9)
        d=curve(i,10,24.9)
        m.flat('navy' if i%2 else 'plum',a,d,c,b)
        if not (i%3):
            m.ray([(a[0],a[1]-.085,a[2]),(d[0],d[1]-.098,d[2])],.108,'honey')
        for j in range(6):
            t,u=j/6,(j+1)/6
            if j==5:
                m.flat('moon' if i%2 else 'sun',dome(i,t),(0,32.2,-2),dome(i+1,t))
                continue
            # A coloured triangular eye is set into every glazing diamond.
            left=dome(i,t)
            right=dome(i+1,t)
            apex=dome(i,u)
            foot=dome(i+1,u)
            middlePt=tuple(sum(row)*.25 for row in zip(left,right,apex,foot))
            col=('iris','sapphire','cerulean','violet','magenta')[(i//2+j)%5]
            facet=('sapphire','lagoon','cerulean','magenta','iris')[(i+j//2)%5]
            for k,(a,b) in enumerate(((left,apex),(apex,foot),(foot,right),(right,left))):
                m.flat(col if k%2 else facet,a,b,middlePt)
        if not i%4:
            m.ray([dome(i,k/6,.147) for k in range(6)],.102,'chamfer',6)
            for sign in (-1,1):
                m.ray([dome(i+sign*v,k/6,.23) for k,v in enumerate((.0,1.37,1.88,1.62,.977,0))],
                      .06,'honey',5)
        elif not i%2:
            m.ray([dome(i,k/6,.107) for k in range(6)],.047,'bronze',4)
    for t,r,col in ((0.,.166,'chamfer'),(1/6,.06,'honey'),(.5,.082,'chamfer'),
                    (5/6,.165,'honey')):
        m.ray([dome(i,t,.147) for i in range(49)],r,col,6)
    # A raised eight-point compass fits inside the central glass eye.
    for j in range(16):
        a=tau*j/16
        b=tau*(j+1)/16
        v=2.42 if not j%2 else 1.243
        w=1.243 if not j%2 else 2.42
        m.flat('peony' if j%2 else 'coral',(0,31.669,-2),
               (w*sin(b),31.817,w*cos(b)-2),(v*sin(a),31.817,v*cos(a)-2))
    return m


def rose_glass():
    """A sixteen-petalled astronomical rose. The metal rings, panes and insets
    are real front-facing relief, independent of transparency or render order."""
    m=Form('Celestial rose')
    m.panel(P.oval(0,0,6.73,6.73,64),.014,'ink')
    prev=6.73
    z=.026
    for r,d,col in ((6.562,.094,'bronze'),(6.394,.212,'apricot'),(6.205,.239,'chamfer'),
                    (6.135,.165,'bronze'),(5.847,.105,'plum'),(5.697,.148,'honey')):
        m.ring(0,0,z,prev,r,d-z,col,64)
        prev,z=r,d
    for j in range(16):
        a=tau*j/16
        b=a+pi/16
        x,y=5.992*cos(b),5.992*sin(b)
        cabochon(m,x,y,.174,.141,'aqua' if j%2 else 'ruby')
        # Blue and rose lancets alternate around the crown.
        ray_cell(m,0,0,.097,a,1.73,5.646,.739,'magenta' if j%2 else 'cerulean',
                 'chamfer',bool(j%2))
        ray_cell(m,0,0,.164,a,2.334,5.01,.36,'peony' if j%2 else 'ice',
                 'sapphire',bool(j%2))
        ray_cell(m,0,0,.079,b,3.38,5.579,.32,'iris' if j%2 else 'lagoon','honey')
        sparkle(m,5.022*cos(b),5.022*sin(b),.181,.172,'moon')
        ray_cell(m,0,0,.19,b,1.621,3.269,.298,'sapphire','honey',True)
        if not j%2:
            sparkle(m,3.556*cos(a),3.556*sin(a),.237,.277,'moon')
    m.ring(0,0,.141,1.934,1.71,.076,'silver',40)
    florets(m,0,0,.159,1.782,8)
    sparkle(m,0,0,.273,.338,'moon',8,.966)
    return m


def end_frame():
    m=Form('Velvet reredos')
    for s in (-1,1):
        for y,h,d,col in ((.259,.517,.236,'plum'),(.624,.209,.313,'honey'),
                           (.984,.458,.279,'pink'),(4.183,.328,.268,'mauve'),
                           (4.416,.166,.333,'chamfer'),(17.273,.269,.21,'bronze'),
                           (17.556,.289,.308,'shell'),(17.84,.198,.338,'honey')):
            m.block(s*8.501,y,d*.5,4.813+d*.4,h,d,col,back=False,sole=y>.3)
        m.mould(s*8.61,2.629,.04,4.151,2.739,.065,'lacquer')
        for j in (7.61,9.58):
            m.trim(pointed(s*j,1.477,1.598,2.285,.757),.083,
                   pointed(s*j,1.584,1.36,2.021,.652),.173,'chamfer')
            ray_cell(m,s*j,1.586,.158,pi/2,.054,1.838,.481,'velvet','bronze')
        blade(m,s*8.59,5.218,.034,3.031,10.86,s>0)
        dock(m,s*8.59,4.823,3.626,11.91,3.019,thick=.273)
        m.mould(s*10.714,9.608,.077,.417,19.206,.139,'pink')
        m.mould(s*10.692,9.608,.207,.153,19.244,.174,'honey')
        m.block(s*6.354,4.494,.111,.444,8.988,.195,'pink',back=False,sole=False)
        m.block(s*6.237,4.49,.228,.135,8.98,.134,'honey',back=False,sole=False)
        # Flaring gold arrises rise to frame the circular light.
        m.ray([(s*6.443,5.059,.208),(s*6.486,7.35,.215),(s*5.879,8.516,.217),
               (s*4.822,9.401,.228),(s*3.193,10.054,.211)],.093,'chamfer',6)
        P.cut_gem(m,s*5.77,9.617,.103,.676,1.29,'irisgem')
        P.cut_gem(m,s*8.61,18.979,.102,.695,1.214,'ruby')
        for x,y,r in ((6.43,20.91,.477),(7.38,20.291,.271),(4.912,22.039,.261)):
            sparkle(m,s*x,y,.069,r,'moon')
        for i in range(4):
            a=pi*.236+i*.164
            ray_cell(m,0,16.35,.055,a if s>0 else pi-a,6.872,7.535,.151,'iris','honey')
    return m


def thresholds():
    m=Form('Gilded doors and throne arch')
    with m.at(z=-30):
        edge=dock(m,0,0,12.26,9.57,4.53,thick=.33)
        m.panel(edge,.026,'wine')
        m.trim(pointed(0,.436,11.334,8.691,4.092,16),.057,
               pointed(0,.597,11.056,8.382,3.93,16),.132,'honey')
        # The dais, curtain and thrones are supplied by the event, leaving
        # this central niche clear to a height of 9.24 metres.
        for j in (-1,1):
            m.mould(j*5.877,2.551,.132,.289,5.101,.262,'shell')
            m.mould(j*5.879,5.136,.171,.731,.353,.342,'chamfer')
            m.ray([(j*5.793,5.196,.174),(j*5.494,6.219,.192),
                   (j*4.736,6.97,.173),(j*2.48,8.47,.169),(0,9.426,.159)],
                  .072,'honey')
    with m.at(z=24,yaw=pi):
        panel=dock(m,0,0,7.181,9.655,3.529,thick=.515)
        m.panel(panel,.032,'bronze')
        m.trim(pointed(0,.513,6.071,8.542,2.97),.051,
               pointed(0,.561,5.821,8.271,2.75),.159,'chamfer')
        for s in (-1,1):
            for j in range(5):
                x=s*(.31+j*.567)
                m.mould(x,2.991,.096,.55,5.73,.088,'honey' if j%2 else 'copper')
            door=pointed(s*1.438,.782,2.332,4.833,1.13)
            inset=pointed(s*1.438,.944,2.019,4.521,.953)
            m.trim(door,.145,inset,.238,'chamfer')
            m.panel(inset,.164,'lacquer')
            ray_cell(m,s*1.438,1.04,.184,pi/2,.031,4.125,.827,'bronze','honey')
            ray_cell(m,s*1.438,1.24,.246,pi/2,.634,3.164,.301,'ruby','chamfer',True)
            m.mould(s*.093,4.213,.148,.173,8.339,.273,'honey')
            m.ring(s*.411,2.365,.221,.203,.125,.087,'chamfer',12)
            for j in range(6):
                cabochon(m,s*2.677,.914+j*.849,.173,.078,'sun')
            m.mould(s*3.81,3.118,.103,.365,6.233,.203,'pearl')
            m.mould(s*3.814,6.167,.141,.771,.331,.281,'honey')
            for k in range(3):
                m.mould(s*(4.119+k*.749),4.65,.072,.667,9.29,.107,
                        ('wine','velvet','wine')[k])
            for j in range(3):
                P.cut_gem(m,s*4.933,2.429+j*2.269,.119,.633,1.237,'aqua' if j%2 else 'ruby')
        m.mould(0,6.004,.108,5.971,.293,.172,'chamfer')
        florets(m,0,7.562,.12,1.081,8)
        for s in (-1,1):
            m.ray([(0,9.751,.166),(s*1.147,9.182,.14),(s*2.774,8.372,.152),
                   (s*3.536,7.172,.171),(s*3.798,6.198,.143)],.113,'chamfer')
    return m


def design():
    def pos(x=0,y=0,z=0,a=0,s=1,h=1,d=1):
        return (x,y,z,a,s,h,d)
    walls=[]
    arches=[]
    pillars=[]
    for s in (-1,1):
        for z,w in ((20,8),(12,8),(4,8),(-4,8),(-12,8),(-20,8),(-27,6)):
            walls.append(pos(s*21,0,z,-s*pi/2,w/8))
        for z,w in ((20,8),(12,8),(4,8),(-4,8),(-12,8),(-23,14)):
            arches.append(pos(s*11,0,z,-s*pi/2,w/8))
        pillars.extend(pos(s*11,0,z) for z in (16,8,0,-8,-16))
        walls.extend((pos(s*16,0,-30,0,1.25),pos(s*16,0,24,pi,1.25)))
    yield shell(),[pos()]
    yield window_wall(),walls
    yield pillar(),pillars
    yield arcade(),arches
    yield end_frame(),[pos(z=-30),pos(z=24,a=pi)]
    yield rose_glass(),[pos(0,16.35,-30),pos(0,16.35,24,pi,.871,.871,1)]
    yield thresholds(),[pos()]


def exhibit(collection,cleanup):
    scene=bpy.data.scenes.new('The Aster Ballroom')
    cleanup.callback(bpy.data.scenes.remove,scene)
    scene.collection.children.link(collection)
    world=bpy.data.worlds.new('Twilight')
    cleanup.callback(bpy.data.worlds.remove,world)
    world.color=(.21,.16,.26)
    scene.world=world
    camera=bpy.data.cameras.new('Threshold')
    cleanup.callback(bpy.data.cameras.remove,camera)
    camera.lens=20
    eye=bpy.data.objects.new('Threshold',camera)
    cleanup.callback(bpy.data.objects.remove,eye,do_unlink=True)
    scene.collection.objects.link(eye)
    eye.location=(0.,-18.,3.08)
    eye.rotation_euler=(Vector((0.,9.,10.61))-eye.location).to_track_quat('-Z','Y').to_euler()
    scene.camera=eye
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
        collection=bpy.data.collections.new('The Aster Ballroom')
        cleanup.callback(bpy.data.collections.remove,collection)
        palette=P.pigments(cleanup)
        for meshData,poses in design():
            mesh=P.expose(meshData,poses,palette,collection,cleanup)
            count,n,encoded,bounds=P.pack(mesh)
            rows.append([meshData.name,count,encoded,poses,bounds])
            triangles+=n*len(poses)
            print(meshData.name,count,n,len(poses),n*len(poses))
        if destination:
            scene=exhibit(collection,cleanup)
            bpy.data.libraries.write(str(destination),{scene},fake_user=True,compress=True)
            with bpy.data.libraries.load(str(destination),link=False) as (saved,_):
                assert len(saved.scenes)==len(saved.cameras)==1 and not saved.lights
                assert len(saved.meshes)==len(rows) and len(saved.objects)==len(collection.objects)+1
                print('Library read back',len(saved.meshes),len(saved.objects),len(saved.materials))
    assert before==tuple(map(len,groups))
    def js(value):
        return json.dumps(value,separators=(',',':'))
    def row(name,count,encoded,poses,bounds):
        body='+\n    '.join(js(encoded[i:i+1024]) for i in range(0,len(encoded),1024))
        return f'  [{js(name)},{count},\n    {body},\n    {js(poses)},{js(bounds)}],\n'
    head='// Generated in Blender by web/scripts/blender/build_rose_ballroom.py.\n'
    head+='// Quantized XYZ, normals, linear RGB, finish, uint16 triangles, poses and bounds.\n'
    head+='export const ballroomParts: [string, number, string, number[][], number[]][] = [\n'
    data=head+''.join(row(*part) for part in rows)+'];\n'
    print('Prepared',len(data),'characters',triangles,'triangles',len(rows),'draws')
    if not DEST.exists() or DEST.read_text(encoding='utf-8')!=data:
        DEST.write_text(data,encoding='utf-8',newline='\n')


if __name__=='__main__':
    library=None
    if '--library' in sys.argv:
        library=sys.argv[sys.argv.index('--library')+1]
    generate(library)
