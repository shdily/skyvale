// File names are explicit. New QA entry points cannot silently disappear from the report.
const rows = [];
const words = s => s.trim().split(/\s+/);
const add = (group, names, args = [], options = {}) => {
  for (const name of words(names)) {
    const file = /^(?:qa|verify)-|Qa$/.test(name) ? 'scripts/' + name : 'scripts/qa/' + name;
    rows.push({
      id: name === 'qa-material-stats.py' ? name : name.replace(/\.(py|mjs)$/, ''), file: /\.(py|mjs)$/.test(file) ? file : file + '.mjs',
      group, args, ...options,
    });
  }
};
const report = ['$report'];
const cpu = (names, args, options) => add('cpu', names, args, options);
cpu('adventure-league adventure-migration adventure-progress adventure-story frame-stream render-pass-cpu');
const nameInputs = ['../docs/contracts/names.md', '../README.md', '../README.zh-CN.md'];
cpu('names', [], { inputs: nameInputs, note: 'CPU name audit only. The optional --save path is registered as names.save.' });
cpu('crown-architecture qa-reflection-window district-cache', [], { nodeArgs: ['--experimental-transform-types'] });
cpu('qa-mirror-horizon', ['--world'], { nodeArgs: ['--experimental-transform-types'], timeout: 900 });
cpu('preload-upload pipeline-warmup flutter-cpu');
cpu('duel-partners',['--json','$report']);
cpu('sky-passages flight-dynamics companion-progression street-crowd treasureQa weather-clock-cpu');
cpu('twin-city-campaign', ['--self-test'], { id:'twin-city-campaign.self-test', variantOf:'twin-city-campaign' });
cpu('adventure-campaign', ['--self-test','--json','$report'], {
  id:'adventure-campaign.self-test', variantOf:'adventure-campaign',
});
cpu('world-assembly', ['--check'], {
  id: 'world-assembly.anchors', variantOf: 'world-assembly',
  note: 'Check the injection points in the real WorldPage.tsx without starting a build.',
});
rows.push({
  id: 'verify-contracts', file: '../docs/contracts/verify-contracts.mjs', group: 'cpu', args: [],
  note: 'Check the Web runtime contracts and matching documentation.',
});
cpu('atmosphere-cpu enemy-rigs filtered-light hd-actors hd-companions hd-traveller meadow-root-seating meshpack');
cpu('verify-canopy qa-storm-sea');
cpu('hd-only-gate', ['--cpu-only'], { note: 'Scratch assets only. The full production pack check is hd-only-gate.full.' });
add('build', 'hd-only-gate', [], {
  id: 'hd-only-gate.full', variantOf: 'hd-only-gate', timeout: 1200,
  note: 'Build and validate the isolated bundles and installed production pack.',
});
cpu('battle-flow field-camp league-fusion pet-training ridge-hike world-forecast');
cpu('habitat-rules party-rules pet-battle-rules', report);
cpu('mobile-scale world-frame-metrics.test');
cpu('world-pass-profile.test');
cpu('commons-details companion-return cruise-clearance far-ranges frontier-landmarks grove-tiles high-castle');
cpu('market-town meadow-height meadow-roots meadow-visibility rain-bridge roaming-pets scene-surfaces');
cpu('settlement-streaming settlement-travel terrain-horizon terrain-sectors town-life traveller-rig');
cpu('camp-footing companion-outing gorge-landing hall-studies headland-contact lodge-framing lodge-walk', report);
cpu('phone-gestures phone-sweep portal-groves realm-footings skill-geometry stronghold-mesh stronghold-walk terrain-plane windward-walk', report);
cpu('world-connectivity', ['$report', '--glide', '--destinations'], { timeout: 1200 });
cpu('landmark-stream', ['$dir'], { note: 'Validates live geometry. A byte comparison additionally requires --landmarks.' });
cpu('meadow-field', ['$dist', '$report']);
cpu('scene-index', [], { story: 'study' });
cpu('station-instruments', report, { story: 'study' });
cpu('training-gradient.py', report, { story: 'study', python: ['micrograd.engine'] });
cpu('harbor-planks', report, { story:'legacy', git: ['feb1442:src/world/render/harborTimber.ts'] });
cpu('tide-construction', report, { story:'legacy', git: [
  'tideCrown', 'tideMasonry', 'grottoGarden', 'painterly/cherry', 'dawnHall',
].map(name => '1a0d49e:src/world/render/' + name + '.ts') });
cpu('harbor-planks', ['$report','--current'], {
  id:'harbor-planks.current',variantOf:'harbor-planks',published:'harbor',
  note:'Published Web profile plus independent cold and cached plank cuts.',
});
cpu('tide-construction', ['$report','--current'], {
  id:'tide-construction.current',variantOf:'tide-construction',published:'tide',
  note:'Published architecture, tree locations, current synchronous/incremental equality and queue cancellation.',
});
add('support','tide-construction',[],{
  id:'tide-construction.head',variantOf:'tide-construction',
  note:'Optional art delta report: node scripts/qa/tide-construction.mjs --head-analysis REPORT.json',
});
cpu('gorge-rim-check', ['$probes'], { note: 'Requires world-canyon-dawn numeric ray hits.' });
cpu('quest-snapshot', ['$checkpoint'], { story: 'legacy', note: 'Requires an unmodified pre-victory IndexedDB checkpoint at step 14.' });
const currentSource = {
  inputs: ['index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','src','public',
    'assets/generated','../shared/content','../tools/ossGuard.mjs'],
  python: ['ast','html.parser'], timeout: 1200,
  note: 'In-memory rebuild, two-way file hashes, active scene policy and adventure import graph.',
};
add('build', 'world-source-current', ['$dist','$report','oss'], currentSource);
add('build', 'world-source-current', ['$hd-dist','$report','hd-only'], {
  ...currentSource, id:'world-source-current.hd', variantOf:'world-source-current',
});
add('build', 'world-source-audit', ['$dist', '$report', 'production'], {
  story: 'legacy', inputs: ['pelican-ride.html', 'content'],
  note: 'Historical packaging check expects standalone pages and a web/content tree.',
});
add('support', 'world-test-server world-frame-metrics static-server pet-rounds record-turns world-numeric-meter world-numeric-metrics', [], {
  note: 'Imported helper or persistent server, not a standalone test.',
});
rows.push({
  id:'world-frame-matrix', file:'scripts/world-frame-matrix.mjs', group:'support',args:[],
  note:'Aggregate existing frame reports after the four device/build runs. Also imported by world-frame-metrics.test.',
});
add('support', 'hd-live-probe hd-live-checks world-frame-routes world-frame-meter field-journey-probe field-journey-checks', [], {
  note: 'Imported diagnostics helper, not a standalone test.',
});
add('support', 'district-render-budget', [], {
  note: 'CPU draw and triangle limits exercised by market-town and high-castle.',
});
add('support','world-pass-profile-meter',[],{note:'Imported GPU pass diagnostic helper.'});
add('support','world-pass-profile',[],{
  note:'Manual exclusive GPU diagnostic only. Run world-pass-profile.mjs DIST REPORT.json desktop --frames=90 outside the benchmark.',
});
add('hd','hd-saddle',['--pack','$pack'],{
  nodeArgs:['--single-threaded'],note:'CPU contact, seat, slip and proxy validation using both installed HD levels.',
});

