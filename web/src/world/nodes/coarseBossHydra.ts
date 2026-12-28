import type { BossAssembly } from './coarseBossRig';

const hydra: BossAssembly = (root, joint, stone, blink) => {
  const body = joint(root, 'hydraBody');
  const tail = joint(body, 'hydraTail', 0, -1.21, -3.23);
  stone.position.set(0, -.44, 4.3);
  stone.scale.set(1.09, 1.18, .79);
  body.add(stone);
  const heads = [-1, 0, 1].map(side => {
    const head = joint(body, 'hydraHead', side * 5.35, side ? 3.01 : 5.06, side ? 1.43 : 2.61);
    head.scale.setScalar(side ? .74 : 1);
    const crest = side === 0 ? joint(head, 'hydraCrest', 0, 2.47, .44) : null;
    const gaze = joint(head, 'hydraGaze', 0, .12);
    const jaw = joint(head, 'hydraJaw', 0, -1.1, 1.13);
    return { side, head, gaze, jaw, crest };
  });
  return { pose(t, hurt, charge, strike, broken) {
    body.position.y = .15 * Math.sin(t * 1.65);
    body.rotation.x = -.09 * hurt + .13 * strike;
    tail.rotation.y = .21 * Math.sin(t * 1.22) + .22 * strike;
    tail.rotation.z = .083 * Math.sin(t * 1.8) - .12 * hurt;
    for (const { side, head, gaze, jaw, crest } of heads) {
      const phase = t * 1.76 + side * 2.1;
      if (crest) {
        crest.position.y = 2.47 + .1 * Math.cos(phase) + .47 * charge;
        crest.rotation.z = .16 * Math.sin(phase) + .39 * strike;
      }
      head.rotation.z = side * (.09 + .05 * Math.cos(phase) - .16 * charge);
      head.rotation.y = side * .19 + Math.sin(phase) * .09;
      head.rotation.x = .05 + .062 * Math.cos(phase) - .19 * charge + .12 * strike + (broken ? .33 : 0);
      head.position.y = (side ? 3.01 : 5.06) + .18 * Math.sin(phase) - hurt * .42;
      head.position.z = (side ? 1.43 : 2.61) + .61 * strike - .37 * charge;
      jaw.rotation.x = .07 + .054 * Math.sin(phase) + .46 * charge + .24 * strike;
      gaze.scale.y = blink(t + (side + 1) * .62, hurt, broken);
    }
  } };
};

export default hydra;
