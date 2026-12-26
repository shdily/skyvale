"""Skyvale's cloudwing fox kit for Blender 4.2+.
blender --background --factory-startup --python-exit-code 1 --python scripts/art/pets.py -- F:/skyvale-art
The editable file keeps each joint, profile, spline and subdivision stack.
The browser receives only the closed, indexed surfaces grouped by animation pivot.
"""
from collections import defaultdict
from math import cos, sin, pi, sqrt, exp
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector
sys.path.insert(0, str(Path(__file__).parent))
from meshpack import pack, ramp_material

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.view_settings.view_transform = 'Standard'
web = Path(__file__).resolve().parents[2]
out = Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else web / 'art'
out.mkdir(parents=True, exist_ok=True)
batches = defaultdict(list)
materials = {}
ivory, milk, gold, honey = '#fff2ce', '#fffceb', '#ffbf42', '#ff862c'
navy, deep, teal, ice = '#122447', '#145583', '#0cabab', '#81ffe7'
blush, rose = '#ff957a', '#e34960'
# Local axes match the game: +Y up, +Z towards the viewer.
def xyz(p):
    return p[0], -p[2], p[1]

def animal(name, origin):
    global collection, root
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    root = bpy.data.objects.new(name, None)
    root.empty_display_size = .04
    root.location = xyz(origin)
    collection.objects.link(root)

def pivot(key, pos=(0,0,0), parent=None):
    global batch, bone
    batch = key
    bone = bpy.data.objects.new(key, None)
    bone.empty_display_size = .03
    bone.parent = parent or root
    bone.location = xyz(pos)
    collection.objects.link(bone)
    return bone

def mount(data, label, colour):
    obj = bpy.data.objects.new(label, data)
    obj.parent = bone
    obj.data.materials.append(ramp_material(colour, materials))
    collection.objects.link(obj)
    batches[batch].append((obj, colour))
    return obj