const normal = ['$url', '$dir'];
const play = ['$play-url', '$dir'];
const saved = [...normal, '$save'];
const local = { ECHO_QA_URL: '$url', ECHO_QA_REPORT: '$report' };
const game = (names, args = normal, options) => add('browser', names, args, options);
game('pure-adventure-mode', ['$dist', 'oss'], { note: 'Unseeded entry, network audit and a positive study-mode control.' });
add('hd', 'pure-adventure-mode', ['$hd-dist', 'hd-only'], { id: 'pure-adventure-mode.hd', variantOf: 'pure-adventure-mode' });
add('hd', 'hd-live', ['$hd-dist', '$report', 'desktop'], {
  timeout: 1200, note: 'Exclusive live production HD test using real models. Requires the hd-only build.',
});
game('save-service', []);
game('twin-city-campaign', normal, { timeout:1200 });
game('adventure-campaign', ['--url','$url','--route','full','--json','$report'], {timeout:2700});
game('adventure-campaign', ['--url','$url','--route','fixture','--json','$report'], {
  id:'adventure-campaign.fixture',variantOf:'adventure-campaign',story:'adventure-fixture',timeout:1800,
  note:'Explicit fixture route, separate from the full campaign.',
});
game('field-journey', ['$dist','$report','desktop'], { timeout:1200 });
add('hd', 'field-journey', ['$hd-dist','$report','desktop'], {
  id:'field-journey.hd', variantOf:'field-journey', timeout:1200,
});
game('names', ['--save'], { id: 'names.save', story: 'legacy', inputs: nameInputs });
game('audio-context-probe sanctuary-timing warmup-variants', ['$url', '$report']);
game('approach-stream arrival-timing bridge-hud coat-walk field-motion flight-passages harbor-opening');
game('mission-input mobile-look opening-interrupt passage-ui portrait-hud starter-travel travel-ledger vista-walk winter-walk');
game('portal-cancellation portal-footing portal-frame-race portal-timing');
game('companion-air creek-reflection field-hud habitat-visits lodge-play party-layout party-play', play);
game('phone-budget phone-framing phone-panning phone-resolution phone-stick phone-storage phone-swipe-play phone-viewport', play);
game('phone-motion phone-recovery', [...play, 'chrome']);
game('playtest-hud route-instruments stronghold-play voyage-panels windward-play', play);
game('chart-warps', [...play, 'playtest', '--visit-portals']);
game('field-fusion travel-actions', ['$url']);
game('panel-performance wild-fusion-play', ['$play-url']);
game('gorge-walk grotto-review grove-visibility guardian-review landscape-hud portal-seal sanctuary-hud tide-court-review travel-chart', saved);
game('summoner sanctuary-cold-entry', [], { env: local });
game('sanctuary-traversal', ['dawn-cavern'], { env: { ECHO_QA_URL: '$url', ECHO_TRAVERSAL_OUT: '$dir' } });
game('temple-checkpoint', ['$previous-url', '$url', '$dir']);
game('league-panels.py', ['$dev-port'], { python: ['playwright.sync_api'], note: 'Requires a local Vite development server, not a production preview.' });

