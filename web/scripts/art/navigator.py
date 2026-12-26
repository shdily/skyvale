"""Reef. The navigator's flying coat, hair, face and twin compasses."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from atelier import bpy, batches, dyes, out, pack, root_dir, star
from math import sin, cos, pi, exp, sqrt
from random import Random
from atelier import (Vector, bind, pivots, sculpt, loft, turn, oval, line, lock)


dyes['reef'].update(hair='#392b2d', streak='#635052', skin='#ffcfb2', iris='#637797',
                     coat='#91c7df',trim='#ecbc68',jewel='#48cfee')
milk,steel,brass,strap,hide = '#fff8e6','#ddd8d2','#b4793c','#85503a','#53322d'
edge,blue,navy = '#3a2525','#5e879f','#31537a'


def part(joint):
    bind(joint, 'reef')


# y, cheek width, depth to back of skull, depth to front of face, temple depth
profile = [
    (.040,.008,.261,.284,.27),(.052,.069,.207,.334,.252),(.078,.122,.102,.375,.191),
    (.132,.179,-.06,.399,.114),(.218,.253,-.209,.427,.056),
    (.281,.312,-.286,.44,.019),(.339,.335,-.345,.444,0),
    (.417,.35,-.397,.437,-.026),(.507,.371,-.417,.458,-.031),
    (.636,.381,-.404,.436,-.013),(.756,.342,-.354,.38,-.004),
    (.857,.253,-.259,.294,.007),(.932,.103,-.096,.157,.03),(.944,.003,.024,.04,.032)
]


def section(y):
    for i in range(1,len(profile)):
        if y <= profile[i][0]:
            break
    a,b,c,d=profile[max(i-2,0)],profile[i-1],profile[i],profile[min(i+1,len(profile)-1)]
    dt=c[0]-b[0]
    t=(y-b[0])/dt
    def sample(n):
        left=dt*(c[n]-a[n])/(c[0]-a[0])
        right=dt*(d[n]-b[n])/(d[0]-b[0])
        return b[n]+(c[n]-b[n])*t*t*(3-2*t)+left*t*(1-t)**2-right*t*t*(1-t)
    return [sample(i) for i in range(1,5)]


def front(x,y):
    w,_,face,side=section(y)
    def hill(a,b,rx,ry):
        return exp(-((abs(x)-a)/rx)**2-((y-b)/ry)**2)
    shape=side+(face-side)*sqrt(max(0,1-abs(x/w)**2.47))
    shape+=.033*hill(.197,.30,.104,.083)-.035*hill(.152,.407,.108,.059)
    shape+=.016*hill(.145,.481,.097,.032)+.024*hill(0,.192,.127,.057)
    shape+=.032*hill(0,.364,.046,.112)+.043*hill(0,.271,.048,.042)
    shape+=.024*hill(.046,.255,.028,.023)-.011*hill(0,.225,.023,.019)
    return shape


def draw(name,path,z,width,color,offset=0,shade=1.):
    line(name,[(x,y-offset,front(x,y)+z,r) for x,y,r in path],width,color,shade)


def patch(name,cx,cy,w,h,z,color,offset=0,shade=1,n=12):
    pts=[(cx,cy-offset,front(cx,cy)+z)]
    for i in range(n):
        x=cx+w*cos(2*pi*i/n)
        y=cy+h*sin(2*pi*i/n)
        pts.append((x,y-offset,front(x,y)+z))
    sculpt(name,pts,[(0,i+1,1+(i+1)%n) for i in range(n)],color,shade=shade)


def gaze(s):
    part('head')
    brow=[(.054,.473,.48),(.084,.488,.93),(.139,.512,1),(.191,.532,.94),
          (.232,.511,.63),(.275,.487,.04)]
    for j in range(5):
        draw('Brow',[(s*(x+.002*j),y+.005*(j-2),r) for x,y,r in brow],
             .005+.0006*j,.0065,'hair',shade=.87+.09*j)
    def lid(u,upper):
        dome=max(0,1-u*u)**.71
        return .400+.014*u+(.056 if upper else -.036)*dome+.006*dome*u
    def surface(u,v):
        return .0065+.019*(1-u*u)*max(0,1-((v-.405)/.056)**2)
    def point(u,v,d):
        x=s*(.151+.096*u)
        return (x,v-.402,front(x,v)+surface(u,v)+d)
    def strip(name,start,end,low,high,depth,paint,cols,rows):
        p=[]
        f=[]
        for i in range(cols+1):
            u=start+(end-start)*i/cols
            a=max(lid(u,False),low(u))
            b=min(lid(u,True),high(u))
            for j in range(rows+1):
                p.append(point(u,a+max(0,b-a)*j/rows,depth))
                k=i*(rows+1)+j
                if i*j:
                    q=(k-rows-2,k-1,k,k-rows-1)
                    f.append(q if s>0 else q[::-1])
        sculpt(name,p,f,paint)
    part('eyes')
    strip('Almond',-1,1,lambda u:.31,lambda u:.49,0,'#fffcf6',32,10)
    for i,(rad,color) in enumerate([(.049,'#252133'),(.043,'iris'),(.024,'#1c2230')]):
        def span(u):
            return sqrt(max(0,rad**2-(u*.096+.011)**2))
        strip('Hazel',(-.011-rad)/.096,(-.011+rad)/.096,lambda u:.408-span(u),
              lambda u:.408+span(u),.0016*(i+1),color,30,9)
    for j in range(13):
        a=(j-6)*.167
        x=s*(.14+.031*sin(a))
        y=.408-.031*cos(a)
        patch('Iris flake',x,y,.002,.004,surface((s*x-.151)/.096,y)+.0034,
              '#82d6ed',.402,.57+.24*cos(j*4),n=6)
    for dx,dy,r,c in [(-.013,.021,.010,'#fffdf4'),(.017,-.008,.003,'#fffcde')]:
        x=s*.14+dx
        y=.408+dy
        patch('Catchlight',x,y,r,r,surface((s*x-.151)/.096,y)+.006,c,.402)
    for top in (True,False):
        path=[]
        for i in range(17):
            u=i/8-1
            y=lid(u,top)
            x,v,z=point(u,y,.003)
            path.append((x,v,z,.16+sin(pi*i/16)**.4*(.96+.24*u)))
        if top:
            path.append((.269*s,.425-.402,front(s*.269,.425)+.006,.02))
        line('Lid',path,.008 if top else .0021,'#382129' if top else '#aa5b45')
    draw('Crease',[(s*(.151+.094*u),lid(u,True)+.019,.95*(1-u*u)+.03)
        for u in [i/6 for i in range(-6,7)]],.004,.003,'#a25a3e',.402)
    part('lids')
    draw('Blink',[(s*x,y,r) for x,y,r in [(.055,.391,.08),(.137,.376,.96),
        (.218,.389,1),(.263,.416,.01)]],.006,.006,'#382129',.402)


def head():
    part('head')
    rings=[]
    for i in range(64):
        y=.040+.904*(i/63)**1.25
        w,back,_,side=section(y)
        row=[]
        for j in range(-40,40):
            a=j*pi/40
            x=w*(.57*sin(a)+.43*a/(pi*.5)) if abs(j)<20 else w*sin(a)
            z=front(x,y) if abs(j)<20 else side+(side-back)*cos(a)
            row.append((x,y,z))
        rings.append(row)
    loft('Navigator',rings,'skin',0)
    rng=Random(146)
    for s in (-1,1):
        part('head')
        oval('Pinna',(s*.356,.354,-.002),(.091,.112,.064),'skin',-s*.53,20,12)
        oval('Concha',(s*.372,.362,.041),(.052,.073,.017),'#cc744e',-s*.51,16)
        line('Helix',[(s*.332,.354,.058,.5),(s*.356,.408,.059,.87),(s*.406,.417,.053,1),
            (s*.419,.371,.053,.71),(s*.37,.292,.052,.17)],.017,'skin')
        line('Antihelix',[(s*.397,.392,.063,.12),(s*.363,.364,.059,.89),
            (s*.366,.336,.064,.06)],.012,'skin')
        if s<0:
            draw('Nose tip',[(-.014,.282,.02),(-.023,.263,.71),(-.009,.247,.25)],
                 .004,.004,'#c37358')
        for j in range(2):
            x=s*rng.uniform(.052,.268)
            y=rng.uniform(.285,.353)-.02*sin(x*15)
            r=rng.uniform(.0012,.0045)
            patch('Freckle',x,y,r*.92,r,.0025,'#d5886c',shade=rng.uniform(.89,1.28),n=6)
        gaze(s)
    part('mouth')
    draw('Smile',[(-.076,.174,.04),(-.049,.177,.83),(.011,.179,1),(.071,.185,.78),
             (.091,.191,.43),(.098,.197,.01)],.008,.0037,'#70302d',.208)


def hair():
    part('head')
    # Sweep the lower cap up from the nape to the temples and part the fringe.
    rings=[]
    for i in range(14):
        ring=[]
        for j in range(32):
            a=j*pi/16
            t=i/13
            low=.23+.135*cos(a)+.23*max(0,cos(a))**2
            v=low+(1.035-low)*t
            f=sqrt(max(.003,1-((v-.547)/.493)**2))
            ring.append((.457*f*sin(a),v,-.042+.543*f*cos(a)))
        rings.append(ring)
    loft('Windswept base',rings,'hair',1,.74)
    fringe=[
        [(-.23,.86,.26,.023),(-.11,.72,.447,.111),(-.095,.547,.492,.121),(-.015,.433,.484,.063),(.059,.389,.437,.002)],
        [(-.084,.894,.359,.024),(.022,.71,.454,.092),(.05,.571,.466,.088),(.145,.508,.46,.006)],
        [(-.041,.808,.423,.02),(.101,.73,.418,.106),(.219,.565,.392,.094),(.337,.486,.337,.071),(.492,.535,.202,.002)],
        [(.051,.864,.33,.019),(.196,.69,.347,.102),(.285,.568,.326,.119),(.413,.496,.238,.073),(.555,.511,.148,.003)],
        [(-.059,.835,.351,.039),(-.212,.709,.398,.088),(-.245,.537,.38,.075),(-.209,.454,.379,.002)],
        [(-.136,.837,.34,.046),(-.29,.675,.324,.125),(-.353,.521,.292,.079),(-.459,.433,.193,.04),(-.556,.47,.115,.002)],
        [(-.093,.864,.238,.08),(-.115,.997,.133,.064),(.043,1.114,.115,.028),(.231,1.111,.029,.014),(.263,1.063,.01,.001)],
        [(-.073,.972,.162,.031),(-.201,1.023,.123,.019),(-.253,1.088,.132,.006),(-.24,1.144,.131,.001)]
    ]
    for j,points in enumerate(fringe):
        lock('Fringe',points,'hair',1+.12*(j%3),.56)
        lock('Contour',[(x+.005,y,z+.48*r,r*.065) for x,y,z,r in points],'streak',1.04,.4)
    rng=Random(34)
    for s in (-1,1):
        # Slender tufts fan away from the side part into the slipstream.
        for j in range(8):
            a=(j+.1)/7
            h=1.011-.548*a
            x=.356+.086*sin(a*pi)
            z=.094+.13*sin(a*pi)-a*.232
            bend=.047*sin(8*a)+s*.025
            k=x+.054+rng.uniform(0,.08)
            drop=.088 if j<3 else .14
            ps=[(.021,.975-.026*j,z-.072,.033),(.187,h+.079,z,.099),
                (x*.91,h-.003,z,.095),(k-.036,h-drop,z-.06,.065),
                (k+.021,h-drop+.021+bend,z-.178,.021),(k+.045,h-drop+.057+bend,z-.23,.001)]
            if j>3: ps=ps[1:]
            lock('Feathered layer',[(s*xx,y,zz,r) for xx,y,zz,r in ps],'hair',.87+.18*(j%3),.83)
            lock('Ridge glint',[(s*(xx+.33*r),y+.47*r,zz+.41*r,r*.041) for xx,y,zz,r in ps],'streak',1,.6)
        for j in range(2):
            x=.248+.044*j
            lock('Temple',[(s*x,.691,.269,.072),(s*(x+.032),.5,.25-.052*j,.071),
                (s*(x+.039),.414,.222-.061*j,.064),
                (s*(x-.013+.017*j),.314+.036*j,.207-.06*j,.002)],'hair',1.18-.072*j,.63)
        lock('Flyaway',[(s*.32,.646,.256,.02),(s*.46,.594,.194,.037),
              (s*.513,.554,.14,.015),(s*.57,.6,.089,.001)],'hair',1.24,.69)
    for j in range(13):
        a=-1.49+j*.246
        def pos(r,y,w,swing=0):
            return (r*sin(a)+swing,y,-.042-r*cos(a),w)
        h=.175+.043*sin(3*j)+.089*abs(a)
        lock('Nape',[pos(.1,.96,.05),pos(.45,.78,.12),pos(.535,.49,.108),
             pos(.465,h+.045,.082,.05),pos(.505,h+.042,.002,.11)],
             'hair',.96+.118*(j%3),.69,(sin(a),0,-cos(a)))


def goggles():
    # Rear leather strap and paired metal frames fitted around the brow.
    part('head')
    turn('Goggle strap',[(.578,.468,.56),(.584,.487,.58),(.691,.49,.571),(.697,.466,.556)],hide,
         36,1,warp=lambda p,a:(p[0],p[1]+.082*cos(a),p[2]-.045))
    for s in (-1,1):
        def at(u,v,z=0):
            x=.193+u
            return (s*x,.743+v-.235*u,.629-.515*x-.33*v+z)
        def ring(w,h,z):
            def sq(q): return (1 if q>=0 else -1)*abs(q)**.69
            return [at(w*sq(cos(i*pi/12)),h*s*sq(sin(i*pi/12)),z) for i in range(24)]
        loft('Leather eyecup',[ring(.157,.13,-.07),ring(.187,.145,-.048),ring(.185,.14,.003),ring(.166,.121,.011)],edge)
        loft('Silver rim',[ring(.18,.137,.007),ring(.178,.134,.043),ring(.146,.110,.046),ring(.144,.102,.027)],steel,1)
        loft('Rubber gasket',[ring(.155,.115,.029),ring(.15,.110,.044),ring(.137,.104,.045)],'#463d41',0)
        for j,col in enumerate(['#486786','#6189aa','#80b4d0','#98cae2']):
            f=1-j*.25
            loft('Lens bevel',[ring(.145*f,.106*f,.047+.005*j),
                ring(.145*(f-.25),.106*(f-.25),.052+.005*j)],col,0,close=False)
        line('Lens reflection',[(*at(-.049,-.056,.074),.18),(*at(-.039,.022,.079),1),
            (*at(-.017,.093,.06),1.7)],.011,'#ecffff')
        line('Shine',[(*at(-.088,.057,.064),.18),(*at(-.027,.073,.073),1),
            (*at(.074,.06,.071),.27)],.0037,'#fbfdff')
        for j in range(3):
            x=.376+j*.044
            z=.411-.069*j
            line('Temple link',[(s*x,.575,z),(s*x,.713,z-.023)],.016,steel if j!=1 else '#837670')
    for h in [.69,.77]:
        line('Bridge',[(-.06,h,.6),(0,h+.018,.613),(.06,h,.6)],.023,steel)


def dial(cx,cy,cz,r):
    """Cast bronze rim, inset rose, rivets and domed stone."""
    def at(x,y,z): return (cx+x*r,cy+y*r,cz+z*r)
    def edge_at(rad,z):
        return [at(rad*cos(pi*j/16),rad*sin(pi*j/16),z) for j in range(32)]
    loft('Machined bezel',[edge_at(.92,-.22),edge_at(1,0),edge_at(.93,.19),edge_at(.90,.23)],brass)
    loft('Chamfer',[edge_at(.975,.12),edge_at(.95,.24),edge_at(.78,.23)],'trim',0)
    loft('Dial',[edge_at(.8,.22),edge_at(.78,.25)],edge,0)
    star(at(0,0,.262),.748*r,brass,8)
    star(at(0,0,.294),.828*r,'trim',4)
    for i in range(16):
        a=i*pi/8
        oval('Index',at(.887*sin(a),.887*cos(a),.243),(.022*r,.022*r,.021*r),hide,0,6,4)
    oval('Gem mount',at(0,0,.51),(.311*r,.311*r,.098*r),brass,0,18)
    oval('Sky glass',at(0,0,.57),(.224*r,.224*r,.16*r),'jewel')
    oval('Glint',at(-.071,.08,.72),(.07*r,.07*r,.014*r),milk,0,8,4)


def buckles(x,y,z,w,h,tilt=0):
    def point(u,v):
        return (x+u*w*cos(tilt)-v*h*sin(tilt),y+v*h*cos(tilt)+u*w*sin(tilt),z)
    path=[point(u,v) for u,v in [(-1,-.78),(-.81,-1),(.81,-1),(1,-.78),
         (1,.78),(.81,1),(-.81,1),(-1,.78)]]
    line('Forged buckle',path,.0039,steel,loops=True)
    line('Tang',[point(-.21,0),point(1,0)],.0028,steel)


def strip(name,path,width,paint,axis=(0,0,1),border=None):
    rings=[]
    for i,p in enumerate(path):
        t=(Vector(path[min(len(path)-1,i+1)])-Vector(path[max(0,i-1)])).normalized()
        u=t.cross(Vector(axis)).normalized()
        v=t.cross(u)
        rings.append([Vector(p)+u*x*width+v*y*.004 for x,y in
                 [(-1,-1),(1,-1),(1,1),(-1,1)]])
    loft(name,rings,paint,0)
    if border:
        for k in [0,1]:
            line('Edge piping',[tuple(row[k]) for row in rings],.0022,border)


def folds(p,a):
    x,y,z=p
    f=1+.017*sin(9*a+y*19)+.028*cos(6*a-y*16)
    return x*f,y+.004*sin(a*5+y*8),z*f


def torso():
    part('chest')
    turn('Neck',[(.154,.077,.08),(.24,.061,.069),(.346,.062,.066)],'skin')
    turn('Flight coat',[(-.186,.168,.137),(-.116,.186,.148),(-.076,.17,.143),
         (.017,.203,.157),(.113,.237,.142),(.167,.218,.119),(.21,.079,.079)],'coat',28,1,warp=folds)
    turn('Ribbing',[(-.184,.159,.137),(-.183,.177,.144),(-.15,.18,.147),(-.146,.176,.146)],blue,24)
    # Shirt and geometric inlaid chevrons follow the garment surface.
    strip('Shirt placket',[(0,-.199,.136),(0,-.176,.151),(0,-.082,.156),(0,.02,.161),
        (0,.124,.148),(0,.17,.111)],.066,milk,border=blue)
    for s in [-1,1]:
        strip('Cream chevron',[(s*.063,.05,.15),(s*.118,-.02,.134),
              (s*.158,-.064,.096),(s*.185,-.081,.011)],.021,milk,border=blue)
        path=[(-s*.18,-.124,.028),(-s*.138,-.096,.113),(-s*.104,-.068,.156),
              (0,.033,.177),(s*.109,.106,.146),(s*.169,.157,.102),(s*.203,.177,.067)]
        strip('Harness',path,.023,strap,border=hide)
        path=[(x,y,-.91*z) for x,y,z in path]
        strip('Rear harness',path,.024,strap,border=hide)
        buckles(-s*.108,-.071,.162,.028,.016,s*.77)
        oval('Rivet',(s*.132,.124,.137),(.006,.006,.004),steel,0,8,5)
    dial(0,.036,.185,.069)
    lock('Feather',[(.006,-.022,.195,.006),(-.003,-.053,.196,.014),
         (-.013,-.077,.19,.011),(-.021,-.102,.178,.001)],milk,1,.41)
    line('Quill',[(.005,-.021,.198),(-.003,-.055,.203),(-.02,-.102,.182)],.0019,brass)
    # Turned shearling around a pair of rolled striped scarf folds.
    turn('Shearling hood',[(.105,.121,.102),(.142,.196,.158),(.269,.18,.179),(.268,.141,.143)],
         milk,28,1,warp=lambda p,a:(p[0],p[1]-.06*cos(a),p[2]-.023))
    for j in range(2):
        for i in range(20):
            rings=[]
            for k in reversed(range(4)):
                a=pi*(i+k/3+j*.63)/10
                rings.append([((.127+.033*cos(t))*sin(a),
                    .223+.046*j-.01*cos(a)+.041*sin(t)+.022*sin(a+.75*j),
                    (.127+.033*cos(t))*cos(a)+.006) for t in [pi*n/5 for n in range(10)]])
            loft('Rolled scarf',rings,milk if i%2 else 'coat',0,1-.09*j)
    part('scarf')
    for side in [0,1]:
        def centre(t): return (-.035-.471*t,.022+.049*sin(6.3*t+side)+(.111-.196*side)*t,-(.25+.22*side)*t)
        def band(t):
            x,y,z=centre(t)
            tilt=.33*cos(t*7)+.72*t-.19
            return [(x,y+h*cos(tilt)-d*sin(tilt),z+h*sin(tilt)+d*cos(tilt))
                   for h,d in [(-.039,-.003),(-.039,.003),(.039,.003),(.039,-.003)]]
        for i in range(10):
            loft('Wind ribbon',[band((i+j/3)/10) for j in range(4)],milk if i%2 else 'coat',0,close=False)
        x,y,z=centre(1)
        for j in range(-3,4):
            line('Tassel',[(x,y+j*.008,z+j*.009),(x-.028,y+j*.009-.01,z+j*.011-.025),(x-.051+.007*cos(j*4),y+j*.011-.022,z+j*.014-.03)],.0046,milk)
    part('hips')
    turn('Canvas waist',[(-.091,.169,.11),(-.062,.179,.129),(.032,.179,.134),(.118,.157,.14),(.144,.167,.135)],milk,24)
    for y,s in [(.08,0),(.031,.25),(.023,-.25)]:
        turn('Belt',[(-.024,.172,.143),(-.022,.185,.15),(.023,.185,.15),(.024,.172,.143)],strap if s else hide,
             24,1,warp=lambda p,a:(p[0],p[1]+y+s*p[0],p[2]))
    buckles(0,.08,.153,.031,.023)
    # Aether reservoir hanging beside the belt.
    x,y,z=-.182,-.009,.114
    oval('Canister',(x,y,z),(.069,.074,.062),'jewel',0,20,12)
    for a in [0,pi/2]:
        line('Cage',[(x+.071*cos(u)*cos(a),y+.075*cos(u)*sin(a),z+.065*sin(u))
             for u in [j*pi/6 for j in range(12)]],.0046,brass,loops=True)
    line('Supply hose',[(x,y+.064,z),(x+.011,.112,.132),(-.122,.109,.128),(-.104,.062,.139)],.008,brass)
    oval('Valve',(x,y+.067,z),(.031,.024,.03),brass)
    oval('Glint',(x-.02,y+.024,z+.057),(.009,.013,.004),milk)


def arm(s,side):
    part('upper_arm_'+side)
    turn('Flight sleeve',[(-.31,.079,.079),(-.282,.096,.104),(-.24,.11,.106),
        (-.211,.088,.098),(-.12,.09,.094),(-.024,.109,.117),(.026,.096,.101),(.054,.069,.072)],
        'coat',20,1,warp=folds)
    turn('Shoulder guard',[(-.074,.108,.12),(-.053,.124,.13),(.014,.104,.113),
        (.079,.078,.067),(.087,.014,.015)],milk,20,1,warp=lambda p,a:(p[0],p[1]-.047*s*sin(a),p[2]))
    turn('Guard edge',[(-.074,.108,.12),(-.074,.12,.127),(-.065,.119,.128),(-.062,.108,.12)],
         steel,20,1,warp=lambda p,a:(p[0],p[1]-.047*s*sin(a),p[2]))
    for j in [0,1]:
        oval('Stud',(.034*s+.046*j*s,-.056-.02*j,.116-.028*j),(.007,.007,.005),steel,0,8,5)
    strip('Pilot insignia',[(s*.039,-.152,.083),(s*.088,-.166,.047),(s*.094,-.177,-.026)],
          .019,navy,border=blue)
    part('forearm_'+side)
    turn('Gathered cuff',[(-.133,.063,.07),(-.109,.078,.074),(-.088,.085,.088),
        (-.061,.099,.094),(-.039,.106,.108),(.017,.087,.098),(.046,.076,.084)],'coat',18,1,warp=folds)
    turn('Gauntlet',[(-.286,.05,.053),(-.243,.047,.051),(-.197,.053,.062),
        (-.129,.069,.071),(-.092,.082,.082),(-.087,.081,.079)],strap)
    for y,r in [(-.233,.056),(-.138,.072)]:
        turn('Wristband',[(y-.017,r,r),(y-.014,r+.005,r+.005),(y+.014,r+.009,r+.009),
            (y+.017,r+.003,r+.003)],hide)
        buckles(s*.012,y,r+.005,.023,.012,s*.15)
    part('hand_'+side)
    oval('Glove',(0,-.036,0),(.047,.074,.059),hide,0,14,10)
    for j in range(4):
        z=(j-1.5)*.024
        y=-.118+.008*(j-1.6)**2
        lock('Finger',[(s*.009,-.048,z,.019),(s*.009,-.091,z,.016),(-s*.013,y,z,.014),
             (-s*.031,y-.003,z,.004)],'skin',1,.94)
        oval('Knuckle',(s*.017,-.077+.003*(j-1.5)**2,z),(.024,.021,.014),hide,0,9,5)
    lock('Thumb',[(-s*.024,-.025,.029,.024),(-s*.042,-.057,.061,.021),
         (-s*.031,-.082,.062,.019),(-s*.024,-.088,.05,.003)],'skin',1,.92)
    if s>0:
        part('trail_sabre')
        dial(0,.048,.089,.112)
        for q in [-1,1]:
            lock('Compass wing',[(q*.085,.042,.09,.036),(q*.147,.053,.089,.032),
                (q*.219,.081,.081,.002)],'trim',1,.4)
            lock('Enamel',[(q*.093,.046,.107,.029),(q*.143,.052,.102,.025),
                (q*.207,.078,.09,.002)],milk,1,.32)
        line('Grip',[(0,.06,.069),(0,0,-.007),(0,-.065,.035),(0,-.13,.038)],.014,hide)
        oval('Grip cap',(0,-.13,.038),(.022,.022,.02),'trim')


def leg(s,side):
    part('upper_leg_'+side)
    turn('Knee',[(-.493,.047,.048),(-.432,.063,.07),(-.317,.072,.082),
            (-.203,.073,.078)],'skin')
    turn('Canvas shorts',[(-.316,.104,.104),(-.301,.112,.131),(-.202,.11,.138),
         (-.086,.107,.134,.002*-s),(-.021,.115,.124,-s*.042),(.069,.097,.094,-s*.065)],
          milk,24,1,warp=folds)
    turn('Shorts panel',[(-.301,.049,.129,s*.068),(-.267,.063,.137,s*.058),
        (-.125,.068,.139,s*.042),(-.033,.059,.118,s*.015),(.035,.059,.073,-s*.021)],'coat',18)
    turn('Turnup',[(-.321,.095,.117),(-.319,.113,.127),(-.31,.119,.14),
        (-.238,.117,.144),(-.235,.112,.141),(-.231,.088,.113)],blue,22,1,
        warp=lambda p,a:(p[0],p[1]-.023*cos(a),p[2]))
    strip('Cargo tab',[(s*.068,-.217,.11),(s*.069,-.27,.122),(s*.067,-.33,.121)],.026,'coat',border=blue)
    oval('Snap',(s*.066,-.253,.128),(.008,.008,.006),steel,0,8,5)
    part('shin_'+side)
    turn('Calf',[(-.291,.039,.045),(-.19,.052,.061,0,-.008),(-.109,.065,.073,0,-.012),
            (-.067,.062,.07),(-.001,.063,.067),(.051,.054,.058)],'skin')
    turn('Boot shaft',[(-.459,.064,.078),(-.396,.069,.082),(-.357,.058,.058),(-.336,.075,.081),
        (-.316,.059,.063),(-.233,.069,.08),(-.147,.088,.102),(-.128,.084,.098)],hide,18,1,warp=folds)
    turn('Upper cuff',[(-.211,.076,.091),(-.202,.087,.101),(-.171,.091,.104),(-.163,.086,.098)],
         strap,18,1,warp=lambda p,a:(p[0],p[1]+.016*cos(a),p[2]))
    buckles(.047*s,-.176,.088,.017,.021)
    part('ankle_'+side)
    for name,a,b,w,d,z,col in [('Heel',-.1,-.074,.073,.083,-.019,edge),('Outsole',-.10,-.075,.081,.154,.061,edge)]:
        turn(name,[(a,w*.85,d*.88,0,z),(a,w,d,0,z),(b,w,d,0,z),(b,w*.99,d*.99,0,z)],col,20)
    turn('Walking boots',[(-.087,.073,.148,0,.06),(-.07,.079,.153,0,.061),
         (-.041,.078,.149,0,.059),(-.014,.071,.143,0,.061),
         (.005,.071,.113,0,.018),(.061,.066,.079,0,0)],strap,20)
    line('Toe seam',[(-.062,-.07,.148),(-.046,-.014,.142),(0,-.008,.142),(.046,-.014,.142),(.062,-.07,.148)],.0026,hide)
    turn('Boot strap',[(-.003,.074,.102,0,.018),(.008,.079,.097,0,.014),(.027,.078,.091,0,.01)],
         hide,16,1,warp=lambda p,a:(p[0],p[1]-.017*sin(a),p[2]))


if __name__ == '__main__':
    head()
    hair()
    goggles()
    torso()
    for s,side in [(-1,'l'),(1,'r')]:
        arm(s,side)
        leg(s,side)
    pivots['reef','head'].scale=(.39,.39,.39)
    pivots['reef','lids'].hide_set(True)
    for obj,_ in batches['reef_lids']:
        obj.hide_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'navigator.blend'),compress=True)
    pack(root_dir/'src/world/nodes/art/navigator.mesh.json',batches,indirect=True)
