"""Xingche, a lunar sentinel. Local coordinates in metres except the head."""
import sys
from pathlib import Path
from math import sin, cos, sqrt, pi, exp
from random import Random
sys.path.insert(0, str(Path(__file__).parent))
from atelier import (bpy, Vector, root_dir, out, pivots, bind, batches, pack,
                     loft, turn, oval, sculpt, line, star, lock)


def part(joint):
    bind(joint, 'dusk')


# Shared animatable face layout, narrower mandible and a softer nose bridge.
profile = [
    (.04,.004,.25,.289,.27),(.052,.062,.212,.33,.24),(.078,.127,.104,.368,.19),
    (.132,.192,-.06,.396,.119),(.218,.267,-.209,.419,.056),
    (.281,.311,-.286,.433,.019),(.339,.341,-.345,.435,0),
    (.417,.358,-.397,.437,-.026),(.507,.373,-.417,.452,-.031),
    (.636,.381,-.404,.436,-.013),(.756,.342,-.354,.38,-.004),
    (.857,.253,-.259,.294,.007),(.932,.103,-.096,.157,.03),(.944,.003,.024,.04,.032)
]


def section(y):
    for i in range(1,len(profile)):
        if y <= profile[i][0]:
            break
    a,b,c,d=profile[max(i-2,0)],profile[i-1],profile[i],profile[min(i+1,len(profile)-1)]
    t=(y-b[0])/(c[0]-b[0])
    def sample(n):
        left=(c[0]-b[0])*(c[n]-a[n])/(c[0]-a[0])
        right=(c[0]-b[0])*(d[n]-b[n])/(d[0]-b[0])
        return b[n]+(c[n]-b[n])*t*t*(3-2*t)+left*t*(1-t)**2-right*t*t*(1-t)
    return [sample(i) for i in range(1,5)]


def front(x,y):
    w,_,face,side=section(y)
    def hill(a,b,rx,ry):
        return exp(-((abs(x)-a)/rx)**2-((y-b)/ry)**2)
    shape=side+(face-side)*sqrt(max(0,1-abs(x/w)**2.56))
    shape+=.027*hill(.197,.30,.12,.083)-.033*hill(.152,.407,.108,.064)
    shape+=.014*hill(.145,.49,.097,.032)+.018*hill(0,.192,.127,.057)
    shape+=.034*hill(0,.364,.046,.112)+.056*hill(0,.271,.047,.043)
    shape+=.017*hill(.041,.255,.025,.022)-.009*hill(0,.225,.023,.019)
    return shape


def draw(name,path,z,width,color,offset=0,shade=1.):
    line(name,[(x,y-offset,front(x,y)+z,r) for x,y,r in path],width,color,shade)


def face():
    part('head')
    rings=[]
    for i in range(65):
        y=.040+.904*(i/64)**1.25
        w,back,_,side=section(y)
        row=[]
        for j in range(-40,40):
            a=j*pi/40
            x=w*(.57*sin(a)+.43*j/20) if abs(j)<20 else w*sin(a)
            z=front(x,y) if abs(j)<20 else side+(side-back)*cos(a)
            row.append((x,y,z))
        rings.append(row)
    loft('Xingche',rings,'skin',0)
    for s in (-1,1):
        part('head')
        oval('Ear',(s*.354,.354,.012),(.092,.115,.064),'skin',-s*.51,18,12)
        oval('Concha',(s*.372,.362,.062),(.055,.078,.021),'#d99083',-s*.51)
        line('Helix',[(s*.332,.354,.065,.5),(s*.356,.41,.078,.87),(s*.406,.417,.073,1),
            (s*.419,.371,.073,.71),(s*.37,.292,.067,.17)],.017,'skin')
        draw('Nostril',[(s*.014,.249,.04),(s*.037,.253,.82),(s*.047,.25,.02)],.004,.005,'#c27872')
        draw('Brow',[(s*x,y,r) for x,y,r in [(.051,.483,.16),(.124,.506,.92),
             (.195,.526,1),(.241,.523,.67),(.281,.494,.03)]],.005,.012,'hair')
        gaze(s)
        part('head')
        oval('Pearl',(s*.379,.264,.078),(.020,.022,.022),'trim')
        line('Pendant',[(s*.379,.26,.078),(s*.394,.186,.092),(s*.39,.136,.111)],.005,'trim')
        star((s*.39,.131,.111),.051,'trim')
        star((s*.39,.128,.132),.020,'jewel')
    part('mouth')
    path=[(-.092,.181,.05),(-.061,.182,.64),(-.023,.184,1),(0,.183,.86),(.022,.184,1),
          (.069,.182,.63),(.097,.185,.02)]
    draw('Rose',[(x,y+.006*r,r) for x,y,r in path],.006,.010,'#cd6371',.208)
    draw('Petal',[(x,y-.008*r,r*r) for x,y,r in path],.008,.013,'#f49894',.208)
    draw('Smile',path,.017,.0038,'#97394c',.208)
    draw('Lip light',[(-.033,.172,.02),(-.019,.17,.94),(.019,.172,.01)],.020,.0025,'#ffded9',.208)