// Explicitly opt into teaching pages. An old story that has been replaced
// retains its own assertions and result, separate from the new adventure flow.
const study = (names, args = normal, options = {}) => add('study', names, args, { story: 'study', ...options });
study('chapter-cues chapter-surfaces lesson-room flat-controls map-journey paint-finishes phone-rendering reading-navigation visual-surfaces web-surfaces world-motion');
study('chapter-navigation mentor-prompt qa-applied-practices qa-forgetting', [], { env: local });
study('station-play', ['$dir', '$stations'], { env: { ECHO_QA_URL: '$url' }, timeout: 1500 });
study('training-replay', saved);
study('trial-surfaces', ['$dir']);
const legacy = (names, args, note, options = {}) => add('legacy', names, args, { story: 'legacy', mode: 'study', note, ...options });
legacy('campaign-opening', ['--through-ending'], 'Original teaching campaign, including the former quiz and gate sequence.', { env: local, timeout: 2700 });
legacy('quest-hud', normal, 'Former training and chapter actions on the quest HUD.');
legacy('playtest-paths', play, 'Former partner training panel and knowledge contest.');

const render = (names, args = normal, opts) => add('render', names, args, opts);
rows.push({
  id: 'gorge-probes', group: 'render', file: 'scripts/qa/regression/gorge-probes.mjs',
  args: ['$url', '$report'], internal: true, note: 'Seven geometric ray intersections for gorge-rim-check.',
});
render('air-column', report);
render('world-numeric', ['$dist', '$report', 'desktop'], { timeout: 1200 });
add('hd', 'world-numeric', ['$hd-dist', '$report', 'desktop'], {
  id: 'world-numeric.hd', variantOf: 'world-numeric', timeout: 1200,
});
render('harbor-daylight harbor-rigging meadow-contact return-raster sky-cost world-startup-trace');
render('regional-sky', play);
render('meadow-growth world-culling', ['$play-url']);
render('harbor-shader-pressure', ['$url', '$report']);
render('harbor-wave-texture-load', ['$url', '$dist', '$report']);
render('render-probes', ['verify'], { env: { ECHO_RENDER_URL: '$url', ECHO_RENDER_PROBE: '$report' } });
render('painterly-output', ['$reference', '$report'], { note: 'Requires the licensed v2.2.1 renderer source for a real A/B comparison.' });
render('terrain-atlas', ['$previous-url', '$url', '$dir', '--baked-reference']);
render('world-assembly', ['$instrumented-url', '$dir'], {
  inputs: ['src/world/WorldPage.tsx'],
  note: 'Requires a separate instrumented build from world-assembly.mjs --build dist-assembly.',
});
render('harbor-cpu-profile harbor-draw-probe harbor-frame-cost harbor-gl-probe harbor-material-audit', ['$dist', '$report']);
render('water-variant-check', ['$dist'], { note: 'Tests actual rendering variant selection on two screen sizes.' });
add('performance', 'harbor-performance', ['$url', '$report', '1080p'], { timeout: 900 });
for (const [tier, input, suffix] of [['oss', '$dist', ''], ['hd-only', '$hd-dist', '.hd']]) {
  for (const device of ['desktop', 'touch']) {
    const id = 'world-frame-budget' + suffix + (device === 'touch' ? '.touch' : '');
    add('performance', 'world-frame-budget', [input, '$report', device, '3000', '--build=' + tier, '--baseline', '$baseline-' + device], {
      id, ...(id === 'world-frame-budget' ? {} : { variantOf: 'world-frame-budget' }),
      note: 'Exclusive benchmark against the Wave 0 buffer. No diagnostic mode or reduced threshold.', timeout: 1200,
    });
  }
}

