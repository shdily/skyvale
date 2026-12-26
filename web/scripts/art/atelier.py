"""Shared sculpture primitives, local axes and animation pivots for the travellers."""
from math import pi, sin, cos, sqrt, atan2
from pathlib import Path
import sys
import bpy
from mathutils import Vector
from collections import defaultdict
sys.path.insert(0, str(Path(__file__).parent))
from meshpack import pack

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.view_settings.view_transform = 'Standard'
root_dir = Path(__file__).resolve().parents[2]
out = Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else root_dir / 'art'
out.mkdir(parents=True, exist_ok=True)
# Three.js local coordinates. Model faces +Z. In Blender front is -Y.
def blender(p):
    return (p[0], -p[2], p[1])

def linear(v):
    return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4

swatches = {
    'rowan':  '194c60 be2947 642747 9e4133 d97955 ffd8bd 1bb9b6 4bf6d1 ffce54',
    'reef':   '91c7df f3e7cf 385974 392b2d 635052 ffcfb2 637797 48cfee ecbc68',
    'clover': 'f6c44c 519655 244c43 c96123 ffb454 f8c59f 799b29 eaff65 ffdf73',
    'alder':  'bf9f77 717739 393525 482c22 8d6140 f0ac80 859441 fbdf85 b48953',
    'dusk':   '403457 806ca4 211e37 342844 745884 ffceba 8454a5 b994ff d2c9df',
}
roles = 'coat cape lining hair streak skin iris jewel trim'.split()
dyes = {k: dict(zip(roles, ['#'+n for n in v.split()])) for k,v in swatches.items()}
for k,(boot,glove) in zip(dyes,[('#783535','#743238'),('#633e30','#774c36'),('#7a4a2f','#f5e9d1'),('#6c422b','#78462b'),('#493356','#393256')]):
    dyes[k].update(boot=boot,glove=glove)
ink, milk, sole, leather = '#361f37', '#fff8e6', '#29213a', '#98402d'
mat_cache = {}
def dye(style, name, shade=1.):
    color = dyes[style].get(name, name)
    key = (color, shade)
    if key not in mat_cache:
        m = bpy.data.materials.new(name + ' ' + color)
        m.diffuse_color = tuple(linear(n / 255) * shade for n in bytes.fromhex(color[1:])) + (1.,)
        mat_cache[key] = m
    return mat_cache[key]

# Anatomical pivots remain the same for every costume. Animation is authored
# against these local frames in PlayerAdventurer.
joints = {
    'hips': (None, (0,.981,0)), 'chest': ('hips',(0,.302,0)),
    'head': ('chest',(0,.272,.005)), 'eyes': ('head',(0,.402,0)),
    'lids': ('head',(0,.402,0)), 'mouth': ('head',(0,.208,0)), 'ponytail': ('head',(0,.59,-.465)),
    'scarf': ('chest',(0,.185,-.13)), 'coat_l': ('hips',(-.145,.045,-.135)),
    'coat_r': ('hips',(.145,.045,-.135)),
}
for s,j in [(-1,'l'),(1,'r')]:
    joints.update({
        'upper_leg_'+j: ('hips',(s*.139,-.02,0)), 'shin_'+j: ('upper_leg_'+j,(0,-.4305,0)),
        'ankle_'+j: ('shin_'+j,(0,-.4305,0)), 'upper_arm_'+j: ('chest',(s*.227,.132,0)),
        'forearm_'+j: ('upper_arm_'+j,(0,-.288,0)), 'hand_'+j: ('forearm_'+j,(0,-.266,.01))
    })
joints['trail_sabre']=('hand_r',(.007,-.069,.028))
joints['attack_tip']=('trail_sabre',(0,0,.63))
pivots, batches = {}, defaultdict(list)
for i,style in enumerate(swatches):
    col = bpy.data.collections.new(style.title())
    scene.collection.children.link(col)
    for label,(parent, local) in joints.items():
        obj = bpy.data.objects.new(f'{style} / {label}',None)
        obj.empty_display_type = 'PLAIN_AXES'
        obj.empty_display_size = .054
        obj.parent = pivots.get((style,parent))
        obj.location = blender(local if parent else (2.12*(i-2),.981,0))
        col.objects.link(obj)
        pivots[style,label] = obj

joint, variant = 'head', ''
def bind(label, style=''):
    global joint, variant
    joint, variant = label, style

def mount(obj, pigment, shade=1.):
    # All dolls can be inspected together, with distinct palette overrides
    # and linked sculpt data for the common anatomy.
    styles = [variant] if variant else list(swatches)
    obj.data.materials.append(dye(styles[0],pigment,shade))
    obj['shade'] = shade
    if pigment in ('hair','streak','cape','lining','coat',leather):
        obj['relief'] = .30 if pigment=='hair' else .21
    if obj.name.startswith('Peach cheeks'):
        obj['relief'] = .1
    for i,style in enumerate(styles):
        child = obj.copy() if i else obj
        child.parent = pivots[style,joint]
        child.parent.users_collection[0].objects.link(child)
        child.material_slots[0].link = 'OBJECT'
        child.material_slots[0].material = dye(style,pigment,shade)
    batches[(variant+'_' if variant else '')+joint].append((obj,pigment))