def gaze(s):
    part('eyes')
    def lid(u,top):
        return .398+.019*u+(.055 if top else -.041)*max(0,1-u*u)**.73
    def point(u,v,d):
        x=s*(.154+.101*u)
        depth=.008+.021*(1-u*u)*max(0,1-((v-.4)/.069)**2)
        return (x,v-.402,front(x,v)+depth+d)
    for k,(rad,color) in enumerate([(0,'#fff4f2'),(.052,'#311733'),(.047,'iris'),(.024,'#21132f')]):
        p=[]
        f=[]
        for i in range(31):
            u=(i/15-1) if not rad else ((i/15-1)*rad-.01)/.105
            r=sqrt(max(0,rad**2-(u*.105+.01)**2))
            a=max(lid(u,False),.41-r) if rad else lid(u,False)
            b=min(lid(u,True),.41+r) if rad else lid(u,True)
            for j in range(10):
                p.append(point(u,a+max(0,b-a)*j/9,.0018*k))
                q=len(p)-1
                if i*j:
                    t=(q-11,q-1,q,q-10)
                    f.append(t if s>0 else t[::-1])
        sculpt('Iris',p,f,color)
    for i in range(-5,6):
        a=.197*i
        x,y,z=point((.038*sin(a)-.01)/.105,.41-.037*cos(a),.0045)
        oval('Firefly',(x,y,z),(.0025,.0052,.0012),'#df9bfc',s*a,6,4,.68+.21*cos(i*4))
    for dx,dy,r in [(-.018,.02,.011),(.022,-.012,.004),(-.028,.009,.003)]:
        oval('Catchlight',point((s*dx-.01)/.105,.41+dy,.008),(r,r,r*.45),'#fffbff')
    for upper in [True,False]:
        path=[]
        for i in range(17):
            u=i/8-1
            path.append((*point(u,lid(u,upper),.005),.17+sin(pi*i/16)**.49*(.99+.49*u)))
        if upper:
            path[-1]=(*path[-1][:3],.77)
            path.append((s*.29,.046,front(.29,.448)+.01,.01))
        line('Eyeliner',path,.009 if upper else .0035,'#231427' if upper else '#994951')
    for i in range(3):
        u=.65+.13*i
        x,y,z=point(u,lid(u,True),.005)
        line('Lash',[(x,y,z,1),(x+s*.013,y+.008,z+.002,.8),(x+s*.024,y+.032,z+.01,.01)],.005,'#291123')
    draw('Crease',[(s*(.154+.101*u),lid(u,True)+.016,.8*(1-u*u)+.04)
         for u in [i/6 for i in range(-6,7)]],.004,.003,'#b66872',.402)
    part('lids')
    draw('Blink',[(s*x,y,r) for x,y,r in [(.055,.391,.08),(.14,.373,.95),
        (.225,.389,1),(.282,.419,.01)]],.008,.0065,'#281328',.402)


def crescent(p,r,rot=0,color='trim',frame=None):
    # Convex cross-sections along an asymmetric arc, with narrow polished bevels.
    rows=[]
    for i in range(23):
        t=i/22
        a=rot+(t-.5)*4.51
        w=.012+.23*sin(pi*t)**1.28
        row=[]
        for j in range(8):
            u=-pi*j/4
            d=r*(1-w+w*cos(u))
            q=Vector(p)+Vector((d*sin(a),-d*cos(a),.73*w*r*sin(u)))
            row.append(frame(*q) if frame else q)
        rows.append(row)
    loft('Crescent',rows,color,0)


