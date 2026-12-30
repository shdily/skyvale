"""Rose Procession. Rebuild with Blender 5.3, using no external assets.

blender -b --factory-startup -P web/scripts/blender/build_rose_parade.py
Append -- --library <unused.blend> to save the linked, editable presentation.
The temporary scene never becomes the active scene of an open Blender window.
"""
from contextlib import ExitStack
from importlib.util import spec_from_file_location, module_from_spec
import json
from math import pi, sin, cos, tau, sqrt
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

SOURCE=Path(__file__).resolve()
DEST=SOURCE.parents[2]/'src/world/festival/pinkParadeData.ts'
spec=spec_from_file_location('palace_authoring',SOURCE.with_name('build_rose_palace.py'))
P=module_from_spec(spec)
spec.loader.exec_module(P)
Form=P.Form
oval=P.oval
sparkle=P.sparkle
gem=P.cut_gem

# Supplement the palace enamels. All linked pieces share one swatch set.
P.SWATCH.update({
    'lacquer':('691135',2),'velour':('a82254',0),'cinnabar':('e83c46',2),
    'midnight':('23153f',0),'jade':('087775',2),'leaf':('55bc80',0),
    'cypress':('155554',0),'feather':('296994',2),'navy':('2a356f',0),
    'sea':('14b5af',2),'teal':('15648a',4),'marigold':('ffb347',5),
    'petal':('ffb1ce',0),'lipstick':('e71b63',0),'dawn':('fd8296',0),
    'halo':('fff2ae',5),'silk':('ff674b',5),'pearlglass':('83f2ef',4),
})
P.COLOURS={name:i for i,name in enumerate(P.SWATCH)}


def sheet(m,col,*verts):
    """Two paper faces with distinct normals for an opaque, front-sided pass."""
    m.flat(col,*verts)
    m.flat(col,*reversed(verts))


def turned(m,levels,n=16,cap=False,base=False,smooth=True):
    """Elliptical sections (height, X radius, Z radius, colour, optional fluting)."""
    prev=None
    for y,rx,rz,col,*flutes in levels:
        section=[]
        for i in range(n):
            a=tau*i/n
            size=(1+flutes[0] if flutes and i%2 else 1)
            section.append(m.vertex((rx*size*sin(a),y,rz*size*cos(a))))
        if prev:
            for i,v in enumerate(section):
                m.face(col,prev[i-1],prev[i],v,section[i-1],smooth=smooth)
        elif base:
            m.face(col,*reversed(section))
        prev=section
    if cap:
        m.face(levels[-1][3],*section)


def bead(m,x,y,z,rx,ry,rz,col,n=8):
    with m.at(x,y,z):
        turned(m,[(-ry*.96,rx*.27,rz*.27,col),(-ry*.53,rx*.87,rz*.87,col),
                  (ry*.27,rx,rz,col),(ry*.83,rx*.54,rz*.54,col),
                  (ry*.98,rx*.19,rz*.19,col)],n,True,True)


def sweep(m,path,sides=8):
    """Rounded turned edges on a tapering swept section in a vertical plane."""
    prev=None
    for i,(p,r,col) in enumerate(path):
        t=(Vector(path[min(i+1,len(path)-1)][0])-Vector(path[max(0,i-1)][0])).normalized()
        u=Vector((1,0,0))
        v=t.cross(u).normalized()
        row=[]
        for j in range(sides):
            a=tau*j/sides
            row.append(m.vertex(Vector(p)+r*(cos(a)*u+sin(a)*v)))
        if prev:
            for j,k in enumerate(row):
                m.face(col,prev[j-1],prev[j],k,row[j-1],smooth=True)
        prev=row


def heart(m,x,y,z,r,col):
    for side in (-1,1):
        m.ray([(x+side*px*r,y+py*r,z) for px,py in (
            (0,-.78),(.63,-.23),(.94,.18),(.94,.52),(.72,.81),(.32,.84),(0,.48)
        )],r*.091,col,5)
    gem(m,x,y+.13*r,z,r*.7,r*1.04,'ruby')


