"""Fit ground creatures to painted, +Y-up, +Z-forward meshes.

All shape estimates use fractions of standing height. A support patch is
measured independently, so a raised heel on the source does not make the
whole animal float. Walk and run advance .42 and .66 heights per cycle.
The controller supplies world displacement and any terrain correction.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import re

import numpy as np

if __package__:
    from .rig_io import _read, rig_glb
else:
    from rig_io import _read, rig_glb


STRIDE = {'walk': .42, 'run': .66}
DUTY = {'walk': .625, 'run': .4375}
DURATION = dict(idle=3.6, walk=.86, run=.54, attack=.84, hit=.58, sit=3.8,
                sniff=2.8, nap=4.2, look=3.1, startle=1.06, shake=1.45)
BOSS = dict(charge=1.45, **{'break': 1.72}, purify=2.65)
SIDES = (('l', 1), ('r', -1))


def _smooth(x, lo=0., hi=1.):
    t = np.clip((x-lo)/(hi-lo), 0, 1)
    return t*t*(3-2*t)


def _xyz(x, y, z):
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def _pitch(points, angle):
    x, y, z = np.moveaxis(points, -1, 0)
    s, c = np.sin(angle), np.cos(angle)
    return _xyz(x, c*y-s*z, s*y+c*z)


@dataclass
class Limb:
    tag: str
    pad: np.ndarray
    ankle: np.ndarray
    knee: np.ndarray
    hip: np.ndarray
    radius: float

    @property
    def names(self):
        quad = len(self.tag) > 1
        return tuple(key + '_' + self.tag for key in
                     (('leg', 'shin', 'paw') if quad else ('upper_leg', 'shin', 'ankle')))


def _feet(p, quad):
    """Split the low section at the open space between pairs of legs."""
    low = p[p[:, 1] <= .045]
    if len(low) < (4 if quad else 2):
        raise ValueError('Missing ground contact patches')
    if quad:
        z = np.sort(low[:, 2])
        gap = np.argmax(np.diff(z))
        split = .5*(z[gap]+z[gap+1])
        sections = [('f', low[low[:, 2] > split]), ('b', low[low[:, 2] < split])]
    else:
        sections = [('', low)]
    pads = {}
    for row, section in sections:
        for side, sign in SIDES:
            patch = section[section[:, 0]*sign > 0]
            if not len(patch):
                raise ValueError('No support on ' + row + side)
            pad = np.median(patch, axis=0)
            pad[1] = patch[:, 1].min()
            spread = np.hypot(patch[:, 0]-pad[0], patch[:, 2]-pad[2])
            pads[row+side] = (pad, float(np.clip(np.quantile(spread, .95), .035, .16)))
    return pads


def _trace(p, tag, pad, radius, top):
    """Track a bounded cross section upward, avoiding nearby tails and stems."""
    sign = 1 if tag.endswith('l') else -1
    subset = p[p[:, 0]*sign > 0]
    reach = np.clip(1.65*radius, .084, .18)
    samples = []
    center = pad
    for y in np.linspace(pad[1] + min(.066, .19*top), top, 11):
        section = subset[np.abs(subset[:, 1]-y) < min(.026, .08*top)]
        near = section[np.hypot(section[:, 0]-center[0], section[:, 2]-center[2]) < reach]
        if len(near):
            drift = np.median(near, axis=0)-center
            center = center + np.clip(drift, -.25*reach, .25*reach)
        else:
            center = center.copy()
        center[1] = y
        samples.append(center)
    return Limb(tag, pad, samples[0], samples[5], samples[-1], radius)


def _saddle(p, front, back):
    # A real vertex, never an axis-aligned bounding-box height or a riding offset.
    target = .45*front + .55*back
    region = p[(p[:, 1] > .29) & (np.abs(p[:, 2]-target) < .18)]
    if not len(region):
        region = p
    d = np.hypot(region[:, 0], region[:, 2]-target)
    return region[np.argmax(region[:, 1]-2.0*d)]


def _fit(p, quad, boss):
    pads = _feet(p, quad)
    compact = not quad and abs(pads['l'][0][0]-pads['r'][0][0]) < .10
    if quad:
        front, back = [np.mean([pads[s+t][0][2] for t, _ in SIDES]) for s in 'fb']
        top = np.clip(.215+.29*(front-back), .265, .4)
        saddle = _saddle(p, front, back)
        trunk = np.array([0., min(top+.085, saddle[1]-.05), (front+back)*.5])
        head = np.array([0., max(.47, top+.14), front-.052])
    else:
        top = .176 if compact else .37
        trunk = np.array([0., top, 0.])
        head = np.array([0., .44 if compact else .715, np.median(p[p[:, 1] > .68, 2])])
    legs = [_trace(p, tag, pad, radius, top) for tag, (pad, radius) in pads.items()]
    bones, sockets = [('root', None, np.zeros(3))], []
    body = 'body' if quad else 'hips'
    if boss:
        bones.append(('spirit', 'root', np.zeros(3)))
    bones.append((body, 'spirit' if boss else 'root', trunk))
    bones.append(('head', body, head))
    for leg in legs:
        upper, shin, foot = leg.names
        bones.extend([(upper, body, leg.hip), (shin, upper, leg.knee), (foot, shin, leg.ankle)])
        sockets.append((('socket_paw_' if quad else 'socket_sole_')+leg.tag, foot, leg.pad))
    if quad:
        sockets.append(('socket_saddle', body, saddle))
        tail_z = np.quantile(p[:, 2], .01)
        tail = np.array([0., trunk[1], back+.03])
        tip_z = .5*(back+tail_z)
        brush = p[np.abs(p[:, 2]-tip_z) < .045]
        tip = np.median(brush, axis=0) if len(brush) else tail + [0, 0, -.11]
        bones.extend([('tail', body, tail), ('tail_tip', 'tail', tip)])
        for side, sign in SIDES:
            crown = p[(p[:, 1] > .81) & (p[:, 0]*sign > 0)]
            ear = np.median(crown, axis=0) if len(crown) else head + [.09*sign, .2, 0.]
            ear[1] = .78
            bones.append(('ear_'+side, 'head', ear))
    else:
        # Broad bipeds swing their arms, a narrow rooted shape flexes its fronds.
        span = np.quantile(np.abs(p[:, 0]), .975)
        for side, sign in SIDES:
            shoulder = np.array([sign*.56*span, .386 if compact else .625, head[2]*.45])
            elbow = np.array([sign*.84*span, .31 if compact else .465, head[2]*.22])
            bones.extend([('arm_'+side, body, shoulder), ('forearm_'+side, 'arm_'+side, elbow)])
    return bones, sockets, legs, compact


def _skin(p, joints, sockets, legs, compact):
    """Blend overlapping joint envelopes. Keep each contact patch rigid."""
    x, y, z = p.T
    quad = 'body' in joints
    body = 'body' if quad else 'hips'
    weights = {key: np.zeros(len(p)) for key in joints}
    if quad:
        front = .5*(legs[0].pad[2]+legs[1].pad[2])
        back = .5*(legs[2].pad[2]+legs[3].pad[2])
        tail = _smooth(back-z, -.035, .11)
        tip = _smooth(back-z, .035, max(.15, back-joints['tail_tip'][2]+.08))
        weights['tail'], weights['tail_tip'] = tail*(1-tip), tail*tip
        face = _smooth(z-front+.39*(y-.5), -.18, .016)*_smooth(y, .275, .60)
        face = (1-tail)*np.maximum(face, _smooth(y, .65, .81))
        ear = _smooth(y, .765, .895)
        left = _smooth(x, -.035, .035)
        weights['ear_l'], weights['ear_r'] = face*ear*left, face*ear*(1-left)
        weights['head'] = face*(1-ear)
        weights[body] = np.maximum(0., 1-tail-face)
    else:
        face = _smooth(y, joints['head'][1]-.07, joints['head'][1]+.10)
        weights['head'] = face
        weights[body] = 1-face
        for side, sign in SIDES:
            shoulder = joints['arm_'+side]
            arm = (_smooth(sign*x, .78*abs(shoulder[0]), 1.46*abs(shoulder[0])) *
                   _smooth(y, .11 if compact else .17, .20 if compact else .275) *
                   (1-_smooth(y, shoulder[1], shoulder[1]+.105)))
            split = _smooth(joints['forearm_'+side][1]-y, -.065, .065)
            weights['arm_'+side] = (1-face)*arm*(1-split)
            weights['forearm_'+side] = (1-face)*arm*split
            weights[body] *= 1-arm

    fields = []
    for leg in legs:
        path = np.array([leg.pad, leg.ankle, leg.knee, leg.hip])
        ax, az = (np.interp(y, path[:, 1], path[:, i]) for i in (0, 2))
        d = np.hypot(x-ax, z-az)
        width = np.maximum(.062, leg.radius*1.12) + .09*y
        outer = 1-_smooth(d, width, width+.077)
        side = _smooth(x*(1 if leg.tag.endswith('l') else -1), -.032, .032)
        fields.append(outer*side*np.exp(-.6*(d/width)**2))
    fields = np.array(fields)
    # Distinct feet stay rigid at the floor. A continuous base keeps its shared skin.
    total = fields.sum(axis=0)
    mask = (1-_smooth(y, legs[0].hip[1]*.66, legs[0].hip[1]+.055))*_smooth(total, .03, .5)
    fields /= np.maximum(1e-10, total)
    low = y <= .045
    # Long brushes can touch the same height range as the hind paws.
    if quad:
        rear = np.minimum.reduce([np.hypot(x-leg.pad[0], z-leg.pad[2]) for leg in legs[2:]])
        trailing = _smooth(back-z, .08, .16)*_smooth(rear, .14, .19)
        mask *= 1-trailing
        low &= trailing < .01
    if not compact:
        centers = np.array([leg.pad for leg in legs])
        dist = np.hypot(x[low, None]-centers[:, 0], z[low, None]-centers[:, 2])
        fields[:, low] = (np.arange(len(legs))[:, None] == np.argmin(dist, axis=1))
    else:
        fields[0, low] = _smooth(x[low], -.035, .035)
        fields[1, low] = 1-fields[0, low]
    mask[low] = 1.
    for values in weights.values():
        values *= 1-mask
    for leg, influence in zip(legs, fields):
        upper, shin, foot = leg.names
        part = mask*influence
        pad_height = max(.045, leg.radius*.72)
        ankle = 1-_smooth(y, max(.045, leg.ankle[1]-.021), leg.ankle[1]+pad_height)
        knee = _smooth(y-leg.knee[1], -.06, .06)
        weights[foot] = part*ankle
        weights[shin] = part*(1-ankle)*(1-knee)
        weights[upper] = part*(1-ankle)*knee
    if quad:
        # The seat patch moves with the thorax even when the head turns or the tail lifts.
        saddle = sockets[-1][2]
        lock = 1-_smooth(np.linalg.norm(p-saddle, axis=1), .072, .135)
        for values in weights.values():
            values *= 1-lock
        weights[body] += lock
    return np.column_stack(list(weights.values()))

def _triangles(src):
    doc, binary = _read(src)
    primitive = doc['meshes'][0]['primitives'][0]
    if 'indices' not in primitive:
        count = doc['accessors'][primitive['attributes']['POSITION']]['count']
        return np.arange(count).reshape(-1, 3)
    info = doc['accessors'][primitive['indices']]
    view = doc['bufferViews'][info['bufferView']]
    dtype = {5121: 'u1', 5123: '<u2', 5125: '<u4'}[info['componentType']]
    return np.frombuffer(binary, dtype=dtype, count=info['count'],
                         offset=view.get('byteOffset', 0)+info.get('byteOffset', 0)).reshape(-1, 3)


def _diffuse(p, triangles, weights, sockets, legs):
    """Regularize weights along real surface edges, including welded UV seams.

    Separate appendages can be millimetres apart in the bind pose. Smoothing
    along edges avoids mixing their weights across the intervening air.
    """
    points, first, back = np.unique(p, axis=0, return_index=True, return_inverse=True)
    back = back.ravel()
    faces = back[triangles]
    a = faces.ravel()
    b = faces[:, [1, 2, 0]].ravel()
    src, dst = np.r_[a, b], np.r_[b, a]
    kernel = 1./np.maximum(.003, np.linalg.norm(points[src]-points[dst], axis=1))
    norm = np.bincount(dst, weights=kernel, minlength=len(points))
    kernel /= norm[dst]
    # Lock sole extrema and the saddle contact area. Taper into surrounding tissue.
    limit = np.zeros(len(points))
    for leg in legs:
        near = np.hypot(points[:, 0]-leg.pad[0], points[:, 2]-leg.pad[2])
        limit = np.maximum(limit, (1-_smooth(near, .12, .19))*(leg.pad[1]+.01))
    mobility = _smooth(points[:, 1]-limit, .0, .072)
    if len(legs) == 4:
        mobility *= _smooth(np.linalg.norm(points-sockets[-1][2], axis=1), .055, .12)
    mobility[norm == 0] = 0
    original = weights[first]
    current = original.copy()
    for _ in range(10):
        for j in range(current.shape[1]):
            avg = np.bincount(dst, weights=kernel*current[src, j], minlength=len(points))
            current[:, j] += .82*mobility*(avg-current[:, j])
    return current[back]


def _gait(leg, action, t, compact):
    if action not in STRIDE:
        return 0*t, 0*t
    run = action == 'run'
    duty = DUTY[action]
    # Four-beat lateral walk, diagonal trot, or a paired spring for a fused base.
    phase = .5 if leg.tag.endswith('r') else 0.
    if leg.tag.startswith('b'):
        phase += .5 if run else .25
    if compact:
        phase, duty = 0., (.3125 if run else .4375)
    u = (t+phase) % 1
    swing = np.clip((u-duty)/(1-duty), 0, 1)
    reach = STRIDE[action]*(.5*duty-u+_smooth(swing))
    lift = (.077 if run else .043)*np.sin(np.pi*swing)**2
    return reach, lift


def _point_angle(direction):
    return np.arctan2(-direction[..., 2], -direction[..., 1])


def _solve_leg(leg, trunk, pitch, offset, lift, reach, compact, translations, rotations):
    """Solve the sagittal chain against an absolute planted foot target.

    The bind knee supplies the flexion plane. Limited stretch during the
    push-off is shared by both segments. Inverse-pitch translations preserve
    the absolute path despite the trunk's pitching and breathing.
    """
    upper, shin, foot = leg.names
    a, b, c = leg.hip, leg.knee, leg.ankle
    shoulder = trunk + offset + _pitch(a-trunk, pitch)
    goal = c + _xyz(0., lift-leg.pad[1], reach)
    axis = goal-shoulder
    length = np.maximum(np.hypot(axis[:, 1], axis[:, 2]), 1e-6)
    normal = _xyz(0., axis[:, 2]/length, -axis[:, 1]/length)
    rest = c-a
    d = np.hypot(rest[1], rest[2])
    along = np.dot((b-a)[1:], rest[1:])/(d*d)
    bend = ((b-a)[1]*rest[2] - (b-a)[2]*rest[1])/d
    sense = np.sign(bend) if abs(bend) > .016 else (-1 if leg.tag.startswith('f') else 1)
    # A smooth compression curve avoids a snapping knee at the straight-leg limit.
    compression = (d-length)/d
    flex = bend + sense*d*(.56*np.tanh(1.45*compression))
    middle = shoulder + along*axis + flex[:, None]*normal
    middle[:, 0] += b[0]-a[0]-along*rest[0]
    angles = []
    for vec, ref in ((middle-shoulder, b-a), (goal-middle, c-b)):
        angle = _point_angle(vec)-_point_angle(ref)
        angle = np.arctan2(np.sin(angle), np.cos(angle))
        angles.append(np.clip(angle, -.97, .97))
    up, down = angles
    if compact:
        # Both halves of this contiguous spring share a single bend.
        up = down = .35*np.tanh(-5*reach)
    rotations[upper] = _xyz(up-pitch, 0, 0)
    rotations[shin] = _xyz(down-up, 0, 0)
    rotations[foot] = _xyz(-down, 0, 0)
    translations[shin] = _pitch(middle-shoulder, -up)-(b-a)
    translations[foot] = _pitch(goal-middle, -down)-(c-b)


def _animate(name, duration, joints, legs, compact, height, boss):
    moving = name in STRIDE
    run = name == 'run'
    quad = 'body' in joints
    body = 'body' if quad else 'hips'
    # Keep all touchdown keys exactly on the gait boundary. Larger bodies
    # need denser keyframes to maintain millimetre-scale contact under slerp.
    density = max(1, int(np.ceil(np.sqrt(height/1.4))))
    steps = (64 if moving else 32)*density
    if name in ('attack', 'hit', 'shake', 'startle'):
        steps *= 2
    t = np.linspace(0, 1, steps+1)
    phase = 2*np.pi*t
    sin = np.sin
    breath = sin(phase)
    pulse = sin(np.pi*t)**2
    zero = 0*t
    posture = zero
    body_x, body_y, body_z = zero, .005*breath, zero
    pitch, nod, yaw, roll = .008*breath, .041*breath, .053*sin(phase*2), .024*breath
    effort, recoil, tuck = zero, zero, zero
    arm, ear, wag = zero, zero, .21*sin(phase*2)
    alert = _smooth(t, .17, .25)*(1-_smooth(t, .37, .56))
    if moving:
        step = sin(phase*2-.35)
        body_x = (.009 if run else .012)*breath
        body_y = (.016 if run else .009)*step - .014
        if compact:
            _, spring = _gait(legs[0], name, t, compact)
            body_y = .009*sin(phase) + .87*spring
        pitch = (.041 if run else .024)*sin(phase*2-.48)
        nod = -.62*pitch + .033*sin(phase*2-1.08)
        yaw, roll = .047*breath, .04*sin(phase-.55)
        arm, ear = (.53 if run else .32)*breath, .1*step
        wag = .24*sin(phase-.8)
    elif name == 'sit':
        posture = .98 + .02*breath
        body_y, body_z = -.086*posture, -.045*posture
        pitch, nod = -.16*posture, .14+.04*breath
        wag = .28*sin(phase*2)
    elif name == 'nap':
        posture = .96+.04*breath
        body_y, body_z = -.095*posture, -.022*posture
        pitch, nod, yaw, roll = .04*posture, .28*posture, .29*posture, .16*posture
        wag, ear = .043*breath, -.20*posture
    elif name == 'sniff':
        posture = _smooth(t, .05, .34)*(1-_smooth(t, .73, .96))
        pitch, body_y = .125*posture, -.042*posture
        nod, yaw = (.43+.058*sin(phase*5))*posture, .2*breath
        ear = .1*sin(phase*5)*posture
    elif name == 'look':
        yaw, nod, roll = .56*breath, -.122*pulse, .13*sin(phase*2)
        alert = pulse
    elif name == 'startle':
        alert = _smooth(t, 0, .13)*(1-_smooth(t, .34, .87))
        pitch, body_z, body_y = -.128*alert, -.056*alert, .025*alert
        nod, yaw, arm = -.16*alert, .24*alert, .35*alert
    elif name == 'shake':
        shake = sin(phase*6)*pulse
        body_x = .016*shake
        yaw, roll = .34*shake, .20*sin(phase*6-.54)*pulse
        wag, ear = .36*sin(phase*6-1.2)*pulse, .30*shake
    elif name == 'attack':
        pull = _smooth(t, 0, .23)*(1-_smooth(t, .24, .44))
        effort = _smooth(t, .23, .46)*(1-_smooth(t, .55, 1))
        body_z, body_y = .074*effort-.04*pull, -.03*effort-.034*pull
        pitch, nod = .15*effort-.12*pull, .24*effort-.13*pull
        arm, ear = -.9*effort+.24*pull, -.17*effort
    elif name == 'hit':
        recoil = _smooth(t, 0, .19)*(1-_smooth(t, .22, 1))
        pitch, nod, roll = -.13*recoil, -.19*recoil, .17*recoil
        body_y, body_z, arm = -.034*recoil, -.072*recoil, .27*recoil
    elif name == 'charge':
        effort = _smooth(t, 0, .74)
        pitch, nod = -.16*effort, .16*effort
        body_y, body_z = -.06*effort, -.04*effort
        body_x, arm = .004*sin(phase*9)*effort, -.67*effort
    elif name in ('break', 'purify'):
        if name == 'break':
            tuck = _smooth(t, .05, .5) - .045*sin(phase*4)*pulse
        else:
            tuck = 1-_smooth(t, 0, .58)
            effort = _smooth(t, .12, .7)
        pitch, nod, roll = .33*tuck, .36*tuck-.29*effort, -.13*tuck
        body_y, body_z = -.136*tuck, -.046*tuck
        arm = .21*tuck-.59*effort

    if compact:
        body_z, pitch = body_z*.36, pitch*.56
        if not moving:
            body_y *= .49
    offset = _xyz(body_x, body_y, body_z)
    translations = {body: offset}
    rotations = {body: _xyz(pitch, 0, 0), 'head': _xyz(nod, yaw, roll)}
    for leg in legs:
        reach, lift = _gait(leg, name, t, compact)
        _solve_leg(leg, joints[body], pitch, offset, lift, reach, compact, translations, rotations)
    if quad:
        # Travel down the brush with a delayed, softer terminal wave.
        raised = .40*posture-.85*pitch-.85*np.minimum(0., body_y)
        rotations['tail'] = _xyz(raised+.045*sin(phase*2), wag, .054*breath)
        rotations['tail_tip'] = _xyz(.042*sin(phase*2-.72), .74*np.roll(wag[:-1], steps//12)[np.arange(steps+1) % steps], .041*breath)
        for side, sign in SIDES:
            flick = np.exp(-((t-(.68+.036*sign))/.044)**2)*sin(phase*9)
            rotations['ear_'+side] = _xyz(ear-.19*alert, .056*breath, sign*(.2*flick+.11*alert+.42*ear))
    else:
        for side, sign in SIDES:
            swing = arm*sign if moving else arm
            rotations['arm_'+side] = _xyz(swing, .06*breath, sign*(.035*breath+.45*effort-.15*tuck))
            rotations['forearm_'+side] = _xyz(-.11*pulse-.42*effort+.31*recoil, .14*effort*sign, 0)
    result = {'times': t*duration, 'translation': translations, 'rotation': rotations}
    if boss and name == 'purify':
        fade = _smooth(t, .41, 1)
        result['scale'] = {'spirit': np.repeat((1-.975*fade)[:, None], 3, axis=1)}
    # rig_io writes translation channels relative to the metre-space bind.
    for key in translations:
        translations[key] = translations[key]*height
    return result


def _matrix(euler):
    x, y, z = euler.T
    c, d, e = np.cos([x, y, z])
    s, u, v = np.sin([x, y, z])
    return np.stack([d*e, -d*v, u, c*v+s*u*e, c*e-s*u*v, -s*d,
                     s*v-c*u*e, s*e+c*u*v, c*d], axis=1).reshape(-1, 3, 3)


def _brush_clearance(clip, p, joints, weights, height):
    """Follow the lower envelope of a long brush as the animal sits or recoils."""
    names = list(joints)
    w = weights[:, [names.index('tail'), names.index('tail_tip')]]
    trunk_weight = weights[:, names.index('body')]
    affected = (p[:, 1] < .28) & (w.sum(axis=1) > .43) & (w.sum(axis=1)+trunk_weight > .92)
    if not np.any(affected):
        return
    points, influence = p[affected], w[affected]
    rot, move = clip['rotation'], clip['translation']
    body = _matrix(rot['body'])
    tail = body @ _matrix(rot['tail'])
    tip = tail @ _matrix(rot['tail_tip'])
    trunk, base, tuft = (joints[key] for key in ('body', 'tail', 'tail_tip'))
    # Only the world Y row of each matrix contributes to ground clearance.
    level = trunk[1] + move['body'][:, 1]/height
    start = level + body[:, 1] @ (base-trunk)
    end = start + tail[:, 1] @ (tuft-base)
    surface = (level[:, None] + body[:, 1] @ (points-trunk).T)*(1-influence.sum(axis=1))
    surface += (start[:, None] + tail[:, 1] @ (points-base).T)*influence[:, 0]
    surface += (end[:, None] + tip[:, 1] @ (points-tuft).T)*influence[:, 1]
    needed = np.maximum(0., ((.006-surface)/influence.sum(axis=1)).max(axis=1))
    if needed.any():
        # Anticipate contact, keeping the correction continuous across the loop seam.
        lift = np.maximum.reduce([np.roll(needed[:-1], i) * (1-.15*abs(i)) for i in range(-2, 3)])
        lift = np.r_[lift, lift[0]]
        move['tail'] = height*_pitch(_xyz(0., lift, 0.), -rot['body'][:, 0])


def build_rig(model, positions):
    """Return the rig_io template for a ground animal in bind space."""
    if model['rig'] not in ('quadruped', 'biped'):
        raise ValueError('Expected a land creature')
    height = float(model['heightM'])
    p = np.asarray(positions, dtype=np.float64)/height
    boss = model['kind'] == 'boss'
    bones, sockets, legs, compact = _fit(p, model['rig'] == 'quadruped', boss)
    joints = {name: point for name, _, point in bones}
    weights = _skin(p, joints, sockets, legs, compact)
    if '_triangles' in model:
        weights = _diffuse(p, model['_triangles'], weights, sockets, legs)
    durations = {**DURATION, **(BOSS if boss else {})}
    clips = {name: _animate(name, duration, joints, legs, compact, height, boss)
             for name, duration in durations.items()}

    if model['rig'] == 'quadruped':
        for clip in clips.values():
            _brush_clearance(clip, p, joints, weights, height)

    def metres(entries):
        return [(name, parent, point*height) for name, parent, point in entries]

    return {'bones': metres(bones), 'sockets': metres(sockets), 'weights': weights, 'clips': clips}


def models(mapping, entity=None):
    data = json.loads(Path(mapping).read_text(encoding='utf-8-sig'))
    rows = data if isinstance(data, list) else data['models']
    result = [m for m in rows if m['rig'] in ('quadruped', 'biped')
              and (entity is None or entity == m['entityId'])]
    keys = [m['entityId'] for m in result]
    if not result or len(set(keys)) != len(keys) or any(
            not re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}', key) for key in keys):
        raise ValueError('Missing, invalid or duplicate ground creature selection')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('mapping', 'input', 'output'):
        parser.add_argument('--'+option, type=Path, required=True)
    parser.add_argument('--entity')
    args = parser.parse_args()
    for model in models(args.mapping, args.entity):
        filename = model['entityId']+'.glb'
        source = args.input/filename
        fitted = {**model, '_triangles': _triangles(source)}
        record = rig_glb(source, args.output/filename, fitted, build_rig)
        print(json.dumps(record, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    main()