def hair():
    part('head')
    rings=[]
    for i in range(24):
        ring=[]
        for j in range(52):
            a=2*pi*j/52
            # Trim the front hairline above the lashes. Gather the nape under the knot.
            phi=(i/23)*(pi*.5-.002)+(1-i/23)*(-.57+.92*cos(a))
            ring.append((.433*sin(a)*cos(phi),.561+.466*sin(phi),.499*cos(a)*cos(phi)-.034))
        rings.append(ring)
    loft('Silk crown',rings,'hair',0)
    for s in [-1,1]:
        for i in range(6):
            a=i/5
            x=.034+a*.25
            # Start the part off-centre, sweep the long fringe across the
            # temple and separate a thin strand over the bridge of the nose.
            dx=-.067
            flare=(.16+.044*s)*sin(a*pi*.84)
            tip=.428+.084*sin(a*pi*1.8)+.014*s+.025*cos(i*8+s)
            lock('Layered fringe',[
                (dx+s*x*.48,.975-.046*a,.146-.08*a,.056),
                (dx+s*(x-.03),.907,.361-.138*a,.111),
                (dx+s*(x+.009+flare*.32),.752-.041*a,.481-.101*a,.111),
                (dx+s*(x+.046+flare*.72),.627-.052*a,.505-.213*a,.076),
                (dx+s*(x+.039+flare),.53+.024*cos(i+s),.497-.267*a,.042),
                (dx+s*(x+.036+flare*1.17),tip,.469-.384*a,.001)
            ],'hair',.91+.18*(i%3),.47,sub=2)
            line('Strand',[(dx+s*x*.49,.969-.04*a,.193-.06*a,.03),
                (dx+s*x*.76,.895,.411-.125*a,.72),
                (dx+s*(x+.019+flare*.44),.711,.524-.149*a,.74),
                (dx+s*(x+.047+flare*.85),.602,.53-.256*a,.36),
                (dx+s*(x+.036+flare*1.17),tip,.469-.384*a,.01)],.0045,'streak',.69)
        for i in range(7):
            a=i/6
            lock('Swept temple',[(s*.16,.974-.045*a,.075,.052),(s*.359,.829,.187-.331*a,.112),
                (s*(.463-.049*a),.586-.18*a,.096-.342*a,.098),
                (s*.386,.424-.184*a,-.218-.103*a,.101),
                (s*.192,.479-.118*a,-.476,.092),(.085,.806,-.432,.03)],'hair',.91+.12*(i%3),.68,(s,0,.2))
        for i in range(3):
            a=i/2
            lock('Tress',[(s*.302,.684,.314,.082),(s*.369,.508,.212,.068),
                (s*.342,.276,.183,.056),(s*(.37+.04*a),.135,.244,.041),
                (s*(.412+.079*a),-.032-.19*a,.37,.032),
                (s*(.455+.042*a),-.214-.16*a,.435,.018),(s*.356,-.354-.11*a,.424,.001)],'hair',1+.15*i)
        for i in range(3):
            a=i/2
            line('Flyaway',[(s*.053,.978,.236,.1),(s*(.292+.136*a),.85,.394-.137*a,.82),
                 (s*(.418+.08*a),.534,.31-.11*a,.62),(s*(.41+.17*a),.342-.08*a,.247,.44),
                 (s*(.489+.19*a),.382-.11*a,.27,.02)],.004,'streak',.77+i*.05)
    oval('Hair tie',(.08,.803,-.339),(.207,.232,.232),'hair')
    crescent((.447,.823,.32),.171,-.93)
    star((.481,.859,.341),.079,'jewel',5)
    for k in range(2):
        line('Hair chain',[(.263,.737,.445),(.381,.668-k*.064,.362),(.474,.73-k*.042,.31),
             (.489,.782,.316)],.0048,'trim')
    star((.271,.729,.451),.058,'trim')
    star((.451,.622,.318),.041,'trim')
    part('ponytail')
    for i in range(10):
        a=2*pi*i/10
        x,z=sin(a),cos(a)
        sway=.46*sin(2*a+.91)
        lock('High ponytail',[(.075,.184,.151,.105),(.12+.13*x,.535+.109*z,-.029,.184),
            (.211+.202*x,.576+.117*z,-.441,.17),
            (.363+.23*x,.224,-.764+.213*z,.18),
            (.417+.263*x,-.215,-.872+.204*z,.178),
            (.289+.31*x,-.734,-.932+.23*z,.17),
            (.019+.34*x,-1.097,-1.008+.249*z,.145),
            (-.449+.56*x,-1.407+sway,-1.046+.29*z,.113),
            (-.819+.654*x,-1.74+sway,-.965+.26*z,.055),
            (-1.33+.70*x,-1.461+sway,-.824+.24*z,.002)],
            'hair' if i%5!=3 else 'streak',.86+.12*(i%4) if i%5!=3 else .57,.75,sub=2)
    for i in range(4):
        a=i/3
        line('Comet strands',[(.08,.183,.08,.1),(.235+.05*a,.653+.114*a,-.364,1),
             (.531+.172*a,.12,-.988,.93),(.76+.182*a,-.656-.11*a,-1.09,.72),
             (.321+.353*a,-1.103-.164*a,-1.26,.4),(-.043+.182*a,-1.017-.173*a,-1.15,.02)],.005,'streak')


