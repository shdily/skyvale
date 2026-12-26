"""Perching leaf drake. Blender 4.2+, --python scripts/art/leaf_drake.py -- F:/skyvale-art.
Each channel is a separate pivot. Stations are in millimetres, +Y up, +Z forward.
"""
from collections import defaultdict
from math import cos, sin, pi
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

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


def xyz(p):
    return (p[0]*.001, -p[2]*.001, p[1]*.001)


def pivot(name,origin=(0,0,0),parent=None):
    global bone
    bone = bpy.data.objects.new(name,None)
    bone.empty_display_size = .01
    bone.parent = parent
    bone.location = xyz(origin)
    scene.collection.objects.link(bone)
    return bone


def skin(label,paint,rings,smooth=False):
    # Close a tube of changing cross-section at two shared poles.
    points, tones, faces = [], [], []
    prev = []
    for row in rings:
        curr = []
        for p,tint in row:
            curr.append(len(points))
            points.append(xyz(p))
            tones.append(tint)
        if prev:
            for i in range(max(len(prev),len(curr))):
                a,b = prev[i-1] if len(prev)>1 else prev[0],prev[i] if len(prev)>1 else prev[0]
                c,d = curr[i] if len(curr)>1 else curr[0],curr[i-1] if len(curr)>1 else curr[0]
                faces.append((a,c,d) if a==b else (a,b,c) if c==d else (a,b,c,d))
        prev = curr
    data = bpy.data.meshes.new(label)
    data.from_pydata(points,[],faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    if isinstance(paint,tuple):
        data.attributes.new('tint','FLOAT','POINT').data.foreach_set('value',tones)
    data.polygons.foreach_set('use_smooth',[True]*len(data.polygons))
    obj = bpy.data.objects.new(label,data)
    scene.collection.objects.link(obj)
    obj.parent = bone
    data.materials.append(ramp_material(paint, materials))
    if smooth:
        sub = obj.modifiers.new('Silhouette','SUBSURF')
        sub.levels = sub.render_levels = 1
    batches[bone.name].append((obj,paint))
    return obj
    return obj


def sweep(label,paint,sections,normal=(0,0,1),n=9,smooth=False,across=False):
    # Blend throat to back along the same continuous surface.
    knots = [Vector(q[:3]) for q in sections]
    rows = []
    for j,p in enumerate(knots):
        w,d = sections[j][3:]
        t = j/(len(knots)-1)
        tangent = (knots[min(j+1,len(knots)-1)]-knots[max(j-1,0)]).normalized()
        span = tangent.cross(Vector(normal)).normalized()
        up = span.cross(tangent)
        rows.append([(p+span*(w*cos(a))+up*(d*sin(a)), .5-.5*sin(a) if across else t)
                     for i in range(n) for a in (i*2*pi/n,)] if w else [(p,.5 if across else t)])
    return skin(label,paint,rows,smooth)



def project_on(obj):
    # Ray-project tiny markings onto the final subdivided surface. Avoid
    # loose scales, vanishing smile lines and offsets guessed from cages.
    bpy.context.view_layer.update()
    tree = BVHTree.FromObject(obj,bpy.context.evaluated_depsgraph_get(),deform=True)
    def at(start,direction,offset=0):
        p,normal,_,_ = tree.ray_cast(Vector(xyz(start)), Vector(xyz(direction)).normalized())
        if p is None:
            return None
        x,y,z = p*1000 + normal*offset
        return (x,z,-y)
    return at


def gem(label,paint,center,radii,angle=0,n=10):
    basis = Matrix.Rotation(angle,3,'Y')
    def section(k):
        t = k/(n//2+1)
        x,y,z = radii
        return [(Vector(center)+basis@Vector((x*sin(t*pi)*cos(a),-y*cos(t*pi),z*sin(t*pi)*sin(a))),t)
                for i in range(n if 0<t<1 else 1) for a in (i*2*pi/n,)]
    skin(label,paint,[section(k) for k in range(n//2+2)])


def leaf(label,paint,start,tip,width,arch,normal,vein=False):
    # Thin keeled scales. The asymmetrical cross-section catches a different
    # light on each side of the midrib, even at avatar-card size.
    axis = Vector(tip)-Vector(start)
    span = axis.cross(Vector(normal)).normalized()
    up = span.cross(axis).normalized()
    row = [(1,0),(.43,.165),(0,.366),(-.51,.145),(-1,0),(-.48,-.115),(0,-.09),(.49,-.11)]
    rings, line = [], []
    for t,weight in [(0,0),(.19,.61),(.43,1),(.69,.75),(.87,.39),(1,0)]:
        center = Vector(start)+axis*t + up*(arch*sin(pi*t))
        w = width*weight
        rings.append([(center+span*(w*x)+up*(w*y), t+.084*y) for x,y in row] if w else [(center,t)])
        line.append((*list(center + up*(w*.365)),.045*w,.04*w))
    skin(label,paint,rings)
    if vein:
        sweep('Midrib','#ffeda3',line,normal,5)


scale = ('#406045','#69824c','#96ae54','#bdcd5e','#ecea7b','#fff8be')
skinTone = ('#fff8b4','#e8f680','#bcd851','#a4bb51','#889e53','#7f8140')
horn = ('#4f7b3a','#82a73b','#b9df45','#f7e96f','#fffeb3')
moss = ('#396841','#609644','#8cba52','#c8dc60','#f5f7a9')
ivory = '#fff5b5'
gold = '#ebad36'

# Anchor at the seam on the traveller's mantle. Rear legs brace lower down.
torso = pivot('leafBody')
barrel = sweep('Continuous throat and ribs',skinTone,[
    (-4,192,98,0,0),(-6,158,94,25,25),(-5,134,79,28,28),
    (-2,102,64,34,31),(1,76,45,43,41),(8,57,15,47,44),
    (14,47,-24,43,42),(21,34,-59,51,45),(24,20,-89,36,34),
    (25,13,-117,22,26),(23,7,-141,0,0)],(0,-1,1),18,True,True)
hide = project_on(barrel)
for s in (-1,1):
    sweep('Bent forearm',('#7b9756','#a5b656','#dace65','#f2e6a7'),[
        (s*21,110,56,0,0),(s*33,91,55,19,18),(s*46,62,47,15,17),
        (s*50,39,36,12,12),(s*49,33,42,11,11),(s*41,19,61,11,10),
        (s*36,5,77,8,7),(s*34,1,85,0,0)],(1,0,0),9,True)
    sweep('Bent haunch',('#799449','#9cae50','#d3c868','#ebdf81'),[
        (16+s*19,55,-76,0,0),(16+s*37,31,-66,27,26),(15+s*43,19,-42,24,24),
        (16+s*49,9,-36,16,16),(19+s*52,-6,-57,11,10),(20+s*54,-24,-71,11,9),
        (19+s*51,-35,-80,0,0)],(1,0,0),10,True)
    for j in (-1,0,1):
        for x,y,z in [(36*s,7,75),(20+s*52,-25,-70)]:
            sweep('Gripping claw',('#b5cc54','#efe88f','#fffad6'),[
                (x,y+6,z-4,0,0),(x+j*3,y,z,6,6),(x+j*9,y-3,z+11,5,5),
                (x+j*13,y-8,z+17,3.3,3.3),(x+j*15,y-17,z+20-4*abs(j),0,0)],(1,0,0),6)
    for i,(y,z) in enumerate([(135,69),(118,62),(97,46),(83,30),(68,12),(60,-10),(54,-35),(50,-53)]):
        x = 28+min(i*4,18)
        leaf('Side scales',moss,(s*(x-9)+i,y+6,z+8),(i*3+s*(x+9),y-18,z-19),
             9+i*.65,4,(s,.24,0))
    for i in range(4):
        leaf('Folded wing',scale if i%2 else moss,(s*(14+5*i),103-13*i,38-11*i),
             (23+s*(27+4*i),54-i*8,-52-20*i), 18,10,(s,1,-.1))
for i,(y,z) in enumerate([(146,57),(128,46),(115,35),(104,22),(95,6),(90,-14),(85,-37),(77,-61),(63,-85)]):
    leaf('Dorsal plume',horn,(-4+3*i,y-19,z+16),(-1+3*i,y+22-2*i,z-36),12,7,(1,.1,0))
    for s in (-1,1):
        leaf('Nape fan',moss,(-4+3*i,y-12,z+12),(4+3*i+s*(20+1.3*i),y-i,z-27),11,6,(s*.37,1,-1))
for j in range(9):
    for s in (-1,1):
        for k in range(2):
            if (k+j*3)%5==2: continue
            x = s*(8+2*j+k*9+1.8*sin(j*42))
            point = hide((x,149-11*j+5*k+sin(j*13+k*11)*3,185),(0,0,-1),-.22)
            if point:
                gem('Light scales',ivory,point,(2.5-k*.7,1.45,1.7),s*.3,n=6)

head = pivot('leafHead',(-4,182,95),torso)
skull = sweep('Snout and cranium',('#ffefac','#faf7ba','#f9e792','#e5dc72','#dfd167','#ced668','#bcd460','#cbdf65','#d8df68','#e5e875'),[
    (0,2,-59,0,0),(0,0,-46,39,36),(0,2,-28,54,49),(0,0,3,58,47),
    (0,-2,23,49,39),(0,-7,43,36,28),(0,-11,63,29,21),
    (0,-13,79,18,13),(0,-13,84,0,0)],(0,-1,0),32,True,True)
face = project_on(skull)
for s in (-1,1):
    gem('Nostril','#784625',face((s*15,-5,124),(0,0,-1)),(2.6,1.9,1.8),s*.51,8)
    sweep('Brow',scale,[(s*29,9,45,0,0),(s*36,20,35,4,5),(s*43,28,18,7,7),
        (s*47,28,0,8,5),(s*49,39,-31,0,0)],(s,.24,0),8,True)
    smile=[]
    for i in range(15):
        t = i/14
        ax,az = s*sin(t*1.06-.023), cos(t*1.06-.023)
        spot = face((ax*114,-18-2.9*sin(t*pi)+2.4*t**4,az*114),(-ax,0,-az),.09)
        width = 1.05
        smile.append((*spot,width,width))
    smile.insert(0,(smile[0][0], smile[0][1], smile[0][2]-.9,0,0))
    smile[-1] = (*smile[-1][:3],0,0)
    sweep('Smile','#9c611f',smile,(0,1,0),6)
    leaf('Long ear',horn,(s*22,11,-18),(s*86,81,-104),22,12,(s,.4,.85),True)
    leaf('Crest',moss,(s*12,26,-8),(s*32,75,-68),14,6,(s,1,1),True)
    for i in range(4):
        leaf('Frill',horn if i%2 else moss,(s*34,20-10*i,-8),
             (s*(79-i*5),36-21*i,-87+i*10),13,7,(s,.2,1))
    for i in range(3):
        gem('Freckle',ivory,face((s*110,-13-i*1.7,34-i*9),(-s,0,0)),(1.9,2,2),n=6)
leaf('Center crest',horn,(0,31,27),(0,73,-42),12,4,(1,0,0))

pivot('leafGaze',(0,6,0),head)
for s in (-1,1):
    gem('Eye socket','#8b8039',(s*41,0,21),(21,21,10),s*1.04,14)
    gem('Gold iris',('#ffdb59','#c78727','#6c4716','#44240d'),(s*43,0,22),(18,18,10),s*1.04,16)
    gem('Pupil','#261911',(s*46,1,24),(15,15,8),s*1.04,16)
    gem('Eye shine','#fffef5',(s*49,7,32),(3.3,3.3,2.9),s*1.04,8)
    gem('Eye sparkle','#ffdf8f',(s*54,-3,21),(1.55,1.55,1.55),s*1.04,6)

pivot('leafTail',(24,21,-85),torso)
sweep('Curling tail',skinTone,[(0,14,17,0,0),(0,0,0,34,33),(0,-24,-45,28,29),
    (8,-49,-75,22,25),(14,-79,-94,19,18),(19,-119,-106,17,15),
    (18,-157,-101,14,13),(10,-186,-75,9,10),(2,-199,-49,4,5),(-7,-203,-25,0,0)],
    (0,0,1),12,True,True)
for i,(x,y,z) in enumerate([(0,9,-11),(1,-1,-27),(5,-15,-48),(9,-37,-70),(12,-58,-83),
                            (15,-76,-91),(16,-97,-100),(18,-118,-104),(18,-139,-103)]):
    leaf('Tail fin',moss if i%2 else horn,(x,y,z),(x,y-41,z-55+i*2),13,5,(1,0,0))
    for s in (-1,1):
        leaf('Side fins',moss,(x+s*8,y,z+4),(x+s*21,y-31,z-33+i),8,6,(s,0,-1))
for j in range(3):
    leaf('Tail fan',horn,(17,-145,-99),(31+19*j,-229+11*j,-140-15*j),13,13,(.7,-1,1))

pack(web / 'src/world/nodes/art/leafDrake.mesh.json',batches,indirect=True)
head.rotation_euler.z = -.63
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'leaf_drake.blend'),compress=True)
