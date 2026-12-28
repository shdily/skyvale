"""Offline, metre-space winged, aquatic and serpentine rig templates.

python -B tools/hd/rig_air_water.py --mapping MAP --input PAINTED --output RIGGED
The template only needs the rig, kind, optional anatomical shape and positions.
No file names or catalog identifiers are used to fit the skeleton.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import numpy as np

if __package__:
    from . import rig_io
else:
    import rig_io


RIGS = ('winged', 'aquatic', 'serpentine')
SIDES = (('_l', 1), ('_r', -1))  # Subject's left is +X when facing +Z.


def _smooth(x, low, high):
    t = np.clip((x - low) / (high - low), 0., 1.)
    return t * t * (3 - 2 * t)


def _pulse(t, start, peak, end):
    return _smooth(t, start, peak) * (1 - _smooth(t, peak, end))


class _Skeleton:
    """Fit pivots in normalized sections, returning absolute bind points in metres."""

    def __init__(self, model, positions):
        self.rig = model['rig']
        if self.rig not in RIGS:
            raise ValueError('Unsupported rig')
        self.boss = model['kind'] == 'boss'
        self.p = np.asarray(positions, dtype=np.float64)
        if (self.p.ndim != 2 or self.p.shape[1] != 3 or not len(self.p)
                or not np.isfinite(self.p).all()):
            raise ValueError('Expected finite VEC3 positions')
        self.extent = np.ptp(self.p, axis=0)
        if self.extent.min() < 1e-6:
            raise ValueError('Degenerate creature bounds')
        self.low = self.p.min(axis=0)
        # +Z forward, the side and longitudinal coordinates range from -.5 to .5.
        self.x, self.y, self.z = ((self.p - self.low) / self.extent - [.5, 0., .5]).T
        self.width, self.height, self.depth = self.extent
        self.winged = self.rig == 'winged'
        self.snake = self.rig == 'serpentine'
        self.aquatic = self.rig == 'aquatic'
        shape = model.get('shape')
        self.crawler = self.aquatic and shape in ('snail', 'slug')
        self.medusa = self.aquatic and shape in ('jellyfish', 'medusa', 'jelly')
        self.flukes = self.aquatic and not self.crawler and not self.medusa and (
            shape in ('whale', 'dolphin') or self.depth > 2 * self.height)
        self.multi = self.snake and (shape == 'hydra' or model.get('headCount') == 3)
        self.folded = self.winged and self.width < self.height
        self.bones = [('root', None, np.zeros(3))]
        self.weights = [np.zeros(len(self.p))]
        self.sockets = []
        core = (abs(self.x) < .18) & (abs(self.z) < .22)
        h = np.clip(np.median(self.y[core]), .3, .66) if np.any(core) else .5
        self.body = self.low + self.extent * [.5, h, .5]
        self.bones.append(('body', 'root', self.body))
        self.weights.append(np.ones(len(self.p)))

    def center(self, mask):
        if not np.any(mask):
            raise ValueError('Empty joint section')
        return np.median(self.p[mask], axis=0)

    def joint(self, key, parent, pivot, influence):
        # Assign the soft overlaps from the remaining body mass, in priority order.
        weight = np.minimum(self.weights[1], np.clip(influence, 0, 1))
        if weight.max() < .01:
            raise ValueError('No skin support for ' + key)
        self.weights[1] -= weight
        self.bones.append((key, parent, pivot))
        self.weights.append(weight)

    def socket(self, name, along, mask=None):
        # Use a real surface vertex, rigid to the terminal joint. A median alone
        # can put the effect origin inside the mesh or between separated tail lobes.
        parent = self.bones[-1][0]
        weights = self.weights[-1]
        valid = weights > 1 - 1e-8
        if mask is not None and np.any(valid & mask):
            valid &= mask
        if not np.any(valid):
            raise ValueError('No rigid surface anchor for ' + name)
        band = valid & (along >= np.quantile(along[valid], .96))
        candidates = self.p[band]
        target = np.median(candidates, axis=0)
        point = candidates[np.argmin(np.sum((candidates - target)**2, axis=1))]
        self.sockets.append((name, parent, point))

    def span(self):
        """Fit a two-link wing/fin. Reject broad heads, legs and aft flukes."""
        x, y, z = self.x, self.y, self.z
        outer = abs(x) > .35
        edge_z = np.median(z[outer])
        if self.winged:
            family = 'wing'
            if self.folded:
                root = .265
                gate = _smooth(-y, -.61, -.38) * _smooth(y, .04, .14) * _smooth(-z, -.27, -.015)
            elif edge_z < -.22:
                # Swept wings may overlap the feelers in X. Follow the chord
                # aft from the shoulder instead of rotating the entire cheek.
                root = .115
                gate = _smooth(-z, -.185, .07) * _smooth(y, .17, .39)
                if np.median(y[outer]) < .8:
                    gate = _smooth(-z, .02, .25) * _smooth(y, .005, .055)
            else:
                root = .16
                gate = _smooth(y, .032, .415)
                if edge_z < .08:
                    gate *= _smooth(z, -.29, -.14) * _smooth(-z, -.31, -.125)
        else:
            family = 'fin'
            if self.flukes:
                root = .155
                gate = _smooth(z, -.255, -.13) * _smooth(-y, -.54, -.27)
            elif self.width < .72 * self.height:
                root = .24
                gate = (_smooth(z, -.15, .005) * _smooth(-z, -.3, -.14)
                        * _smooth(y, .16, .32) * _smooth(-y, -.78, -.58))
            else:
                root = .185
                gate = _smooth(z, -.34, -.215)
        mid = .5 * (root + .5)
        for side, sign in SIDES:
            u = x * sign
            if self.winged:
                mass = _smooth(u, root - .095, root + .12) * gate
                blend = _smooth(u, mid - .126, min(mid + .115, .465))
            else:
                mass = _smooth(u, root - .06, root + .08) * gate
                blend = _smooth(u, mid - .07, mid + .07)
            base = self.center((abs(u - root) < .052) & (gate > .4))
            elbow = self.center((abs(u - mid) < .04) & (gate > .4))
            if self.winged:
                # A tessellation-dense ridge is often far from the neutral axis.
                # Bisect the robust vertical span so neither membrane folds over.
                chord = (abs(u - mid) < .065) & (gate > .67)
                if np.any(chord):
                    elbow[1] = np.mean(np.percentile(self.p[chord, 1], [6, 94]))
            self.joint(family + side, 'body', base, mass * (1 - blend))
            self.joint(family + '_tip' + side, family + side, elbow, mass * blend)
            self.socket('socket_' + family + '_tip' + side, u)

    def tail(self):
        x, y, back = self.x, self.y, -self.z
        t = _smooth(back, .025, .216)
        if self.crawler:
            t *= _smooth(-y, -.29, -.1) * _smooth(y, .02, .065)
        elif self.snake:
            t *= _smooth(-y, -.435, -.215)
        elif self.flukes:
            t *= _smooth(back, .075, .205)
        elif self.width > .72 * self.height:
            t *= _smooth(-y, -.65, -.29) * _smooth(-abs(x), -.28, -.15)
        # Bind to the actual bent path. The caudal peduncle need not be at X=0.
        prev = 'body'
        remaining = t
        for name, station, end in (('tail', .14, .218), ('tail_mid', .25, .335),
                                    ('tail_tip', .36, .51)):
            pivot = self.center((abs(back - station) < .058) & (t > .085))
            fraction = 1 - _smooth(back, end - .07, end + .07) if end < .5 else 1
            self.joint(name, prev, pivot, remaining * fraction)
            remaining = remaining * (1 - fraction)
            prev = name
        self.socket('socket_wake', back)

    def heads(self):
        x, y, z = self.x, self.y, self.z
        if self.snake:
            base = _smooth(y, .32, .565) * _smooth(z, -.005, .095)
            split = _smooth(y, .573, .70)
            selectors = [('', np.ones_like(x))]
            if self.multi:
                selectors = [('', 1 - _smooth(abs(x), .105, .215))]
                selectors.extend((s, _smooth(x * d, .105, .215)) for s, d in SIDES)
            for side, select in selectors:
                w = base * select
                neck = self.center((w > .16) & (y < .60))
                head = self.center((w > .7) & (y > .67))
                self.joint('neck' + side, 'body', neck, w * (1 - split))
                self.joint('head' + side, 'neck' + side, head, w * split)
                self.socket('socket_mouth' + side, z, y < np.quantile(y[w > .8], .82))
            return
        h = _smooth(z, .055, .305) * _smooth(y, .20, .49) * _smooth(-abs(x), -.275, -.14)
        if self.aquatic and self.width < .72 * self.height:
            # Spread the head collar across a larger fraction of a narrow skull.
            h = _smooth(z, .04, .305) * _smooth(y, .20, .49) * _smooth(-abs(x), -.43, -.12)
        if self.crawler:
            feelers = [(side, _smooth(y, .59, .82) * _smooth(x * sign, 0, .075) * _smooth(z, .115, .25))
                       for side, sign in SIDES]
            h = _smooth(z, .03, .24) * _smooth(y, .12, .35) * (1 - sum(w for _, w in feelers))
        self.joint('head', 'body', self.center(h > .52), h)
        if self.crawler:
            for side, tip in feelers:
                pivot = self.center((tip > .06) & (tip < .82))
                self.joint('feeler' + side, 'head', pivot, tip)

    def bell(self):
        # A vertical bell has a radial pulse and hanging, independently lagged
        # ribbons. The trailing centre is the contractual tail/wake attachment.
        x, y = self.x, self.y
        self.joint('bell', 'body', self.center(y > .64), _smooth(y, .47, .7))
        fall = 1 - _smooth(y, .34, .52)
        for side, sign in SIDES:
            ribbon = fall * _smooth(sign * x, .05, .15)
            lower = 1 - _smooth(y, .16, .31)
            key = 'tentacle' + side
            self.joint(key, 'body', self.center((ribbon > .12) & (y > .29)), ribbon * (1 - lower))
            self.joint('tentacle_tip' + side, key, self.center((ribbon > .45) & (y < .28)), ribbon * lower)
        self.joint('tail', 'body', self.center((y < .39) & (abs(x) < .13)), fall)
        self.socket('socket_wake', -y)

    def build(self):
        if self.medusa:
            self.bell()
        else:
            if self.winged or (self.aquatic and not self.crawler):
                self.span()
            if not self.winged:
                self.tail()
            self.heads()
        weights = np.column_stack(self.weights)
        if np.max(np.count_nonzero(weights > 1e-7, axis=1)) > 4:
            # Blend only the nearest four at intersections, maintaining a
            # partition of unity even before the writer packs UNORM16.
            omit = np.argsort(-weights, axis=1, kind='stable')[:, 4:]
            np.put_along_axis(weights, omit, 0, axis=1)
            weights /= weights.sum(axis=1, keepdims=True)
        return dict(bones=self.bones, sockets=self.sockets, weights=weights, clips=_motions(self))


def _motions(s):
    """All displacements are local to the creature. Runtime supplies travel."""
    durations = {'idle': 3.4 if s.flukes else 2.5}
    if s.winged:
        durations.update(fly=float(np.clip(.52 * s.width ** .42, .25, .84)), glide=2.15)
    else:
        durations['swim'] = 4.8 if s.flukes else 1.65 if s.crawler else 1.22
    durations.update(attack=1.08 if s.boss else .66, hit=.48)
    if s.boss:
        durations.update(charge=1.36, **{'break': 1.54}, purify=2.45)
    else:
        durations.update(roam=1.8, sniff=1.48, nap=4.3, look=2.6, startle=.64)
    if s.aquatic and not s.crawler:
        durations['pulse'] = 2.15 if s.flukes else 1.1
    return {action: _motion(s, action, seconds) for action, seconds in durations.items()}


def _motion(s, action, seconds):
    samples = 16 if action in ('fly', 'swim', 'glide', 'charge', 'attack', 'sniff') else 12
    t = np.linspace(0, 1, samples + 1)
    phi = t * 2 * np.pi
    wave = np.sin(phi)
    swell = .5 * (1 - np.cos(phi))
    hold = action in ('break', 'purify')
    airborne = action in ('fly', 'glide', 'swim', 'roam', 'pulse') and not (s.crawler or s.snake)
    # Non-travel gestures ease in and out of the same pose. Locomotion keeps
    # continuous phase around the seam, including the second harmonic.
    envelope = 1 if airborne else _smooth(t, 0, .12) * (1 if hold else _smooth(1-t, 0, .12))
    rot, scale, shift = {}, {}, {}

    def track(table, name, x, y, z):
        data = np.column_stack(np.broadcast_arrays(x, y, z, t)[:3])
        if not hold:
            data[-1] = data[0]
        if np.max(np.ptp(data, axis=0)) > 1e-7:
            table[name] = data

    # Wind-up, contact, recoil and recovery have different durations.
    pounce = (_pulse(t, .25, .51, .92) - .38 * _pulse(t, 0, .22, .4)) if action == 'attack' else 0
    recoil = (_pulse(t, 0, .16, .79) - .16 * _pulse(t, .48, .76, 1)) if action == 'hit' else 0
    draw = _pulse(t, 0, .75, 1) if action == 'charge' else 0
    slump = _smooth(t, .04, .64) if action == 'break' else 0
    fade = _smooth(t, .18, 1) if action == 'purify' else 0
    alarm = _pulse(t, 0, .21, 1) if action == 'startle' else 0
    gaze = _pulse(t, .05, .28, .53) - .74 * _pulse(t, .45, .72, 1) if action == 'look' else 0
    sniff = swell * (1 + .20 * np.sin(3 * phi)) if action == 'sniff' else 0
    nap = .76 + .24 * swell if action == 'nap' else 0
    push = (_pulse(t, .06, .35, .92) - .22 * _pulse(t, .5, .86, 1)) if action == 'pulse' else 0
    heave = (1 - .76 * fade) * (1 - .18 * slump)
    breath = (.012 if s.boss or s.flukes else .025) * wave
    sy = heave * (1 + breath - .04 * draw - .023 * recoil - .036 * push)
    sx = (1 - .76 * fade) if s.snake or s.crawler else (1 - .25 * breath + .017 * draw + .018 * push)
    track(scale, 'body', sx, sy, sx)
    # A grounded scale is about y=0, although the body joint itself is higher.
    # Keeping this affine compensator on the identical timeline also grounds
    # all LINEAR interpolants between keys.
    up = (sy - 1) * s.body[1]
    if airborne:
        up += s.height * (.034 * np.sin(phi - .45) + .042 * push)
    up += s.height * (.22 * fade + .055 * alarm)
    travel = s.depth * (.077 * pounce - .052 * recoil - .028 * draw - .021 * alarm)
    track(shift, 'body', 0, up, 0 if s.snake else travel)
    pitch = .033 * np.sin(phi - .29) if airborne else 0
    bank = .031 * wave if airborne else 0
    track(rot, 'body', pitch, .074 * recoil + .032 * gaze + .12 * fade, bank)

    if s.winged:
        # The downstroke accelerates into lift; the outboard joints follow
        # later. A gliding wing remains open with a small higher-frequency twist.
        size = .7 if s.folded else 1.
        gain = {'fly': .44, 'glide': .042, 'roam': .32, 'nap': .026,
                'idle': .098, 'startle': .38, 'attack': .32}.get(action, .125)
        frequency = 3 if action == 'glide' else 1
        a = frequency * phi
        force = size * gain * envelope
        flap = force * (np.sin(a) + .12 * np.sin(2*a - .28))
        bend = force * .72 * (np.sin(a - 1.19) + .1 * np.sin(2*a - 1.73))
        for side, sign in SIDES:
            sweep = -.12 * nap + .14 * alarm + .17 * pounce - .065 * recoil
            spread = .085 if action == 'glide' else .0
            track(rot, 'wing' + side, .12 * flap, sign * (.21 * bend - sweep),
                  sign * (flap + sweep + spread))
            track(rot, 'wing_tip' + side, .2 * bend, -.14 * sign * flap, sign * bend)

    if s.medusa:
        contraction = (.105 * wave + .075 * push) * envelope
        track(scale, 'bell', 1 + contraction, 1 - .76 * contraction, 1 + contraction)
        track(rot, 'tail', .17 * np.sin(phi - 1.6) * envelope, 0, .11 * wave * envelope)
        for side, sign in SIDES:
            track(rot, 'tentacle' + side, .19 * np.sin(phi - .85) * envelope, 0, sign * contraction)
            track(rot, 'tentacle_tip' + side, .24 * np.sin(phi - 1.86) * envelope, 0,
                  .15 * sign * np.sin(phi - 1.25) * envelope)
    elif not s.winged:
        speed = {'swim': 1., 'roam': .78, 'nap': .15, 'pulse': .72, 'attack': .95}.get(action, .43)
        strength = speed * envelope * (1 - .85 * slump)
        for i, key in enumerate(('tail', 'tail_mid', 'tail_tip')):
            wag = strength * np.sin(phi - i * .83) * (.16 + .037 * i)
            # A resting fluke has less clearance than a swimming one. The
            # ventral tip of a resting ray can slide sideways but stays level.
            pitch = wag * (1. if airborne else .33) if s.flukes else .3 * wag if airborne else 0.
            yaw = wag * (.22 if s.flukes else .46 if s.crawler else 1.)
            track(rot, key, pitch, yaw + .064 * pounce - .043 * recoil, 0)
        if s.aquatic and not s.crawler:
            for side, sign in SIDES:
                strength = speed * envelope * (.115 if s.flukes else .235)
                stroke = sign * strength * np.sin(phi - .27)
                bend = sign * strength * .73 * np.sin(phi - 1.32)
                if s.flukes and not airborne:
                    # Spread the resting pectoral fins along the base plane.
                    track(rot, 'fin' + side, 0, stroke, 0)
                    track(rot, 'fin_tip' + side, 0, bend, 0)
                else:
                    track(rot, 'fin' + side, .21 * strength * wave, 0, stroke)
                    track(rot, 'fin_tip' + side, 0, 0, bend)
        if s.crawler:
            for side, sign in SIDES:
                track(rot, 'feeler' + side, .16 * envelope * np.sin(2*phi + sign*.62) + .33 * recoil,
                      .19 * gaze, sign * (.13 * wave - .27 * alarm))

    if not s.medusa:
        for side, sign in ((('', 0), *SIDES) if s.multi else (('', 0),)):
            sway = np.sin(phi - sign * .72) * envelope
            drop = .24 * sniff + .18 * nap + .13 * recoil - .22 * alarm + .032 * sway
            turn = .36 * gaze + .074 * sway + .12 * recoil
            if s.snake:
                # Offset the outer strikes instead of duplicating a central head.
                strike = _pulse(t, .23 + .08*sign, .50 + .125*sign, .87 + .10*sign) if action == 'attack' else 0
                tension = draw * (1 + .06 * np.sin(4*phi + sign))
                track(shift, 'neck' + side, sign * s.width * .015 * tension,
                      s.height * (.014*draw - .027*slump),
                      s.depth * (.052*strike + .016*pounce - .03*draw - .037*recoil))
                track(rot, 'neck' + side, .19*strike - .23*tension + .42*slump - .17*recoil,
                      .042*sway + sign*(.12*tension - .08*strike), -sign*(.1*tension + .16*slump))
                drop += .20 * strike - .21 * tension + .38 * slump - .31 * fade
                turn += sign * (.11 * tension + .13 * slump) - .09 * strike
            else:
                drop += .15 * pounce
            track(rot, 'head' + side, drop, turn, -.09 * gaze + .03 * sway)
    return {'times': t * seconds, 'rotation': rot, 'scale': scale, 'translation': shift}


def build_rig(model, positions):
    return _Skeleton(model, positions).build()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--mapping', type=Path, required=True)
    cli.add_argument('--input', type=Path, required=True)
    cli.add_argument('--output', type=Path, required=True)
    cli.add_argument('--entity')
    args = cli.parse_args()
    models = json.loads(args.mapping.read_text(encoding='utf-8'))['models']
    selected = [m for m in models if m['rig'] in RIGS
                and (args.entity is None or m['entityId'] == args.entity)]
    if args.entity is not None and not selected:
        cli.error('Entity missing or outside this rig family')
    ids = [m['entityId'] for m in selected]
    if len(set(ids)) != len(ids) or any(not re.fullmatch('[A-Za-z0-9][A-Za-z0-9_-]{0,95}', i) for i in ids):
        cli.error('Invalid or duplicate entity identifier')
    for model in selected:
        filename = model['entityId'] + '.glb'
        record = rig_io.rig_glb(args.input / filename, args.output / filename, model, build_rig)
        print(json.dumps(record, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    main()