def body():
    part('chest')
    turn('Neck',[(-.04,.101,.091),(.147,.104,.081),(.217,.061,.061),(.311,.067,.063),(.363,.084,.074,0,.018)],'skin')
    turn('Shoulders',[(-.104,.14,.11),(.038,.217,.128,0,.016),(.116,.244,.111),(.143,.227,.095),(.185,.1,.087),(.213,.065,.058)],'skin',24)
    turn('Doublet',[(-.283,.17,.129),(-.231,.157,.122),(-.167,.144,.119),
          (-.079,.17,.13),(-.022,.209,.151,0,.014),(.021,.216,.156,0,.018),
          (.069,.222,.133,0,.017),(.096,.207,.107,0,.009),(.097,.194,.103)],'coat',32,
          warp=lambda p,a:(p[0],p[1]-.055*max(0,cos(a))**19*max(0,p[1]*11),p[2]))
    for s in [-1,1]:
        def pts(rows): return [(s*x,y,z,*extra) for x,y,z,*extra in rows]
        line('Collar seam',pts([(0,.036,.17),(.060,.076,.15),(.135,.083,.122),(.196,.074,.082),(.211,.065,.023)]),.007,'trim')
        line('Cuirass rib',pts([(.047,.037,.175),(.068,-.009,.163),(.117,-.058,.125),(.146,-.102,.062),
              (.148,-.17,.03),(.155,-.231,.024)]),.009,'trim',.72)
        lock('Silver corset',pts([(.007,-.005,.174,.015),(.056,-.048,.155,.043),(.090,-.091,.117,.052),
             (.089,-.144,.099,.042),(.114,-.223,.094,.002)]),'trim',.58,.3)
        line('Throat chain',pts([(0,.087,.142),(.064,.137,.115),(.078,.172,.083),(.086,.199,.047)]),.0035,'trim')
        line('Strap',pts([(.142,.071,.12),(.159,.129,.089),(.154,.164,.046),
             (.163,.162,-.042),(.152,.09,-.094),(.139,.034,-.099)]),.017,'lining')
        line('Filigree',pts([(.141,.075,.135),(.156,.132,.103),(.151,.18,.047),(.157,.177,-.046),(.138,.069,-.111)]),.003,'trim')
    turn('Gorget',[(.169,.112,.093),(.193,.091,.085),(.226,.081,.083),(.249,.085,.084)],'lining')
    turn('Silver rim',[(.237,.087,.086),(.247,.087,.085),(.25,.084,.081)],'trim',20)
    star((0,.197,.095),.031,'trim')
    star((0,.092,.151),.031,'jewel')
    star((0,.031,.181),.044,'trim')
    star((0,.034,.195),.02,'jewel')
    star((0,-.047,.168),.057,'trim')
    star((0,-.045,.188),.018,'jewel')
    part('hips')
    turn('Waist',[(.011,.203,.121),(.058,.196,.137),(.102,.176,.128),(.156,.169,.128)],'lining',28)
    def belt(p,a): return (p[0],p[1]-.056*max(0,cos(a))**3,p[2])
    turn('V belt',[(.071,.211,.147),(.082,.211,.148),(.13,.193,.144),(.135,.191,.143)],'glove',28,warp=belt)
    for y,w in [(.073,.214),(.132,.196)]:
        turn('Belt edging',[(y-.004,w,.15),(y+.004,w,.15)],'trim',32,0,.63,belt)
    star((0,.041,.163),.047,'trim')
    star((0,.041,.178),.018,'jewel')
    for s in [-1,1]:
        line('Waist chain',[(0,.014,.166),(.084*s,-.044,.179),(.135*s,-.036,.158),(.193*s,.024,.095)],.0035,'trim')
        star((s*.156,-.025,.148),.034,'trim')
        lock('Hip plate',[(s*.174,.111,.019,.056),(s*.207,.065,.012,.119),(s*.249,.023,.012,.109),
             (s*.282,-.04,.008,.086),(s*.325,-.086,.004,.002)],'trim',.61,.27,(s,0,.21))
        star((s*.248,.013,.102),.036,'jewel')
    skirt()
    mantle()


