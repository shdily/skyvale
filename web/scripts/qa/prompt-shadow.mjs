// node --single-threaded scripts/qa/prompt-shadow.mjs
// Compare the exterior of each button with the Gaussian profile of its old
// box-shadow. This is a CSS geometry check. GPU compile times need a cold run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';

const read = name => postcss.parse(readFileSync(new URL('../../src/world/ui/'+name+'.css', import.meta.url), 'utf8'));
const amber = read('amber-surfaces'), story = read('storybook');
function child(parent, selector) {
  const matches = parent.nodes.filter(node => node.selector === selector);
  assert.equal(matches.length, 1, selector);
  return matches[0];
}
const style = rule => Object.fromEntries(rule.nodes.filter(n => n.type === 'decl').map(d => [d.prop,d.value]));
const promptSelector = ':root .world.world--adventure:where(:not([data-field-ui])) .world__interact-prompt:where(:not([data-portal],[data-return]))';
const gate = amber.nodes.find(n => n.name === 'media' && n.nodes.some(r => r.selector === promptSelector));
assert(gate, 'Normal desktop prompts must work with the hidden touch controls still mounted');
assert.equal(gate.params, '(pointer:fine) and (min-width:761px) and (min-height:541px)');
const prompt = child(gate,promptSelector);
assert.deepEqual(Object.keys(style(prompt)), ['box-shadow']);
const field = child(story,':root .world.world--adventure[data-field-ui][data-panels]');
const rack = child(field,'& .adventure-controls .adventure-controls__actions');
const key = child(rack,'& button');
const held = child(key,'&[aria-pressed=true], &:active');
const face = style(key);
assert.equal(face.position,'relative');
assert.equal(face['border-radius'],'50%');
assert.equal(face.border,'1.5px solid #ffffffba');
assert.equal(face.background,'#fffefad1');
assert.equal(face.color,'var(--story-ink)');
const strike = child(rack,'& .adventure-controls__strike');
assert.equal(style(strike).background,'var(--story-gold)');
assert.equal(style(strike).border,'2px solid transparent');
assert.deepEqual(style(child(strike,'&::after')),{
  content:'""',position:'absolute','pointer-events':'none',inset:'-2px',
  border:'2px solid #fff7dc','border-radius':'inherit',
});
assert.equal(style(child(rack,'& .adventure-controls__jump')).background,'#fffefae6');
assert.equal(style(child(field,'& .adventure-controls .adventure-controls__stick'))['box-shadow'],'var(--story-shadow)');
assert.deepEqual(style(held), {background:'var(--story-gold)','box-shadow':'none'});
assert(!Object.keys(face).some(k => /width|height|margin|padding|pointer|touch|transform|filter|mask|transition|animation/.test(k)));

// If P is the padding capsule, an inset of h paints precisely P minus
// (P + h). Cast the translated pseudo-element back by h, outside its
// own shape only. The new crescent cannot take a pointer from the button.
function checkBevel(rule, h, color) {
  assert.deepEqual(style(child(rule,'&::before')),{
    content:'""', position:'absolute', inset:h+'px 0 -'+h+'px',
    'border-radius':'inherit','pointer-events':'none','box-shadow':'0 -'+h+'px '+color,
  });
}
checkBevel(prompt,1,'#ffeda926');
checkBevel(held,2,'#b7824d70');

function shadows(rule, inks, count) {
  const rows = style(rule)['box-shadow'].split(',').map(layer => {
    const m = /^0 (-?\d+)px 0 (-?\d+)(?:px)? (#[0-9a-f]{6})([0-9a-f]{2})$/.exec(layer.trim());
    assert(m, 'Only non-blurred outer contours allowed here: '+layer);
    const [,dy,spread,ink,opacity] = m;
    assert(inks.includes(ink), ink);
    return { dy:+dy, spread:+spread, ink, opacity:parseInt(opacity,16) };
  });
  assert.equal(rows.length,count);
  assert.deepEqual([...new Set(rows.map(r=>r.ink))],inks);
  return rows;
}
const desktop = shadows(prompt,['#120803'],13);
const touch = shadows(key,['#0c3540','#071934'],15);
for (const s of touch) assert.equal(s.dy, s.ink === '#0c3540' ? 4 : 1);

// Standard normal CDF, Abramowitz & Stegun 26.2.17.
function cdf(x) {
  const t = 1/(1+.2316419*Math.abs(x));
  const e = Math.exp(-x*x/2)/Math.sqrt(2*Math.PI);
  const tail = e*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+1.330274429*t))));
  return x >= 0 ? 1-tail : tail;
}
// Integrate the Gaussian across horizontal strips of a rounded capsule.
// Right cap is centered at zero. A circle has zero straight length.
function profile(radius, length, sigma) {
  const step = 2*radius/160;
  const strips = Array.from({length:160},(_,i) => {
    const y = (i+.5)*step-radius;
    return { y, edge:Math.sqrt(radius*radius-y*y) };
  });
  return (x,y) => {
    let sum = 0;
    for (const strip of strips) {
      const mass = cdf((strip.edge-x)/sigma)-cdf((-length-strip.edge-x)/sigma);
      sum += Math.exp(-.5*((y-strip.y)/sigma)**2)*mass;
    }
    return sum*step/(Math.sqrt(2*Math.PI)*sigma);
  };
}
function compare(contours, sizes, reference) {
  let samples = 0, sum = 0, energy = 0, max = 0;
  for (const [radius,length] of sizes) {
    const original = reference.map(([dy,sigma,opacity]) => ({dy,opacity,blur:profile(radius,length,sigma)}));
    // Include both straight edges and the entire rounded end, then sample
    // out to 24 CSS px from the rim, including the faint outer falloff.
    for (let angle=-95;angle<=95;angle+=5) for (let d=.25;d<=24;d+=.5) {
      const straight = Math.abs(angle)>90;
      const x = straight ? -length/2 : (radius+d)*Math.cos(angle*Math.PI/180);
      const y = straight ? Math.sign(angle)*(radius+d) : (radius+d)*Math.sin(angle*Math.PI/180);
      let expected = 0, actual = 0;
      for (const s of original) expected += (1-expected/255)*s.opacity*s.blur(x,y-s.dy);
      for (const s of contours) {
        const dist = Math.sqrt(Math.max(x,0)**2+(y-s.dy)**2);
        const cover = Math.max(0,Math.min(1,.5+radius+s.spread-dist));
        actual += (1-actual/255)*s.opacity*cover;
      }
      const error = Math.abs(expected-actual);
      max = Math.max(max,error);
      sum += error;
      energy += error*error;
      samples++;
    }
  }
  return {samples,max,mean:sum/samples,rms:Math.sqrt(energy/samples)};
}
const pill = compare(desktop,[[16,60],[18,75],[19,136],[20,90],[22,125],[24,142]],[[4,6,0x42]]);
const action = compare(touch,[23,24,26,27,28,30].map(r=>[r,0]),[[4,8,0x28],[1,2,0x1a]]);
assert(pill.max < 4.6 && pill.mean < .7 && pill.rms < 1.1,JSON.stringify(pill));
assert(action.max < 2 && action.mean < .4 && action.rms < .5,JSON.stringify(action));
console.log(JSON.stringify({status:'PASS',unit:'alpha/255',pill,action}));