def sash(m,x,y,z,k):
    """A hand-tied double ribbon with pierced tails."""
    def p(u,v,w):
        return x+k*u,y+k*v,z+k*w
    for s in (-1,1):
        a,b,c,d,e=p(0,0,0),p(.41*s,.31,0),p(.57*s,.26,.12),p(.52*s,-.17,.09),p(.24*s,-.12,.18)
        sheet(m,'petal',a,b,c,e)
        sheet(m,'rose',c,d,e)
        sheet(m,'orchid',a,e,d)
        sheet(m,'lipstick',p(.11*s,-.07,0),p(.29*s,-.07,.01),p(.37*s,-.5,.06),p(.16*s,-.4,.09))
        sheet(m,'dawn',p(.16*s,-.4,.09),p(.37*s,-.5,.06),p(.45*s,-.81,.14),p(.31*s,-.72,.12))
        sheet(m,'rose',p(.16*s,-.4,.09),p(.31*s,-.72,.12),p(.16*s,-.95,.15))
    bead(m,x,y,z+.11*k,.144*k,.116*k,.13*k,'honey',6)


def blossom(m,x,y,z,k,outer,inner):
    """Successive overlapping rose petals, shown face-on along the route."""
    def point(a,r,depth):
        return x+k*cos(a)*r,y+k*sin(a)*r,z+k*depth
    for n,size,d,col in ((6,1.,.0,outer),(5,.69,.19,inner),(4,.37,.33,'dawn')):
        for i in range(n):
            a=tau*i/n+d*3.
            v=point(a-.48,size*.26,d+.19)
            b=point(a-.63,size*.78,d)
            c=point(a-.19,size,d+.14)
            e=point(a+.58,size*.85,d+.28)
            m.flat(col,v,b,c)
            m.flat(col,v,c,e)
    gem(m,x,y,z+k*.55,k*.31,k*.41,'marigold')


def bouquet():
    m=Form('Rose spray')
    for s in (-1,1):
        for x,y,rise in ((.29,.03,.46),(.23,.28,.62),(.07,.31,.65),(.31,-.07,-.15)):
            a=(s*x*.38,y-.14,0)
            c=(s*(x+.29),rise,-.06)
            d=(s*(x+.08),rise*.67,.082)
            sheet(m,'jade',a,(s*(x*.6),rise*.84,-.04),c,d)
            sheet(m,'leaf',a,d,c,(s*(x+.16),y-.14,-.092))
    for i,(x,y,k,a,b) in enumerate((
            (-.32,.17,.213,'lipstick','dawn'),(.27,.34,.232,'dawn','petal'),
            (-.11,.4,.16,'petal','cerise'),(.03,.058,.25,'rose','lipstick'),
            (.36,-.064,.15,'petal','blush'))):
        blossom(m,x,y,.041*i,k,a,b)
    sash(m,-.1,-.078,.216,.44)
    return m


def wheel():
    """Axle is local Z. The gilded outer cheek faces away from the carriage."""
    m=Form('Dawn wheel')
    n=24
    # Circular ash felloe, tyre and twin rolled brass beads.
    for (z0,r0),(z1,r1),color in (
        ((-.095,.707),(-.05,.75),'plum'),((-.05,.75),(.066,.75),'midnight'),
        ((.066,.75),(.121,.701),'honey'),((.121,.701),(.119,.646),'velour'),
        ((.119,.646),(.099,.606),'chamfer'),((.099,.606),(-.071,.606),'copper'),
        ((-.071,.606),(-.095,.707),'honey')):
        m.trim(oval(0,0,r0,r0,n),z0,oval(0,0,r1,r1,n),z1,color)
    m.panel(oval(0,0,.176,.176,12),.077,'honey',(0,0,.184))
    m.trim(oval(0,0,.176,.176,12),-.11,oval(0,0,.176,.176,12),.077,'copper')
    for i in range(10):
        a=tau*i/10
        def p(r,u,depth):
            return (r*cos(a)-u*sin(a),r*sin(a)+u*cos(a),depth)
        for s in (-1,1):
            m.ray([p(.11,0.,0.),p(.34,s*.079,.012),p(.50,s*.072,.024),
                   p(.626,0.,.032)],.025,'chamfer' if s<0 else 'honey',4)
        x,y,z=p(.677,0.,.137)
        gem(m,x,y,z,.066,.088,'opal' if i%2 else 'ruby')
        x,y,z=p(.399,0.,.041)
        m.panel(oval(x,y,.043,.043,5),z,'marigold',(x,y,z+.047))
    bead(m,0,0,.13,.124,.124,.116,'azure')
    sparkle(m,0,0,.239,.071)
    return m