def panel(name,at,color,n,m,shade=1.):
    vs=[at(i/n,j/m) for j in range(m+1) for i in range(n+1)]
    fs=[(k,k+n+1,k+n+2,k+1) for k in range(len(vs)-n-1) if k%(n+1)<n]
    sculpt(name,vs,fs,color,shade=shade)


def skirt():
    for layer in range(2):
        outer=layer==1
        def pleat(u,t):
            a=(2*pi-.58)*u+.29 if outer else 2*pi*u
            wave=cos(a*14+.48*t)
            tail=((1-cos(a))*.5)**1.68
            y=.064-t*((.182+.408*tail if outer else .239+.176*tail)+.014*wave)
            flare=t*(.144+.023*wave+.009*t)
            x=(.197+flare+layer*.034)*sin(a)
            z=(.136+flare*.76+.111*t*tail+layer*.032)*cos(a)
            return x,y,z
        panel('Pleated atlas',pleat,'coat' if outer else '#b49fdb',96,9,1.08)
        for t in ([.966,1.] if outer else [1.]):
            line('Skirt border',[pleat(i/88,t) for i in range(89)],.0045 if t==1 else .002,'trim',.85)
        if outer:
            for u in [0,1]:
                line('Skirt edge',[pleat(u,j/10) for j in range(11)],.005,'trim')
            for k in [1,2,3,13,14,15]:
                x,y,z=pleat((k/16*2*pi-.29)/(2*pi-.58),.76+.068*cos(k*2))
                star((x,y,z+.006),.018 if k%2 else .027,'trim')


def mantle():
    part('scarf')
    rng=Random(942)
    for s in [-1,1]:
        for outer in [False,True]:
            def veil(u,t):
                y=-.022-(.828 if outer else 1.094)*t
                y+=t**4*(.136*sin(pi*u*2)+.048*cos(pi*u*5)+.04*s)
                width=(.121+.339*sin(2.16*t)+.108*t)*(.76 if outer else 1.)
                side=(.138+.241*t+.143*sin(4*t))* (1.12 if outer else 1.)
                x=s*(side+width*(u-.5)+.057*t*t)
                z=-.022-.222*t-.175*sin(t*pi*.87)+.085*u+.054*sin(u*12+5*t)*t
                return (x,y,z+(.044 if outer else 0))
            panel('Starlit mantle',veil,'coat' if outer else 'cape',25,19,
                1.12 if outer else 1.27)
            for u in [0,1]:
                line('Cloud piping',[veil(u,j/17) for j in range(18)],.0035,'trim',.78)
            line('Scallops',[veil(j/25,1) for j in range(26)],.0035,'trim')
            for i in range(48):
                x,y,z=veil(rng.uniform(.055,.945),rng.uniform(.27,.96))
                star((x,y,z+.004),.016 if not i%12 else rng.uniform(.0015,.0054),'trim')


