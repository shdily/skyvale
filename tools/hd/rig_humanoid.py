"""Fit and animate standing +Y-up, +Z-forward humanoids before LOD generation.

All measurements are in units of standing height until export. The optional
triangle graph distinguishes loose hair/cloth and held props from nearby skin.
Both UV islands of a seam share exactly the same four quantised influences.
"""
from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path
import re

if __name__ == '__main__':
    for key in ('OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS',
                'NUMEXPR_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS', 'BLIS_NUM_THREADS'):
        os.environ[key] = '1'

import numpy as np

if __package__:
    from . import rig_io
else:
    import rig_io


SIDES = (('l', 1), ('r', -1))  # anatomical left for a character facing +Z
# Metres per cycle / standing height, fraction in stance, nominal seconds.
# Runtime advances normalised time by actual ground displacement / cycle length.
GAITS = {'walk': (.80, .50, .98), 'run': (1.36, .3125, .68), 'sprint': (1.86, .25, .51)}
TAU = math.tau


def smooth(value, start, end):
    t = np.clip((value - start) / (end - start), 0., 1.)
    return t*t*(3 - 2*t)


def center(points, mask, fallback):
    if np.count_nonzero(mask) < 4:
        return np.asarray(fallback, dtype=float)
    return np.quantile(points[mask], [.13, .87], axis=0).mean(axis=0)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1.e-10)


def segment_distance(points, a, b):
    delta = b - a
    t = np.clip((points - a) @ delta / max(delta @ delta, 1.e-12), 0., 1.)
    return np.linalg.norm((points - a) - t[:, None]*delta, axis=1)


def _faces(src):
    doc, data, positions = rig_io._surface(src)
    primitive = doc['meshes'][0]['primitives'][0]
    if 'indices' not in primitive:
        return np.arange(len(positions)).reshape(-1, 3)
    info = doc['accessors'][primitive['indices']]
    view = doc['bufferViews'][info['bufferView']]
    dtype = {5121: 'u1', 5123: '<u2', 5125: '<u4'}[info['componentType']]
    offset = view.get('byteOffset', 0) + info.get('byteOffset', 0)
    indices = np.frombuffer(data, dtype=dtype, offset=offset, count=info['count'])
    if info['type'] != 'SCALAR' or indices.max() >= len(positions):
        raise ValueError('Invalid painted triangle indices')
    return indices.reshape(-1, 3).copy()


def _components(n, triangles):
    """Find independent surface islands after welding the UV seams."""
    if triangles is None:
        return [], None
    src = triangles.reshape(-1)
    dst = triangles[:, [1, 2, 0]].reshape(-1)
    groups = np.arange(n)
    while True:
        old = groups.copy()
        np.minimum.at(groups, src, groups[dst])
        np.minimum.at(groups, dst, groups[src])
        groups = groups[groups]
        if np.array_equal(groups, old):
            break
    order = groups.argsort(kind='stable')
    pieces = np.split(order, np.flatnonzero(np.diff(groups[order])) + 1)
    return pieces, (np.r_[src, dst], np.r_[dst, src])