def surface(label, colour, rings, sub=0, tint=None):
    # The two poles are shared across all connected faces. Recompute winding
    # on each closed volume so mirrored parts can use back-face culling.
    vertices = []
    faces = []
    prev = []
    for row in rings:
        offset = len(vertices)
        vertices.extend(xyz(p) for p in row)
        curr = list(range(offset, len(vertices)))
        if prev:
            for i in range(max(len(prev),len(curr))):
                a, b = prev[i-1] if len(prev)>1 else prev[0], prev[i] if len(prev)>1 else prev[0]
                c, d = curr[i] if len(curr)>1 else curr[0], curr[i-1] if len(curr)>1 else curr[0]
                faces.append((a,c,d) if a==b else (a,b,c) if c==d else (a,b,c,d))
        prev = curr
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata(vertices, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    if isinstance(colour,tuple):
        values = [tint(*p) if tint else i/(len(rings)-1)
                  for i,row in enumerate(rings) for p in row]
        mesh.attributes.new('tint','FLOAT','POINT').data.foreach_set('value',values)
    mesh.polygons.foreach_set('use_smooth',[True]*len(mesh.polygons))
    obj = mount(mesh, label, colour)
    if sub:
        mod = obj.modifiers.new('Round silks', 'SUBSURF')
        mod.levels = mod.render_levels = sub
    return obj

def angles(n):
    return (i*2*pi/n for i in range(n))

def ball(label, colour, center, size, yaw=0, roll=0, taper=0, n=12, rows=8):
    basis = Matrix.Rotation(yaw,3,'Y') @ Matrix.Rotation(roll,3,'Z')
    def point(a,v,r):
        return Vector(center)+basis @ Vector((r*size[0]*cos(a),v*size[1],r*size[2]*sin(a)))
    rings = []
    for j in range(rows+1):
        v = -cos(pi*j/rows)
        r = sin(pi*j/rows)*(1-v*taper)
        rings.append([point(a,v,r) for a in angles(1 if j in (0,rows) else n)])
    return surface(label,colour,rings)

def plume(label,colour,stations,normal=(0,0,1),n=10,sub=1,tint=None):
    # Sweep a changing elliptical section along the plume spine. Stations are
    # (x,y,z,half-width,half-depth). Use explicit local normals to avoid twist.
    anchors = [Vector(p[:3]) for p in stations]
    rings = []
    for i,p in enumerate(anchors):
        w,d = stations[i][3:]
        run = (anchors[min(i+1,len(anchors)-1)]-anchors[max(i-1,0)]).normalized()
        span = run.cross(Vector(normal)).normalized()
        lift = span.cross(run)
        rings.append([p+span*(w*cos(a))+lift*(d*sin(a)) for a in angles(n)] if w else [p])
    return surface(label,colour,rings,sub,tint)

def stroke(label,colour,radius,points):
    data = bpy.data.curves.new(label,'CURVE')
    data.dimensions = '3D'
    data.bevel_depth, data.bevel_resolution, data.resolution_u = radius,1,4
    data.use_fill_caps = True
    path = data.splines.new('BEZIER')
    path.bezier_points.add(len(points)-1)
    for q,p in zip(path.bezier_points,points):
        q.co = xyz(p)
        q.handle_left_type = q.handle_right_type = 'AUTO'
    return mount(data,label,colour)

def star(label,colour,c,r,n=5,yaw=0):
    def row(depth,factor):
        base=Vector(c)
        basis=Matrix.Rotation(yaw,3,'Y')
        if not factor:
            return [base+basis@Vector((0,0,r*depth))]
        return [base+basis@Vector((sin(a)*s,cos(a)*s,r*depth))
                for i,a in enumerate(angles(2*n)) for s in [factor*r*(.48 if i%2 else 1)]]
    return surface(label,colour,[row(-.24,0),row(0,1),row(.24,.84),row(.45,0)])

def reflect(hinge):
    # Only one authored side goes into the web pack. Linked copies complete
    # the inspection model in Blender, using the same mirroring as Three.js.
    pivot_copy=hinge.copy()
    pivot_copy.location.x *= -1
    pivot_copy.scale.x *= -1
    collection.objects.link(pivot_copy)
    for part in list(hinge.children):
        other=part.copy()
        other.parent=pivot_copy
        collection.objects.link(other)
    return pivot_copy


animal('Cloudwing · fox kit',(0,0,0))
coat, midnight, mist, snow, petal = '#329bbd','#20477f','#96f7df','#fff6e4','#ff9a92'
sea = ('#153e7a','#256097','#298caf','#31b8cb','#63dfd7','#c9fbe4')
frost = ('#4d9eb3','#7cd6da','#bcf1e2','#edf9e9','#fff8df','#fffff3')
silk = ('#3d7295','#66b9bc','#abddd2','#e4f1d9','#fff8e6')
head = pivot('cubHead',(0,1.425,.954))

# The fox mask, cheek pads and short snout all belong to the same continuous
# surface. The eyes and smile use the very same profile as their backing.
def contour(y):
    v = (y-.027)/.457
    radius = sqrt(max(0,1-v*v))
    width = .559*radius*(1-.13*v+.041*exp(-((v+.29)/.31)**2))
    return width, .473*radius*(1-.085*v)


def face(x,y):
    width,depth = contour(y)
    u = x/max(.00001,width)
    muzzle = .114*exp(-(x/.191)**2-((y+.114)/.126)**2)
    socket = .021*exp(-((abs(x)-.235)/.127)**2-((y-.029)/.146)**2)
    return (depth+muzzle-socket)*sqrt(max(0,1-u*u))


def coat_mix(x,y,z):
    # A cream mask with a swept point rising around each eye.
    hood = -.202+.368*exp(-((abs(x)-.259)/.205)**2)
    cut = min(z-.17,hood-y+.068)
    tone = max(0,min(1,.5+cut/.102))
    return .065+.227*(.5+y) + tone*(.93-.227*(.5+y))


def face_ring(j):
    y = .027-.457*cos(pi*j/37)
    w,d = contour(y)
    if j in (0,37):
        return [(0,y,0)]
    return [(w*cos(a),y,face(w*cos(a),y) if sin(a)>0 else d*sin(a)) for a in angles(64)]


mask = ('#243f83','#216199','#298bad','#39b9bf','#6ce2d3','#b7e4d9','#efefdb','#fffae8','#fff6e4')
surface('Continuous fox mask',mask,[face_ring(j) for j in range(38)],tint=coat_mix)
for s in (-1,1):
    for i,(y,tip) in enumerate([(-.186,.592),(-.138,.688),(-.069,.736),(.014,.677)]):
        plume('Cheek fan',frost if i!=3 else sea,[
            (s*.286,y+.047,.169,0,0),(s*.401,y-.041,.145,.144,.158),
            (s*.531,y-.076,.089,.117,.128),(s*(tip-.071),y-.029,.044,.066,.083),
            (s*tip,y+.084,-.03,0,0)],n=8)
    for j in range(3):
        plume('Nape locks',sea if j==2 else frost,[(s*.06,.29,-.188,0,0),
            (s*(.08+.111*j),.218,-.298,.17,.133),(s*(.19+.09*j),.047,-.362,.143,.097),
            (s*(.29+.09*j),-.126,-.336,.061,.064),(s*(.402+.095*j),-.173,-.302,0,0)],n=8)
    for j in range(3):
        x,y = s*(.331+.033*j),-.106+.011*j
        ball('Cream fleck',snow,(x,y,face(x,y)),(.012,.01,.005),s*.71,n=8,rows=5)
    plume('Porcelain brow',frost,[(s*x,y,face(x,y)+.006,w,w*.47) for x,y,w in [
        (.152,.211,0),(.193,.23,.018),(.244,.239,.024),(.304,.224,.016),(.341,.204,0)]],n=8)

# Two long curled locks sweep over the brow between the ears.
for j,(x,y,z,w) in enumerate([(-.21,.51,.213,.082),(-.057,.577,.29,.134),(.141,.536,.221,.091)]):
    plume('Crown lock',sea if j!=1 else frost,[(x,.308,-.203,0,0),(x-.04,.419,-.153,w,w),
        (x+.018,y,-.016,w,w*.91),(x+.144,y-.076,z*.54,w*.69,w*.8),
        (x+.16,y-.17,z,w*.43,w*.52),(x+.08,y-.241,z+.099,0,0)],(0,1,0))
plume('Crest tip',frost,[(-.078,.439,.01,0,0),(-.146,.539,-.022,.058,.042),
    (-.191,.598,-.045,.037,.022),(-.234,.659,-.086,0,0)])
star('Sun drop',gold,(0,.217,face(0,.217)+.009),.065,4)
for s in (-1,1):
    star('Twin stars','#fff9c3',(s*.079,.166,face(.079,.166)+.006),.022,4)
ball('Heart nose',navy,(0,-.079,face(0,-.079)),(.05,.033,.022),taper=-.39,n=16,rows=10)
ball('Nose gleam','#a7cfed',(-.012,-.069,face(0,-.079)+.02),(.011,.005,.004),n=8,rows=6)
for s in (-1,1):
    stroke('Smile','#4c3138',.007,[(s*x,y,face(x,y)+.005) for x,y in [
        (0,-.137),(.041,-.155),(.081,-.146),(.108,-.124)]])

# Contact lenses follow the corneal curvature instead of protruding balls.
eye_level=.039
pivot('cubGaze',(0,eye_level,0),head)
for s in (-1,1):
    def lens(label,colour,dx,dy,w,h,depth,bulge,n):
        def point(a,r,lift):
            x = s*(.236+dx+w*r*cos(a))
            y = eye_level+dy+h*r*sin(a)+.052*(abs(x)-.236)
            return (x,y-eye_level,face(x,y)+depth+lift)
        rings=[[(s*(.236+dx),dy,face(.236+dx,eye_level+dy)-.023)]]
        for r in [1,.919,.694,.487,.24]:
            rings.append([point(a,r,bulge*(1-r*r)) for a in angles(n)])
        rings.append([point(0,0,bulge)])
        surface(label,colour,rings,tint=lambda x,y,z:.5+.5*(y-dy)/h)
    lens('Ink lash','#182044',0,0,.119,.141,.009,.019,30)
    lens('Iris',('#b1ffe0','#36eadd','#25bdc9','#2476af','#22478b','#19235b'),
         -.004,-.012,.101,.116,.021,.015,28)
    lens('Pupil',('#163b70','#102758','#111531'),-.009,.012,.075,.09,.035,.01,26)
    for i,(dx,dy,r) in enumerate([(-s*.032,.052,.029),(s*.046,.029,.012),(.026,-.074,.009)]):
        lens('Catchlight',milk,dx,dy,r,r,.045,.002,12)
    plume('Silken lash',navy,[(s*x,y,face(x,eye_level+y)+.017,w,w*.49) for x,y,w in [
        (.277,.119,0),(.31,.112,.017),(.35,.079,.015),(.392,.093,0)]],n=7)

ear=pivot('cubEar',(.313,.246,-.071),head)
# A single pinna, rim, recessed pink lining and fleecy tufts.
for col,z,f in [(sea,-.032,1),(frost,.054,.837),(('#f19f7e','#f6b184','#ffccb4','#ffe2c5'),.085,.69)]:
    plume('Fox ear',col,[(0,-.11,z,0,0),(.047,.032,z,.219*f,.142*f),
      (.11,.189,z,.221*f,.11*f),(.207,.299*f+.073,z-.027,.153*f,.084*f),
      (.304,.489*f+.065,z-.095,.079*f,.053*f),(.328,.593*f+.058,z-.178,0,0)],n=14)
for i in range(3):
    plume('Ear fleece',frost,[(.011+i*.069,.013,.056,0,0),(.031+i*.063,.094,.114,.072,.071),
        (.061+i*.056,.166,.131,.052,.036),(.037+i*.098,.332-.057*i,.115,0,0)],n=8)
plume('Ear edge flare',sea,[(.136,.032,0,0,0),(.209,.104,.017,.094,.047),
    (.297,.156,-.009,.057,.04),(.379,.294,-.068,0,0)],n=8)
star('Earring',gold,(.25,.12,.093),.052,4)
reflect(ear)

# One curled plume from rump to tip, with two ribbons following its arc.
pivot('cubTail',(0,.731,-.796))
plume('Aurora brush',('#215083','#236d9f','#2696af','#27bfcc','#7de7d7',
      '#c9efe1','#feeed2','#fff7dc','#fffef0'),[
    (0,.026,.086,0,0),(-.072,-.055,-.182,.156,.152),
    (-.134,-.197,-.367,.211,.218),(-.13,-.172,-.637,.316,.298),
    (.041,-.019,-.883,.457,.429),(.139,.27,-1.022,.462,.477),
    (.133,.591,-.972,.392,.389),(-.051,.77,-.851,.231,.238),
    (-.257,.829,-.772,.159,.127),(-.401,.903,-.813,.079,.068),
    (-.46,1.041,-.944,0,0)],(1,0,0),16)
for s in (-1,1):
    for j in range(3):
        x = .11 + s*(.201-.065*j)
        z = -.987-.082*j
        plume('Aurora curl',frost if j!=2 else sea,[
            (x,.147,z,0,0),(x+s*.071,.342,z-.062,.16,.149),
            (x+s*.126,.517,z-.028,.138,.124),(x+s*.086,.742-.047*j,z+.106,.081,.066),
            (x+s*.089,.909-.091*j,z+.168,0,0)],(1,0,0),8)

# The tapered primaries nest against the flank at rest. The second layer
# covers the wrist and reveals fine gold lines along the outer feathers.
wing=pivot('cubWing',(.34,.86,.31))
for i,(x,z,h) in enumerate([(1.814,.384,.33),(2.14,.066,.436),(2.026,-.304,.377),
    (1.84,-.667,.266),(1.585,-.89,.16),(1.297,-.981,.085),(.977,-.94,.025)]):
    def point(t,offset=0):
        return (.018+x*t,.032-.011*i+.152*sin(t*pi*1.22)+h*t*t+offset,
                .135-.056*i+(z-.135+.056*i)*t+.061*sin(pi*t))
    plume('Cloud primary',sea if i<5 else frost,
        [(*point(t),w,d) for t,w,d in [(0,0,0),(.238,.133,.073),(.548,.191,.079),
            (.767,.19,.059),(.921,.096,.036),(1,0,0)]],(0,1,0),8)
    for s in (-1,1):
        plume('Cloud coverts',silk if i%3 else frost,[(*point(t,offset*s),w,d) for t,offset,w,d in [
            (.013,.024,0,0),(.21,.07,.149,.064),(.399,.084,.143,.072),(.543,.078,.108,.041),
            (.684,.062,0,0)]],(0,1,0),8)
        if i < 5:
            plume('Plume stripe',gold if i in (1,3) else mist,
                [(*point(t,s*d),w,r) for t,d,w,r in [(.593,.083,0,0),(.705,.071,.029,.015),
                    (.802,.06,.024,.012),(.911,.036,0,0)]],(0,1,0),7,0)
for i in range(3):
    plume('Mantle',sea,[(0,.075,-.089,0,0),(.15,.139,.124-.167*i,.191,.134),
        (.438,.219,.116-.183*i,.154,.1),(.814,.306,.205-.223*i,0,0)],(0,1,0),8)
reflect(wing)
for direction,name in ((1,'cubForeleg'),(-1,'cubHock')):
    hinge=pivot(name,(.29,.621,direction*.61))
    plume('Hind haunch' if direction<0 else 'Forearm',('#277fa6','#339fbc','#72d0cd','#dceee1','#fff4de'),[(0,.361,-.07*direction,0,0),
        (0,.207,-.022*direction,.183,.182),(.017,.075,-.053*direction,.224,.207),
        (0,-.057,-.032*direction,.221,.202),(0,-.171,.083*direction,.171,.16),
        (0,-.281,.081*direction,.134,.129),(0,-.388,.024,.12,.12),(0,-.464,.062,0,0)],(1,0,0),12)
    plume('Snow sock',('#89dacf','#f1f2da','#fff4de'),[(0,-.155,.071*direction,0,0),(0,-.235,.09*direction,.152,.135),
        (0,-.331,.035*direction,.156,.152),(0,-.477,.055,.144,.138),(0,-.523,.078,0,0)],(1,0,0))
    plume('Hock curl',mist,[(.08,-.318,.026,0,0),(.118,-.244,-.054,.093,.061),
        (.148,-.158,-.096,.068,.046),(.105,-.088,-.179,0,0)],(1,0,0),8)
    reflect(hinge)
paw=pivot('cubPaw',(.29,.112,.68))
paw.scale=(.166,.207,.112)
ball('Paw arch',snow,(0,0,0),(1,1,1),taper=.12,n=16,rows=10)
ball('Pad',petal,(0,-.85,-.158),(.526,.149,.51),n=12)
for i in (-1,0,1):
    ball('Toe caps',snow,(i*.562,-.114,.576-.169*abs(i)),(.393,.682,.547),yaw=.212*i,n=12)
    ball('Toe pads',petal,(i*.546,-.747,.529-.15*abs(i)),(.258,.105,.249),n=9,rows=6)
reflect(paw)
back=paw.copy()
back.location.y+=1.22
collection.objects.link(back)
for part in list(paw.children):
    other=part.copy()
    other.parent=back
    collection.objects.link(other)
reflect(back)
pivot('cubBody')
sections=[(-.972,.703,0,0),(-.901,.719,.25,.26),(-.712,.714,.44,.379),
    (-.517,.71,.473,.378),(-.299,.708,.438,.386),(-.06,.698,.422,.401),
    (.17,.71,.418,.369),(.381,.706,.48,.438),(.58,.734,.486,.441),
    (.783,.828,.412,.384),(.94,.895,.247,.26),(1.02,.95,0,0)]
surface('Torso',coat,[[(cos(a)*w,y+sin(a)*h,z) for a in angles(16 if w else 1)]
                     for z,y,w,h in sections],1)
pivot('cubHarness')
plume('Throat',sea,[(0,.63,.549,0,0),(0,.859,.697,.42,.407),
     (0,1.243,.798,.394,.367),(0,1.54,.904,0,0)],(1,0,0),12)
plume('Bib',silk,[(0,.371,.698,0,0),(0,.558,.789,.239,.258),
    (0,.816,.888,.242,.321),(0,1.16,.93,.18,.27),(0,1.266,.896,0,0)],(1,0,0),12)
for s in (-1,1):
    for j in range(3):
        plume('Cloud collar',silk if j!=1 else frost,[(s*.06,1.1,.844,0,0),
            (s*.251,1.038,.858-.124*j,.168,.19),(s*.425,.929,.874-.172*j,.126,.148),
            (s*.543,.956,.823-.186*j,.071,.092),(s*.601,1.047,.752-.186*j,0,0)],n=8)
    plume('Chest point',frost,[(s*.11,.989,.919,0,0),(s*.233,.82,1.019,.137,.096),
        (s*.202,.656,.983,.087,.063),(s*.277,.544,.938,0,0)],n=8)
    ball('Saddle cloth',midnight,(s*.332,.852,-.21),(.127,.179,.427))
    stroke('Golden thread',gold,.012,[(s*.405,.847,-.481),(s*.45,.742,-.239),(s*.431,.783,-.056)])
ball('Saddle piping',gold,(0,.945,-.083),(.412,.127,.631),n=22)
plume('Mantle point',silk,[(0,.805,.926,0,0),(0,.966,1.067,.16,.258),(0,1.078,1.029,.141,.191),(0,1.16,.93,0,0)],(1,0,0),12)
ball('Pendant',gold,(0,.914,1.183),(.098,.125,.055),n=16)
ball('Lagoon glass',sea,(0,.914,1.209),(.084,.099,.052),n=16)
star('Pendant engraving',ivory,(0,.914,1.26),.049,4)
pack(web / 'src/world/nodes/art/pets.mesh.json',batches,indirect=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'pets.blend'),compress=True)
