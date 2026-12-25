"""Build-time lesson instructions. No vertices, normals, PBR textures or GLB files."""
from collections import defaultdict
import json
from pathlib import Path
from math import pi, atan2, sin, cos
from dataclasses import dataclass,field
import numpy as np

ONE = (1,1,1)
ZERO = (0,0,0)

@dataclass(eq=False)
class Object:
    parts: list
    location: tuple
    rotation_euler: tuple=ZERO
    scale: tuple=ONE
    tracks: dict=field(default_factory=lambda:defaultdict(dict))
    choice: int|None=None
    spin: bool=False

    def __setitem__(self,key,value):
        assert key=='linearSpin' and value
        self.spin=True

    def export(self):
        out={'parts':self.parts}
        if self.spin:out['spin']=True
        if tuple(self.location)!=ZERO: out['p']=self.location
        if tuple(self.rotation_euler)!=ZERO: out['r']=self.rotation_euler
        if tuple(self.scale)!=ONE: out['s']=self.scale
        if self.choice is not None: out['choice']=self.choice
        for channel, keys in self.tracks.items():
            out[channel+'Keys']=[[frame,*value] for frame,value in sorted(keys.items())]
        return out

class Lesson:
    def __init__(self,modes):
        self.modes=modes
        self.items=[]
        self.static=[]
    def add(self,color,p,shape,*args,rot=ZERO,scale=ONE):
        obj=Object([[shape,color,*args]],p,rot,scale)
        self.items.append(obj)
        return obj
    def box(self,name,color,point,size,static=True,bevel=None):
        return self.add(color,point,'box',*(size if static else ONE),bevel if bevel is not None else .038,scale=ONE if static else size)
    def disc(self,name,color,point,radius,height,static=True,sides=20,bevel=True):
        return self.add(color,point,'disc',radius,height,sides,int(bevel))
    def cone(self,name,color,point,r1,r2,height,static=True,sides=20):
        return self.add(color,point,'cone',r1,r2,height,sides)
    def ring(self,name,color,point,major_r,minor_r,static=True,major_seg=28,minor_seg=10,rot=ZERO):
        return self.add(color,point,'ring',major_r,minor_r,major_seg,minor_seg,rot=rot)
    def bead(self,name,color,point,radius,static=True,ringed=False):
        if ringed and static:self.ring(name,'rail',point,radius*1.32,max(.022,radius*.11),rot=(.45,.25,0))
        return self.add(color,point,'bead',radius)
    def line(self,name,color,a,b,radius=.055,static=True,sides=10):
        a,b=np.array(a),np.array(b)
        vec=b-a
        scale=(2*radius,2*radius,max(.0001,np.linalg.norm(vec)))
        # Local Z is the length axis. The rotation follows the endpoint vector.
        x,y,z=vec
        rotation=(atan2(np.hypot(x,y),z),0,atan2(x,-y))
        return self.add(color,tuple((a+b)/2),'line',sides,rot=rotation,scale=scale)
    def path(self,name,color,points,radius=.06,static=True,sides=10):
        return self.add(color,ZERO,'path',radius,sides,*[x for p in points for x in p])
    def pick(self,index,point,radius,color='amber'):
        obj=self.add(color,point,'button',radius)
        obj.choice=index
        return obj
    def key(self,obj,channel,mode,values):
        key={'location':'p','rotation_euler':'r','scale':'s'}[channel]
        for phase,value in values:
            obj.tracks[key][int(mode)*72+round(float(phase)*71)]=value
            setattr(obj,channel,value)
    def visibility(self,obj,mode,on):
        size=ONE if on else (.001,)*3
        self.key(obj,'scale',mode,[(0,size),(1,size)])
    def track(self,obj,mode,points):
        self.key(obj,'location',mode,[(i/(len(points)-1),p) for i,p in enumerate(points)])
    def moving_mesh(self,pieces,*,origin=None):
        anchor=pieces[0].location if origin is None else origin
        parts=[]
        for obj in pieces:
            self.items.remove(obj)
            assert not obj.tracks and obj.choice is None
            delta=tuple(np.array(obj.location)-np.array(anchor))
            for prim in obj.parts:
                parts.append(['pose',delta,obj.rotation_euler,obj.scale,prim])
        joined=Object(parts,anchor)
        self.items.append(joined)
        return joined
    def deck_plate(self, name, point, size, accent="rail"):
        """Multi-tiered precision optical instrument bench with obsidian chassis,
        recessed tempered glass well, brushed-bronze framing rails, vernier scale ticks,
        sculpted titanium side cooling louvers, and 4 corner hologram sensor turrets."""
        px, py, pz = point
        sx, sy, sz = size
        top_z = pz + sz * 0.5
        # Main chamfered obsidian chassis
        self.box(f"{name} chassis", "deck", (px, py, pz), (sx, sy, sz), True, bevel=min(sz * 0.22, 0.055))
        # Recessed glossy instrument glass inset
        self.box(f"{name} glass", "glass", (px, py, top_z + 0.012), (sx - 0.36, sy - 0.36, 0.045), True, bevel=0.014)
        # Brushed-bronze perimeter frame rails
        bar = 0.055
        half_x, half_y = sx * 0.5 - 0.08, sy * 0.5 - 0.08
        self.box(f"{name} rail front", accent, (px, py - half_y, top_z + 0.028), (sx - 0.12, bar * 1.4, bar), True, bevel=0.014)
        self.box(f"{name} rail back", accent, (px, py + half_y, top_z + 0.028), (sx - 0.12, bar * 1.4, bar), True, bevel=0.014)
        self.box(f"{name} rail left", accent, (px - half_x, py, top_z + 0.028), (bar * 1.4, sy - 0.24, bar), True, bevel=0.014)
        self.box(f"{name} rail right", accent, (px + half_x, py, top_z + 0.028), (bar * 1.4, sy - 0.24, bar), True, bevel=0.014)
        # Graduated front vernier calibration scale ticks along front bevel
        tick_n = max(3, min(9, int(sx // 1.05)))
        if tick_n % 2 == 0:
            tick_n += 1
        span_x = max(0.8, sx - 1.15)
        for ti in range(tick_n):
            tx = px + (ti / max(1, tick_n - 1) - 0.5) * span_x
            is_major = ti == tick_n // 2 or ti in (0, tick_n - 1)
            t_len = 0.14 if is_major else 0.085
            self.box(f"{name} tick", "chrome", (tx, py - half_y + 0.095, top_z + 0.040), (0.032, t_len, 0.024), True, bevel=0.0)
        # Sculpted titanium radiator cooling louvers on left/right outer chassis flanks
        if sx >= 3.2:
            for side in (-1.0, 1.0):
                lx = px + side * (sx * 0.5 + 0.024)
                for ly_off in (-sy * 0.24, 0.0, sy * 0.24):
                    self.box(f"{name} louver", "slate", (lx, py + ly_off, pz + 0.01), (0.056, sy * 0.16, sz * 0.42), True, bevel=0.008)
                self.line(f"{name} flank trim", "rail", (lx + side * 0.02, py - sy * 0.34, pz), (lx + side * 0.02, py + sy * 0.34, pz), 0.018, True, sides=6)
        # 4 stepped corner hologram sensor turrets (chrome plinth + bronze collar + cyan micro-emitter)
        for dx in (-half_x + 0.02, half_x - 0.02):
            for dy in (-half_y + 0.02, half_y - 0.02):
                self.disc(f"{name} turret base", "chrome", (px + dx, py + dy, top_z + 0.050), 0.082, 0.048, True, sides=12, bevel=True)
                self.disc(f"{name} turret collar", accent, (px + dx, py + dy, top_z + 0.082), 0.058, 0.026, True, sides=12, bevel=False)
                self.disc(f"{name} turret pip", "cyan", (px + dx, py + dy, top_z + 0.102), 0.028, 0.018, True, sides=10, bevel=False)
        # Subtle under-lip structural flange
        self.box(f"{name} flange", "slate", (px, py, pz - sz * 0.45), (sx - 0.55, sy - 0.55, 0.08), True, bevel=0.02)

    def ring_deck(self, name, point, radius, height, accent="rail"):
        """Stepped concentric astrolabe observatory deck with obsidian base, bronze
        calibration rings, recessed dark-glass surface, vernier compass ticks & sensor lugs."""
        px, py, pz = point
        top_z = pz + height * 0.5
        self.disc(f"{name} base", "deck", (px, py, pz), radius, height, True, sides=36, bevel=True)
        self.disc(f"{name} glass", "glass", (px, py, top_z + 0.014), radius * 0.88, 0.048, True, sides=36, bevel=True)
        self.ring(f"{name} outer rim", accent, (px, py, top_z + 0.028), radius * 0.94, 0.052, True, major_seg=36, minor_seg=10)
        self.ring(f"{name} inner rim", accent, (px, py, top_z + 0.036), radius * 0.42, 0.032, True, major_seg=28, minor_seg=8)
        self.disc(f"{name} flange", "slate", (px, py, pz - height * 0.48), radius * 0.78, 0.09, True, sides=28, bevel=True)
        for i in range(6):
            ang = i * pi / 3.0
            a = (px + radius * 0.46 * cos(ang), py + radius * 0.46 * sin(ang), top_z + 0.032)
            b = (px + radius * 0.91 * cos(ang), py + radius * 0.91 * sin(ang), top_z + 0.032)
            self.line(f"{name} rib", "slate", a, b, 0.032, True, sides=8)
        # 12 brushed-chrome vernier compass ticks around perimeter bezel
        for i in range(12):
            ang = i * pi / 6.0
            r_in = radius * (0.83 if i % 3 == 0 else 0.87)
            a = (px + r_in * cos(ang), py + r_in * sin(ang), top_z + 0.044)
            b = (px + radius * 0.93 * cos(ang), py + radius * 0.93 * sin(ang), top_z + 0.044)
            self.line(f"{name} compass tick", "chrome", a, b, 0.018 if i % 3 == 0 else 0.012, True, sides=6)
        # 3 radial telemetry sensor lugs with cyan beacons
        for i in range(3):
            ang = pi / 6.0 + i * 2.0 * pi / 3.0
            lx = px + (radius + 0.08) * cos(ang)
            ly = py + (radius + 0.08) * sin(ang)
            self.disc(f"{name} sensor lug", "slate", (lx, ly, pz + 0.02), 0.16, height * 0.85, True, sides=12, bevel=True)
            self.disc(f"{name} sensor pip", "cyan", (lx, ly, top_z + 0.02), 0.055, 0.032, True, sides=10, bevel=False)

    def pedestal_tower(self, name, point, radius, height, accent="rail"):
        """Sculpted tiered instrument pedestal replacing raw cylinder pegs."""
        px, py, base_z = point
        self.disc(f"{name} plinth", "deck", (px, py, base_z + height * 0.14), radius * 1.15, height * 0.28, True, sides=18)
        self.cone(f"{name} shaft", "slate", (px, py, base_z + height * 0.55), radius * 0.92, radius * 0.78, height * 0.56, True, sides=18)
        self.ring(f"{name} collar", accent, (px, py, base_z + height * 0.88), radius * 0.86, 0.045, True, major_seg=20, minor_seg=8)

    def rail(self, count: int):
        """Precision chamfered instrument control console with brushed-bronze bezels,
        sculpted angled end-cheeks, telemetry status pips, and faceted clickable jewels."""
        self.box("Control console", "deck", (0, -2.56, 0.14), (7.68, 0.96, 0.26), True, bevel=0.05)
        self.box("Console top", "slate", (0, -2.56, 0.265), (7.38, 0.72, 0.04), True, bevel=0.012)
        self.line("Console bronze rail", "rail", (-3.76, -3.02, 0.26), (3.76, -3.02, 0.26), 0.042, True, sides=10)
        self.line("Console status strip", "cyan", (-3.45, -3.04, 0.15), (3.45, -3.04, 0.15), 0.022, True, sides=8)
        # Sculpted angled titanium console end-cheeks with bronze cap trim
        for side in (-1.0, 1.0):
            cx = side * 3.92
            cheek = self.box("Console cheek", "slate", (cx, -2.56, 0.18), (0.24, 1.04, 0.34), True, bevel=0.04)
            cheek.rotation_euler = (0.0, side * -0.14, 0.0)
            self.line("Cheek trim", "rail", (cx, -3.02, 0.34), (cx, -2.10, 0.34), 0.026, True, sides=8)
        # Sculpted bronze mounting bridges connecting console to main bench
        for bx in (-2.55, 2.55):
            self.box("Console bridge", "slate", (bx, -1.78, 0.12), (0.34, 0.82, 0.16), True, bevel=0.03)
            self.line("Bridge trim", "rail", (bx, -2.14, 0.21), (bx, -1.42, 0.21), 0.028, True, sides=8)
        span = 5.75
        for idx in range(count):
            x = (idx - (count - 1) / 2.0) * (span / max(1, count - 1))
            self.disc("Socket housing", "slate", (x, -2.56, 0.30), 0.44, 0.10, True, sides=20)
            self.ring("Socket bezel", "rail", (x, -2.56, 0.355), 0.40, 0.042, True, major_seg=20, minor_seg=8)
            self.disc("Socket status pip", "cyan", (x, -2.12, 0.295), 0.044, 0.024, True, sides=10, bevel=False)
            self.pick(idx, (x, -2.56, 0.415), 0.31)

    def undercarriage(self):
        """Compact visible central orbital gimbal pedestal grounding every exhibit cleanly
        with a continuously rotating segmented bronze-and-cyan telemetry gyro ring."""
        # Upper tapered titanium column descending centrally from beneath the bench
        self.cone("Pedestal upper", "deck", (0.0, 0.18, -0.34), 0.72, 1.06, 0.64, True, sides=24)
        self.ring("Pedestal upper collar", "rail", (0.0, 0.18, -0.22), 0.96, 0.052, True, major_seg=24, minor_seg=8)
        self.cone("Pedestal lower", "slate", (0.0, 0.18, -0.82), 0.98, 0.66, 0.42, True, sides=24)
        self.ring("Pedestal base ring", "rail", (0.0, 0.18, -1.00), 1.00, 0.054, True, major_seg=24, minor_seg=8)
        self.ring("Hover emitter ring", "cyan", (0.0, 0.18, -1.10), 0.78, 0.040, True, major_seg=24, minor_seg=8)
        # Sleek tucked diagonal keel struts bracing the bench flanks cleanly
        for ax in (-2.25, 2.25):
            self.line("Keel brace", "slate", (ax, 0.18, -0.02), (ax * 0.36, 0.18, -0.58), 0.088, True, sides=10)
            self.line("Keel trim", "rail", (ax, 0.18, -0.08), (ax * 0.36, 0.18, -0.64), 0.030, True, sides=8)
        # Continuously rotating segmented telemetry gimbal gyro ring beneath every exhibit
        gyro_pieces = [
            self.ring("Telemetry gyro ring", "rail", (0.0, 0.18, -0.60), 1.18, 0.032, False, major_seg=28, minor_seg=8),
        ]
        for gi in range(4):
            ang = gi * pi * 0.5
            gx = 1.18 * cos(ang)
            gy = 0.18 + 1.18 * sin(ang)
            gyro_pieces.append(self.disc(f"Gyro pip {gi}", "cyan", (gx, gy, -0.60), 0.072, 0.085, False, sides=10, bevel=False))
        gyro = self.moving_mesh(gyro_pieces)
        gyro.name = "Telemetry gyro"
        gyro["linearSpin"] = True
        for mode in range(self.modes):
            self.key(gyro, "rotation_euler", mode, [(0.0, (0.0, 0.0, 0.0)), (1.0, (0.0, 0.0, 2.0 * pi))])


def round_numbers(x):
    if isinstance(x,dict):return {k:round_numbers(v) for k,v in x.items()}
    if isinstance(x,(list,tuple,np.ndarray)):return [round_numbers(v) for v in x]
    if isinstance(x,(float,np.floating)):return round(float(x),6)
    if isinstance(x,np.integer):return int(x)
    return x

def write(chapter, kit):
    data = round_numbers([o.export() for o in kit.items])
    result = json.dumps(data, separators=(',', ':'), allow_nan=False)
    print(chapter, len(kit.items), kit.modes, len(result))
    (out / (chapter + '.json')).write_text(result + '\n', encoding='utf8')


if __name__ == '__main__':
    from station_layouts import stations, regional
    out=Path(__file__).resolve().parents[2] / 'src/world/theater/instruments'
    out.mkdir(exist_ok=True)
    for chapter in ("sector-start", "sector-arch", "sector-deep"):
        kit = Lesson(1)
        regional(kit, chapter)
        write(chapter, kit)
    for chapter,make in stations(Lesson).items():
        kit=make()
        kit.undercarriage()
        assert sorted(o.choice for o in kit.items if o.choice is not None)==list(range(kit.modes)),chapter
        write(chapter, kit)