def arms(s,j):
    part('upper_arm_'+j)
    turn('Silk sleeve',[(-.324,.045,.047),(-.276,.055,.059),(-.181,.056,.057),
        (-.143,.068,.065),(-.070,.075,.07),(.016,.078,.075),(.058,.046,.053),(.065,.012,.021)],'glove')
    turn('Cuff',[(-.184,.058,.059),(-.17,.064,.064),(-.165,.066,.065)],'trim',16,0,.72)
    if s>0:
        turn('Moon pauldron',[(-.096,.104,.097,.017),(-.083,.125,.115,.031),
            (-.033,.107,.092,.018),(.025,.112,.085,.008),(.09,.076,.071,.022),
            (.147,.039,.031,.071),(.193,.002,.003,.151)],'trim',20,1,.55)
        turn('Shoulder ridge',[(-.087,.127,.117,.032),(-.074,.124,.116,.032),(-.064,.117,.109,.029)],'trim')
        star((.032,.002,.103),.064,'lining')
        star((.032,.002,.114),.047,'jewel')
        crescent((-.009,.044,.107),.108,-1.04)
        star((.115,-.067,.103),.026,'trim')
    else:
        turn('Sleeve',[(-.144,.073,.07),(-.122,.074,.074),(-.096,.078,.074)],'coat')
        turn('Piping',[(-.126,.076,.076),(-.118,.076,.076)],'trim',16,0,.72)
    part('forearm_'+j)
    turn('Gauntlet liner',[(-.287,.035,.034),(-.253,.039,.04),(-.107,.052,.054),
          (-.04,.064,.061),(.024,.055,.053),(.044,.027,.036)],'glove')
    turn('Vambrace',[(-.236,.044,.045),(-.201,.043,.044),(-.088,.053,.064),(-.044,.07,.069),
         (-.026,.068,.069)],'trim',20,1,.54)
    for y,r in [(-.048,.076),(-.1,.069),(-.241,.055)]:
        turn('Vambrace fin',[(y-.018,r-.006,r-.005),(y-.012,r,r),(y+.005,r,r),(y+.025,r-.006,r-.004)],
            'trim',20,1,.78,lambda p,a:(p[0],p[1]+.038*sin(a)*s,p[2]))
    lock('Brace rib',[(0,-.013,.067,.003),(s*.014,-.052,.073,.016),
         (s*.016,-.128,.058,.008),(0,-.227,.047,.003)],'trim')
    part('hand_'+j)
    oval('Palm',(0,-.045,.006),(.047,.065,.033),'glove',n=16)
    for i in range(4):
        x=s*(-.033+.022*i)
        h=.143-.006*((i-1)**2)
        grip=s>0
        b=.079 if grip else .097
        turn('Finger stall',[(-b,.011,.012,x,0),(-.059,.014,.017,x,0),(-.042,.012,.014,x,0)],'glove',10)
        line('Finger',[(x,-b+.012,0,1.1),(x,-b-.013,.003,1),
            (x*1.22,-.108 if grip else -h+.014,.03 if grip else .009,.94),
            (x*1.21,-.084 if grip else -h,.053 if grip else .019,.66)],.0097,'skin')
    line('Thumb',[(-s*.021,-.034,.012,1),(-s*.045,-.056,.029,.91),
         (-s*.047,-.078,.046,.74),(-s*.036,-.088,.052,.4)],.016,'skin')
    star((0,-.049,-.027),.025,'trim')