def _fit(points, pieces):
    x, y, z = points.T
    torso = center(points, (y > .47) & (y < .625) & (abs(x) < .073)
                   & (z > -.095) & (z < .082), [0, .54, -.015])
    tx, tz = torso[[0, 2]].clip([-.018, -.049], [.018, .012])
    chest = np.array([tx, .565, tz])
    head = np.array([tx, .702, tz])
    body = {'root': np.zeros(3), 'chest': chest, 'head': head}
    sockets = {}
    labels = np.full(len(points), '', dtype='<U9')
    for side, sign in SIDES:
        suffix = '_' + side
        lateral = sign*x
        contact = (y < .04) & (lateral > .003)
        if not np.any(contact):
            raise ValueError('Standing template needs two separate feet')
        sole = center(points, contact, [sign*.075, 0, -.01])
        sole[1] = y[contact].min()
        ankle = center(points, (y > .055) & (y < .14) & (lateral > .012)
                       & (z > -.123) & (z < .046), [sole[0], .068, sole[2]-.027])
        ankle[0] = .45*sole[0] + .55*ankle[0]
        ankle[1] = .068 + sole[1]
        hip = np.array([tx + .4*ankle[0] + sign*.023, .432, tz*.58 + ankle[2]*.42])
        knee = (hip + ankle)/2 + [0, 0, .014]
        shoulder = center(points, (lateral > .065) & (lateral < .144)
                          & (y > .57) & (y < .654) & (abs(z-tz) < .07),
                          [tx+sign*.097, .62, tz])
        shoulder[1] = .623

        # Compact islands near the end of a sleeve are better landmarks than
        # the lateral silhouette, which can include a staff, cape or braid.
        palm = (lateral > .124) & (lateral < .245) & (y > .365) & (y < .489)
        palm &= (z > -.124) & (z < .095)
        candidates = []
        for part in pieces:
            if len(part) < 90 or lateral[part].min() < .075:
                continue
            low, high = y[part].min(), y[part].max()
            if low < .326 or low > .456 or high > .645 or high < .46:
                continue
            if z[part].min() < -.16 or z[part].max() > .112:
                continue
            if np.ptp(x[part]) > .124 or np.ptp(z[part]) > .136:
                continue
            count = np.count_nonzero(palm[part])
            if count >= 20:
                candidates.append((count, part))
        if candidates:
            best = max(candidates, key=lambda item: item[0])[1]
            palm = np.zeros(len(points), dtype=bool)
            palm[best] = y[best] < min(.496, y[best].min() + .089)
            for _, part in candidates:
                labels[part] = 'arm' + suffix
        grip = center(points, palm, [sign*.174, .432, tz])
        grip[1] = np.clip(grip[1] - .009, .38, .46)
        wrist = grip + [-sign*.006, .027, -.003]
        elbow = center(points, (lateral > .11) & (lateral < .213) & (y > .485)
                       & (y < .563) & (z > -.122) & (z < .075),
                       [sign*.141, .522, tz])
        elbow = .61*(shoulder+wrist)/2 + .39*elbow - [0, 0, .012]
        for joint, position in (('upper_leg', hip), ('shin', knee), ('ankle', ankle),
                                ('upper_arm', shoulder), ('forearm', elbow), ('hand', wrist)):
            body[joint+suffix] = position
        sockets['socket_sole'+suffix] = sole
        sockets['socket_weapon' if side == 'r' else 'socket_offhand'] = grip

        # A long implement touching a glove must stay rigid even where it
        # passes a thigh. Detached details inherit the same hand transform.
        props = []
        for part in pieces:
            if lateral[part].min() < .0005:
                continue
            low, high = y[part].min(), y[part].max()
            if high < .485 and low < .26 and lateral[part].max() < .145 and z[part].min() > -.127:
                labels[part] = 'leg' + suffix
            if (low < .32 and .35 < high < .78 and lateral[part].min() > .105
                    and np.linalg.norm(points[part]-grip, axis=1).min() < .078):
                props.append(part)
                labels[part] = 'prop' + suffix
        for prop in props:
            support = points[prop]
            for part in pieces:
                if labels[part[0]] or len(part) > 110 or lateral[part].min() < .13:
                    continue
                c = points[part].mean(0)
                if np.linalg.norm(support-c, axis=1).min() < .054:
                    labels[part] = 'prop' + suffix
    body['hips'] = (body['upper_leg_l'] + body['upper_leg_r'])/2 + [0, .012, 0]
    for part in pieces:
        if labels[part[0]] or len(part) < 10:
            continue
        top = y[part].max()
        if top > .84 and y[part].min() > .401 and z[part].min() < -.135:
            labels[part] = 'hair'
        elif (top < .83 and y[part].min() > .084 and z[part].min() < -.14
              and (np.median(z[part]) < -.058 or y[part].min() < .33)):
            labels[part] = 'cloth'
        elif top < .41 and y[part].min() > .10 and abs(x[part]).max() < .15:
            labels[part] = 'leg_l' if x[part].min() > 0 else 'leg_r' if x[part].max() < 0 else ''
    back = (abs(x-tx) < .064) & (y > .555) & (y < .675)
    depth = np.quantile(z[back], .08) if np.any(back) else tz-.075
    anchors = {
        'cape': [tx, .632, min(tz-.048, depth-.003)],
        'cape_tip': [tx, .463, min(tz-.085, depth-.035)],
        'scarf': [tx, .65, tz+.045],
        'hair': [tx, .834, tz-.060],
        'hair_tip': [tx, .722, tz-.123],
    }
    for s, sign in SIDES:
        anchors['hem_'+s] = body['hips'] + [sign*.045, 0., -.013]
        cx = tx + .035*sign
        face = (abs(x-cx) < .022) & (abs(y-.794) < .038)
        front = np.quantile(z[face], .88) if face.any() else tz+.068
        anchors['eyelid_'+s] = [cx, .794, front]
    body.update({name: np.asarray(p) for name, p in anchors.items()})
    sockets.update(socket_seat=body['hips']-[0, .052, .004],
                   socket_armor=chest.copy(),
                   socket_shoulder=body['upper_arm_l']+[.009, .043, -.012],
                   socket_cape=body['cape'].copy(), socket_scarf=body['scarf'].copy())
    return body, sockets, labels


