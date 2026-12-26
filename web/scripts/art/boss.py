"""Sculpt and bake the three Skyvale guardians with Blender 4.2.

blender --background --factory-startup --python web/scripts/art/boss.py [-- path/to/boss.blend]
The optional working file keeps the editable control cages and named pose pivots.
All design coordinates here are in game space, +Y up, +Z towards the viewer.
"""
from math import cos, sin, pi
from pathlib import Path
import sys
import bpy
import bmesh
from mathutils import Euler, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from meshpack import pack

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
batches, paints = {}, {}
sides = (-1, 1)
ink, gold, honey, ivory, snow = '#130e27', '#e89532', '#ffcd57', '#ffe6ae', '#fffef5'


def blender(v):
    x, y, z = v
    return x, -z, y


def pivot(key, parent=None, at=(0, 0, 0)):
    global active, batch
    active = bpy.data.objects.new(key, None)
    bpy.context.scene.collection.objects.link(active)
    active.parent = parent
    active.location = blender(at)
    active.empty_display_size = .42
    batches[key] = batch = []
    return active


def instance(obj, parent):
    """Linked copies for the working file. Three shares the corresponding buffers."""
    twin = obj.copy()
    bpy.context.scene.collection.objects.link(twin)
    twin.parent = parent
    for child in obj.children:
        instance(child, twin)
    return twin