def legs(s,j):
    part('upper_leg_'+j)
    turn('Thigh',[(-.434,.076,.073),(-.316,.095,.094),(-.159,.12,.115),
         (-.054,.124,.116),(.021,.116,.113),(.07,.073,.076)],'skin',20)
    turn('Stocking',[(-.468,.064,.07),(-.416,.087,.083),(-.354,.088,.093),(-.274,.109,.11),(-.235,.11,.113)],'boot',20)
    for y,r in [(-.265,.112),(-.236,.114)]:
        turn('Knee strap',[(y-.008,r,r),(y+.008,r,r)],'lining',22,0)
    star((0,-.255,.113),.051,'trim')
    star((0,-.255,.131),.025,'jewel')
    part('shin_'+j)
    turn('Boot',[(-.461,.053,.053),(-.407,.056,.063),(-.319,.058,.066),
        (-.166,.091,.096,0,-.016),(-.087,.092,.092),(-.012,.079,.077),(.034,.071,.072)],'boot',20)
    for y,b in [(-.038,.098),(-.348,.071)]:
        turn('Greave',[(y-.044,b*.84,b*.89),(y-.039,b,b),(y+.035,b,b),(y+.038,b*.93,b*.89)],
            'trim',20,1,.54,lambda p,a:(p[0],p[1]+.024*cos(a*2),p[2]))
        line('V trim',[(-b,y-.05,.034),(0,y+.018,b+.006),(b,y-.05,.034)],.005,'trim')
    lock('Shield',[(0,.066,.082,.004),(0,.01,.094,.089),(0,-.034,.103,.066),
        (0,-.117,.089,.002)],'trim',.74,.27)
    star((0,-.011,.119),.033,'trim')
    crescent((s*.059,-.38,.048),.047,-1.01*s)
    part('ankle_'+j)
    turn('Heel',[(-.10,.044,.041,0,-.032),(-.091,.041,.036,0,-.033),
        (-.039,.056,.048,0,-.021),(-.011,.054,.055)],'lining',16,0)
    turn('Shoe',[(-.1,.057,.082,0,.115),(-.094,.073,.107,0,.104),
         (-.058,.075,.135,0,.066),(-.027,.068,.114,0,.038),
         (.027,.057,.079,0,.004),(.068,.057,.062)],'boot',20)
    turn('Toe cap',[(-.099,.057,.083,0,.123),(-.091,.072,.092,0,.122),
         (-.063,.078,.082,0,.127),(-.04,.059,.043,0,.132)],'trim',22,1,.53)
    line('Instep chain',[(-.052,-.016,.019),(0,-.015,.125),(.052,-.016,.019)],.003,'trim')


def weapon():
    part('trail_sabre')
    # The animated blade axis points along local Z.
    line('Grip',[(0,0,-.14,.86),(0,0,0,1),(0,0,.162,.88)],.019,'glove')
    for i in range(8):
        z=-.106+.033*i
        line('Grip binding',[(.02*sin(a*pi/6),.02*cos(a*pi/6),z) for a in range(12)],.0025,'trim',.66,loops=True)
    def frame(x,y,z):
        return (.78*x-.625*z,.625*x+.78*z,.378-y)
    for r in [.108,.181]:
        line('Orrery',[frame(r*sin(a*pi/20),r*cos(a*pi/20),0) for a in range(40)],
             .008,'trim',.68,loops=True)
    crescent((0,.012,0),.292,-.32,'trim',frame)
    line('Axis',[(0,0,.106),(0,0,.57)],.013,'lining')
    for z,r in [(.16,.031),(.378,.043),(.536,.029),(-.133,.028)]:
        oval('Cabochon',(0,0,z),(r,r,r),'jewel',n=16)
        star((0,-r,z),r*.55,'trim')
    for a in [0,pi*.5,pi,pi*1.5]:
        x,y=sin(a),cos(a)
        lock('Orb prong',[(*frame(x*.04,y*.04,0),.011),
             (*frame(x*.099,y*.099,0),.023),(*frame(x*.151,y*.151,0),.001)],'trim',.59,.48,(-.57,.79,0))
    line('Chain',[(*frame(.179,-.07,0),1),(*frame(.249,-.144,.01),1),(*frame(.172,-.237,.01),1)],.002,'trim')
    line('Tassel',[(0,0,-.132,1),(0,-.064,-.19,.74),(0,-.129,-.246,.03)],.026,'cape')


def create():
    face()
    hair()
    body()
    for s,j in [(-1,'l'),(1,'r')]:
        arms(s,j)
        legs(s,j)
    weapon()
    pivots['dusk','head'].scale=(.331,.33,.343)
    pivots['dusk','hips'].scale=(.89,1,1)
    pivots['dusk','hips'].location.x=0
    for s,j in [(-1,'l'),(1,'r')]:
        for bone,ratio in [('upper_leg_',.882),('shin_',.883),('ankle_',.916),('forearm_',.896),('upper_arm_',.942)]:
            for obj,_ in batches['dusk_'+bone+j]:
                obj.scale.x=ratio
                obj.scale.y=ratio
        pivots['dusk','upper_arm_'+j].rotation_euler.y=s*.22
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'lunar.blend'))
    pack(root_dir/'src/world/nodes/art/lunar.mesh.json',batches,indirect=True)


if __name__=='__main__':
    create()
