"""Alder, a woodland archer. All measurements relative to the named rig pivots."""
from math import sin, cos, pi, exp, sqrt
from random import Random
from atelier import (Vector, bind, pivots, sculpt, loft, turn, oval, line, lock)


def part(joint):
    bind(joint, 'alder')


# y, cheek width, depth to back of skull, depth to front of face, temple depth
profile = [
    (.040,.008,.261,.284,.27),(.052,.062,.207,.334,.252),(.078,.121,.102,.375,.191),
    (.132,.185,-.06,.399,.114),(.218,.262,-.209,.427,.056),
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
    shape+=.048*hill(0,.364,.046,.112)+.067*hill(0,.271,.048,.042)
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
    brow=[(.054,.494,.48),(.084,.509,.93),(.139,.522,1),(.191,.523,.94),
          (.232,.511,.63),(.275,.487,.04)]
    for j in range(4):
        draw('Brow',[(s*(x+.002*j),y+.005*(j-2),r) for x,y,r in brow],
             .005+.0006*j,.0065,'hair',shade=.87+.09*j)
    for j in range(9):
        x=.049+j*.013
        draw('Brow hair',[(s*x,.48+j*.003,.1),(s*(x+.015),.506+.002*j,.95),
             (s*(x+.038),.528,.03)],.01,.0016,'hair',shade=1.27)
    def lid(u,upper):
        dome=max(0,1-u*u)**.71
        return .400+.009*u+(.044 if upper else -.029)*dome+.006*dome*u
    def surface(u,v):
        return .0065+.019*(1-u*u)*max(0,1-((v-.405)/.056)**2)
    def point(u,v,d):
        x=s*(.145+.086*u)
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
    strip('Almond',-1,1,lambda u:.31,lambda u:.49,0,'#fff4de',32,10)
    for i,(rad,color) in enumerate([(.045,'#31211c'),(.041,'iris'),(.026,'#181015')]):
        def span(u):
            return sqrt(max(0,rad**2-(u*.086+.006)**2))
        strip('Hazel',(-.006-rad)/.086,(-.006+rad)/.086,lambda u:.411-span(u),
              lambda u:.411+span(u),.0016*(i+1),color,30,9)
    for j in range(13):
        a=(j-6)*.167
        x=s*(.14+.031*sin(a))
        y=.411-.031*cos(a)
        patch('Iris flake',x,y,.002,.004,surface((s*x-.145)/.086,y)+.0034,
              '#d2b865',.402,.57+.24*cos(j*4),n=6)
    for dx,dy,r,c in [(-.013,.017,.008,'#fffdf4'),(.017,-.008,.003,'#fffcde')]:
        x=s*.14+dx
        y=.411+dy
        patch('Catchlight',x,y,r,r,surface((s*x-.145)/.086,y)+.006,c,.402)
    for top in (True,False):
        path=[]
        for i in range(17):
            u=i/8-1
            y=lid(u,top)
            x,v,z=point(u,y,.003)
            path.append((x,v,z,.16+sin(pi*i/16)**.4*(.96+.24*u)))
        if top:
            path.append((.269*s,.425-.402,front(s*.269,.425)+.006,.02))
        line('Lid',path,.0063 if top else .0018,'#45211c' if top else '#aa5b45')
    draw('Crease',[(s*(.145+.087*u),lid(u,True)+.019,.95*(1-u*u)+.03)
        for u in [i/6 for i in range(-6,7)]],.004,.003,'#a25a3e',.402)
    part('lids')
    draw('Blink',[(s*x,y,r) for x,y,r in [(.055,.391,.08),(.137,.376,.96),
        (.218,.389,1),(.263,.416,.01)]],.006,.006,'#45211c',.402)


def head():
    part('head')
    rings=[]
    for i in range(78):
        y=.040+.904*(i/77)**1.25
        w,back,_,side=section(y)
        row=[]
        for j in range(-48,48):
            a=j*pi/48
            x=w*(.57*sin(a)+.43*a/(pi*.5)) if abs(j)<24 else w*sin(a)
            z=front(x,y) if abs(j)<24 else side+(side-back)*cos(a)
            row.append((x,y,z))
        rings.append(row)
    loft('Alder',rings,'skin',0)
    rng=Random(146)
    for s in (-1,1):
        part('head')
        oval('Pinna',(s*.356,.354,-.002),(.091,.112,.064),'skin',-s*.53,20,12)
        oval('Concha',(s*.372,.362,.041),(.052,.073,.017),'#cc744e',-s*.51,16)
        line('Helix',[(s*.332,.354,.058,.5),(s*.356,.408,.059,.87),(s*.406,.417,.053,1),
            (s*.419,.371,.053,.71),(s*.37,.292,.052,.17)],.017,'skin')
        line('Antihelix',[(s*.397,.392,.063,.12),(s*.363,.364,.059,.89),
            (s*.366,.336,.064,.06)],.012,'skin')
        draw('Nostril',[(s*.019,.249,.04),(s*.035,.253,.82),(s*.047,.252,.91),
             (s*.055,.245,.06)],.003,.0045,'#af5741')
        for j in range(35):
            x=s*rng.uniform(.052,.268)
            y=rng.uniform(.285,.353)-.02*sin(x*15)
            r=rng.uniform(.001,.0035)
            patch('Freckle',x,y,r*.92,r,.002,'#c27b56',shade=rng.uniform(.89,1.28),n=6)
        gaze(s)
    part('mouth')
    path=[(-.113,.183,.03),(-.093,.18,.47),(-.049,.174,.91),(-.018,.175,1),
          (0,.174,.93),(.028,.176,1),(.074,.178,.73),(.105,.188,.58),(.123,.203,.04)]
    draw('Upper lip',[(x,y+.005*r,r) for x,y,r in path],.006,.009,'#bf634d',.208)
    draw('Lower lip',[(x,y-.007*r,r*r) for x,y,r in path],.007,.012,'#ed926f',.208)
    draw('Smile',path,.016,.0044,'#753430',.208)
    draw('Lip light',[(-.044,.165,.02),(-.018,.163,.86),(.026,.165,.01)],.018,.002,'#ffcea0',.208)


def leaf(a,b,c,width,normal,color,veins=True,seed=0):
    """Curved blade with pinnate venation and occasional broken edges."""
    a,b,c,n=map(Vector,(a,b,c,normal))
    n.normalize()
    across=(c-a).cross(n).normalized()
    def at(t,u):
        p=a*(1-t)**2+b*2*t*(1-t)+c*t*t
        w=width*(.015+sin(t*pi)**.78*(1.19-.42*t))
        ridge=.23*abs(u)+.125*cos(6*t+seed)*u+.057*sin(t*22+seed)*u*u
        return p+w*(across*u+n*ridge)
    vs=[]
    fs=[]
    for i in range(13):
        for j in range(7):
            u=j/3-1
            if abs(u)==1 and i in (5+seed%3,9+seed%2):
                u*=.75 if (seed+j+i)%4<2 else .93
            vs.append(at(i/12,u))
            k=len(vs)-1
            if i*j:
                fs.append((k-8,k-7,k,k-1))
    sculpt('Blade',vs,fs,color)
    r=width*.026
    line('Vein',[(*at(i/8,0)+n*r*.48,1.21-i*.138) for i in range(9)],r,'#c8ae5e')
    if veins:
        for i in range(3):
            for s in (-1,1):
                t=.16+i*.186+s*.019
                path=[(*at(t+u*.145,s*u)+n*r*.58,1-u) for u in [0,.32,.61,.95]]
                line('Rib',path,r*.52,'#cab474',.8)


def curl(pts,axis=(0,0,1),shade=1.,detail=True):
    # A continuous swept lock. The raised ridges split under the key light.
    rows=[]
    traces=[[],[],[]]
    for i,p in enumerate(pts):
        tan=(Vector(pts[min(i+1,len(pts)-1)][:3])-Vector(pts[max(0,i-1)][:3])).normalized()
        u=tan.cross(Vector(axis)).normalized()
        v=u.cross(tan).normalized()
        center=Vector(p[:3])
        def point(x,y):
            return center+p[3]*(x*u+y*v)
        coords=[(1,0),(.54,-.42),(-.61,-.37),(-1,0),(-.64,.42),
                (-.47,.33),(-.29,.59),(.17,.57),(.37,.41),(.61,.44)]
        rows.append([point(x,y) for x,y in coords])
        for j,(dx,dy) in enumerate([(-.61,.37),(-.06,.574),(.372,.46)]):
            traces[j].append((*point(dx+.09*sin(i+j),dy),p[3]*10))
    loft('Locks',rows,'hair',1,shade)
    if detail:
        for j,t in enumerate(traces):
            if j==1:
                continue
            path=[tuple((a+4*b+c)/6 for a,b,c in zip(t[i-1],t[i],t[i+1])) for i in range(1,len(t)-1)]
            line('Wisp',path+[t[-1]],.003 if j else .004,'hair',shade*1.6)


def hair():
    part('head')
    cap=[]
    for j in range(15):
        row=[]
        for k in range(48):
            a=k*pi/24
            theta=(1-j/14*.994)*(2.32-1.082*max(0,cos(a))**.68)
            row.append((.444*sin(theta)*sin(a),.506+.485*cos(theta),.482*sin(theta)*cos(a)-.023))
        cap.append(row)
    loft('Undercoat',cap,'hair',1,.61,False)
    curl([(.146,.946,.172,.043),(.116,.882,.378,.074),
          (.078,.762,.477,.052),(.071,.646,.496,.033),(.103,.564,.477,.001)],shade=.87)
    for j in range(-6,7):
        a=.242*j
        def point(y,r,angle,w):
            return r*sin(a+angle),y,-r*cos(a+angle)-.026,w
        h=.075+.204*(abs(j)/6)**2+.04*sin(j*2)
        n=(sin(a),0,-cos(a))
        sign=1 if j>=0 else -1
        curl([point(.834,.25,-.14,.048),point(.593,.44,-.076,.115),point(.406,.426,.043,.107),
              point(h+.068,.369,.193,.073),point(h,.389,.173,.022),point(h-.002,.459,.248,.001)],
             n,.95+.12*cos(j),False)
        curl([point(.94,.05,-.42,.032),point(1.011,.23,-.157,.091),point(.82,.436,.01,.132),
              point(.652,.5,.097,.121),point(.503,.492,.148,.095),point(.403+.049*cos(j),.517,.25*sign,.037),
              point(.478+.067*cos(j),.584,.366*sign,.001)],n,1+.127*sin(j*4),j%2==0)
    for s in (-1,1):
        curl([(.03,.91,.231,.03),(.218*s,.855,.319,.117),(.318*s,.715,.267,.113),
              (.333*s,.52,.246,.08),(.31*s,.428,.248,.04),(.278*s,.366,.241,.001)],shade=.89)
        for k in range(3):
            x=s*(.321+.038*k)
            y=.43+.115*k
            curl([(.071,.946,.126,.041),(.21*s,.923,.29,.084),(.283*s,.778,.367,.117),
                (x,y+.077,.315,.09),(x+.051*s,y,.249,.067),
                (x+.145*s,y-.064,.178,.026),(x+.193*s,y+.003,.129,.001)],shade=.96+.08*k)
        curl([(.012,.952,.173,.028),(.134*s,.859,.378,.089),(.213*s,.683,.465,.102),
             (.285*s,.591,.409,.061),(.342*s,.554,.355,.016),(.409*s,.587,.311,.001)],shade=1.21)
    curl([(.164,.921,.19,.025),(.097,.935,.321,.085),(.018,.84,.45,.143),
        (-.12,.699,.51,.112),(-.141,.574,.506,.054),(-.089,.487,.457,.001)],shade=1.14)
    curl([(.107,.947,.185,.035),(.16,.893,.37,.097),(.071,.762,.488,.096),
        (-.034,.693,.528,.08),(-.071,.581,.514,.046),(-.055,.524,.483,.001)],shade=1.21)
    curl([(.096,.942,.176,.028),(.001,.958,.332,.069),(-.13,.836,.469,.092),
        (-.202,.765,.494,.074),(-.205,.633,.438,.038),(-.169,.581,.449,.001)],shade=.93)
    for j in range(4):
        s=[-1,1,-1,1][j]
        h=.851+.053*j
        curl([(.11,.882,.191,.026),(.092,.989,.179,.06),
              (s*(.153-.025*j),h+.105,.203,.068-.008*j),(s*.263,h+.079,.211,.042-.006*j),
              (s*.354,h+.04,.174,.019),(s*.392,h+.094*(1-j*.39),.149,.001)],shade=1.1+.11*j)
    for s in [-1,1]:
        line('Flyaway',[(s*.018,1.011,.23,.06),(.12*s,.945,.422,.85),
             (.263*s,.753,.459,1),(.402*s,.625,.341,.7),(.54*s,.659,.22,.025)],.004,'streak',.84)
    for k in range(3):
        path=[]
        for i in range(64):
            a=pi*i/32
            p=6*a+k*2*pi/3
            r=.534+.021*cos(p)-.017*abs(sin(a))
            path.append((r*sin(a),.702+.105*cos(a)+.027*sin(p),r*1.07*cos(a)-.014))
        line('Woven vine',path,.014 if k else .019,['#553521','#8d7132','#646127'][k],loops=True)
    for s in (-1,1):
        for j in range(8):
            a=.31+.275*j+.097*s
            x=s*.512*sin(a)
            z=.571*cos(a)-.01
            y=.711+.109*cos(a)
            dx=s*(.171*cos(a)+.063*sin(a))
            dz=-.144*sin(a)
            dy=[.142,.071,-.079,.137,-.057,.143,.047,-.098][j]
            leaf((x,y,z),(x+dx*.71,y+dy*.23,z+.069+dz*.32),(x+dx,y+dy,z+dz),
                 .047+.009*(j%3),(.51*s*sin(a),0,cos(a)),['#a5ab44','#c1b94c','#68722e','#858b3c'][j%4],False,j)


def cut(name,rows,color,crease=.04,shift=0,n=24,tilt=0):
    def warp(p,a):
        x,y,z=p
        ripple=(.65*sin(a*7+5*y+shift)+.39*cos(a*13-7*y)+.27*sin(a*16+14*y))
        return x*(1+crease*ripple),y+x*tilt+crease*.06*sin(4*a),z*(1+crease*ripple)
    turn(name,rows,color,n,1,warp=warp)


def torso():
    part('chest')
    cut('Linen shirt',[(-.309,.155,.092),(-.265,.184,.113),(-.211,.214,.139),
        (-.189,.187,.117),(-.162,.211,.139),(-.108,.192,.116),(.047,.213,.136),
        (.127,.242,.133),(.169,.209,.12),(.207,.113,.092)],'coat',.098,n=36)
    turn('Neck',[(.114,.136,.11),(.19,.091,.092),(.267,.064,.064),
        (.34,.072,.071),(.39,.108,.099)],'skin',n=24)
    for s in (-1,1):
        line('Collar',[(s*.004,-.065,.139,.13),(s*.031,.081,.153,.49),
             (s*.072,.212,.109,.8),(s*.119,.222,.048,1),(s*.052,.243,-.078,.68)],.026,'coat')
        line('Lapel',[(s*.014,-.138,.129,.16),(s*.018,.039,.149,.38),
            (s*.049,.116,.133,.61),(s*.075,.228,.102,.99),(s*.104,.237,.055,.49)],.009,'#dfc99f')
    # Raised, hollow cowl. The inner band rolls out over the shoulders.
    for k in range(2):
        rows=[]
        for r,y in [(.162,.055),(.235,.071),(.267,.124),(.236,.162),
                    (.211,.208),(.165,.222),(.137,.195),(.13,.143)]:
            ring=[]
            for i in range(48):
                a=2*pi*i/48
                radius=r*(1+.042*sin(7*a+10*y))-.029*k
                d=max(0,cos(a))**3
                ring.append((radius*sin(a),y-.14*d+.049*k-.052*min(cos(a),0),
                    radius*cos(a)*.84-.029+.019*d+.016*sin(5*a+11*y)))
            rows.append(ring)
        loft('Rolled hood',rows,'cape' if not k else '#7a803a',1,1,False)
    # Mantle undergrowth, upper tiers and two pendant leaves framing the collar.
    colors=['#636b31','#969139','#596332','#9b7438','#69752c','#81863a']
    for s in (-1,1):
        for j in range(7):
            a=.15+j*.459
            x,z=s*sin(a),cos(a)
            bend=.044*x
            leaf((.138*x,.154,.147*z),(.329*x,.078,.221*z),
                 (.431*x+bend,-.154+.05*sin(j*1.7+s),.204*z),.089,
                 (x*.46,.19,z),colors[(2*j+s)%6],True,j)
        for j in range(7):
            a=.334+j*.438
            x,z=s*sin(a),cos(a)
            leaf((.142*x,.165,.154*z),(.321*x,.143,.231*z),
                 (.407*x+.031*s,-.014+.037*cos(j),.213*z),.085,
                 (x*.63,.61,z),colors[(j+s+3)%6],True,j+3)
        leaf((s*.067,.111,.177),(s*.115,-.008,.243),(s*.111,-.208+.065*(s<0),.206),
             .073,(s*.114,.18,1),'#9c9b42' if s>0 else '#6a7537',True,7)
        line('Cord',[(s*.214,.164,.113),(s*.146,.093,.211),(s*.077,.063,.233),
             (s*.055,.084,.224),(s*.079,.098,.222),(s*.081,.067,.239),
             (s*.055,-.007,.218),(s*.023,-.083,.209)],.006,'boot')
        for j in range(2):
            oval('Wooden bead',(s*(.051-.019*j),.004-.06*j,.215),(.011,.014,.011),'trim')
    line('Clasp',[(-.069,.076,.233),(-.046,.062,.235),(.037,.069,.24),(.077,.09,.234)],.009,'boot')
    line('Loop',[(-.072,.067,.221),(-.028,.005,.216),(.014,-.01,.215),(.071,.055,.222)],.004,'boot')
    lock('Sling',[(-.17,.146,.082,.031),(-.152,.063,.131,.032),(-.046,-.031,.157,.028),
        (.08,-.158,.143,.026),(.163,-.206,.09,.034),(.201,-.214,.015,.024)],'boot',.82,.26)


def cloak():
    part('scarf')
    for j in range(-5,6):
        a=j/5
        x=sin(a*1.21)
        z=.224*cos(a*1.25)
        h=-1.015+.334*a*a+.09*sin(j*2)
        leaf((.155*x,-.05,.021-z*.23),(.437*x,-.268,-.012-z*.43),
            (.607*x+.1*sin(j*1.8),h,-.076-z),.126,(x*.77,.11,-1),['#444f26','#5d622a','#65602e'][j%3],False,j)
    for j in range(-5,6):
        a=j/5
        x=sin(a*1.31)
        z=.203*cos(a*1.23)
        h=-.757+.236*a*a+.036*cos(j*2)
        leaf((.161*x,-.044,-.012-.14*z),(.406*x,-.21,-.056-.57*z),
             (.621*x+.032*sin(j*1.3),h,-.154-z),.122,(x*.66,.14,-1),['#777932','#63672e','#736637'][j%3],True,j)
    for j in range(-4,5):
        x=sin(j*.334)
        z=.155*cos(j*.334)
        leaf((.141*x,-.006,-.011),(.346*x,-.154,-.131-.41*z),
             (.483*x,-.386+.048*cos(j*5),-.176-z),.112,(x*.8,.26,-1),['#9a8842','#698135','#70732d'][j%3],True,j)


def belt():
    part('hips')
    cut('Seat',[(-.138,.161,.108),(-.077,.222,.142),(.015,.218,.14),(.091,.18,.123)],'#594732')
    cut('Tunic',[(-.155,.257,.165),(-.123,.248,.164),(-.049,.218,.139),(.033,.192,.121),
        (.089,.211,.132),(.105,.198,.128)],'#616135',.068,n=36)
    for j in range(14):
        a=(j+.53)*pi/7
        x,z=sin(a),cos(a)
        leaf((x*.214,.018,z*.145),(x*.24,-.121,z*.188),
             (x*.308,-.272+.053*sin(j*7),z*.213),.057,(x,.05,z),['#867038','#6f7537','#54582c'][j%3],False,j)
    for j in (-1,1):
        y=j*.029
        cut('Belt',[(y-.028,.216,.15),(y-.025,.234,.165),(y+.023,.231,.164),
             (y+.028,.204,.159)],'boot',.008,n=32,tilt=-.265 if j<0 else .059)
        x=.206*j
        turn('Satchel',[(-.179,.052,.034,x,.108),(-.157,.085,.064,x,.116),
             (-.038,.081,.054,x,.111),(.002,.068,.039,x,.123)],'boot',n=10)
        turn('Flap',[(-.097,.031,.017,x,.179),(-.072,.082,.023,x,.173),
             (.021,.086,.026,x,.135),(.019,.052,.029,x,.101)],'glove',n=10)
        line('Leather piping',[(x-.073,-.028,.184),(x-.055,-.073,.193),
            (x,-.092,.197),(x+.063,-.069,.189),(x+.071,-.016,.177)],.0028,'#b78246')
        oval('Rivet',(x,-.062,.196),(.009,.009,.006),'trim')
    line('Buckle',[(-.035,.055,.17),(.041,.056,.17),(.044,.004,.172),(-.034,.001,.172)],.006,'trim',loops=True)
    line('Pin',[(-.028,.029,.176),(.018,.028,.176)],.004,'trim')
    for j in range(2):
        line('Plait',[(.206*sin(i*.058),-.017+.005*sin(1.5*i+pi*j),.172*cos(i*.058)+.003*cos(1.5*i+pi*j))
                  for i in range(-15,16)],.005,'#916038')


def limbs():
    for s,j in [(-1,'l'),(1,'r')]:
        part('upper_arm_'+j)
        cut('Loose sleeve',[(-.356,.075,.079),(-.324,.115,.116),(-.264,.114,.109),(-.244,.091,.104),
             (-.22,.122,.115),(-.147,.119,.113),(-.068,.106,.111),(.047,.103,.093),(.084,.053,.054)],
            'coat',.085,s,n=30,tilt=s*.127)
        cut('Turned cuff',[(-.366,.087,.092),(-.357,.112,.111),(-.306,.119,.118),
             (-.294,.126,.119),(-.28,.098,.108)],'#bc9d79',.053,.1,n=24,tilt=s*.146)
        # An overlapping shoulder fan rides with the sleeve as the bow rises.
        for k in range(4):
            a=.62*k-.24
            x,z=s*sin(a),cos(a)
            leaf((-.086*s,.071,.037*z),(.095*x,.124,.143*z),
                (.15*x,-.145-.045*sin(2*k+s),.138*z),.073,(.56*x,.49,z),
                ['#878b32','#6c7227','#8e6032','#736d2c'][k],True,k)
        part('forearm_'+j)
        turn('Arm',[(-.281,.044,.048),(-.14,.061,.063),(-.074,.069,.067),(.032,.059,.062)],'skin')
        cut('Bracer',[(-.264,.041,.049),(-.231,.063,.068),(-.195,.058,.059),
             (-.124,.071,.078),(-.089,.081,.084),(-.083,.058,.056)],'boot',.021,n=20,tilt=-s*.154)
        leaf((-.019*s,-.233,.067),(.002,-.164,.097),(.057*s,-.084,.068),.035,
            (0,.12,1),'#919246',True,j=='l')
        for k in range(3):
            y=-.24+.017*k
            line('Bracer cord',[(.061*sin(i*pi/8),y+.016*s*sin(i*pi/8+k),.071*cos(i*pi/8))
                  for i in range(16)],.006,'#898139' if k!=1 else 'glove',loops=True)
        part('hand_'+j)
        turn('Palm',[(-.093,.022,.043,0,.014),(-.066,.041,.056),
             (-.021,.038,.053),(.021,.038,.043)],'skin',16)
        for k in range(4):
            z=.044-k*.025
            y=-.111+.007*abs(k-1)
            lock('Finger',[(s*.021,-.057,z,.014),(s*.024,y+.021,z,.016),(s*.008,y-.004,z+.003,.017),
                 (-s*.029,y+.007,z+.002,.013),(-s*.041,y+.032,z,.011),(-s*.038,y+.043,z,.005)],'skin',depth=.88)
        lock('Thumb',[(s*.007,-.019,.029,.018),(-s*.011,-.037,.059,.026),
             (-s*.033,-.061,.054,.019),(-s*.041,-.085,.039,.013),(-s*.04,-.087,.032,.006)],
             'skin',depth=1.)
        part('upper_leg_'+j)
        cut('Breeches',[(-.49,.07,.077),(-.452,.109,.124),(-.391,.108,.117),(-.344,.125,.127),(-.223,.134,.132),
             (-.086,.135,.149),(.038,.124,.129),(.077,.065,.082)],'#63513b',.05,n=26,tilt=s*.11)
        part('shin_'+j)
        cut('Gathered knee',[(-.197,.072,.076),(-.158,.096,.099),(-.129,.131,.134),(-.082,.128,.141),
             (-.041,.119,.128),(-.007,.115,.123),(.033,.117,.124),(.057,.105,.111)],'#63513b',.081,shift=s,n=28,tilt=-s*.19)
        cut('Trouser hem',[(-.181,.071,.083),(-.177,.107,.111),(-.14,.11,.113),(-.121,.094,.108)],'#79644b',.057,tilt=s*.11)
        turn('Calf',[(-.397,.051,.064),(-.139,.078,.08),(-.107,.08,.085)],'skin')
        cut('Boot',[(-.492,.081,.093),(-.416,.079,.094),(-.375,.074,.079),
             (-.324,.083,.085),(-.293,.067,.079),(-.237,.09,.096),(-.212,.092,.104)],'boot',.032)
        cut('Fold',[(-.292,.088,.085),(-.282,.108,.111),(-.207,.098,.109),
             (-.195,.106,.114),(-.191,.078,.09)],'glove',.061,tilt=s*.192)
        for k in range(4):
            line('Wrap',[(.086*sin(i*pi/9),-.378+k*.022+(-1)**k*.034*sin(i*pi/9+k),.091*cos(i*pi/9))
                  for i in range(18)],.008,'#6f7330' if k%2 else '#89813c',loops=True)
        part('ankle_'+j)
        turn('Outsole',[(-.10,.089,.169,0,.066),(-.098,.097,.179,0,.066),
             (-.071,.095,.182,0,.066),(-.065,.093,.176,0,.066)],'#322423',n=24)
        turn('Instep',[(-.079,.092,.171,0,.066),(-.061,.099,.181,0,.068),
             (-.016,.092,.174,0,.064),(.009,.085,.151,0,.038),
             (.044,.081,.091,0,.006),(.068,.067,.079)],'boot',n=24)
        for k in range(2):
            line('Strap',[(.086*sin(i*pi/12),-.061+(.092-.023*k)*cos(i*pi/12),
                 .079+.057*k+.031*cos(i*pi/12)) for i in range(-6,7)],.009,'glove',shade=1.31)


def longbow():
    part('trail_sabre')
    for s in (-1,1):
        def branch(t):
            return Vector((s*t*.691,.276*t*t-.042*sin(pi*t)+.045*sin(2*pi*t),.013*sin(t*pi)))
        line('Yew', [(*branch(i/12),1-.77*(i/12)**2) for i in range(13)],.023,'#81512b')
        for j in range(2):
            path=[]
            for i in range(51):
                t=i/50
                r=(.027-.016*t*t)*(1-.21*j)
                a=18.8*t+.29*j
                path.append((*(branch(t)+Vector((0,r*sin(a),r*cos(a)))),1-.44*t))
            line('Liana',path,.008,'#66672b' if j==0 else '#c19354')
        for k in (1,2,3,4,5,6,7,16,17,28,29):
            t=k/32
            p=branch(t)
            r=.03-.013*t*t
            line('Binding',[(p.x-.29*s*r*sin(i*pi/6),p.y+r*sin(i*pi/6),p.z+r*cos(i*pi/6))
                  for i in range(12)],.007,'#a98a4a' if k%3 else '#66672b',loops=True)
        p=branch(.51)
        leaf(p,p+Vector((.07*s,.08,.027)),p+Vector((.139*s,.097,.067)),
             .025,(0,0,1),'#8e983b',False)
    line('String',[(-.691,.276,0),(0,.276,0),(.691,.276,0)],.0018,'#e3c995')


def ranger():
    head()
    hair()
    torso()
    cloak()
    belt()
    limbs()
    longbow()
    for s,j in [(-1,'l'),(1,'r')]:
        pivots['alder','upper_arm_'+j].rotation_euler = (-.09,-s*.13,-s*.08)
        pivots['alder','forearm_'+j].rotation_euler = (-.98,s*.395,0)
    pivots['alder','head'].rotation_euler = (.013,.115,-.339)
    pivots['alder','scarf'].rotation_euler.x=.15
    bow=pivots['alder','trail_sabre']
    bow.location=(.01,-.004,-.073)
    from mathutils import Euler
    import bpy
    bpy.context.view_layer.update()
    bow.rotation_euler = (bow.parent.matrix_world.to_quaternion().inverted() @ Euler((-.08,.54,-.08)).to_quaternion()).to_euler()
    for obj in pivots['alder','lids'].children:
        obj.hide_render=True
        obj.hide_set(True)
    pivots['alder','head'].scale=(.358,.373,.399)