def coach():
    m=Form('Festival coach')
    # Shell and seat are open at the top. The pleated lower hemisphere is
    # separated from the gold waist by a recessed band of plum lacquer.
    turned(m,[(.49,.76,1.51,'midnight'),(.62,1.09,1.81,'copper'),
              (.69,1.1,1.90,'honey'),(.77,1.06,1.85,'lacquer'),
              (1.14,1.39,2.19,'cerise',.09),(1.40,1.445,2.21,'rose',.062),
              (1.58,1.31,2.08,'dawn',.04),(1.65,1.335,2.08,'chamfer'),
              (1.73,1.33,2.08,'honey'),(1.79,1.15,1.84,'lacquer'),
              (1.72,1.057,1.72,'velour')],24,True,True)
    for i in range(12):
        a=tau*i/12
        m.ray([(rx*sin(a),y,rz*cos(a)) for rx,y,rz in (
            (1.07,.77,1.86),(1.42,1.15,2.22),(1.46,1.4,2.23),
            (1.342,1.58,2.11),(1.351,1.68,2.094))],.033,'honey',5)
    for s in (-1,1):
        # Seats face one another. Handrails bend around the upholstered ends.
        with m.at(0,0,s*1.12,0 if s==-1 else pi):
            turned(m,[(1.69,.93,.46,'velour'),(1.81,.99,.455,'cerise'),
                      (1.89,.92,.393,'dawn')],12,True)
            m.block(0,2.08,-.345,1.54,.64,.19,'velour')
            m.ray([(-.82,1.85,-.34),(-.8,2.32,-.34),(-.47,2.52,-.36),
                   (0,2.58,-.37),(.47,2.52,-.36),(.8,2.32,-.34),(.82,1.85,-.34)],.081,'honey')
            m.panel(oval(0,2.27,.763,.249,12),-.224,'cerise',(0,2.29,-.17))
            for j in (-1,0,1):
                gem(m,j*.39,2.26,-.157,.096,.13,'marigold')
            for j in (-1,1):
                m.ray([(j*.846,1.86,.359),(j*.846,2.02,.357),
                       (j*.846,2.12,.13),(j*.81,2.28,-.29)],.067,'chamfer')
        with m.at(yaw=s*pi/2):
            # A swept glass port set in a thick stepped bezel.
            for w,h,wi,hi,z,zi,col in (
                    (.823,.419,.773,.358,1.45,1.574,'lacquer'),
                    (.773,.358,.685,.289,1.574,1.61,'honey'),
                    (.685,.289,.626,.241,1.61,1.55,'copper')):
                m.trim(oval(0,1.236,w,h,20),z,oval(0,1.236,wi,hi,20),zi,col)
            for i in range(12):
                a,b=tau*i/12,tau*(i+1)/12
                m.flat(('teal','pearlglass','peony','azure')[i%4],
                       (.634*cos(a),1.236+.245*sin(a),1.554),
                       (.634*cos(b),1.236+.245*sin(b),1.554),(0,1.236,1.604))
            sparkle(m,0,1.236,1.612,.156,'halo')
            for j in (-1,1):
                m.ray([(j*.81,1.61,1.42),(j*.62,1.87,1.366),
                       (j*.41,1.89,1.32),(j*.21,1.76,1.349)],.045,'honey')
            m.block(0,.75,1.503,1.17,.11,.523,'honey')
            m.block(0,.819,1.59,1.037,.041,.31,'velour')
    for z in (-1.41,1.41):
        m.block(0,.75,z,3.36,.16,.14,'plum')
        for s in (-1,1):
            m.ray([(s*1.04,1.63,z),(s*1.22,2.03,z*1.08),(s*1.24,2.6,z*1.1),
                   (s*1.14,3.14,z*1.04),(s*.98,3.44,z*.97),
                   (s*.91,3.899,z*1.04)],.069,'honey',6)
            bead(m,s*.91,3.873,z*1.04,.112,.135,.112,'chamfer',6)
            m.ray([(s*.64,1.65,z*1.31),(s*1.12,2.0,z*1.22),
                   (s*1.22,2.65,z*1.09)],.041,'chamfer',5)
    return m


