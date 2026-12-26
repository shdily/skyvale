"""Skyvale's original chibi companion sculpts for Blender 4.2+.
blender --background --factory-startup --python-exit-code 1 --python scripts/art/familiars.py -- F:/skyvale-art
The editable file keeps each joint, profile, spline and subdivision stack.
The browser receives only the closed, indexed surfaces grouped by animation pivot.
"""
from collections import defaultdict
from math import cos, sin, pi, sqrt
from pathlib import Path
import json, sys

import bpy
import bmesh
from mathutils import Matrix, Vector
sys.path.insert(0, str(Path(__file__).parent))
from meshpack import pack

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

def dye(colour):
    colour = palette.get(colour, colour)
    if colour not in materials:
        m = bpy.data.materials.new(colour)
        def linear(v):
            return v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4
        m.diffuse_color = tuple(linear(n / 255) for n in bytes.fromhex(colour[1:])) + (1.,)
        materials[colour] = m
    return materials[colour]

def animal(name, origin, colours):
    global col, root, palette
    palette = colours
    col = bpy.data.collections.new(name)
    scene.collection.children.link(col)
    root = bpy.data.objects.new(name, None)
    root.empty_display_size = .04
    root.location = xyz(origin)
    col.objects.link(root)

def pivot(key, pos=(0,0,0), parent=None):
    global batch, bone
    batch = key
    bone = bpy.data.objects.new(key, None)
    bone.empty_display_size = .03
    bone.parent = parent or root
    bone.location = xyz(pos)
    col.objects.link(bone)
    return bone

def mount(data, label, colour):
    obj = bpy.data.objects.new(label, data)
    obj.parent = bone
    obj.data.materials.append(dye(colour))
    col.objects.link(obj)
    batches[batch].append((obj, colour))
    return obj

def surface(label, colour, rings, sub=0):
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

def plume(label,colour,stations,normal=(0,0,1),n=10,sub=1):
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
    return surface(label,colour,rings,sub)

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
    col.objects.link(pivot_copy)
    for part in list(hinge.children):
        other=part.copy()
        other.parent=pivot_copy
        col.objects.link(other)
    return pivot_copy

kinds = {
    'echo':         ('#ee6040','#ffae36','#a42c4a'),
    'moss':         ('#3b996d','#a2e669','#165753'),
    'kite':         ('#428bd1','#7fdfff','#234a95'),
    'mirror':       ('#81bf54','#dbffa6','#287659'),
    'tide':         ('#a568d5','#ef9bea','#584082'),
    'seedbell':     ('#ff9f43','#8cd658','#367556'),
    'shale':        ('#2e95a0','#75dfcd','#234a68'),
    'swift':        ('#cd599c','#ffacc4','#682e83'),
    'cavern-spark': ('#178ac2','#53f6ed','#293281'),
    'foam-fin':     ('#1c9adc','#65fff2','#234caa'),
    'prism-moth':   ('#a053d4','#fa95dc','#553182'),
    'astral-echo':  ('#f6ae2d','#ffe675','#724286'),
}


# Sculpt dimensions and attachment sockets are in millimetres.
rig = {}
sides = (-1,1)
def m(v):
    return tuple(i*.001 for i in v)