def _hierarchy():
    parents = {'root': None, 'hips': 'root', 'chest': 'hips', 'head': 'chest'}
    for side, _ in SIDES:
        k = '_' + side
        parents.update({'upper_arm'+k: 'chest', 'forearm'+k: 'upper_arm'+k,
                        'hand'+k: 'forearm'+k, 'upper_leg'+k: 'hips',
                        'shin'+k: 'upper_leg'+k, 'ankle'+k: 'shin'+k})
    parents.update(cape='chest', cape_tip='cape', scarf='chest', hair='head',
                   hair_tip='hair', hem_l='hips', hem_r='hips', eyelid_l='head', eyelid_r='head')
    sockets = {'socket_cape': 'chest', 'socket_scarf': 'chest', 'socket_armor': 'chest',
               'socket_shoulder': 'chest', 'socket_seat': 'hips', 'socket_weapon': 'hand_r',
               'socket_offhand': 'hand_l', 'socket_sole_l': 'ankle_l', 'socket_sole_r': 'ankle_r'}
    return parents, sockets


def _skin(p, b, labels, edges, parents):
    x, y, z = p.T
    weights = {key: np.zeros(len(p)) for key in parents}
    left = smooth(x, -.035, .035)
    free = np.ones(len(p))

    def assign(name, fraction):
        w = free*np.clip(fraction, 0., 1.)
        weights[name] += w
        free[:] -= w

    for side, sign in SIDES:
        k = '_' + side
        assign('hand'+k, labels == 'prop'+k)
        a, e, w = (b[n+k] for n in ('upper_arm', 'forearm', 'hand'))
        # The geodesically separate sleeve remains one arm even across the
        # volume occupied by a long mantle or the far side of a scabbard.
        d = np.minimum(segment_distance(p, a, e), segment_distance(p, e, w))
        reach = smooth(sign*x, .068, .127)*(1-smooth(d, .041, .083))
        reach *= smooth(y, w[1]-.128, w[1]-.045)*(1-smooth(y, .57, .671))
        reach[(labels == 'cloth') | ((labels == 'hair') & (z < b['chest'][2]-.052))] = 0
        reach[labels == 'arm'+k] = 1
        arm = reach*free
        fingers = (1-smooth(y, w[1]-.031, w[1]+.016))*arm
        upper = smooth(y, e[1]-.032, e[1]+.032)*arm
        weights['hand'+k] += fingers
        weights['forearm'+k] += np.maximum(arm-upper-fingers, 0.)
        weights['upper_arm'+k] += upper
        free -= arm

    # Hair cascades behind the neck. The head remains rigid except for a soft,
    # localised eyelid patch. Do not flatten the whole face to simulate a blink.
    rear = smooth(b['head'][2]-z, .045, .132)
    hair = rear*smooth(y, .524, .748)*(1-smooth(y, .818, .92))
    hair = np.where(labels == 'hair', np.maximum(hair, rear*(1-smooth(y, .79, .892))), hair)
    hair[labels == 'cloth'] = 0
    tail = hair*free
    weights['hair_tip'] = tail*(1-smooth(y, .62, .777))
    weights['hair'] = tail-weights['hair_tip']
    free -= tail
    for s, _ in SIDES:
        c = b['eyelid_'+s]
        eye = np.linalg.norm((p-c)/[.033, .036, .037], axis=1)
        assign('eyelid_'+s, 1-smooth(eye, .44, 1.08))
    assign('head', smooth(y, .656, .739))
    assign('scarf', smooth(z-b['chest'][2], .026, .069)*smooth(y, .565, .649))

    cape = smooth(b['chest'][2]-z, .058, .126)*smooth(y, .115, .365)
    cape = np.where(labels == 'cloth', np.maximum(cape, rear*smooth(y, .15, .333)), cape)
    leg_piece = (labels == 'leg_l') | (labels == 'leg_r')
    cape[leg_piece] = 0
    fabric = cape*free
    weights['cape_tip'] = fabric*(1-smooth(y, .335, .526))
    weights['cape'] = fabric-weights['cape_tip']
    free -= fabric
    hem = np.maximum(smooth(abs(x), .084, .148), smooth(abs(z-b['hips'][2]), .052, .108))
    hem *= smooth(y, .122, .258)*(1-smooth(y, .377, .49))
    hem[leg_piece] = 0
    hem[labels == 'cloth'] = np.maximum(hem[labels == 'cloth'],
                                       1-smooth(y[labels == 'cloth'], .35, .491))
    weights['hem_l'] = left*free*hem
    weights['hem_r'] = (1-left)*free*hem
    free *= 1-hem
    for side, sign in SIDES:
        k = '_' + side
        leg = (1-smooth(y, .344, .456))*(x >= 0 if sign == 1 else x < 0)
        leg[labels == 'leg'+k] = 1-smooth(y[labels == 'leg'+k], .363, .462)
        w = leg*free
        weights['ankle'+k] = w*(1-smooth(y, .05, .136))
        weights['upper_leg'+k] = w*smooth(y, b['shin'+k][1]-.052, b['shin'+k][1]+.052)
        weights['shin'+k] = np.maximum(w-weights['ankle'+k]-weights['upper_leg'+k], 0.)
        free -= w
    assign('chest', smooth(y, .422, .553))
    weights['hips'] = free
    dense = np.column_stack(list(weights.values()))
    if edges is not None:
        # Smooth over the welded *surface* only, never across the air between
        # a hand and the hip. Lock soles and held props against weight bleed.
        src, dst = edges
        factor = 1/np.maximum(np.linalg.norm(p[dst]-p[src], axis=1), .003)
        factor /= np.bincount(src, factor, minlength=len(p))[src]
        mix = .49*smooth(y, .048, .094)
        mix[(labels == 'prop_l') | (labels == 'prop_r')] = 0.
        mix[y > .72] *= .23
        mix[np.bincount(src, minlength=len(p)) == 0] = 0.
        for _ in range(5):
            for i in range(1, dense.shape[1]):
                avg = np.bincount(src, dense[dst, i]*factor, minlength=len(p))
                dense[:, i] += mix*(avg-dense[:, i])
    return np.maximum(dense, 0.)