def sculpt(name, pts, faces, pigment, sub=0, shade=1.):
    data = bpy.data.meshes.new(name)
    data.from_pydata([blender(v) for v in pts], [], faces)
    data.update()
    data.polygons.foreach_set('use_smooth',[True]*len(data.polygons))
    obj = bpy.data.objects.new(name,data)
    if sub:
        surf = obj.modifiers.new('Soft seams','SUBSURF')
        surf.levels = surf.render_levels = sub
        surf.show_only_control_edges = True
    mount(obj,pigment,shade)

def loft(name, rings, pigment, sub=1, shade=1., close=True):
    n = len(rings[0])
    faces = [(i+j, i+(j+1)%n, i+n+(j+1)%n, i+n+j)
             for i in range(0,(len(rings)-1)*n,n) for j in range(n)]
    if close:
        faces.extend([list(reversed(range(n))),list(range(n*(len(rings)-1),n*len(rings)))])
    sculpt(name,[v for ring in rings for v in ring],faces,pigment,sub,shade)

def turn(name, rows, pigment, n=16, sub=1, shade=1., warp=None):
    rings=[]
    for r in rows:
        y, w, d, x, z = (*r,0,0)[:5]
        ring=[]
        for i in range(n):
            a = 2*pi*i/n
            p=(x+w*sin(a), y, z+d*cos(a))
            ring.append(warp(p,a) if warp else p)
        rings.append(ring)
    loft(name,rings,pigment,sub,shade)

def oval(name, p, size, pigment, tilt=0., n=12, levels=8, shade=1.):
    # Shared poles keep rounded highlights smooth at any viewing angle.
    x,y,z=p
    w,h,d=size
    pts = [(x+h*sin(tilt),y-h*cos(tilt),z)]
    faces = []
    for k in range(1,levels):
        phi = pi*(k/levels-.5)
        for i in range(n):
            a = 2*pi*i/n
            u,v=w*cos(phi)*sin(a), h*sin(phi)
            pts.append((x+u*cos(tilt)-v*sin(tilt),y+v*cos(tilt)+u*sin(tilt),z+d*cos(phi)*cos(a)))
    pts.append((x-h*sin(tilt),y+h*cos(tilt),z))
    last=len(pts)-1
    for j in range(n):
        r=(j+1)%n
        faces.extend([(0,1+r,1+j),(last,last-n+j,last-n+r)])
        for i in range(1,last-n,n):
            faces.append((i+j,i+r,i+n+r,i+n+j))
    sculpt(name,pts,faces,pigment,0,shade)

def line(name, path, width, pigment, shade=1., loops=False):
    curve=bpy.data.curves.new(name,'CURVE')
    curve.dimensions='3D'
    curve.bevel_depth=width
    curve.bevel_resolution=1
    curve.resolution_u=4
    spline=curve.splines.new('BEZIER')
    spline.bezier_points.add(len(path)-1)
    spline.use_cyclic_u=loops
    for bp,p in zip(spline.bezier_points,path):
        bp.co=blender(p)
        bp.handle_left_type=bp.handle_right_type='AUTO'
        bp.radius=p[3] if len(p)>3 else 1
    mount(bpy.data.objects.new(name,curve),pigment,shade)

def star(p,r,pigment,arms=4,angle=0):
    x,y,z=p
    pts = [(x,y,z+.38*r),(x,y,z-.15*r)]
    f = []
    for k in range(2*arms):
        a=angle+k*pi/arms
        h=r*(.48 if k%2 else 1)
        pts.append((x+h*sin(a),y+h*cos(a),z))
        f += [(0,2+(k+1)%(arms*2),k+2),(1,k+2,2+(k+1)%(arms*2))]
    # Facet boundaries in polished jewellery are deliberate.
    sculpt('North star',[pts[i] for t in f for i in t],[(i,i+1,i+2) for i in range(0,len(f)*3,3)],pigment)

def flower(p,r):
    x,y,z=p
    for i in range(5):
        a=2*pi*i/5
        oval('Petal',(x+r*.57*sin(a),y+r*.57*cos(a),z),(.32*r,.5*r,.24*r),milk,-a,10,6)
    oval('Pollen',(x,y,z+.18*r),(r*.37,r*.37,r*.24),'trim')

def lock(name, nodes, pigment='hair', shade=1., depth=.59, axis=(0,0,1), sub=1):
    # Sweep a fluted cross-section down a hand-placed strand.
    rings=[]
    for k,p in enumerate(nodes):
        tangent=(Vector(nodes[min(len(nodes)-1,k+1)][:3])-Vector(nodes[max(0,k-1)][:3])).normalized()
        u=tangent.cross(Vector(axis)).normalized()
        v=tangent.cross(u).normalized()
        rings.append([Vector(p[:3])+u*p[3]*cos(a*pi/4)+v*p[3]*depth*sin(a*pi/4) for a in range(8)])
    loft(name,rings,pigment,sub,shade)