def swan():
    m=Form('Swan prow')
    # Both ends are carved as a paired set so that the carriage can shuttle
    # between the garden and gateway without a turn across the pedestrian lane.
    sweep(m,[((0,1.14,1.89),.28,'shade'),((0,1.31,2.19),.373,'marble'),
             ((0,1.54,2.41),.334,'pearl'),((0,1.81,2.58),.245,'pearl'),
             ((0,2.04,2.66),.147,'pearl'),((0,2.27,2.62),.117,'pearl'),
             ((0,2.48,2.53),.12,'pearl'),((0,2.69,2.51),.13,'pearl'),
             ((0,2.847,2.63),.138,'pearl'),((0,2.88,2.837),.138,'marble')],10)
    bead(m,0,2.84,2.825,.177,.184,.256,'pearl',10)
    sweep(m,[((0,2.851,2.948),.139,'plum'),((0,2.815,3.047),.122,'plum'),
             ((0,2.779,3.168),.097,'marigold'),((0,2.702,3.36),.025,'copper')],8)
    for s in (-1,1):
        bead(m,s*.149,2.865,2.909,.031,.049,.045,'midnight',6)
        with m.at(s*.178,2.881,2.927,s*pi/2):
            m.panel(oval(0,0,.013,.013,5),0,'ice',(0,0,.01))
        m.ray([(s*.078,2.022,2.81),(s*.13,2.243,2.666),
               (s*.119,2.49,2.544)],.024,'honey')
        for j in range(4):
            root=(s*(.23+.12*j),1.55,2.24-.043*j)
            tip=(s*(.63+.212*j),2.17+.147*j,1.71-.058*j)
            left=(root[0],1.91+.11*j,2.11-.021*j)
            right=(s*(.58+.167*j),1.72+.11*j,2.092-.05*j)
            ridge=(s*(.5+.158*j),1.93+.121*j,2.21-.062*j)
            sheet(m,'pearl',root,left,tip,ridge)
            sheet(m,'apricot',root,ridge,tip,right)
            m.ray([root,ridge,tip],.022,'honey',4)
        # Two suspended chains return to the foot of the canopy.
        m.ray([(s*.19,1.9,2.722),(s*.52,1.647,2.275),(s*.76,1.654,2.059),
               (s*.96,1.812,1.745)],.027,'honey',4)
    with m.at(0,2.977,2.768):
        m.lathe([(0,.094,'honey'),(.063,.107,'chamfer'),(.17,.125,'honey',0,.101)],10,False)
        gem(m,0,.097,.116,.086,.121,'ruby')
    heart(m,0,1.591,2.79,.307,'honey')
    return m


