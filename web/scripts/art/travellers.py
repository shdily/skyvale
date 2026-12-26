"""Original Skyvale travellers. Run with Blender 4.2+ in background, e.g.
blender --background --factory-startup --python-exit-code 1 --python scripts/art/travellers.py -- F:/skyvale-art
The editable source keeps subdivision, stroke curves and pivots live. Only the
indexed triangles of the evaluated models are delivered to the web client.
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from atelier import (bpy, Vector, sin, cos, pi, sqrt, scene, out, root_dir, pack, dyes,
    swatches, ink, milk, sole, leather, joints, pivots, batches, bind, sculpt, turn,
    loft, oval, line, lock, star, flower)
from ranger import ranger

solo = '--solo' in sys.argv
classics = [] if solo else [key for key in swatches if key != 'alder']
# Each sculpt has its own cheek and brow widths, a flatter forehead,
# a rounded jaw and an independently articulated mouth and blink line.
# Values are half width at the cheek, jaw taper, eye height and outer tilt.
features = {'rowan':(.461,.265,.091,.013),'reef':(.468,.186,.075,.014),
            'clover':(.472,.174,.099,-.006),'dusk':(.442,.268,.09,.013)}
def skull(y):
    latitude=(y-.487)/.483
    r=sqrt(max(.0002,1-latitude*latitude))
    t=max(0.,1-y/.343)
    # Soft zygomatic curve and a hollow just below it.
    width=cheek*r*(1-jaw*t**1.3+.029*max(0,1-((y-.275)/.146)**2)**2)
    return width,.441*r*(1-.12*t),.035+.059*t

def front(x,y):
    w,d,c=skull(y)
    from math import exp
    bridge=.026*exp(-(x/.044)**2-((y-.303)/.093)**2)
    muzzle=.023*exp(-(x/.129)**2-((y-.201)/.072)**2)
    socket=.023*exp(-((abs(x)-.181)/.118)**2-((y-.407)/.082)**2)
    return c+d*sqrt(max(0,1-abs(x/w)**2.32))+bridge+muzzle-socket

def decal(name,cx,cy,width,height,z,paint,tilt=0,bend=0,anchor=0,
          shine=0,shade=1.,n=24):
    points=[]
    faces=[]
    def put(u,v):
        x=cx+u*width
        y=cy+v*height+u*tilt+u*u*bend
        points.append((x,y-anchor,front(x,y)+z+shine*(1-u*u-v*v)))
    put(0,0)
    for k in range(1,5):
        start=1+(k-1)*n
        for i in range(n):
            a=i*2*pi/n
            put(k*cos(a)/4,k*sin(a)/4)
            l=start+i
            r=start+(i+1)%n
            faces.append((0,l,r) if k==1 else (l-n,l,r,r-n))
    sculpt(name,points,faces,paint,shade=shade)

def trace(name,coords,z,thickness,paint,anchor=0):
    line(name,[(x,y-anchor,front(x,y)+z,r) for x,y,r in coords],thickness,paint)

def face(style):
    bind('head',style)
    rings=[]
    for j in range(39):
        y=.487-.4829*cos(j*pi/38)
        w,d,center=skull(y)
        def surface(a):
            lateral=w*sin(a)
            depth=front(lateral,y) if cos(a)>0 else center+d*cos(a)
            return (lateral,y,depth)
        rings.append([surface(2*pi*k/56) for k in range(56)])
    loft('Porcelain face',rings,'skin',sub=0)
    oval('Nose',(0,.292,front(0,.292)-.017),(.028,.027,.024),'skin',-.16,n=18)
    decal('Nose light',-.006,.3,.012,.005,.011,'#ffead6',n=12)
    trace('Nose shadow',[(-.012,.272,.05),(0,.267,.95),(.012,.273,.12)],.013,.004,'#df896b')
    if style=='clover':
        for s in [-1,1]:
            for i in range(3):
                x=s*(.249+.034*i)
                y=.235+.011*cos(i*3)+.021*i
                decal('Freckle',x,y,.008,.007,.011,'#b35636',n=9)
    for s in [-1,1]:
        bind('head',style)
        oval('Ear',(s*.452,.33,.015),(.075,.096,.077),'skin',-s*.34,n=16)
        oval('Ear fold',(s*.475,.332,.069),(.033,.059,.019),'#ec9475',-s*.34)
        oval('Ear pin',(s*.478,.273,.082),(.027,.025,.019),'trim')
        if style=='dusk':
            lock('Dewdrop',[(s*.478,.269,.081,.008),(s*.482,.147,.08,.019),
                 (s*.482,.122,.08,.05),(s*.482,.093,.08,.011)],'jewel')
        brow=.565 if style!='reef' else .542
        trace('Arch',[(s*.083,brow,.23),(s*.174,brow+.018,.89),
              (s*.268,brow+.011+tilt,.91),(s*.319,brow+tilt-.002,.017)],.014,
              .018 if style=='reef' else .011,'hair')
        bind('eyes',style)
        cx=s*.179
        cy=.401
        rim=.117 if style!='clover' else .116
        def lens(name,dx,dy,w,h,z,pigment,**kwargs):
            decal(name,cx+dx,cy+dy,w,h,z,pigment,anchor=.402,**kwargs)
        lens('Sclera',0,-.001,rim,eye_h,.012,'#fffefb',tilt=s*tilt,shine=.007)
        trace('Lid fold',[(cx-s*.079,.476,.15),(cx,.427+eye_h,.79),
              (cx+s*.083,.423+eye_h*.76,.73),(cx+s*.112,.452,.06)],.015,.006,'#ba6d61',.402)
        radius=eye_h*.863
        lens('Limbal rim',-s*.007,0,radius+.003,eye_h*.952,.021,ink)
        lens('Iris',-s*.007,-.003,radius-.006,eye_h*.865,.024,'iris')
        lens('Pupil',-s*.007,.014,radius*.61,eye_h*.742,.029,'#221f40',shine=.003)
        lens('Lower caustic',-s*.007,-eye_h*.68,radius*.51,eye_h*.133,.032,'jewel',bend=.008)
        lens('Cornea light',-.029,.034,.02,.022,.037,'#fffffc',tilt=.003)
        lens('Sky reflection',.036,-.016,.011,.013,.035,'#fcfcff')
        lens('Pin light',-.045,-.044,.007,.007,.036,milk,n=12)
        if style=='dusk':
            star((cx+.022,-.025,front(cx+.022,.377)+.039),.02,'#f9efff')
        # Lid curves are laid out on the actual cheek, including the flick
        # beyond the external corner. They also turn correctly in profile.
        lash=[]
        for i in range(13):
            a=pi*(1-i/12)
            x=cx+s*rim*cos(a)
            y=cy+eye_h*sin(a)+tilt*cos(a)
            lash.append((x,y,.06+sin(i*pi/14)*1.1))
        lash.extend([(cx+s*.153,cy+tilt+.042,.077)])
        trace('Upper lash',lash,.034,.012 if style=='reef' else .014,ink,.402)
        if style!='reef':
            trace('Flick',[(cx+s*.102,cy+.056+tilt,.92),
                (cx+s*.131,cy+.069+tilt,.56),(cx+s*.142,cy+.087+tilt,.03)],.034,.011,ink,.402)
        trace('Lower lid',[(cx+s*.111,cy-.027+tilt,.19),(cx+s*.074,cy-eye_h*.78+tilt*.7,.92),
            (cx+s*.012,cy-eye_h,.044)],.014,.007,'#853c43',.402)
        bind('lids',style)
        trace('Resting lash',[(s*.08,.406,.08),(s*.18,.368,.96),(s*.28,.38,1.1),
             (s*.342,.422,.04)],.017,.012,ink,.402)
    bind('mouth',style)
    if style=='rowan':
        trace('Smile',[(-.083,.218,.3),(-.053,.211,.82),(-.011,.205,1.26),
            (.04,.208,.97),(.083,.226,.24)],.021,.009,'#9a4656',.208)
        decal('Lower lip',.004,.2,.036,.008,.012,'#fbac9d',anchor=.208)
        decal('Lip light',-.003,.196,.013,.002,.017,'#ffdfc0',anchor=.208)
    elif style=='clover':
        decal('Smile',0,.201,.071,.047,.021,'#8a3041',bend=.022,anchor=.208)
        decal('Laugh',0,.184,.047,.021,.027,'#ff7997',bend=.008,anchor=.208)
        decal('Teeth',0,.239,.046,.009,.028,milk,anchor=.208)
    elif style=='reef':
        trace('Grin',[(-.062,.216,.04),(-.023,.204,.99),(.045,.212,.98),(.092,.24,.07)],
              .023,.011,'#803d40',.208)
    else:
        trace('Pout',[(-.054,.208,.08),(-.018,.195,.83),(.016,.202,.91),
             (.042,.199,.05)],.019,.008,'#993256',.208)

# Tapered swept hair. Cross sections have a broad face and a fine ridge on
# one side. Each style has its own part, growth direction, temples and crown.
def tuft(nodes,tone=1.,pigment='hair',depth=.54,axis=(0,0,1),sub=2):
    rings=[]
    for k,p in enumerate(nodes):
        t=(Vector(nodes[min(len(nodes)-1,k+1)][:3])-Vector(nodes[max(0,k-1)][:3])).normalized()
        u=t.cross(Vector(axis)).normalized()
        v=t.cross(u).normalized()
        section=[(1,0),(.72,.61),(.25,.98),(-.53,.84),(-1,0),(-.66,-.78),(-.19,-1.15),(.65,-.72)]
        rings.append([Vector(p[:3])+p[3]*(u*x+v*depth*y) for x,y in section])
    loft('Ribbon strand',rings,pigment,sub,tone)

def hair(style):
    bind('head',style)
    cap=[]
    for j in range(16):
        row=[]
        for k in range(48):
            a=k*pi/24
            theta=(.02+.98*(1-j/16))*(2.54-1.31*max(0,cos(a))**2)
            row.append((.545*sin(theta)*sin(a),.503+.54*cos(theta),.5*sin(theta)*cos(a)-.016))
        cap.append(row)
    loft('Roots',cap,'hair',1,.74,False)
    oval('Whorl',(0,1.023,-.024),(.122,.024,.12),'hair')
    for j in range(-5,6):
        a=j*.34
        def pos(r,y,w,turn=0):
            return (r*sin(a+turn),y,-r*.928*cos(a+turn)-.032,w)
        flip=1 if j>=0 else -1
        height={'rowan':.168,'reef':.192,'clover':.067,'dusk':-.27}[style]+.059*sin(j*1.63)
        spread=.41 if style=='rowan' else .605 if style=='reef' else .497
        tuft([pos(.146,1.043,.071),pos(.442,.898,.153,.08),
            pos(.576,.571,.161,.114),pos(.526,.314,.168,.092),
            pos(spread,height+.085,.083,-.013),pos(spread+.048,height,.002,-.135*flip)],
            .83+.09*(j%3),depth=.55,axis=(sin(a),0,-cos(a)),sub=1)
    # Individually placed spans of the fringe, listed from left to right.
    profiles={
        'rowan':[(.2,-.351,-.469,.397,.128),(.178,-.251,-.391,.632,.117),
            (.18,-.098,-.364,.589,.158),(.195,.064,-.123,.527,.119),
            (.179,.206,.343,.605,.115),(.181,.38,.498,.361,.139)],
        'reef':[(-.18,-.354,-.557,.488,.151),(-.222,-.273,-.434,.602,.128),
            (-.228,-.104,.147,.687,.131),(-.191,.069,.295,.548,.168),
            (-.126,.245,.429,.696,.143),(-.05,.362,.607,.51,.139)],
        'clover':[(0,-.422,-.473,.422,.105),(-.049,-.255,-.302,.562,.116),
            (.002,-.148,-.218,.596,.137),(-.01,-.044,.006,.536,.122),
            (.054,.105,.113,.602,.105),(.02,.209,.322,.536,.132),(.113,.352,.49,.46,.128)],
        'dusk':[(.041,-.348,-.431,.371,.102),(.003,-.261,-.381,.59,.142),
            (.026,-.152,-.219,.613,.151),(.068,-.01,-.065,.426,.112),
            (.009,.168,.264,.577,.171),(.065,.316,.478,.45,.132)]
    }
    for i,(root,mid,end,y,w) in enumerate(profiles[style]):
        z=.533-.81*mid*mid
        ez=.531-.736*end*end
        tuft([(root,1.018,.112,.047),(.51*root+.49*mid,.974,.317,w*.93),
            (mid,.832,z-.035,w*1.1),(.63*mid+.37*end,.697,z+.023,w),
            (.28*mid+.72*end,.55*y+.29,ez+.021,w*.53),(end,y,ez,.002)],
            .89+.094*(i%3),depth=.54)
        # A smaller front strand grows diagonally across its neighbour.
        if i%2==1 or style=='rowan':
            sign=1 if end>root else -1
            x=.63*mid+.37*end
            tuft([(root,1.014,.17,.009),(.63*root+.37*mid,.982,.345,.023),
                (mid-.03*sign,.84,z+.023,.044),(x-.019*sign,.713,z+.093,.033),
                (.27*mid+.73*end,.534*y+.307,ez+.059,.013),
                (end+.036*sign,y-.016,ez-.015,.001)],1.17,'hair',.57,sub=1)
    for s in [-1,1]:
        side=.226 if style=='reef' else -.207 if style=='dusk' else .094
        if style!='reef':
            tuft([(s*.314,.916,.214,.024),(s*.39,.721,.381,.063),
                (s*.412,.496,.32,.058),(s*.352,.344,.341,.033),
                (s*.405,.18,.316,.016),(s*.466,.154,.299,.001)],1.16,depth=.5)
            tuft([(s*.361,.799,.27,.016),(s*.511,.636,.187,.043),
                (s*.557,.398,.166,.051),(s*.508,.16,.184,.019),
                (s*.565,.127,.22,.001)],1.05,depth=.55,sub=1)
        tuft([(s*.203,.93,.182,.065),(s*.461,.784,.288,.127),
            (s*.5,.516,.198,.12),(s*.429,.33,.248,.066),(s*.447,side+.047,.245,.04),
            (s*.382,side,.274,.002)],1.09,depth=.81)
    if style=='rowan':
        # A few long wisps lifted off the crown, separate from the broad locks.
        for j in range(3):
            tuft([(.184+.026*j,1.02,.141,.012),(.023+.046*j,1.001,.323+.026*j,.022),
                (-.147+.06*j,.921,.479+.031*j,.019),(-.253+.051*j,.796,.523+.039*j,.013),
                (-.363+.031*j,.65-.014*j,.487+.014*j,.001)],.98+.14*j,depth=.43)
        for s in (-1,1):
            tuft([(s*.339,.801,-.114,.055),(s*.473,.644,-.144,.139),
                (s*.519,.386,-.152,.154),(s*.454,.032,-.157,.134),
                (s*.498,-.116,-.064,.054),(s*.578,-.056,.033,.002)],.96)
            line('Loose curl',[(s*.434,.619,.361,.11),(s*.413,.407,.34,.69),
                (s*.384,.286,.357,.91),(s*.389,.186,.36,.23)],.008,'hair',shade=1.32)
        # Fine loose strands from the side part, pinned with a brass swallow.
        tuft([(.233,.989,.136,.012),(.084,1.106,.169,.041),(-.054,1.079,.182,.029),
             (-.103,.969,.251,.001)],1.15)
        for j in (0,1):
            line('Clip',[(.319,.682-j*.075,.516),(.412,.741-j*.075,.45),
                (.472,.78-j*.075,.361)],.013,'trim')
        star((.374,.691,.512),.079,'trim',4)
        for s in (-1,1):
            tuft([(0,1.014,-.189,.028),(s*.094,1.065,-.189,.089),
                (s*.307,1.176,-.27,.168),(s*.391,1.203,-.299,.128),
                (s*.375,1.153,-.364,.044)],1,'cape',.63)
            tuft([(0,1.014,-.147,.016),(s*.143,1.087,-.123,.024),
                (s*.321,1.143,-.177,.058),(s*.366,1.16,-.224,.009)],.83,'cape',.47)
        bind('ponytail',style)
        for j in range(-3,4):
            x=j*.078
            tuft([(0,.447,.242,.027),(x,.533,-.013,.114),(x+.154,.346,-.236,.155),
                (x+.296,-.014,-.229,.136),(x+.384,-.407,-.225,.118),
                (x+.568,-.568,-.293,.072),(x+.714,-.419+.041*j,-.242,.002)],1+.092*sin(j*2),depth=.88)
        oval('Tail tie',(0,.445,.094),(.177,.119,.138),'cape')
        for s in [-1,1]:
            tuft([(0,.462,.016,.011),(s*.194,.282,-.212,.082),
                (s*.242,-.077,-.357,.071),(s*.275,-.386,-.281,.019)],1,'cape',.26)
    if style=='reef':
        # Navy windswept locks with a broad, swept leather headband.
        turn('Headband',[(.663,.561,.581),(.686,.594,.586),(.796,.568,.553),(.836,.52,.493)],'lining',32,
             warp=lambda p,a:(p[0],p[1]-.118*p[0],p[2]))
        for i in range(-2,3):
            x=.145*i
            tuft([(-.13,.754,.312,.055),(x*.71,.87,.511-.012*i*i,.116),
                (x+.06,1.038,.24,.159),(x+.149,1.143,.023,.098),
                (x+.204,1.177+.076*cos(2*i),-.211,.001)],.97+.17*(i%2))
        for s in [-1,1]:
            x=.171*s
            y=.803-.092*x
            for label,offset,radius,color in [('Buckle',.551,.157,'lining'),('Gilding',.588,.147,'trim'),('Lens',.631,.116,'#077b92')]:
                oval(label,(x,y,offset),(radius,radius,.056),color,n=24,levels=12)
            line('Gleam',[(x-.091,y,.676,.08),(x-.054,y+.061,.684),(x+.011,y+.087,.672,.05)],.014,milk)
            tuft([(s*.38,.79,-.013,.077),(s*.568,.57,-.061,.105),
                (s*.626,.388,-.11,.065),(s*.731,.397,-.185,.003)],.94)
        line('Bridge',[(-.047,.794,.63),(0,.81,.627),(.047,.798,.63)],.019,'trim')
        bind('ponytail',style)
        for i in [-1,1]:
            tuft([(0,.066,-.032,.033),(i*.126,-.018,-.071,.063),
                (i*.25,-.278,-.082,.047),(i*.318,-.415,-.161,.019)],1,'cape',.29)
    if style=='clover':
        # Two full loose puffs, with a woven band of tiny garden flowers.
        for s in (-1,1):
            for j in range(5):
                a=j*pi*.4
                x=s*(.526+.129*sin(a))
                z=-.169+.158*cos(a)
                tuft([(s*.416,.697,-.146,.049),(x,.876,z,.151),
                    (x+s*.185,.591,z,.177),(x+s*.108,.263,z-.023,.155),
                    (x+s*.162,.115,z+.064,.099),(x+s*.29,.192,z+.017,.003)],.86+.114*(j%3),depth=.92)
            flower((s*.48,.812,.202),.141)
            for k in [-1,1]:
                tuft([(s*.408,.866,.158,.014),(s*(.46+.081*k),1.026,.051,.072),
                      (s*(.493+.169*k),1.133,.012,.001)],1,'cape',.4)
        bind('ponytail',style)
        flower((0,.235,-.054),.16)
    if style=='dusk':
        for s in (-1,1):
            for j in range(3):
                x=s*(.374+.08*j)
                tuft([(x*.83,.844,-.149,.049),(x,.381,-.177,.118),
                    (x*.867,-.007,-.118,.144),(x*1.26,-.374,-.068,.112),
                    (x*.934,-.693+.082*j,.022,.002)],1.03+.1*j,depth=.69)
        def brim(p,a):
            x,y,z=p
            return x,y+.184*x-.077*cos(2*a)+.044*sin(3*a),z
        turn('Moon brim',[(.815,.419,.44),(.808,.994,.924),(.841,1.024,.926),
             (.899,.686,.669),(.926,.552,.526)],'lining',44,2,warp=brim)
        turn('Crown',[(.831,.7,.685),(.971,.613,.625), (1.213,.398,.432,.05,-.052),
            (1.494,.208,.211,.184,-.194),(1.592,.123,.132,.336,-.148),
            (1.555,.065,.064,.553,.026),(1.418,.004,.004,.571,.077)],'cape',28,2,warp=brim)
        turn('Milky way',[(.83,.742,.736),(.92,.713,.704),(.991,.627,.645)],'trim',32,1,warp=brim)
        for i in range(3):
            x=-.638-i*.098
            z=.553-.1*i
            line('Chain',[(x,.782,z),(x,.516-.062*i,z)],.007,'trim')
            star((x,.516-.062*i,z),.04,'jewel')
        for s in [-1,1]:
            path=[]
            for k in range(24):
                a=k*pi/12
                x=.2*s+.163*cos(a)
                path.append((x,.398+.142*sin(a),.554-.343*x*x))
            line('Wire',path,.007,'trim',loops=True)
            line('Temple',[(s*.36,.4,.513),(s*.462,.411,.332),(s*.483,.362,.149)],.009,'trim')
        line('Bridge',[(-.039,.398,.553),(0,.414,.557),(.039,.398,.553)],.008,'trim')
        star((.24,1.144,.456),.116,'jewel')
        line('Tassel',[(.571,1.448,.077),(.577,1.294,.08)],.007,'trim')
        star((.577,1.269,.081),.094,'trim',5)
        bind('ponytail',style)
        for i in range(-2,3):
            x=i*.14
            tuft([(x,.114,.031,.108),(x*1.25,-.44,.042,.156),
                (x*1.5,-.868,.014,.138),(x*1.414,-1.134+.1*cos(i),-.188,.002)],.91+.097*(i%3),depth=.69)

for style in classics:
    cheek,jaw,eye_h,tilt=features[style]
    face(style)
    hair(style)
    # Remove accessories from the common head. The realtime loader
    # combines the two geometries into a single batch for adventurers.
    head=batches[style+'_head']
    props=('Clip','North star','Chain','Wire','Temple','Bridge','Buckle','Gilding','Lens','Gleam',
           'Headband','Moon brim','Crown','Milky way','Tassel','Petal','Pollen')
    accessories=[entry for entry in head if entry[0].name.startswith(props) or entry[1] in ('cape','jewel')]
    batches[style+'_accessories']=accessories
    batches[style+'_head']=[entry for entry in head if entry not in accessories]

# A proportioned skeleton with overlapping garment seams for large poses.
# Plates, trims and embroidery are generated on the same cross sections as
# the clothing, so they follow the folds through every rotation.
def panel(name,rows,pigment,phase=0,fold=.034,points=32):
    def drape(p,a):
        x,y,z=p
        r=1+fold*(cos(9*a+phase)+.26*sin(15*a+phase))
        lift=max(0,-y)*(.11*cos(a*5+phase)+.07*sin(2*a))
        return x*r,y+lift,z*r
    turn(name,rows,pigment,points,1,warp=drape)

def tailoring(style):
    sea=style=='reef'
    mage=style=='dusk'
    garden=style=='clover'
    bind('hips',style)
    turn('Seat',[(-.139,.198,.137),(-.094,.239,.167),(-.047,.238,.17),
        (.055,.196,.131),(.114,.182,.131)],'lining',24,1)
    if not sea:
        radius=.357 if garden else .33
        hem=-.329 if mage else -.248 if garden else -.236
        def skirt(p,a):
            x,y,z=p
            t=-min(0,y)
            fold=1+t*.27*sin(10*a+1.24*y)+t*.148*sin(6*a+2.1*y)
            lift=(.072*cos(6*a)+(.391*cos(a) if mage else .142*sin(2*a)+.173*cos(a)))*t
            return x*fold,y+lift,z*fold
        turn('Bias cut',[(hem,radius,.24),(hem+.029,radius,.245),(-.08,.274,.191),
            (-.006,.228,.171),(.077,.194,.148)],'lining' if mage else 'coat',48,1,warp=skirt)
        turn('Binding',[(hem-.009,radius,.248),(hem+.003,radius+.014,.249),
            (hem+.014,radius,.241)],'trim',48,1,warp=skirt)
        turn('Petticoat',[(hem-.032,radius-.022,.225),(hem-.017,radius+.006,.244),
            (hem+.03,radius-.014,.226)],milk if not mage else 'cape',48,1,warp=skirt)
        if garden:
            for j in range(10):
                a=j*pi/5
                lock('Petal apron',[(.18*sin(a),.055,.131*cos(a),.029),(.253*sin(a),-.067,.18*cos(a),.109),
                    (.317*sin(a),-.143,.232*cos(a),.125),(.372*sin(a),-.241,.281*cos(a),.007)],
                    milk if j%2==0 else 'cape',depth=.19,axis=(sin(a),0,cos(a)),sub=2)
        elif mage:
            for j in range(9):
                a=j*2*pi/9
                x,y,z=skirt((.318*sin(a),-.19,.233*cos(a)),a)
                star((x,y,z),.023,'jewel',4)
    turn('Belt',[(.002,.222,.165),(.012,.244,.178),(.077,.22,.162),
        (.094,.199,.147)],'cape' if mage or garden else 'boot',28)
    if style=='rowan' or sea:
        s=1 if sea else -1
        panel('Crossbody bag',[(-.117,.089,.046,s*.209,.14),(-.1,.114,.059,s*.209,.141),
              (.051,.105,.064,s*.209,.143),(.061,.096,.058,s*.209,.142)],'boot',fold=0)
        line('Envelope edge',[(s*.127,.037,.196),(s*.19,-.018,.214),(s*.282,.031,.197)],.008,'trim')
        oval('Wax',(s*.197,-.016,.212),(.026,.027,.009),'cape')
    elif garden:
        flower((-.188,.026,.122),.083)
    else:
        for i in range(2):
            line('Filigree',[(0,.044,.194),(-.101,.008-.027*i,.19),(-.223,.041,.088)],.005,'trim')
    oval('Clasp',(0,.049,.177),(.052,.042,.019),'trim',n=16)
    oval('Enamel',(0,.049,.194),(.034,.025,.011),'lining')
    star((0,.049,.206),.024,'jewel')
    bind('chest',style)
    # Narrow waist, a soft ribcage and a continuous neck into the jaw.
    turn('Bodice',[(-.258,.202,.142),(-.169,.189,.133),
        (-.088,.182,.128),(.042,.231,.161),(.124,.235,.152),(.184,.218,.127),
        (.231,.119,.105)],milk if garden else 'coat',28,2)
    turn('Throat',[(.132,.098,.092),(.218,.073,.071),(.323,.077,.074),
         (.399,.099,.096)],'skin',20)
    if sea:
        turn('Neckerchief',[(.125,.099,.094),(.167,.187,.145),(.234,.156,.123),(.252,.097,.087)],'cape',24)
        for s in [-1,1]:
            # Cropped, open-sided officer's jacket with a double lapel.
            tuft([(s*.176,.19,.073,.072),(s*.176,.149,.139,.095),
                (s*.134,.034,.146,.075),(s*.123,-.147,.128,.064),
                (s*.163,-.232,.093,.019)],1,'lining',.32)
            line('Jacket piping',[(s*.214,.186,.091),(s*.095,.087,.176),
                 (s*.062,-.081,.148),(s*.111,-.21,.121)],.008,'trim')
            for y in [0,-.067,-.128]:
                oval('Brass stud',(s*.138,y,.165+.227*y),(.012,.012,.01),'trim')
        turn('Kerchief',[(.095,.226,.161),(.145,.253,.186),(.196,.23,.174),(.21,.101,.088)],
             'cape',24,1,warp=lambda p,a:(p[0],p[1]-.057*cos(a),p[2]))
        for s in [-1,1]:
            tuft([(0,.089,.182,.02),(s*.034,-.002,.207,.05),
                (s*.076,-.132+.045*s,.186,.014)],1,'cape',.32)
        oval('Knot',(0,.067,.193),(.038,.041,.031),'trim')
    elif garden:
        turn('Collar',[(.139,.173,.157),(.202,.186,.145),(.228,.12,.103)],milk,24)
        for s in [-1,1]:
            line('Suspenders',[(s*.18,.169,.084),(s*.132,.036,.149),
                 (s*.109,-.194,.114)],.022,'lining')
            oval('Button',(s*.127,.002,.151),(.022,.023,.011),'trim')
            lock('Bow',[(0,.129,.155,.017),(s*.106,.157,.155,.075),
                (s*.139,.147,.127,.061)],'cape',depth=.57)
        flower((0,.136,.183),.071)
        for y in [.017,-.066,-.149]:
            oval('Buttons',(0,y,.165+.154*y),(.011,.012,.011),'lining')
    elif mage:
        turn('Cowl',[(.067,.186,.155),(.115,.287,.191),(.171,.315,.165),
            (.231,.151,.119),(.266,.093,.077)],'cape',32,2,
            warp=lambda p,a:(p[0],p[1]-.075*cos(2*a),p[2]))
        for side in [-1,1]:
            line('Gold thread',[(side*.261,.172,.104),(side*.184,.085,.157),
                (side*.077,.041,.167),(0,-.011,.189)],.007,'trim')
            line('Darts',[(side*.091,.028,.143),(side*.064,-.087,.134),
                 (side*.096,-.219,.141)],.008,'trim')
        star((0,.019,.195),.075,'trim')
        oval('Pearl',(0,.026,.217),(.029,.044,.021),'jewel')
    else:
        # Fitted travel blouse under an asymmetric wine-red shoulder mantle.
        panel('Sash',[(-.252,.194,.136),(-.222,.219,.157),(-.201,.194,.138),
              (-.153,.2,.142),(-.128,.189,.137)],'lining',.45,.017)
        for side in (-1,1):
            line('Seam',[(side*.118,.101,.14),(side*.109,-.041,.134),
                (side*.122,-.126,.109),(side*.122,-.229,.137)],.009,'trim')
        for k in range(3):
            y=-.075*k
            line('Silk fastening',[(-.073,y,.157),(-.03,y-.024,.169),
                (.042,y-.027,.166),(.069,y+.009,.153)],.006,milk)
            oval('Clasp',(.043,y-.021,.167),(.014,.013,.007),'trim')
        def shawl(p,a):
            x,y,z=p
            r=1+.044*sin(7*a+3*y)+.024*cos(11*a)
            return x*r,y-.23*x-.037*cos(3*a)+.056*sin(a+.82),z*r
        turn('Mantle',[(.054,.287,.199),(.082,.315,.196),(.121,.321,.193),
            (.168,.263,.189),(.191,.193,.161),(.213,.138,.118)],'cape',40,2,warp=shawl)
        turn('Mantle edge',[(.046,.292,.201),(.064,.314,.2),(.075,.317,.199)],'trim',40,1,warp=shawl)
        for i in range(2):
            turn('Wrap',[(.124+.034*i,.124,.123),(.141+.034*i,.217,.169),
                 (.185+.033*i,.228,.172),(.205+.032*i,.167,.153),
                 (.243+.033*i,.138,.128)],'cape',26,1,.92+.137*i,
                 lambda p,a:(p[0],p[1]-.042*cos(a*2)-p[0]*.145*(-1 if i else 1),p[2]))
        for j in [-1,1]:
            tuft([(.128,.123,.174,.021),(.122+j*.039,.009,.192,.051),
                  (.124+j*.051,-.104+.035*j,.17,.019)],1,'cape',.34)
        oval('Brooch',(.126,.128,.183),(.062,.069,.023),'trim',n=22)
        oval('Sea glass',(.126,.128,.204),(.043,.05,.019),'jewel',n=18)
        star((.119,.142,.225),.02,milk)
    for s,j in [(-1,'l'),(1,'r')]:
        bind('upper_arm_'+j,style)
        if garden:
            panel('Blouse',[(-.216,.067,.066),(-.193,.121,.123),(-.107,.149,.151),
                (.046,.112,.112),(.082,.058,.055)],milk,fold=.079)
            turn('Elastic',[(-.216,.068,.069),(-.183,.101,.098),(-.153,.102,.101)],'cape')
        else:
            if style=='rowan':
                panel('Puffed shoulder',[(-.214,.076,.079),(-.184,.103,.104),
                     (-.108,.133,.136),(-.015,.128,.12),(.058,.104,.11),(.073,.05,.064)],milk,fold=.064)
                turn('Tailored cuff',[(-.228,.073,.078),(-.201,.096,.096),(-.173,.1,.101)],'coat')
            turn('Shoulder',[(-.312,.054,.056),(-.213,.067,.069),(-.065,.09,.098),
                 (.033,.107,.11),(.09,.038,.038)],'coat',18)
            if mage or sea:
                panel('Epaulette',[(-.158,.113,.116),(-.129,.115,.12),
                    (-.034,.122,.118),(.064,.089,.1),(.083,.047,.053)],'lining',fold=.027)
                turn('Braid',[(-.157,.095,.094),(-.157,.126,.127),(-.135,.124,.124),(-.121,.101,.099)],'trim')
                star((0,-.056,.128),.037,'trim')
        if garden:
            turn('Bare arm',[(-.322,.051,.055),(-.268,.058,.063),(-.142,.069,.068)],'skin')
        bind('forearm_'+j,style)
        turn('Forearm',[(-.29,.043,.043),(-.207,.052,.053),(-.11,.064,.068),
              (-.043,.064,.064),(.048,.047,.057)],'skin' if garden else 'coat',20)
        if mage:
            panel('Flared sleeve',[(-.276,.151,.145),(-.2,.102,.104),
                 (-.062,.074,.079),(.019,.065,.068)],'lining')
            turn('Braid',[(-.28,.131,.132),(-.279,.167,.159),(-.259,.156,.154),(-.242,.121,.123)],'trim',24)
            oval('Cuff lining',(0,-.278,0),(.135,.009,.134),'lining',n=24)
        else:
            turn('Bracer',[(-.264,.052,.052),(-.193,.071,.069),
                (-.108,.077,.083),(-.099,.061,.064)],'boot' if not garden else 'cape')
            for y,w in [(-.233,.069),(-.128,.081)]:
                turn('Rib',[(y-.008,w-.005,w),(y,w+.005,w+.006),(y+.009,w,w)],'trim' if not garden else milk)
        bind('hand_'+j,style)
        # Fingers fold around a grip with the thumb in opposition.
        glove='glove'
        oval('Palm',(0,-.047,.016),(.064,.083,.067),glove,n=16)
        for k in range(4):
            h=sin(pi*k/3)
            oval('Finger',(-s*.009,-.038-.026*k,.066),(.052+.008*h,.017,.024),
                 glove,-s*.149,n=12,levels=7,shade=.88+.047*k)
        oval('Thumb',(-s*.051,-.036,.045),(.027,.051,.032),glove,-s*.41)
        line('Glove dart',[(s*.051,-.016,.049),(s*.067,-.057,.015),(s*.046,-.094,.024)],.005,'trim')
        bind('upper_leg_'+j,style)
        turn('Thigh',[(-.464,.066,.069),(-.389,.086,.093),
            (-.264,.098,.107),(-.161,.113,.119),(-.065,.116,.137),
            (.035,.104,.109)],'lining' if sea else '#342640',20)
        if sea:
            panel('Seafarer trousers',[(-.317,.083,.085),(-.258,.139,.147),
                (-.161,.154,.146),(-.054,.133,.133),(.021,.109,.113)],'lining',fold=.058)
        if garden:
            turn('Stocking',[(-.469,.081,.082),(-.43,.092,.095),(-.38,.098,.101),(-.29,.113,.117)],milk)
            oval('Knitted knee',(0,-.422,.005),(.092,.104,.098),milk,n=16)
        if not mage:
            turn('Band',[(-.322,.103,.107),(-.296,.119,.122),(-.267,.109,.11)],'boot' if sea else 'cape')
            oval('Fastener',(s*.072,-.291,.088),(.019,.021,.014),'trim')
        bind('shin_'+j,style)
        turn('Shin',[(-.454,.055,.067),(-.326,.065,.075,0,-.008),(-.196,.083,.092,0,-.021),
             (-.097,.091,.098,0,-.01),(.022,.086,.092),(.061,.057,.059)],milk if garden else '#342640',20)
        top=.025 if sea else -.219 if garden else -.037 if mage else -.099
        w=.132 if sea else .102 if garden else .109
        turn('Calf boot',[(-.458,.067,.081),(-.343,.075,.088),(-.298,.091,.103),
              (top-.061,w,.117),(top,w,.115)],'boot',24)
        turn('Turned cuff',[(top-.061,w,.118),(top-.044,w+.022,.138),
              (top+.015,w+.012,.126),(top+.019,w-.014,.109)],'cape' if not sea else 'coat',20)
        turn('Cuff line',[(top-.03,w-.006,.112),(top-.019,w+.025,.138),
             (top-.008,w+.025,.14),(top+.006,w+.009,.126)],'trim',20)
        if garden:
            flower((s*.062,top-.039,.109),.039)
        elif mage:
            line('Ornament',[(0,-.37,.089),(s*.036,-.225,.105),(s*.042,-.067,.105)],.006,'trim')
            star((s*.046,-.145,.106),.035,'jewel')
        else:
            for k in [-1,1]:
                line('Lacing',[(k*.043,-.19,.116),(0,-.214,.118),(-k*.041,-.242,.113)],.005,milk)
                line('Lower tie',[(-k*.041,-.242,.113),(0,-.264,.113),(k*.044,-.301,.104)],.005,milk)
        bind('ankle_'+j,style)
        def last(p,a):
            x,y,z=p
            return x*(1+.74*max(0,z)),y+.008*max(0,cos(a))**3,z
        turn('Sole',[(-.1,.083,.136,0,.052),(-.1,.098,.167,0,.062),
            (-.066,.107,.171,0,.066),(-.05,.095,.158,0,.061)],sole,24,2,warp=last)
        turn('Shoe',[(-.071,.096,.166,0,.066),(-.044,.103,.169,0,.066),
            (.02,.099,.139,0,.044),(.08,.074,.085),(.115,.057,.059)],'boot',24,2,warp=last)
        line('Welt',[(-.096,-.043,.113),(-.062,-.046,.204),(0,-.046,.233),
             (.062,-.046,.204),(.096,-.043,.113)],.006,'trim')
    bind('trail_sabre',style)
    line('Handle',[(0,0,-.147),(0,0,.147)],.022,'boot')
    if style=='rowan':
        for s in [-1,1]:
            tuft([(0,0,.111,.009),(s*.108,0,.107,.05),(s*.183,0,.189,.002)],1,'trim',.63,(0,1,0))
        tuft([(0,0,.097,.036),(0,0,.187,.08),(.015,0,.367,.061),
            (.037,0,.536,.056),(.091,0,.699,.001)],1,'#6fe7f3',.48,(0,1,0))
        line('Edge',[(.014,.015,.184),(.021,.023,.321),(.03,.023,.457),(.086,.006,.679,.02)],.009,milk)
    elif sea:
        line('Anchor',[(0,0,.01),(0,0,.552)],.026,'trim')
        for s in [-1,1]:
            line('Fluke',[(0,0,.523),(s*.123,0,.491),(s*.191,0,.406)],.026,'trim')
            tuft([(s*.139,0,.47,.007),(s*.179,0,.395,.089),(s*.168,0,.317,.002)],1,'jewel',.57,(0,1,0))
        oval('Crossbar',(0,0,.197),(.153,.033,.032),'trim')
        oval('Glass',(0,0,.504),(.049,.048,.047),'jewel')
    elif garden:
        line('Stem',[(0,0,.05),(.031,0,.29),(0,0,.487)],.024,'lining')
        for k in range(6):
            a=2*pi*k/6
            oval('Petal',(.113*sin(a),.113*cos(a),.498),(.068,.111,.043),milk,-a)
        oval('Pollen',(0,0,.505),(.084,.087,.088),'trim')
        for s in [-1,1]:
            tuft([(0,0,.173,.013),(s*.075,0,.259,.068),(s*.141,0,.317,.002)],1,'cape',.36,(0,1,0))
    else:
        line('Wand',[(0,0,.099),(0,0,.354)],.024,'trim')
        line('Moon',[(.166*sin(i*pi/10),0,.476+.175*cos(i*pi/10)) for i in range(20)],.014,'trim',loops=True)
        oval('Planet',(0,0,.477),(.069,.069,.07),'jewel',n=20)
        for j in (-1,1):
            oval('Satellite',(.161*j,0,.475),(.034,.035,.037),milk)
for style in classics:
    tailoring(style)

# Keep linked sources fully editable. Hair and clothing use per-object
# palette overrides so a stylist can recolour a single character.
for style in classics:
    for s,j in [(-1,'l'),(1,'r')]:
        pivots[style,'upper_arm_'+j].rotation_euler.y=-s*.223
        pivots[style,'upper_arm_'+j].rotation_euler.x=.15
        pivots[style,'forearm_'+j].rotation_euler.x=.16
        pivots[style,'ankle_'+j].scale=(1,1,1)
        pivots[style,'hand_'+j].scale=(1,1,1)
    pivots[style,'hand_r'].rotation_euler.x=-.89
    pivots[style,'head'].scale={'rowan':(.722,.711,.705),'reef':(.699,.68,.642),
        'clover':(.743,.759,.727),'dusk':(.667,.659,.693)}[style]
    pivots[style,'hips'].scale={'rowan':(.932,.959,1.),'reef':(.996,.955,1.),
        'clover':(.944,.941,1.),'dusk':(.9,.918,1.)}[style]
ranger()
scene.display.shading.light='STUDIO'
scene.display.shading.studio_light='paint.sl'
scene.display.shading.color_type='MATERIAL'
scene.view_settings.exposure=.52
scene.world=bpy.data.worlds.new('Skyvale')
scene.world.color=(.395,.61,.68)
camera=bpy.data.cameras.new('Lineup')
camera.type='ORTHO'
camera.ortho_scale=10.6
view=bpy.data.objects.new('Lineup',camera)
scene.collection.objects.link(view)
scene.camera=view
view.location=(0,-14,2.1)
view.rotation_euler=(Vector((0,0,1.365))-view.location).to_track_quat('-Z','Y').to_euler()
scene.render.engine='BLENDER_WORKBENCH'
scene.display.shading.show_specular_highlight=False
scene.display.shading.show_cavity=True
scene.display.shading.cavity_type='WORLD'
scene.display.render_aa='16'
scene.render.resolution_x=1860
scene.render.resolution_y=656
scene.render.resolution_percentage=100
scene.render.filepath=str(out/'lineup.png')
path=root_dir/'src/world/nodes/art'
for label in (() if solo else ('ankle_l','ankle_r','hand_l','hand_r')):
    batches[label]=batches['rowan_'+label]
    for style in classics:
        del batches[style+'_'+label]
ranger_parts = {key:batches.pop(key) for key in list(batches) if key.startswith('alder_')}
pack(path/'ranger.mesh.json',ranger_parts,indirect=True)
if not solo:
    pack(path/'travellers.mesh.json',batches,indirect=True)
import json
scales = json.loads((path/'travellers.bind.json').read_text())['scales'] if solo else {}
for name in (['alder'] if solo else swatches):
    scales[name] = {}
    for key in ('head','hips','hand_l','hand_r','ankle_l','ankle_r'):
        x,depth,height=pivots[name,key].scale
        scales[name][key]=[round(x,4),round(height,4),round(depth,4)]
(path/'travellers.bind.json').write_text(json.dumps(dict(joints=joints,palettes=dyes,scales=scales),indent=2)+'\n',encoding='utf-8')
if solo:
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'ranger.blend'),compress=True)
    sys.exit(0)
bpy.ops.wm.save_as_mainfile(filepath=str(out/'travellers.blend'),compress=True)

bpy.ops.render.render(write_still=True)
