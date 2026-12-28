import type { BossAssembly } from './coarseBossRig';

const owl: BossAssembly = (root, joint, stone, blink) => {
  const body = joint(root, 'owlBody');
  const head = joint(body, 'owlHead', 0, 3.82, 1.28);
  const gaze = joint(head, 'owlGaze', 0, -.25);
  const left = joint(body, 'owlWing', -3.34, 1.43, -.79);
  const right = joint(body, 'owlWing', 3.34, 1.43, -.79);
  left.scale.x = -1;
  const dial = joint(body, 'owlDial', 0, 1.89, -5.37);
  stone.position.set(0, -1.25, 4.14);
  stone.scale.set(1.03, 1.67, .81);
  body.add(stone);
  return { dial, pose(t, hurt, charge, strike, broken) {
    const phase = t * 1.85;
    const wing = .22 * Math.sin(phase) + .43 * charge - .29 * strike - (broken ? .34 : 0);
    body.position.y = .235 * Math.cos(phase);
    body.rotation.x = -.08 * hurt + .09 * strike;
    gaze.scale.y = blink(t + .71, hurt, broken);
    head.rotation.z = .124 * Math.sin(t * .96) * (1 - charge);
    head.rotation.y = .091 * Math.cos(t * 1.31);
    head.rotation.x = -.11 * charge + .03 * Math.sin(phase) + (broken ? .3 : 0);
    dial.rotation.z = -.105 * t;
    left.rotation.z = -wing;
    right.rotation.z = wing;
    left.rotation.y = .12 * Math.cos(phase) + .46 * strike;
    right.rotation.y = -left.rotation.y;
  } };
};

export default owl;