def canopy():
    m=Form('Silk crown')
    # Alternating fabric panels gathered around the brass crown. The dropped
    # fabric arcs along the outer edge read as a scallop even from below.
    n=32
    def pt(i,r,y,bulge=0.,dip=0.):
        a=i*tau/n
        fold=sin(pi*(i%4)/4)
        k=r+fold*bulge
        return (1.69*k*sin(a),y-fold*dip,2.122*k*cos(a))
    for i in range(n):
        col='rose' if (i//4)%2 else 'petal'
        for (ra,ya,fa,da),(rb,yb,fb,db),c in (
                ((1.,3.42,.045,.237),(1.,3.511,.045,.237),'honey'),
                ((1.,3.511,.045,.237),(.914,3.795,.082,.066),col),
                ((.914,3.795,.082,.066),(.61,4.087,.11,0),col),
                ((.61,4.087,.11,0),(.149,4.333,.022,0),col)):
            a,b=pt(i,ra,ya,fa,da),pt(i+1,ra,ya,fa,da)
            c1,d=pt(i+1,rb,yb,fb,db),pt(i,rb,yb,fb,db)
            sheet(m,c,a,b,c1,d)
    for i in range(0,n,4):
        m.ray([pt(i,1.009,3.423),pt(i,1.01,3.51),pt(i,.931,3.812),
               pt(i,.617,4.118),pt(i,.159,4.346)],.028,'chamfer',5)
        x,y,z=pt(i,1.,3.425)
        with m.at(x,y,z,i*tau/n):
            m.stem(-.248,0,.022,'honey',5)
            gem(m,0,-.308,.018,.143,.262,'marigold')
            if i in (0,8,16,24):
                sash(m,0,.015,.035,.683)
    with m.at(y=4.239):
        m.lathe([(0,.267,'lacquer'),(.081,.416,'honey'),(.157,.455,'chamfer'),
                 (.211,.417,'cerise'),(.343,.403,'honey'),(.403,.49,'chamfer',.053,.231)],16,False)
        m.lathe([(.332,.37,'rose'),(.491,.379,'rose',.039,.105),
                 (.654,.224,'lipstick',-.023,.062),(.693,.14,'dawn')],16,True,True)
        for i in range(8):
            a=tau*(i+.5)/8
            with m.at(.439*sin(a),.248,.439*cos(a),a):
                gem(m,0,0,0,.123,.18,'ruby' if i%2 else 'azure')
        for a in (0,pi):
            with m.at(yaw=a):
                blossom(m,0,.678,.107,.302,'lipstick','petal')
    return m


def post():
    """Pair of swept brass arms on a lacquered octagonal standard."""
    m=Form('Lantern tree')
    m.lathe([(-.12,.446,'navy'),(.14,.445,'navy'),(.23,.399,'chamfer'),
             (.31,.379,'lacquer'),(.529,.283,'cinnabar'),(.632,.297,'honey'),
             (.801,.219,'copper'),(.891,.193,'chamfer'),(1.06,.128,'lacquer'),
             (3.477,.101,'lacquer'),(3.553,.167,'chamfer'),(3.754,.119,'cerise'),
             (4.13,.123,'honey'),(4.219,.274,'copper'),(4.30,.29,'chamfer'),
             (4.475,.121,'rose'),(4.582,.088,'honey')],8,False)
    bead(m,0,4.686,0,.127,.179,.127,'marigold')
    for s in (-1,1):
        m.ray([(0,4.089,0),(s*.447,4.21,0),(s*.817,4.358,0),
               (s*1.21,4.349,0),(s*1.423,4.544,0)],.073,'lacquer',6)
        m.ray([(s*.09,3.511,0),(s*.45,3.705,0),(s*.621,4.083,0),
               (s*.83,4.213,0),(s*1.142,4.164,0),(s*1.225,4.334,0)],.041,'honey')
        m.ray([(s*.053,3.97,0),(s*.423,4.083,0),(s*.72,4.238,0),
               (s*1.051,4.233,0)],.032,'chamfer')
        bead(m,s*1.413,4.549,0,.078,.129,.078,'ruby',6)
        with m.at(yaw=0 if s<0 else pi):
            sash(m,0,3.681,.15,.467)
            gem(m,0,.386,.361,.179,.261,'ruby')
            m.ray([(0,.976,.159),(0,2.59,.131),(0,3.421,.123)],.024,'honey',4)
    return m


def lantern():
    m=Form('Lotus lantern')
    # The attachment pin is the origin for the in-game pendulum.
    m.lathe([(-1.696,.079,'velour'),(-1.389,.036,'cinnabar'),(-1.351,.071,'honey'),
             (-1.291,.037,'marigold'),(-1.189,.029,'honey'),(-1.139,.17,'copper'),
             (-1.09,.198,'chamfer'),(-1.023,.161,'lacquer'),(-.918,.304,'silk'),
             (-.742,.364,'marigold'),(-.56,.364,'halo'),(-.368,.284,'marigold'),
             (-.272,.166,'silk'),(-.23,.239,'honey'),(-.179,.227,'lacquer'),
             (-.125,.059,'honey'),(-.018,.02,'copper')],10,False,True,True)
    for i in range(6):
        with m.at(yaw=tau*i/6):
            m.ray([(0,-1.019,.163),(0,-.917,.308),(0,-.727,.368),
                   (0,-.563,.368),(0,-.357,.287),(0,-.275,.171)],.012,'copper',4)
            gem(m,0,-.665,.374,.109,.232,'ruby')
    return m


def peacock():
    """Translucent enamel is simulated as opaque backlit cloisonne cells."""
    m=Form('Moon garden peacock')
    m.lathe([(-.091,.712,'plum'),(.086,.727,'navy'),(.152,.738,'honey'),
             (.25,.604,'jade'),(.332,.543,'marigold'),(.504,.736,'sea',.038,.188),
             (.573,.417,'chamfer'),(.621,.351,'jade')],16,False,True)
    for i in range(-5,6):
        # Locally rotated feather. The outer rim and embossed eye are separate
        # rings, so the feather still reads when the diamond is sub-pixel.
        a=i*.247
        ca,sa=cos(a),sin(a)
        L=2.47-abs(i)*.124
        def p(x,y,d):
            return ca*x+sa*y,.965+ca*y-sa*x,-.12-.117*y+.013*abs(i)+d
        def cell(points,d):
            return [m.vertex(p(x,y,d)) for x,y in points]
        shape=[(0,.097),(.172,L*.613),(.261,L-.456),(.234,L-.256),
               (.119,L-.099),(0,L),(-.119,L-.099),(-.234,L-.256),
               (-.261,L-.456),(-.172,L*.613)]
        inner=[(x*.865,y*.94+.046) for x,y in shape]
        outer=cell(shape,0)
        enamel=cell(inner,.047)
        k=m.vertex(p(0,.61*L,.103))
        for j in range(len(shape)):
            m.face('chamfer',outer[j-1],outer[j],enamel[j],enamel[j-1])
            m.face('jade' if j<6 else 'feather',enamel[j-1],enamel[j],k)
        m.face('cypress',*reversed(outer))
        for width,height,d,col in ((.194,.26,.119,'honey'),(.163,.227,.136,'teal'),
                                   (.117,.168,.157,'opal'),(.079,.113,.186,'amethyst')):
            ring=cell(oval(0,L-.395,width,height,10),d)
            m.face(col,*ring)
        m.ray([p(0,.154,.023),p(0,.596*L,.119),p(0,L-.65,.125)],.021,'honey',4)
    bead(m,0,1.156,.22,.446,.623,.452,'teal',12)
    sweep(m,[((0,1.241,.424),.32,'feather'),((0,1.471,.527),.25,'teal'),
             ((0,1.756,.548),.156,'sea'),((0,1.97,.448),.121,'teal'),
             ((0,2.136,.452),.113,'sea'),((0,2.267,.544),.139,'jade')])
    bead(m,0,2.273,.567,.188,.189,.211,'teal',10)
    sweep(m,[((0,2.261,.679),.113,'chamfer'),((0,2.234,.81),.087,'honey'),
             ((0,2.151,.913),.018,'copper')],6)
    for side in (-1,1):
        bead(m,side*.133,2.304,.661,.057,.055,.08,'pearl',6)
        with m.at(side*.177,2.311,.68,side*1.245):
            m.panel(oval(0,0,.045,.043,8),0,'midnight',(0,0,.025))
            m.panel(oval(.007,.015,.013,.014,5),.025,'ice',(0,0,.032))
        m.ray([(side*.068,1.998,.528),(side*.143,1.756,.579),
               (side*.239,1.529,.61),(0,1.243,.718)],.023,'honey',4)
        for j in range(3):
            v=(side*(.174+j*.069),1.264+j*.069,.559-j*.061)
            w=(side*(.774+j*.104),1.578-j*.14,.114)
            split=(side*(.487+j*.068),1.387-j*.016,.464-j*.059)
            sheet(m,('sea','feather','teal')[j],v,split,w,(side*.471,1.169-j*.084,.258))
            m.ray([v,split,w],.023,'chamfer',4)
    for j in range(-1,2):
        a=(j*.143,2.679-.043*abs(j),.444)
        m.ray([(0,2.386,.557),a],.02,'honey',4)
        bead(m,*a,.053,.078,.053,'ruby' if j else 'marigold',6)
    gem(m,0,1.263,.749,.223,.336,'ruby')
    return m


def design():
    def pose(x,y,z,yaw=0.,s=1.):
        return (x,y,z,yaw,s,s,s)
    coaches=[]
    prows=[]
    wheels=[]
    roses=[]
    posts=[]
    lanterns=[]
    birds=[]
    for lane in (-1,1):
        x=11*lane
        z=72.5
        coaches.append(pose(x,0,z))
        for s in (-1,1):
            prows.append(pose(x,0,z,0 if s>0 else pi))
            for j in (-1,1):
                wheels.append(pose(x+s*1.65,.75,z+j*1.41,s*pi/2))
                roses.append(pose(x+s*1.28,1.869,z+j*1.006,s*pi/2,.93))
        for place in (63,73,83,93):
            a=-lane*.79
            posts.append(pose(lane*16,0,place,a))
            for j in (-1,1):
                lanterns.append(pose(lane*16+j*1.01*cos(a),4.265,place-j*1.01*sin(a),a))
        for place in (-12,3,18,33):
            birds.append(pose(lane*28,0,place,-lane*1.29,.805))
    return [(coach(),coaches),(canopy(),coaches),(swan(),prows),
            (bouquet(),roses),(wheel(),wheels),(post(),posts),
            (lantern(),lanterns),(peacock(),birds)]


def exhibit(collection,cleanup):
    scene=P.presentation(collection,cleanup)
    scene.name='The Swan Procession'
    camera=scene.camera
    camera.data.lens=41
    camera.location=(1.14,-82.5,4.39)
    focus=Vector((11.,-72.5,2.36))
    camera.rotation_euler=(focus-camera.location).to_track_quat('-Z','Y').to_euler()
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
        collection=bpy.data.collections.new('The Swan Procession')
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
                assert len(saved.scenes)==len(saved.cameras)==len(saved.lights)==1
                assert len(saved.meshes)==len(rows) and len(saved.objects)==len(collection.objects)+2
                print('Library read back',len(saved.meshes),len(saved.objects),len(saved.materials))
    assert before==tuple(map(len,groups))
    def js(value):
        return json.dumps(value,separators=(',',':'))
    def row(name,count,encoded,poses,bounds):
        body='+\n    '.join(js(encoded[i:i+1024]) for i in range(0,len(encoded),1024))
        return f'  [{js(name)},{count},\n    {body},\n    {js(poses)},{js(bounds)}],\n'
    head='// Generated in Blender by web/scripts/blender/build_rose_parade.py.\n'
    head+='// Quantized XYZ, normals, linear RGB, finish, uint16 triangles, poses and bounds.\n'
    head+='export const paradeParts: [string, number, string, number[][], number[]][] = [\n'
    data=head+''.join(row(*part) for part in rows)+'];\n'
    print('Prepared',len(data),'characters',triangles,'triangles',len(rows),'draws')
    if not DEST.exists() or DEST.read_text(encoding='utf-8')!=data:
        DEST.write_text(data,encoding='utf-8',newline='\n')


if __name__=='__main__':
    library=None
    if '--library' in sys.argv:
        library=sys.argv[sys.argv.index('--library')+1]
    generate(library)
