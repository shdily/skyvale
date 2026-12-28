import type { BossAssembly } from './coarseBossRig';

const titan: BossAssembly = (root, joint, stone, blink) => {
  const body = joint(root, 'titanBody');
  const head = joint(body, 'titanHead', 0, 3.6, 1.22);
  const gaze = joint(head, 'titanGaze', 0, .12);
  const left = joint(body, 'titanFist', -4.17, 1.75, .33);
  const right = joint(body, 'titanFist', 4.17, 1.75, .33);
  left.scale.x = -1;
  stone.position.set(0, -.76, 3.89);
  stone.scale.set(1.06, 1.15, .72);
  body.add(stone);
  return { pose(t, hurt, charge, strike, broken) {
    const breath = Math.sin(t * 1.51);
    body.position.y = .12 * breath;
    body.rotation.x = -.115 * hurt + .19 * strike;
    head.rotation.x = .045 * breath - .14 * charge + (broken ? .35 : 0);
    head.rotation.y = .074 * Math.sin(t * 1.14);
    head.position.y = 3.6 + .09 * breath - .32 * strike - .14 * hurt;
    gaze.scale.y = blink(t, hurt, broken);
    left.rotation.x = -.14 - .075 * breath - .67 * charge + .18 * strike;
    right.rotation.x = -.14 + .075 * breath - .93 * charge + .21 * strike;
    left.rotation.z = -.075 - .12 * charge;
    right.rotation.z = .075 + .12 * charge;
    left.position.z = right.position.z = .33 + .86 * strike - .44 * hurt;
  } };
};

export default titan;