def sculpt(name, paint, verts, faces, smooth=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([blender(v) for v in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if name == 'Heart':
        bmesh.ops.split_edges(bm, edges=list(bm.edges))
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set('use_smooth', [True]*len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = active
    if paint in (ivory, snow, honey, '#78ffcf', '#66e4df', '#ffeb64'):
        obj['shade'] = 1.79
    elif paint != ink:
        obj['shade'] = 1.17
    if smooth:
        mod = obj.modifiers.new('Polish', 'SUBSURF')
        mod.levels = mod.render_levels = smooth
    if paint not in paints:
        mat = bpy.data.materials.new(paint)
        mat.diffuse_color = [pow(int(paint[i:i+2], 16)/255, 2.2) for i in (1,3,5)] + [1]
        paints[paint] = mat
    mesh.materials.append(paints[paint])
    batch.append((obj, paint))
    return obj


def connect(count, n, closed=False):
    faces = []
    for i in range(count if closed else count-1):
        a, b = i*n, (i+1)%count*n
        for j in range(n):
            k = (j+1)%n
            faces.append((a+j, a+k, b+k, b+j))
    if not closed:
        faces.extend([tuple(reversed(range(n))), tuple(range((count-1)*n,count*n))])
    return faces


def oval(paint, pos, scale, roll=0, yaw=0, taper=0, n=12, pitch=0, power=1):
    """Analytic ring profiles for rounded cheeks, faceted gems and carved bark."""
    rot = Euler((pitch, yaw, roll), 'ZXY').to_matrix()
    def curve(f):
        return (-1 if f < 0 else 1) * abs(f)**power
    m = n//2+1
    verts = []
    for i in range(m):
        angle = pi*((i+.15)/(m-.7)-.5)
        h = curve(sin(angle))
        r = curve(cos(angle))*(1-taper*h)
        for j in range(n):
            a = j*2*pi/n
            p = Vector((curve(cos(a))*scale[0]*r, h*scale[1], curve(sin(a))*scale[2]*r))
            verts.append(Vector(pos) + rot @ p)
    return sculpt('Form', paint, verts, connect(m,n))


def plume(paint, path, depth=.63, n=6, smooth=1, name='Plume'):
    """Curve of pressure-controlled cross-sections. Editable subdivision cage."""
    curve = [Vector(p[:3]) for p in path]
    verts = []
    for i, p in enumerate(curve):
        tangent = (curve[min(i+1,len(path)-1)] - curve[max(0,i-1)]).normalized()
        x = Vector((0,0,1)).cross(tangent)
        if x.length < .01:
            x = Vector((1,0,0))
        x.normalize()
        if i and prev.dot(x) < 0:
            x.negate()
        prev = x
        z = tangent.cross(x)
        for j in range(n):
            a = j*2*pi/n
            verts.append(p+(cos(a)*x + depth*sin(a)*z)*path[i][3])
    return sculpt(name,paint,verts,connect(len(path),n),smooth)


def hoop(paint, pos, rx, ry, width, n=32, detail=6):
    verts = []
    for i in range(n):
        a = i*2*pi/n
        for j in range(detail):
            b = j*2*pi/detail
            verts.append(Vector(pos)+Vector(((rx+width*cos(b))*cos(a),(ry+width*cos(b))*sin(a),width*sin(b))))
    sculpt('Inlay', paint, verts, connect(n,detail,True))


def jewel(paint, pos, scale):
    oval(paint,pos,scale,n=8,power=1.9)


def stone(parent, at, scale, tint):
    """A table, a bevel, a girdle and a pavilion. Runtime uses the glowing relic paint."""
    if 'heart' not in batches:
        pivot('heart',parent,at)
        verts = []
        for r,z in [(.09,-.74),(.94,-.1),(1,.04),(.68,.68),(.42,.86)]:
            for i in range(8):
                a = i*pi/4
                w = r*(.84 if i%2 else 1)
                verts.append((w*cos(a),w*sin(a),z))
        mesh = sculpt('Heart',tint,verts,connect(5,8))
        target = mesh.parent
    else:
        target = instance(batches['heart'][0][0].parent,parent)
        mesh = target.children[0]
        mat = mesh.data.materials[0].copy()
        mat.diffuse_color = [pow(int(tint[i:i+2],16)/255,2.2) for i in (1,3,5)] + [1]
        mesh.material_slots[0].link = 'OBJECT'
        mesh.material_slots[0].material = mat
    target.location = blender(at)
    target.scale = scale[0],scale[2],scale[1]


def eye(x, z, size, iris, glint, style):
    """The dragon has vertical pupils, the tree spirit a light slit, the night lord a star."""
    s = 1 if x > 0 else -1
    def layer(c, dx, y, dz, w, h, d, n, power=1):
        oval(c,(x+s*dx*size, y*size, z+dz*size),(size*w,size*h,size*d),
             roll=s*style*.12, yaw=s*.19, n=n, power=power)
    if style==0:
        layer(ink,0,0,0,1.18,.88,.6,16,.62)
        layer(iris,0,0,.28,.88,.76,.46,14,.68)
        layer(glint,0,0,.53,.59,.63,.32,12,.76)
        layer(snow,0,0,.77,.22,.61,.21,12)
        return
    layer(ink,0,0,0,.96,1.02,.58,18)
    layer(iris,0,-.03,.2,.85,.91,.53,16)
    layer(glint,-.04,-.21,.43,.72,.68,.37,14)
    layer(ink,-.06,.05,.62,.33 if style>0 else .61,.72,.29,16)
    layer(snow,-.11-s*.21,.35,.85,.21,.22,.115,10)
    layer(snow,.29,-.39,.744,.108,.101,.106,8)
    if style<0:
        jewel(glint,(x+.08*size,-.116*size,z+.907*size),(.187*size,.27*size,.04*size))
        jewel(snow,(x+.08*size,-.116*size,z+.938*size),(.25*size,.081*size,.04*size))


def flare(paint,s,*points,depth=.63):
    plume(paint,[(s*x,y,z,r) for x,y,z,r in points],depth,8)


def red_court():
    scarlet, burgundy, rind = '#ef4436', '#791e43', '#ff7137'
    body = pivot('hydraBody', at=(-28,0,0))
    # Broad warrior chest, charcoal rock scales with lava seams.
    coal, fire, mane = '#35213a','#ffad39','#ffdf94'
    oval(coal,(0,-.33,-.48),(4.26,4.14,4.36),n=24,taper=-.28,power=.78)
    oval(scarlet,(0,-.36,.34),(4.41,3.68,3.69),n=22,taper=-.28)
    for s in sides:
        for i in range(4):
            x=1.88+.66*i
            flare([coal,rind,scarlet,burgundy][i],s,(x,-.56,1.22,1.18),(x+1.28,-1.39,.19,1.44),
                  (x+3.52,-.93-i*.78,-.35,.68),(x+3.92,-.28-i*.78,-.32,.03))
        flare(coal,s,(.14,-2.39,3.38,.29),(1.52,-1.96,3.96,.82),(3.42,1.21,3.06,.92),(4.41,1.76,1.64,.12))
        flare(fire,s,(.17,-2.26,3.68,.04),(1.72,-1.68,4.52,.24),(3.61,1.36,3.3,.24),(4.56,1.88,1.73,.03))
        for k in range(3):
            x = .54+k*.81
            flare([rind,scarlet,burgundy][k],s,(x,2.81,1.39,.37),(x+.33,2.34,2.97,.77),
                  (x+.72,1.78-k*.31,3.94,.51),(x+.31,1.16-k*.44,4.12,.02))
        flare(honey,s,(.09,1.28,4.11,.03),(.68,1.29,4.42,.13),(1.44,1.71,4.16,.01))
    plume(burgundy,[(0,1.48,-.48,2.28),(0,2.68,.13,1.97),
                    (0,4.32,1.63,1.82),(0,5.31,2.48,1.69)],1.18,12,name='Neck')
    for k in range(5):
        y = 2.84-k*.99
        z = [-2.36,-3.48,-4.1,-4.41,-4.41][k]
        plume(rind if k%2 else scarlet,[(0,y-.67,z+.65,.45),(0,y,z-.06,.93),
                                         (0,y+.93,z-1.14,.04)],1.14)
    for k in range(3):
        oval(gold if k==2 else '#cc6338', (0,-3.71+.56*k,1.21+.78*k),
             (1.86+.4*k,.61,.72),n=16)
    for s in sides:
        # Socketed necks stop behind the jaw, so the heads can turn independently.
        plume(burgundy, [(s*1.7,.33,-.9,1.65),(s*4.1,.48,-1.1,1.81),
                         (s*5.7,1.61,-.8,1.65),(s*5.75,3.66,1.94,1.24)],1.12,10,name='Neck')
        plume(scarlet,[(s*2,0,-2,2),(s*4.9,-.22,-2.5,2.12),
                       (s*7.17,1.84,-2.12,1.21),(s*8.4,4.43,-2.31,.05)],.54)
        for i in range(3):
            x = 1.8+i*.65
            plume([rind,scarlet,burgundy][i],
                  [(s*x,1.18-i*.3,2.4,1.23),(s*(x+1.9),.86-i*.79,2.1,1.5),
                   (s*(6.67+i*.55),2.06-i*1.67,1.04,.057)])
        oval(burgundy,(s*3.77,-1.7,2),(1.43,1.25,1.55),n=14)
        oval(scarlet,(s*3.77,-1.82,2.7),(1.35,1.06,1.15))
        for i in range(3):
            x = s*(2.96+i*.76)
            plume(ivory, [(x,-1.71,3.16,.4),(x,-2.33,3.93,.53),(x,-3.05,4.17,.03)],.96)
        plume(gold,[(s*.6,-1.22,3.92,.17),(s*2.14,-.4,3.75,.37),
                    (s*2.36,1.16,3.31,.51),(s*3.32,1.89,2.51,.05)])
        for k in range(3):
            x = 1.81 + k*.61
            plume([rind,scarlet,burgundy][k],[(s*.77,2.21-k*.82,-2.39,.63),
                    (s*x,1.81-k*.81,-3.97,.89),(s*(x+.61),.04-k*.61,-3.64+k*.19,.08)])
            jewel(gold,(s*(1.31+k*.49),1.36-k*.29,3.66-.2*k),(.17,.29,.12))
        plume(rind,[(s*4.41,.7,-3.02,.34),(s*6.63,1.85,-3.19,.66),(s*8.31,3.81,-2.77,.05)])
    oval(ink,(0,-.44,3.83),(1.7,1.68,.48),n=18)
    hoop(gold,(0,-.44,4.16),1.57,1.54,.18)
    hoop(honey,(0,-.44,4.27),1.22,1.2,.09)
    stone(body,(0,-.44,4.3),(1.09,1.18,.79),'#ff385c')
    pivot('hydraTail',body,(0,-1.21,-3.23))
    plume(burgundy,[(0,.27,0,1.92),(.97,-1.32,-2.52,1.5),
                    (3.88,-1.32,-3.74,1.1),(6.31,.16,-3.57,.72),(6.22,2.14,-2.88,.58)],1,10,2,'Tail')
    plume(scarlet,[(5.88,.41,-3.27,.42),(6.28,1.96,-2.87,1.34),
                   (5.68,3.23,-3.14,.75),(6.43,4.47,-2.74,.028)],1,8)
    plume(honey,[(6.37,.95,-3.58,.24),(6.11,2.18,-3.94,.68),(5.82,3.19,-3.66,.03)],1)
    plume(rind,[(6.34,.98,-3.59,.29),(7.28,1.89,-3.05,.62),(7.49,3.16,-2.95,.03)],1)
    # Fire lion. The front plane of the muzzle is split in two. Charred
    # antlers have a branching point and a strip of molten enamel.
    head = pivot('hydraHead',body,(0,5.06,2.61))
    oval(burgundy,(0,.2,-.46),(2.55,2.1,2.46),n=22)
    oval(scarlet,(0,.21,.29),(2.48,2.19,2.24),n=22,power=.82)
    for s in sides:
        for i in range(4):
            y=1.7-i*.99
            flare([burgundy,rind,scarlet,burgundy][i],s,(1.11,y,-.18,.91),(2.14,y,-.63,1.4),
                  (2.96,y+.23-i*.42,-.71,1.03),(4.1-i*.28,y+.81-i*.82,-1.02,.02))
        flare(coal,s,(1.22,1.36,-.32,.83),(2.39,2.07,-.25,.84),(3.34,2.34,-.41,.59),
              (3.84,3.19,-.62,.32),(3.88,4.31,-.67,.02),depth=1)
        flare(fire,s,(1.31,1.52,.29,.13),(2.46,2.15,.41,.29),(3.43,2.54,-.08,.18),(3.86,3.69,-.48,.013))
        flare(gold,s,(2.94,2.31,-.44,.48),(2.66,3.09,-.37,.34),(2.92,3.9,-.36,.018))
        oval(coal,(s*1.34,.07,1.58),(1.1,1.26,.84),yaw=s*.42,n=14)
        flare(rind,s,(.09,.28,2.58,.04),(.89,.87,2.83,.39),(2.24,1.34,2.46,.76),(3.1,2.47,1.39,.02))
        flare(honey,s,(.47,.84,2.73,.03),(1.54,1.26,2.84,.22),(2.13,1.69,2.43,.19),(2.94,2.32,1.67,.03))
        flare(mane,s,(1.36,-.42,2.01,.38),(2.15,-1.28,1.47,.84),(3.34,-.18,.73,.02))
        oval(ivory,(s*.59,-.73,2.51),(.96,.69,1.14),n=16)
        for i in range(3):
            oval('#9c4f42',(s*(.59+.24*i),-.76+.16*(i%2),3.62-.068*i),(.069,.069,.066),n=8)
        flare(snow,s,(1.15,-.79,2.84,.31),(1.18,-1.36,2.94,.26),(.89,-1.97,3.21,.02),depth=.95)
        # Curving flame whiskers frame each moving jaw.
        flare(fire,s,(.97,-.84,3.31,.09),(2.35,-.71,3.34,.144),(2.33,-1.74,2.64,.092),(3.32,-1.39,2.03,.014))
    oval(ink,(0,-.17,3.33),(.66,.42,.48),taper=-.27,power=.77,n=16)
    oval('#9d6062',(-.11,.035,3.71),(.26,.072,.08),n=10)
    plume(rind,[(0,.73,2.23,.29),(0,2.34,1.94,.93),(0,3.57,.32,.42),(0,4.02,-.41,.02)])
    jewel(coal,(0,1.51,2.68),(.51,.84,.25))
    jewel(honey,(0,1.49,2.85),(.29,.53,.19))
    pivot('hydraGaze',head,(0,.12,0))
    for s in sides:
        eye(s*1.31,2.02,1.01,'#e35817','#ffeb64',1)
    pivot('hydraJaw',head,(0,-1.1,1.13))
    oval(burgundy,(0,-.38,.48),(1.56,.59,1.36),n=16)
    oval(ivory,(0,-.44,.99),(1.34,.54,1.19),n=16)
    oval('#fb7772',(0,.015,1.35),(.84,.14,.68))
    for s in sides:
        twin = instance(head,body)
        twin.location = blender((s*5.35,3.01,1.43))
        twin.scale *= .74
        twin.rotation_euler.z = s*.18


    # Only the eldest wears the floating sun crest.
    pivot('hydraCrest',head,(0,2.47,.44))
    hoop(gold,(0,.87,0),1.43,1.43,.128)
    for i in range(7):
        a=(i-3)*pi/8
        oval(honey,(1.62*sin(a),.87+1.62*cos(a),.05),(.2,.49,.16),roll=-a,power=1.72,n=10)
    jewel(fire,(0,1.06,.44),(.71,1.01,.36))
    jewel(ivory,(0,1.06,.71),(.34,.65,.19))


def grove():
    bark, bark_hi, bark_lo = '#97533b', '#d88b47', '#532d34'
    moss, fern, leaf, vein = '#195950', '#3a9852', '#a0d847', '#e6ed72'
    verdigris, copper = '#207675', '#af5634'
    body = pivot('titanBody')
    oval(bark_lo,(0,-.23,-.25),(4.31,4.27,3.04),taper=-.2,n=20,power=.63)
    oval(bark,(0,-.24,.25),(3.95,4.15,3.04),taper=-.14,n=18,power=.67)
    for s in sides:
        # Tiered plates enclosing the sunstone, hanging roots under the hull.
        for i in range(3):
            plume([bark_hi,bark,copper][i],
                  [(s*(.91+i*.77),1.52,2.28,.62),(s*(1.86+i*.65),-.6,3.14-i*.36,.84),
                   (s*(1.73+i*.51),-3.57,2.24-i*.44,.53),(s*(.76+i*1.27),-4.78+i*.47,1.24,.02)],.76)
            x = s*(.53+i*1.21)
            z = -3.18+.28*i
            plume([copper,bark,bark_hi][i],[(x*.82,3.57,z+1.1,.51),(x,1.27,z-.01,.81),
                            (x,-1.78,z-.44,.91),(x*.69,-4.18,z+.92,.13)],.8)
            plume([fern,moss,leaf][i],[(x*.89,3.4,z+.91,.18),(x,2.09,z-.29,.98),
                            (x*1.37,.58,z-.43,.06)])
        plume(verdigris,[(s*.27,1.09,3.41,.39),(s*1.57,.8,3.72,.91),
                         (s*3.95,2.91,1.61,.72),(s*4.1,3.3,-.87,.05)])
        plume(honey,[(s*.96,.28,3.83,.17),(s*2.1,.45,3.98,.19),(s*4.17,2.74,1.5,.05)])
        oval(bark_lo,(s*3.87,1.63,0),(1.96,1.73,1.93),power=.6)
        # Forked guardian antlers carry little persimmon lanterns.
        flare(bark_lo,s,(2.3,1.6,-1.6,1.29),(4.88,3.86,-1.76,1.13),
              (7.64,4.86,-1.44,.74),(8.73,7.76,-1.57,.52),(8.42,9.15,-1.67,.041),depth=1)
        flare(bark_hi,s,(4.56,3.66,-.92,.06),(7.39,5.08,-.77,.4),(8.45,6.78,-1.03,.23),(8.56,8.05,-1.27,.03))
        flare(bark,s,(5.56,4.28,-1.58,.53),(5.81,6.66,-1.37,.63),(5.24,8.51,-.85,.04))
        flare(bark,s,(7.64,5.41,-1.76,.4),(9.71,5.81,-1.44,.48),(10.41,7.11,-1.64,.02))
        for i in range(3):
            x,y,z=[(5.68,7.5,-1.42),(8.59,8.01,-1.45),(9.59,5.84,-1.55)][i]
            flare(fern,s,(x-.14,y-.41,z,.16),(x+.71,y+.83,z,.83),(x+1.43,y+1.66,z,.02))
            flare(leaf,s,(x,y-.34,z+.08,.14),(x-.56,y+.31,z+.24,.61),(x-1.31,y+.56,z+.36,.02))
        x=s*7.1
        flare(bark,s,(7.98,5.57,-1.59,.31),(7.54,6.71,-1.34,.26),(6.76,6.68,-.71,.062))
        oval(gold,(x,6.09,-.89),(.059,.61,.051),n=8)
        oval('#f5632d',(x,5.12,-.81),(.62,.76,.64),power=.68)
        oval(honey,(x,5.12,-.28),(.22,.56,.14),n=10)
        for y in (4.46,5.83):
            oval(copper,(x,y,-.81),(.49,.16,.48),power=.5)
    # A tree-ring seal is readable from the path behind the grove.
    oval(bark_lo,(0,-.46,-3.4),(2.12,2.13,.58),n=18)
    oval(bark_hi,(0,-.46,-3.71),(1.82,1.85,.46),n=18)
    for i in range(3):
        r=1.41-i*.41
        hoop(bark,(0,-.46,-3.98-.09*i),r,r*.93,.077,24)
    jewel(verdigris,(0,-.46,-4.21),(.4,.65,.19))
    oval(bark_lo,(0,-.76,3.17),(2.07,1.96,.45),n=18)
    hoop(copper,(0,-.76,3.57),1.89,1.8,.29)
    hoop(honey,(0,-.76,3.75),1.72,1.63,.142)
    hoop(verdigris,(0,-.76,3.81),1.34,1.25,.22)
    for i in range(8):
        a=i*pi/4
        jewel(ivory,(1.6*cos(a),-.76+1.52*sin(a),3.92),(.17,.22,.15))
    stone(body,(0,-.76,3.89),(1.06,1.15,.72),'#f59e0b')
    head = pivot('titanHead',body,(0,3.6,1.22))
    # A carved woodland shrine with upturned eaves, an ivory animal mask
    # and a reliquary set in the lintel. Lit slits sit within deep sockets.
    oval(bark_lo,(0,-.24,-.08),(3.27,2.87,2.62),n=20,power=.46)
    oval(verdigris,(0,-.35,.44),(3.21,2.66,2.38),n=20,power=.54)
    oval(ivory,(0,-.14,1.04),(3.14,2.48,1.95),n=20,power=.58,taper=-.17)
    for s in sides:
        oval(ink,(s*1.46,.13,2.86),(1.23,1.09,.45),n=16,power=.64)
        flare(copper,s,(.04,.49,3.28,.08),(1.44,1.06,3.39,.61),(2.94,1.36,2.74,.59),(3.88,1.84,1.36,.024))
        flare(gold,s,(.16,.62,3.49,.04),(1.42,1.15,3.72,.25),(3.09,1.47,2.91,.21),(3.77,1.87,1.53,.04))
        for i in range(3):
            x=.94+.53*i
            flare([fern,verdigris,moss][i],s,(x,-.79,2.77,.36),(x+.16,-1.73,3.36,.66),
                  (x-.24,-2.57,3.02,.46),(x-.71,-3.71+i*.62,2.37,.01))
            jewel('#70fabc',(s*x,-1.61,3.68),(.145,.36,.095))
        flare(ivory,s,(2.21,-1.56,1.56,.48),(3.51,-1.36,1.91,.64),(4.02,.53,2.41,.03),depth=1)
        for j in range(2):
            y=1.91+1.24*j
            w=5.33-1.52*j
            for off,r,c in [(-.46,.36,copper),(-.31,.21,gold),(0,.62,moss),(.48,.53,fern)]:
                if s==1:
                    plume(c,[(-w,y+off+.87,.12,.096),(-w*.78,y+off,.16,r*.84),
                             (-w*.44,y+off+.18,.17,r*1.19),(0,y+off+.53,.17,r*1.12),
                             (w*.44,y+off+.18,.17,r*1.19),(w*.78,y+off,.16,r*.84),
                             (w,y+off+.87,.12,.096)],4.9,8)
        oval(bark,(s*1.33,2.81,.22),(1.96,.57,1.88),power=.36)
        oval('#f76e38',(s*4.15,1.83,.24),(.27,.37,.27))
    jewel(bark_lo,(0,-.49,3.09),(.74,.88,.76))
    jewel(gold,(0,-.5,3.59),(.38,.63,.36))
    hoop(gold,(0,1.94,3.23),.89,.87,.12)
    jewel('#73ffb6',(0,1.94,3.27),(.62,.84,.46))
    oval(copper,(0,4.48,.21),(.82,.31,.86),power=.58)
    jewel(honey,(0,5.18,.24),(.48,.89,.49))
    pivot('titanGaze',head,(0,.12,0))
    for s in sides:
        eye(s*1.46,3.12,.91,'#108f80','#78ffcf',0)
    fist = pivot('titanFist',body,(4.17,1.75,.33))
    oval(bark_lo,(1.2,-1.24,-.02),(1.92,2.32,1.95),roll=.47,n=14,power=.75)
    oval(verdigris,(1.37,.34,.05),(2.25,1.84,2.32),n=16,power=.72)
    for i in range(3):
        x= .12+i*1.27
        oval(moss,(x,1.56,.21),(1.28,.82,1.66))
        oval(leaf if i!=1 else fern,(x,1.91,.37),(1.13,.78,1.51))
        plume(leaf,[(x+.12,1.64,1.44,.31),(x,1.25,2.13,.57),(x-.06,.05-i*.28,2.16,.02)])
    oval(verdigris,(1.48,-.19,2.06),(1.91,1.47,.73),power=.41)
    for i in range(3):
        x=1.48+(i-1)*1.03
        jewel(honey,(x,-.35,2.68),(.41,.86,.29))
    oval(copper,(1.46,-1.36,.65),(2.05,.63,2.26),power=.42)
    oval(gold,(1.46,-1.52,.69),(2.11,.31,2.31),power=.46)
    oval(bark_lo,(1.53,-2.91,1.18),(2.13,1.78,2.42),n=14,power=.63)
    for i in range(3):
        x=.29+i*1.23
        oval(verdigris,(x,-2.96,2.81),(.59,1.38,.97),n=12,power=.58)
        oval(bark,(x,-3.48,2.87),(.61,.77,.97),n=12,power=.63)
        jewel(honey,(x,-2.54,3.75),(.26,.43,.09))
        oval(bark,(x,-2.91,-.82),(.76,1.35,.44),n=10,power=.67)
    for k in range(3):
        for s in sides:
            x = 1.39+s*(1.88-.12*k)
            jewel(honey,(x,.71-.69*k,.36),(.42,.47,.37))
    oval(bark,(-.16,-2.55,1.83),(.87,1.12,1.21),roll=-.31,power=.64)
    left = instance(fist, body)
    left.location.x *= -1
    left.scale.x = -1


def night():
    shadow, violet, lilac, silver = '#271e50', '#6844b3', '#bb89ed', '#e0e9ff'
    cobalt, ocean, glow = '#2a3479', '#1a88b4', '#66e4df'
    body = pivot('owlBody',at=(28,0,0))
    oval(shadow,(0,.63,-.27),(4.56,5.42,3.44),taper=-.17,n=24)
    oval(violet,(0,.64,.33),(4.32,4.69,3.13),n=20)
    for s in sides:
        for i in range(3):
            x = .21+1.23*i
            plume([cobalt,shadow,violet][i],
                  [(s*x,-.36,-1.78,1.52),(s*(x+.46),-3.54,-2.98,1.51),
                   (s*(x+1.64),-5.18,-4.55,.98),(s*(x+2.83),-5.42,-6.16,.04)],.51)
            plume([violet,lilac,silver][i],
                  [(s*(1.04+i*.91),.99,2.38-i*.19,1.33),(s*(.72+i*.82),-1.38,3.03-i*.23,1.05),
                   (s*(1.53+i*1.08),-3.47+i*.72,2.57-i*.27,.03)])
            plume([lilac,violet,cobalt][i],[(s*x,1.1,-2.32,1.06),
                    (s*(x+.41),-.47,-3.64+.28*i,1.15),(s*(x+.7),-3.48+i*.28,-3.11+.34*i,.03)])
        plume(honey,[(0,-1.97,3.18,.08),(s*2.15,-.52,3.44,.22),
                     (s*3.99,.86,1.16,.12)])
        oval(gold,(s*1.7,-3.6,.9),(1.31,.73,1.29))
        for k in range(3):
            x=s*(1.02+k*.63)
            plume(ivory,[(x,-3.49,1.53,.24),(x,-3.88,2.51,.43),(x,-4.44,2.41,.04)],1)
    jewel(shadow,(0,-1.25,3.53),(1.65,2.32,.81))
    jewel(gold,(0,-1.25,3.81),(1.49,2.1,.73))
    stone(body,(0,-1.25,4.14),(1.03,1.67,.81),'#e879f9')
    head = pivot('owlHead',body,(0,3.82,1.28))
    # The night lord carries a pearl crescent between two swept flight
    # feathers. A heart-shaped snow mask tapers into a narrow hooked bill.
    pearl, aqua = '#f3eeff', '#75fff8'
    oval(shadow,(0,.4,-.34),(4.38,4.22,3.77),taper=-.18,n=24)
    oval(cobalt,(0,.21,.52),(4.07,3.77,3.21),n=20,taper=-.14)
    for s in sides:
        for i in range(4):
            y=1.71-i*.91
            flare([cobalt,violet,lilac,ocean][i],s,(1.82,y,-.91,1.64),(3.87,y+.21,-.14,1.71),
                  (5.13,y+1.19-i*.71,-.86,1.05),(6.56-i*.16,y+3.61-i*1.22,-1.48,.012))
        flare(pearl,s,(1.41,1.77,.73,.57),(3.91,2.88,.78,1.18),(4.41,5.47,-.46,.67),(3.75,7.56,-1.21,.02))
        flare(honey,s,(1.61,1.88,1.37,.31),(3.96,3.12,1.53,.46),(4.36,5.23,.16,.27),(3.93,7.07,-.86,.03))
        oval(pearl,(s*1.76,-.23,2.48),(2.46,2.8,1.61),roll=-s*.45,yaw=s*.19,n=20,taper=-.11)
        oval(shadow,(s*1.79,.11,3.32),(1.94,1.82,1.11),yaw=s*.21,n=18)
        flare(violet,s,(.08,.49,4.01,.12),(.66,1.58,4.14,.91),(2.73,2.13,3.84,1.03),(4.95,2.87,1.21,.06))
        flare(honey,s,(.16,.27,4.52,.04),(1.05,1.78,4.7,.27),(3.17,1.92,4.12,.24),(4.91,2.82,1.69,.06))
        flare(pearl,s,(.17,1.08,4.36,.07),(1.61,2.28,4.54,.43),(3.54,2.6,3.33,.56),(5.87,4.1,.33,.02))
        for k in range(3):
            x=1.16+k*.72
            jewel(violet,(s*x,-1.74+.15*k,3.84-.13*k),(.19,.4-.047*k,.14))
        flare(gold,s,(-.21,3.16,1.94,.38),(1.41,3.16,1.91,.48),(2.22,4.83,1.77,.51),(1.58,6.17,1.64,.024))
        hoop(gold,(s*4.29,-.97,2.35),.57,.61,.093,20)
        jewel(aqua,(s*4.29,-1.98,2.36),(.28,.71,.28))
        flare(lilac,s,(.19,3.77,-.96,1.06),(1.21,2.98,-3.21,1.44),(2.31,-.64,-3.92,1.18),(3.2,-2.22,-2.31,.03))
    plume(gold,[(0,.16,3.67,.46),(0,-.68,5.23,.89),(0,-1.36,5.33,.56),(0,-2.21,4.64,.03)],1.22,10,name='Beak')
    plume(honey,[(0,.06,4.21,.27),(0,-.63,5.68,.53),(0,-1.44,5.65,.12)])
    jewel(gold,(0,1.91,4.15),(.65,1.21,.51))
    jewel(glow,(0,1.92,4.51),(.42,.96,.34))
    jewel(aqua,(0,4.71,1.98),(.53,1.04,.36))
    jewel(ivory,(0,4.7,2.13),(.93,.27,.19))
    pivot('owlGaze',head,(0,-.25,0))
    for s in sides:
        eye(s*1.79,3.82,1.64,'#2b8ccc','#65ffef',-1)
    wing = pivot('owlWing',body,(3.34,1.43,-.79))
    for i in range(6):
        # Each vane curves from the shoulder to a free point. The leading edge
        # has a separate inlay, so it holds its shape under foreshortening.
        x=2.19+i*1.11
        y=-5.86+i*2.13
        z=-.74-i*.44
        plume([shadow,cobalt][i%2],
            [(.11,.13,-.06,1.24),(x*.53,y*.27+.3,z*.49,1.52),
             (x*.92,y-.34,z,1.25),(x+1.88,y+.28+i*.45,z-.71,.03)],.61,8)
        plume([violet,ocean][i%2],
            [(.51,.88,.62,.08),(x*.46,y*.23+.64,z*.49+.76,1.19),
             (x*.9,y*.75+.12,z+.71,.67),(x+.38,y-.11,z+.19,.01)],.51)
        jewel([lilac,glow][i%2], (x*.81,y*.66+.19,z+1.04),(.27,.51,.21))
        plume([lilac,ocean][i%2],
              [(x*.53,y*.27+.32,z*.49-.78,.14),(x*.92,y-.42,z-.51,.19),
               (x+1.27,y+.24,z-.91,.05)],.7)
    for i in range(4):
        x=1.28+i*1.16
        plume(violet if i%2 else lilac,
              [(.61,.48,.41,.91),(x,1.39+i*.39,.54-i*.47,1.06),
               (x+1.92,1.14+i*.59,-.69-i*.49,.04)])
    plume(honey,[(.23,-.76,.96,.06),(1.34,.84,1.28,.21),(3.87,.99,.25,.22),(7.03,3.05,-2.42,.11)])
    oval(gold,(1.87,.58,1.07),(.98,.98,.31),n=14)
    oval(shadow,(1.87,.58,1.36),(.75,.75,.22))
    jewel(glow,(1.87,.58,1.56),(.51,.71,.19))
    left = instance(wing,body)
    left.location.x *= -1
    left.scale.x = -1
    pivot('owlDial',body,(0,1.89,-5.37))
    hoop(gold,(0,0,0),9.89,9.89,.136,72)
    for i in range(8):
        a=i*pi/4
        oval(lilac,(-8.92*sin(a),8.92*cos(a),0),(1.57,1.26,.16),roll=a,power=1.87,n=10)
        oval(cobalt,(-8.92*sin(a),8.92*cos(a),.06),(1.29,.98,.17),roll=a,power=1.82,n=10)
        jewel(glow,(-8.92*sin(a),8.92*cos(a),.18),(.32,.48,.19))
    for i in range(16):
        angle=i*pi/8
        r=.92 if i%4==0 else .56
        oval(honey if i%4==0 else lilac,(-9.9*sin(angle),9.9*cos(angle),.04),
             (r*.48,r,.23),roll=angle,n=8,power=1.86)


red_court()
grove()
night()
pack(Path(__file__).resolve().parents[2]/'src/world/nodes/art/boss.mesh.json', batches, indirect=True)
if '--' in sys.argv:
    target = Path(sys.argv[sys.argv.index('--')+1]).absolute()
    target.parent.mkdir(exist_ok=True, parents=True)
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            area.spaces.active.shading.color_type = 'MATERIAL'
            area.spaces.active.region_3d.view_distance = 49
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