// These entries consume or assert pixels/video. They never receive a placeholder,
// never launch here, and are visible as Review rather than reported as tests passed.
add('material', 'opening-passage field-film skill-strokes sky-lighting storm-light', normal, {
  note: 'Visual stage only. Requires CDP frames, video or canvas image data.',
});
add('material', 'atelier-review.py compare-1080.py contact-sheet-1080.py crop-1080.py ecology-details.py expedition-review.py', [], {
  note: 'Offline image or presentation material for visual review.',
});
add('material', 'gorge-compare.py grotto-pixels.py journey-review.py meadow-parity.py microblocks.py object_boxes.py panel-review.py review-triptychs.py route-map.py sky-layers.py', [], {
  note: 'Offline analysis of previously captured material.',
});
add('material', 'qa-contact-sheet.py qa-material-stats.py qa-material-stats.mjs', [], { note: 'Offline image sheet or image-statistics tool.' });

// Cover materially different user paths while retaining one inventory entry per file.
const variant = (base, suffix, args) => {
  const job = rows.find(r => r.id === base);
  rows.push({ ...job, id: base + '.' + suffix, args, variantOf: base });
};
for (const id of ['waterfall-grotto', 'mirror-illusion', 'tide-echo-ruins']) variant('sanctuary-traversal', id, [id]);
for (const mode of ['fresh', 'legacy', 'fusion', 'flight']) variant('party-play', mode, [...normal, '844', mode]);
variant('habitat-visits', 'normal', [...normal, 'normal']);
variant('chart-warps', 'legacy', [...normal, 'legacy']);
variant('flight-passages', 'playtest', [...play, 'desktop']);
for (const name of ['phone-motion', 'phone-recovery', 'phone-viewport']) variant(name, 'webkit', [...play, 'webkit']);
variant('chapter-surfaces', 'players', [...normal, 'players']);
variant('flat-controls', 'actions', [...normal, '--actions']);
variant('quest-hud', 'actions', [...normal, '--actions']);
variant('world-numeric', 'touch', ['$dist', '$report', 'touch']);
variant('world-numeric.hd', 'touch', ['$hd-dist', '$report', 'touch']);
variant('hd-live', 'touch', ['$hd-dist', '$report', 'touch']);
variant('field-journey', 'touch', ['$dist','$report','touch']);
variant('field-journey.hd', 'touch', ['$hd-dist','$report','touch']);
variant('qa-storm-sea', 'desktop', ['--desktop']);
export const manifest = rows;