def _xyz(x, y, z):
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def _mul(a, b):
    av, aw = a[..., :3], a[..., 3:]
    bv, bw = b[..., :3], b[..., 3:]
    return np.concatenate((av*bw + bv*aw + np.cross(av, bv),
                           aw*bw - (av*bv).sum(axis=-1, keepdims=True)), axis=-1)


def _inverse(q):
    return q*[-1., -1., -1., 1.]


def _arc(start, end):
    """Shortest rotation from one bone vector to another, xyzw."""
    a, b = np.broadcast_arrays(unit(start), unit(end))
    v = np.cross(a, b)
    w = 1 + np.sum(a*b, axis=-1, keepdims=True)
    opposite = w[..., 0] < 1.e-9
    if np.any(opposite):
        orthogonal = np.eye(3)[np.argmin(abs(a[opposite]), axis=-1)]
        v[opposite] = np.cross(a[opposite], orthogonal)
        w[opposite] = 0.
    return unit(np.concatenate((v, w), axis=-1))


def _legs(name, phase, height, b, sockets, shift, rotation):
    """Solve each leg in the frame of the hips, retaining non-vertical binds.

    The ankle counter-rotation keeps a loaded sole parallel to the ground.
    Both feet use their measured sole-to-ankle offsets, including asymmetry.
    """
    zero = np.zeros_like(phase)
    wave = np.sin(TAU*phase)
    gait = GAITS.get(name)
    for i, (side, sign) in enumerate(SIDES):
        k = '_' + side
        hip, knee, ankle = (b[n+k] for n in ('upper_leg', 'shin', 'ankle'))
        sole = sockets['socket_sole'+k]
        u, v = knee-hip, ankle-knee
        a, c = np.linalg.norm(u), np.linalg.norm(v)
        target = np.broadcast_to(ankle, shift.shape).copy()
        target[:, 1] -= sole[1]
        toe = zero.copy()
        if gait:
            stride, contact, _ = gait
            p = (phase + .5*i) % 1
            t = np.maximum(0., (p-contact)/(1-contact))
            swing = np.sin(math.pi*t)
            reach = stride*contact/2
            # Equal world-space velocities at touchdown and release. The
            # exponential term adds a short follow-through before recovery.
            recovery = (-reach*np.cos(math.pi*t)
                        - stride*(1-contact)*t*(1-t)*(1-2*t)*np.exp(-18*t*(1-t)))
            target[:, 2] = hip[2]+np.where(p <= contact, reach-stride*p, recovery)
            target[:, 0] = hip[0] + (ankle[0]-hip[0])*.52 + sign*.008*swing
            target[:, 1] += (.036+.062*stride)*swing*(1+.29*np.cos(math.pi*t))
            toe = (.18+.07*stride)*np.sin(TAU*t)
        elif name == 'ride':
            # Set the knees outside the barrel of the mount. Sitting changes
            # joint orientations, never the actual thigh or calf length.
            dx = np.clip(.39/height-abs(hip[0]-b['hips'][0]), .30*a, .74*a)
            dz = np.sqrt(a*a-dx*dx-(.21*a)**2)
            thigh = _xyz(sign*dx+zero, -.21*a+zero, dz+zero)
            shin = unit(_xyz(.12*sign+zero, -1.+zero, -.21+.025*wave))*c
            toe = -.12 + .02*wave
        elif name in ('glide', 'dive', 'climb', 'bank_l', 'bank_r', 'swim'):
            kick = (.098 if name == 'swim' else .021)*sign*wave
            target[:, 0] = hip[0] + sign*.019
            target[:, 1] += .037 + .012*sign + (.04 if name == 'swim' else .0)
            target[:, 2] = hip[2] - .074 + kick
            toe = .62 + kick
        elif name == 'jump':
            tuck = smooth(phase, .20, .85)
            target[:, 1] += (.119 if i == 0 else .057)*tuck
            target[:, 2] += (.093 if i == 0 else -.08)*tuck
            toe = .44*tuck
        elif name == 'fall':
            target[:, 1] += .046 + .018*sign + .012*wave
            target[:, 2] += .045*sign
            toe = .31 + .05*wave
        if name != 'ride':
            delta = target - hip - shift
            distance = np.linalg.norm(delta, axis=1, keepdims=True)
            if (name in GAITS or name in ('idle', 'attack', 'hit', 'land', 'pet', 'interact', 'greet')):
                if np.any(distance > a+c+1.e-7):
                    raise ValueError('Unreachable planted ankle in ' + name)
            d = np.clip(distance, abs(a-c)+1.e-6, a+c-1.e-6)
            axis = unit(delta)
            along = (a*a-c*c+d*d)/(2*d)
            pole = unit([0., 0., 1.] - axis*axis[:, 2:3])
            thigh = axis*along + pole*np.sqrt(np.maximum(0., a*a-along*along))
            shin = axis*d-thigh
        q_upper, q_lower = _arc(u, thigh), _arc(v, shin)
        rotation['upper_leg'+k] = q_upper
        rotation['shin'+k] = _mul(_inverse(q_upper), q_lower)
        pitch = np.column_stack((np.sin(.5*toe), zero, zero, np.cos(.5*toe)))
        rotation['ankle'+k] = _mul(_inverse(q_lower), pitch)