def b(label,c,x,y,z,w,h,d,roll=0,taper=0,yaw=0,n=14):
    ball(label,c,m((x,y,z)),m((w,h,d)),yaw,roll,taper,n,max(6,n//2))
def vane(label,c,a,p,q,w,d,roundness=.46,up=(0,0,1),steps=8):
    mid = Vector(p)
    plume(label,c,[m((*a,0,0)),m((*mid.lerp(Vector(a),.36),w*.84,d*.85)),
        m((*p,w,d)),m((*mid.lerp(Vector(q),.61),w*roundness,d*.66)),m((*q,0,0))],up,n=steps)
def line(label,c,r,*points):
    stroke(label,c,r*.001,[m(p) for p in points])
def gem(c,pos,r,n=4):
    star('Inlay',c,m(pos),r*.001,n)
def head(x,y,z,w,h,yaw,slant,mask):
    rig[name]['eye']=[x,y,z,w,h,yaw,slant]
    pivot('preview')
    for s in sides:
        b('Cornea',navy,s*x,y,z,w,h,14,s*slant,yaw=yaw*s)
        b('Catchlight',milk,s*x-5,y+9,z+12,6,6,4)
    pivot(name)
    for s in sides:
        b('Socket',mask,s*x,y,z-15,w+10,h+10,19,s*slant,yaw=yaw*s,n=18)
def body():
    pivot(name+'Vest')
def wing(x,y,z,stroke):
    rig[name]['wing']=[x,y,z,stroke]
    pivot(name+'Wing',m((x,y,z)))
    b('Shoulder',base,18,0,-7,65,38,44)
def tail(y,z):
    rig[name]['tail']=[y,z]
    pivot(name+'Tail',m((0,y,z)))
def whisker(x,y,z):
    b('Nose',navy,0,y,z,15,10,9)
    for s in sides:
        line('Smile',navy,2.5,(0,y-4,z),(s*10,y-16,z-3),(s*21,y-12,z-6))
        b('Rouge',blush,s*x,y+4,z-32,20,8,7)
def flower(x,y,z):
    for a in angles(5):
        b('Petal',milk,x+21*sin(a),y+21*cos(a),z,12,22,10,-a,n=10)
    b('Pollen',gold,x,y,z+7,16,16,12)

def fox():
    head(70,84,184,29,36,.32,.20,ivory)
    b('Vixen',base,0,88,72,163,115,119,taper=.21,n=26)
    for s in sides:
        vane('Ear',shade,(s*40,120,40),(s*121,197,45),(s*185,332,-13),79,54)
        vane('Fleece',ivory,(s*76,136,88),(s*119,208,92),(s*168,293,39),47,25)
        for j in range(2):
            vane('Cheek fur',ivory,(0,32,135),(s*108,27+j*25,124),(s*(181+j*24),46+j*42,51),42,35)
        b('Muzzle',milk,s*32,34,175,52,37,43)
        b('Brow',shade,s*73,134,159,34,9,13,s*.29)
    whisker(94,45,222)
    gem(gold,(0,152,174),34)
    body()
    b('Chest',base,0,-69,-32,111,118,148,n=20)
    for s in sides:
        b('Boot',shade,79*s,-146,43,34,62,42,s*.18)
        vane('Ruff',ivory,(0,12,19),(s*45,-52,80),(s*19,-148,58),65,43)
    wing(79,-21,-33,.8)
    for j,c in enumerate((rose,honey,gold)):
        vane('Cinder',c,(0,0,0),(116,39-35*j,-22),(258-j*47,145-79*j,-102),49,24)
    tail(-76,-124)
    vane('Brush',base,(0,0,28),(80,59,-148),(123,243,-251),114,91)
    vane('Snow tip',ivory,(115,83,-185),(112,175,-239),(30,291,-202),69,72)

def bird():
    swift=name=='swift'
    x,y,z=(48,81,207) if swift else (82,91,195)
    head(x,y,z,29 if swift else 36,36,.38 if swift else .52,-.04 if swift else .26,milk)
    b('Flight hood',base,0,100,97,x+72,109,122 if swift else 113,taper=.18,n=22)
    for s in sides:
        vane('Eye stripe',shade,(s*17,y+25,z),(s*x,y+39,z-6),(s*195,y+92,27),24,23)
        vane('Cheek feather',ivory,(0,47,137),(s*x,37,161),(s*(x+101),75,38),45,33)
        vane('Crest',bright,(0,138,99),(s*36,206,54),(s*74,226 if swift else 292,-133),36,42)
    reach=348 if swift else 262
    vane('Bill',gold,(0,72,143),(0,60,222),(0,40 if swift else -3,reach),21 if swift else 46,19 if swift else 44,up=(0,1,0))
    body()
    b('Breast',shade,0,-39,-43,101 if swift else 144,119,182,n=20)
    b('Belly',ivory,0,-77,40,88 if swift else 108,87,90)
    for s in sides:
        b('Talons',gold,55*s,-146,8,29,23,43)
    wing(63 if swift else 89,2,-21,1.3 if swift else .92)
    vane('Wing joint',base,(-51,0,6),(76,36,-21),(192,73,-66),74,62,.89)
    for j in range(6):
        reach=(465 if swift else 514)-j*(56 if swift else 37)
        vane('Primary',[shade,base,bright][j%3],(-6,0,0),(reach*.52,100-j*27,4-j*21),
             (reach,224-j*57,-242 if swift else -47-j*36),41,51,.42 if swift else .92)
    vane('Leading edge',bright,(0,0,8),(174,99,29),(359,172,-45),57,46)
    tail(-64,-151)
    for s in sides:
        vane('Fork',shade,(0,0,50),(68*s,1,-148),(s*(190 if swift else 112),36,-403 if swift else -257),39 if swift else 75,36,up=(0,1,0))

def pelagic():
    if name=='foam-fin':
        head(149,39,181,28,25,.4,-.13,navy)
        b('Mantle',base,0,21,16,235,79,219,n=28)
        b('Countershade',ivory,0,-12,34,217,61,193,n=24)
        for s in sides:
            vane('Cephalic horn',bright,(s*56,2,128),(s*89,-9,237),(s*132,58,286),29,27)
            for j in range(4):
                b('Bioluminescence',milk,s*(71+j*23),97-j*6,57-j*27,9,7,13)
        line('Smile',navy,4,(-43,6,232),(0,-8,234),(43,6,232))
        body()
        vane('Dorsal',shade,(0,12,94),(0,68,-93),(0,148,-166),57,24,up=(1,0,0))
        wing(145,11,19,.74)
        for j,c in enumerate((shade,base,bright)):
            vane('Swept fin',c,(-101,0,29-j*52),(118,9,-12-j*59),(459-j*47,110-j*18,-162-j*33),132-j*17,42-j*5,.48,up=(0,1,0))
        for j in range(5):
            b('Spot',milk,64+j*49,44+j*7,73-j*28,13,7,14)
        tail(11,-132)
        line('Sting',shade,14,(0,0,20),(38,25,-191),(0,105,-408))
        vane('Pennant',bright,(0,97,-331),(0,113,-399),(0,163,-493),40,17,up=(1,0,0))
    else:
        head(87,66,201,25,33,.46,-.06,'#ffd6fd')
        b('Bell',base,0,91,0,215,170,200,taper=.27,n=28)
        for a in angles(12):
            b('Scalloped rim',bright,189*sin(a),-3,169*cos(a),53,43,43,yaw=a)
            if a!=0:b('Phosphor',milk,179*sin(a),164,169*cos(a),12,14,13)
            b('Glow',bright,142*sin(a+.26),203,134*cos(a+.26),19,23,19)
        gem(ivory,(0,148,186),34)
        for s in sides:
            b('Blush',blush,113*s,39,182,17,7,10,yaw=s*.58)
        line('Smile',navy,3,(-23,56,205),(0,42,209),(23,56,205))
        body()
        b('Lantern',shade,0,-35,0,143,61,142,n=18)
        wing(150,-22,0,.35)
        vane('Bell streamer',bright,(-55,8,0),(92,-38,0),(145,-189,-54),47,30,.86)
        tail(-38,0)
        for j in range(7):
            x=(j-3)*41
            end=-186-53*cos(j*2)
            z=40*sin(j*3.7)
            line('Tendril',bright if j%2 else base,15,(x*.6,20,z),(x+24,-85,z),(x-10,end,z-56))
            b('Beacon',ivory,x-10,end,z-56,20,31,20)

def shell():
    turtle=name=='shale'
    x,y,z=(85,-27,240) if turtle else (119,77,139)
    head(x,y,z,28 if turtle else 37,26 if turtle else 40,.57,.09,ivory)
    if turtle:
        b('Turtle',base,0,-42,159,132,103,111,n=22)
        b('Jaw',bright,0,-79,202,116,58,83)
        for s in sides:b('Nostril',shade,s*23,-52,280,6,7,5)
        line('Smile',shade,3,(-62,-76,269),(0,-89,286),(62,-76,269))
    else:
        b('Tree frog',bright,0,6,68,178,92,109,n=20)
        for s in sides:b('Eye turret',base,s*x,y,57,64,78,74)
        line('Smile',shade,4,(-69,4,170),(0,-12,178),(69,4,170))
    body()
    b('Shell',shade,0,18,-48,194,141 if turtle else 149,191,n=22)
    b('Plastron',ivory,0,-76,-33,192,61,187,n=18)
    for a in angles(9):
        if not turtle and a==0:continue
        b('Scute',base if turtle else bright,167*sin(a),35,161*cos(a)-47,68,91,64,yaw=a,n=12)
        if turtle:
            b('Spine',shade,186*sin(a),57,177*cos(a)-47,35,59,51,yaw=a,n=7)
        else:
            b('Seed',ivory,209*sin(a),54,205*cos(a)-47,22,26,23,yaw=a,n=10)
        b('Rim',gold,165*sin(a),-47,156*cos(a)-47,69,25,51,yaw=a,n=10)
    for j in range(5):
        a=j*pi*.4
        if turtle:
            plume('Geode',[bright,shade,base][j%3],[m((0,70,-53,0,0)),m((65*sin(a),144,59*cos(a)-52,64,63)),m((122*sin(a),239+49*(j%2),106*cos(a)-54,0,0))],n=6,sub=0)
        else:
            vane('Succulent',base if j%2 else bright,(0,98,-49),(85*sin(a),167,89*cos(a)-52),(171*sin(a),260,132*cos(a)-49),65,44)
    if not turtle:flower(0,234,23)
    wing(138,-38,36,.63)
    vane('Paddle',base if turtle else bright,(-25,10,0),(82,-57,41),(180,-104,-121),66,57,.95)
    for j in range(3):b('Toes',ivory,116+j*24,-84-j*11,15-38*j,26,19,35)
    tail(-37,-139)
    for s in sides:
        vane('Hind leg',base,(s*72,18,0),(s*123,-53,-49),(s*194,-85,-140),75,56,.8)

def woodland():
    rabbit=name=='seedbell'
    x,y,z=(61,79,177) if rabbit else (79,106,167)
    head(x,y,z,28 if rabbit else 34,36,.29,-.07 if rabbit else .11,ivory)
    b('Brow',ivory if rabbit else base,0,95,71,143 if rabbit else 128,132,111,taper=.13,n=22)
    for s in sides:
        if rabbit:
            for dz,w,c in [(0,60,base),(29,34,blush)]:
                vane('Long ear',c,(s*49,142,36+dz),(s*96,287,24+dz),(s*(126 if s>0 else 228),454 if s>0 else 364,-39+dz),w,36,.9)
        else:
            vane('Fawn ear',shade,(s*47,147,36),(s*142,181,52),(s*272,217,-5),60,31)
            vane('Lining',bright,(s*57,141,54),(s*144,180,79),(s*234,208,51),31,18)
            line('Antler',gold,14,(s*49,158,2),(s*81,243,1),(s*70,331,-29))
            line('Tine',gold,11,(s*79,239,2),(s*129,264,2),(s*147,299,-4))
        b('Muzzle',milk,s*26,y-51,173,42 if rabbit else 40,31,34 if rabbit else 58)
    whisker(91,y-39,208 if rabbit else 231)
    flower(65 if rabbit else 0,177,151)
    body()
    b('Belly',base,0,-68,-1,104,144,115,taper=.21,n=18)
    b('Bodice',ivory,0,-83,77,81,109,52)
    for s in sides:
        b('Paws',milk,s*70,-179,33,49 if rabbit else 32,43,81)
        b('Arms',base,s*89,-58,57,32,77,43,-s*.28)
    b('Chime',gold,0,-41,134,38,39,32)
    wing(54,4,-42,.87)
    for j in range(2 if rabbit else 3):
        x=207+j*39
        y=(144-j*115) if rabbit else 214-j*179
        vane('Leaf',bright if j%2==0 else base,(0,0,0),(x*.57,y*.48,0),(x,y,-78),61,29,.72)
        line('Midrib',ivory,5,(0,0,4),(x*.52,y*.42,27),(x*.81,y*.78,-8))
    tail(-87,-89)
    if rabbit:b('Cotton tail',milk,0,-8,-49,68,72,69,n=18)
    else:vane('Tuft',bright,(0,0,39),(0,23,-79),(0,133,-132),49,50)

def spirit():
    moth=name=='prism-moth'
    bat=name=='cavern-spark'
    x,y,z=(69,99,83) if moth else (87,41,129) if bat else (43,37,118)
    head(x,y,z,41 if moth else 24,48 if moth else 33,.54 if moth else .21,.19 if bat else -.07,navy if moth else shade)
    if moth:
        b('Moth',shade,0,93,29,104,101,84,n=20)
        for s in sides:
            line('Feeler',shade,9,(s*30,143,27),(s*81,249,32),(s*177,300,6))
            for j in range(6):
                b('Comb',bright,s*(64+j*18),242+14*j,11,10,39-3*j,12,-s*.15,n=9)
            b('Tip',gold,s*177,300,6,21,26,22)
    elif bat:
        b('Bat',shade,0,57,35,159,108,110,n=22)
        for s in sides:
            vane('Ear',base,(s*54,97,0),(s*129,164,38),(s*236,303,35),84,49)
            vane('Shell',bright,(s*76,128,35),(s*139,177,73),(s*211,271,68),51,25)
            b('Fang',ivory,s*32,-7,144,11,25,13,taper=-.4)
        b('Nose',blush,0,28,145,29,18,18)
        gem(bright,(0,122,131),53)
    else:
        b('Night',shade,0,48,15,120,130,112,n=20)
        for j in range(5):
            a=j*pi*.4
            vane('Sun ray',base,(0,45,-27),(143*sin(a),45+143*cos(a),0),(260*sin(a),45+260*cos(a),-19),88,67)
            gem(bright,(154*sin(a),45+154*cos(a),56),34)
        gem(milk,(0,114,113),25)
    body()
    b('Thorax',base,0,-55,0,74 if moth else 95,110,77)
    for a in angles(9):
        b('Down',ivory if moth else base,79*sin(a),-19,71*cos(a),36,52,41)
    gem(gold,(0,-37,121),43,5)
    wing(45,6,-35,1.21 if moth else .93)
    if moth:
        for j,(x,y) in enumerate(((256,169),(209,-108))):
            for i,c in enumerate((shade,base,bright)):
                vane('Scale field',c,(0,0,0),(x-i*18,y,17*i),(1.69*x-i*52,y*1.7,-47+i*28),154-34*i,29,.94)
            for s in sides:
                z=70 if s>0 else -28
                b('Eyespot',shade if s>0 else bright,x,y,z,61,59,19)
                gem(gold,(x,y,z+s*19),38)
                for k in range(3):b('Dust',milk,x-55+k*46,y*.46,z*.64,11,13,12)
    elif bat:
        for j in range(3):
            vane('Membrane',shade if j%2 else base,(0,0,0),(133+j*33,104-56*j,-47),(334-j*60,170-j*141,-78),66,29)
        line('Spar',bright,13,(0,0,0),(147,132,-22),(335,172,-80))
    else:
        for j in range(3):
            vane('Comet',gold if j%2 else shade,(0,0,0),(154,24-j*37,-62),(328-j*22,37-j*89,-159),33,22)
            gem(bright,(304-j*22,39-j*85,-139),40)
    tail(-83,-21)
    if moth:
        for j in range(4):b('Abdomen',shade if j%2 else base,0,-35*j,-11*j,72-j*12,46,47)
    elif bat:
        gem(bright,(0,-69,-22),97)
    else:
        line('Orbit',shade,11,(0,31,-17),(0,-86,-57),(71,-173,-79))
        gem(gold,(71,-173,-79),68,5)

for index,(name,(base,bright,shade)) in enumerate(kinds.items()):
    animal(name,((index%4-1.5)*1.75,(2-index//4)*1.09,0),{})
    rig[name]={}
    if name=='echo':fox()
    elif name in ('kite','swift'):bird()
    elif name in ('moss','shale'):shell()
    elif name in ('mirror','seedbell'):woodland()
    elif name in ('tide','foam-fin'):pelagic()
    else:spirit()
    reflect(bpy.data.objects[name+'Wing'])

del batches['preview']
path=web / 'src/world/nodes/art/familiars.mesh.json'
pack(path,batches,indirect=True)
payload=json.loads(path.read_text())
payload['rig']=rig
path.write_text(json.dumps(payload,separators=(',',':'))+'\n',encoding='utf-8')
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'familiars.blend'),compress=True)