def _pulse(t, start, peak, release, end):
    return smooth(t, start, peak)*(1-smooth(t, release, end))


def _pose(name, t, duration, height, b, sockets):
    p = t*TAU
    zero = np.zeros_like(t)
    wave, breath = np.sin(p), np.cos(p)
    pitch, yaw, roll = .025 + .013*wave, .018*wave, .008*breath
    neck, look, tilt = -.018 + .012*breath, -.052*wave, -.009*breath
    lateral, vertical, forward = .003*wave, -.009 + .0018*wave, zero.copy()
    swing, bend, flare = .041*wave, -.18 + .019*breath, .052 + .014*wave
    wind = .04 + .019*wave
    turn = zero.copy()
    gesture = zero.copy()
    recoil = zero.copy()
    reach = zero.copy()
    rotation = {}
    airborne = name in ('glide', 'dive', 'bank_l', 'bank_r', 'climb', 'swim')
    if name in GAITS:
        stride, support, _ = GAITS[name]
        beat = p - math.pi*support
        swing = (.17+.235*stride)*np.sin(beat)
        bend = -.10 - .35*stride + .05*wave
        flare = .09 + .019*breath
        pitch = .035 + .087*stride + .014*np.cos(2*beat)
        yaw = (.062+.043*stride)*np.sin(beat)
        roll = -.044*np.cos(beat)
        neck, look = -.73*pitch, -.74*yaw
        lateral = .009*np.cos(beat)
        # The pelvis follows a smooth envelope below maximum reach. The
        # support interval is shorter at speed, leaving room for both feet
        # to lift without requiring an anatomically impossible leg length.
        safe = math.sqrt(.347**2-(stride*support/2)**2-.049**2)
        vertical = safe-.364 + .009*(np.cos(2*beat)-math.cos(TAU*support))
        wind = .14*stride + .052*np.cos(2*beat-.86)
    elif airborne:
        angle = {'glide': 1.03, 'dive': 1.37, 'climb': .62, 'bank_l': 1.04,
                 'bank_r': 1.04, 'swim': 1.13}[name]
        bank = {'bank_l': -.51, 'bank_r': .51}.get(name, 0.)
        rotation['hips'] = _xyz(angle+.024*wave, .017*breath, bank+.018*wave)
        pitch, roll = -.092+.016*breath, bank*.15+.025*wave
        neck, look = -.49+.025*wave, -.34*bank+.027*breath
        flare = (.28 if name == 'dive' else .63)+.033*wave
        swing, bend = .04*breath, -.14+.045*wave
        wind = .57+.084*wave
    elif name == 'jump':
        launch = smooth(t, .18, .58)
        vertical = -.009-.057*_pulse(t, .0, .16, .20, .43)
        pitch = .04+.19*_pulse(t, 0., .18, .19, .58)
        swing = .77*launch
        flare = .08+.32*launch
        wind = .31*launch
    elif name == 'fall':
        flare, swing = .65+.042*wave, .15+.063*breath
        pitch, neck = .14+.023*wave, -.08+.018*breath
        wind = .46+.106*wave
    elif name == 'land':
        absorb = _pulse(t, 0., .23, .29, .96)
        vertical -= .074*absorb
        pitch += .30*absorb
        neck -= .12*absorb
        flare += .30*absorb
        wind += .26*_pulse(t, .11, .38, .44, .99)
    elif name == 'ride':
        lateral, vertical = zero, zero
        pitch, neck = .16 + .022*wave, -.102 + .02*breath
        flare, swing, bend = .11+.015*wave, .018*wave, -.69+.052*breath
        wind = .28+.051*wave
    elif name == 'attack':
        draw = _pulse(t, 0., .28, .32, .55)
        gesture = _pulse(t, .245, .52, .61, .99)
        recoil = _pulse(t, .54, .70, .72, 1.)
        turn = -.36*draw + .45*gesture
        yaw += turn
        look -= .64*turn
        pitch += .15*gesture
        lateral += .013*turn
        vertical -= .027*gesture
        wind += .26*gesture
    elif name == 'hit':
        recoil = _pulse(t, 0., .19, .28, 1.)
        pitch -= .25*recoil
        yaw += .21*recoil
        neck += .24*recoil
        flare += .24*recoil
        vertical -= .045*recoil
        wind += .14*recoil
    elif name in ('pet', 'interact'):
        reach = _pulse(t, 0., .32, .72, 1.)
        lower = .41 if name == 'pet' else .125
        pitch += lower*reach
        neck += .11*reach
        yaw += .146*reach
        vertical -= .14*lower*reach
    elif name == 'greet':
        gesture = _pulse(t, 0., .25, .74, 1.)
        tilt += .14*gesture
        look -= .113*gesture
    elif name in ('look_l', 'look_r'):
        amount = _pulse(t, .01, .33, .73, .99)*(1 if name == 'look_l' else -1)
        look += .53*amount
        yaw += .12*amount

    rotation.update(chest=_xyz(pitch, yaw, roll), head=_xyz(neck, look, tilt))
    for side, sign in SIDES:
        k = '_' + side
        upper = -.025 - sign*swing
        elbow = bend - sign*.055*wave
        out = sign*flare
        twist, wrist = zero.copy(), .029*breath
        if airborne:
            upper += .59
        if name == 'swim':
            upper = -.41+sign*.89*wave
            out = sign*(.67+.17*breath)
            elbow = -.47+.23*sign*breath
        elif name == 'ride':
            upper -= .49
            wrist += .32
        elif name == 'attack' and side == 'r':
            upper += .38*draw-1.17*gesture-.35*recoil
            out -= .35*draw+.14*gesture
            twist += .18*gesture-.16*draw
            elbow -= .86*draw+.20*gesture
            wrist += .26*gesture-.22*draw
        elif name == 'attack':
            upper += .30*gesture
            out += .19*gesture
        elif name in ('interact', 'pet') and side == 'r':
            upper -= (.79 if name == 'interact' else .48)*reach
            elbow -= .37*reach
            wrist += .12*reach*np.sin(3*p)
        elif name == 'greet' and side == 'l':
            out += 1.48*gesture
            upper -= .31*gesture
            twist += .33*gesture
            wrist += .31*gesture*np.cos(4*p)
        rotation['upper_arm'+k] = _xyz(upper, twist, out)
        rotation['forearm'+k] = _xyz(elbow, zero, sign*.013*breath)
        rotation['hand'+k] = _xyz(wrist, -.031*sign*wave, .022*wave)
        hem = .11*wind + .038*sign*np.sin(p-.41)
        if name == 'ride':
            hem += .33
        if name in GAITS:
            hem += .11*np.maximum(0., sign*np.sin(p-.57))
        rotation['hem'+k] = _xyz(hem, -.032*sign*breath, sign*(.038+.17*wind))
    # Secondary chains have distinct delays so their tips trail the chest.
    rotation['cape'] = _xyz(wind, -.38*yaw, .032*np.sin(p-.58))
    rotation['cape_tip'] = _xyz(.047*np.sin(p-.96)+.22*wind, .042*np.cos(p-1.1), -.34*roll)
    rotation['scarf'] = _xyz(-.33*wind, .048*np.sin(p-.31), -.31*roll)
    rotation['hair'] = _xyz(.39*wind+.026*np.sin(p-.35), -.33*look, -.25*roll)
    rotation['hair_tip'] = _xyz(.23*wind+.054*np.sin(p-.97), .05*np.cos(p-.87), .032*wave)
    shift = _xyz(lateral, vertical, forward)
    _legs(name, t, height, b, sockets, shift, rotation)
    clip = {'times': t*duration, 'rotation': rotation, 'translation': {'hips': shift*height}}
    if name in GAITS:
        # As the pelvis drops, long skirts gathered at the hips must lift
        # clear of the ground instead of following the entire downward arc.
        for s, _ in SIDES:
            clearance = b['hem_limit_'+s]
            rise = np.maximum(0., -vertical-clearance)
            if np.any(rise > 0.):
                clip['translation']['hem_'+s] = _xyz(zero, rise*height, zero)
    if name == 'idle':
        closure = 1.-.91*_pulse(t, .383, .397, .408, .435)
        clip['scale'] = {f'eyelid_{s}': _xyz(1., closure, 1.) for s, _ in SIDES}
    return clip


def _rotated(q, offset):
    v = q[:, :3]
    uv = np.cross(v, offset)
    return offset + 2*(q[:, 3:]*uv + np.cross(v, uv))


def _foot_error(clip, side, b, sockets, height):
    """Bound sole drift between keys, including the orientation of the toe.

    glTF interpolates local rotations, not the position of the foot. A pair
    of exact IK samples can otherwise still drift several mm halfway between.
    At the midpoint, normalised quaternion addition is exactly SLERP.
    """
    k = '_' + side
    hip, knee, ankle = (b[n+k] for n in ('upper_leg', 'shin', 'ankle'))
    offset = sockets['socket_sole'+k]-ankle
    quats = [clip['rotation'][key+k] for key in ('upper_leg', 'shin', 'ankle')]
    mids = []
    for q in quats:
        dot = np.sum(q[1:]*q[:-1], axis=1, keepdims=True)
        mids.append(unit(q[:-1]+np.where(dot < 0, -q[1:], q[1:])))

    def fk(q):
        upper, lower, foot = q
        calf = _mul(upper, lower)
        orientation = _mul(calf, foot)
        return (_rotated(upper, knee-hip)+_rotated(calf, ankle-knee)
                + _rotated(orientation, offset)), orientation

    whole, _ = fk(quats)
    halfway, orientation = fk(mids)
    # Pelvis translations are linear and cancel from the midpoint residual.
    position = np.linalg.norm(halfway-.5*(whole[:-1]+whole[1:]), axis=1)
    tilt = 2*np.linalg.norm(orientation[:, :3], axis=1)
    return height*(position + .17*tilt)


def _clip(name, duration, steps, height, b, sockets):
    t = np.linspace(0., 1., steps+1)
    if name == 'idle':
        t = np.unique(np.r_[t, .383, .397, .408, .435])
    if name == 'jump':
        t = np.sort(np.r_[t, .20])
    grounded = name not in ('fall', 'glide', 'dive', 'climb',
                            'bank_l', 'bank_r', 'ride', 'swim')
    for _ in range(7):
        clip = _pose(name, t, duration, height, b, sockets)
        if not grounded:
            return clip
        mid = .5*(t[:-1]+t[1:])
        refine = np.zeros(len(mid), dtype=bool)
        for i, (side, _) in enumerate(SIDES):
            error = _foot_error(clip, side, b, sockets, height)
            if name in GAITS:
                stance = (mid+.5*i) % 1 < GAITS[name][1]
                error = error*stance
            elif name == 'jump':
                error = error*(mid < .20)
            refine |= error > .00062
        if not np.any(refine):
            return clip
        t = np.sort(np.r_[t, mid[refine]])
    raise ValueError('Foot interpolation did not converge: ' + name)


def build_rig(model, positions):
    if model.get('rig') != 'humanoid':
        raise ValueError('Expected a humanoid')
    height = float(model['heightM'])
    if not np.isfinite(height) or height <= 0:
        raise ValueError('Invalid height')
    vertices, inverse = np.unique(positions, axis=0, return_inverse=True)
    p = vertices.astype(float)/height
    inverse = inverse.reshape(-1)
    faces = model.get('_triangles')
    pieces, edges = _components(len(p), inverse[faces] if faces is not None else None)
    b, sockets, labels = _fit(p, pieces)
    parents, attachments = _hierarchy()
    weights = _skin(p, b, labels, edges, parents)
    for s, _ in SIDES:
        hem = weights[:, list(parents).index('hem_'+s)] > .38
        b['hem_limit_'+s] = max(.073, float(p[hem, 1].min(initial=.5))-.023)
    timing = {'idle': (3.4, 14), **{name: (g[2], 64) for name, g in GAITS.items()},
              'attack': (.49, 14), 'hit': (.42, 9), 'jump': (.47, 12), 'fall': (.86, 8),
              'land': (.37, 12), 'glide': (2.2, 8), 'dive': (1.5, 8),
              'bank_l': (1.8, 8), 'bank_r': (1.8, 8), 'climb': (1.6, 8),
              'ride': (.84, 8), 'interact': (.96, 12), 'pet': (1.42, 15),
              'greet': (1.68, 16), 'swim': (1.18, 12),
              'look_l': (1.22, 10), 'look_r': (1.22, 10)}
    clips = {name: _clip(name, duration, steps, height, b, sockets)
             for name, (duration, steps) in timing.items()}
    return {
        'bones': [(name, parent, b[name]*height) for name, parent in parents.items()],
        'sockets': [(name, parent, sockets[name]*height) for name, parent in attachments.items()],
        'weights': weights[inverse],
        'clips': clips,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--mapping', type=Path, required=True)
    cli.add_argument('--input', type=Path, required=True)
    cli.add_argument('--output', type=Path, required=True)
    cli.add_argument('--entity')
    args = cli.parse_args()
    models = json.loads(args.mapping.read_text(encoding='utf-8-sig'))['models']
    selected = [m for m in models if m['rig'] == 'humanoid' and
                (args.entity is None or m['entityId'] == args.entity)]
    if not selected:
        cli.error('No matching humanoid')
    if args.input.resolve() == args.output.resolve():
        cli.error('Keep the painted and rigged directories separate')
    for model in selected:
        entity = model['entityId']
        if not re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}', entity):
            cli.error('Invalid entity ID')
        src = args.input/(entity+'.glb')
        dst = args.output/src.name
        metadata = dict(model, _triangles=_faces(src))
        result = rig_io.rig_glb(src, dst, metadata, build_rig)
        print(json.dumps({key: len(result[key]) for key in ('bones', 'sockets', 'clips')}
                         | {'entityId': entity, 'bytes': dst.stat().st_size}), flush=True)


if __name__ == '__main__':
    main()
