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
cpu('adventure-league adventure-migration save-opaque-roundtrip adventure-progress adventure-story frame-stream render-pass-cpu sun-cascades');
cpu('phone-pace device-perf menu-tap-events phone-lan preview-wild open-playtest meadow-batch phone-light-path roaming-warmup',[],{nodeArgs:['--single-threaded']});
cpu('festival-jump rose-palace pink-rules',[],{nodeArgs:['--single-threaded']});
cpu('pink-frame',['--self-test'],{nodeArgs:['--single-threaded']});
cpu('field-traveller',['--oss'],{nodeArgs:['--single-threaded']});
add('hd','field-traveller',['--pack','$pack'],{id:'field-traveller.pack',variantOf:'field-traveller',nodeArgs:['--single-threaded']});
add('hd','hd-creature-motion companion-ground-motion traveller-continuity hd-boss-continuity hd-packed-motion hd-portrait',['--pack','$pack'],{nodeArgs:['--single-threaded']});
const nameInputs = ['../docs/contracts/names.md', '../README.md', '../README.zh-CN.md'];
cpu('names', [], { inputs: nameInputs, note: 'CPU name audit only. The optional --save path is registered as names.save.' });
cpu('player-copy', [], { inputs: [...nameInputs, '../docs/world-walks.zh-CN.md', '../docs/progress', '../docs/showcase'] });
cpu('companion-sightlines city-citrus sky-capital-meadow', [], { nodeArgs:['--single-threaded'] });
add('hd','companion-sightlines',['--pack','$pack'],{
  id:'companion-sightlines.pack',variantOf:'companion-sightlines',nodeArgs:['--single-threaded'],
});
cpu('pipeline-deadline', [], { nodeArgs: ['--single-threaded', '--experimental-transform-types'] });
cpu('sky-trail-visits sky-trail-beacons field-footing battle-copy', [], { nodeArgs: ['--single-threaded'] });
cpu('sky-trail-live', ['--self-test'], { id:'sky-trail-live.self-test', variantOf:'sky-trail-live', nodeArgs:['--single-threaded'] });
cpu('crown-architecture qa-reflection-window district-cache qa-dual-clip qa-creek-window qa-water-cost', [], { nodeArgs: ['--experimental-transform-types'] });
cpu('qa-mirror-horizon', ['--world'], { nodeArgs: ['--experimental-transform-types'], timeout: 900 });
cpu('preload-upload pipeline-warmup flutter-cpu chart-preparation hd-detail-transition prompt-shadow field-prompt-shadow');
add('support','harbor-stone',[],{note:'Replays the ungraded ridge and arch bevel reference geometry.'});
add('support','raster-plate',[],{note:'Shared PNG encoder for static HUD masks.'});
cpu('tide-root-seat program-lifetime-cpu wild-marker-art supply-loop harbor-faults street-update-cost ridge-boughs sky-wind-route meadow-wild',[],{nodeArgs:['--single-threaded']});
cpu('island-sky wind-clouds pavilion-joinery sanctum-windows south-faults wild-waterline', [], {nodeArgs:['--single-threaded']});
cpu('gesture-camera', ['--pillar'], {id:'gesture-camera.pillar', variantOf:'gesture-camera', nodeArgs:['--single-threaded']});
add('hd','gesture-camera',['--pack','$pack','--pillar'],{
  id:'gesture-camera.pillar.hd',variantOf:'gesture-camera',nodeArgs:['--single-threaded'],
});
cpu('supply-live',['--self-test','--json','$report'],{id:'supply-live.self-test',variantOf:'supply-live',nodeArgs:['--single-threaded']});
cpu('passage-art-live',['--self-test','--json','$report'],{id:'passage-art-live.self-test',variantOf:'passage-art-live',nodeArgs:['--single-threaded']});
cpu('medicine-trip-live',['--self-test','--json','$report'],{id:'medicine-trip-live.self-test',variantOf:'medicine-trip-live',nodeArgs:['--single-threaded']});
cpu('pure-adventure-mode',['--self-test'],{id:'pure-adventure-mode.self-test',variantOf:'pure-adventure-mode',nodeArgs:['--single-threaded']});
cpu('entry-footing harbor-intervals',[],{nodeArgs:['--single-threaded','--experimental-transform-types']});
for (const compact of [false, true]) {
  for (const motion of [false, true]) {
    const id = ['arrival-camera',...(compact ? ['compact'] : []),...(motion ? ['motion'] : [])].join('.');
    cpu('arrival-camera',['--strict',...(compact ? ['--compact'] : []),...(motion ? ['--motion'] : [])],{
      ...(id === 'arrival-camera' ? {} : {id,variantOf:'arrival-camera'}), nodeArgs:['--single-threaded'],
    });
  }
}
cpu('outdoor-matrices', ['--field']);
cpu('audio-startup-cpu');
cpu('world-numeric-metrics.test',[],{nodeArgs:['--single-threaded']});
cpu('world-startup terrain-geometry',[],{nodeArgs:['--experimental-transform-types']});
cpu('gorge-rims-cpu commons-assembly-cpu full-detail-mobile');
cpu('paving-joints snow-lanterns lodge-window harbor-beams',[],{nodeArgs:['--single-threaded','--experimental-transform-types']});
cpu('meshpack-clean market-templates court-builder shadow-casters static-batches-mirror ocular-pack-safety skin-patch oss-fighter-motion',[],{nodeArgs:['--single-threaded']});
cpu('harbor-ranges', ['$atlas','--expect-landmarks=graded'], { nodeArgs: ['--experimental-transform-types'] });
cpu('harbor-ranges', ['$atlas','--compact','--expect-landmarks=graded'],{
  id:'harbor-ranges.compact',variantOf:'harbor-ranges',nodeArgs:['--experimental-transform-types'],
});
for (const compact of [false, true]) {
  cpu('harbor-ranges', ['$atlas', '--warm', '--expect-landmarks=graded', ...(compact ? ['--compact'] : [])], {
    id: compact ? 'harbor-ranges.warm.compact' : 'harbor-ranges.warm', variantOf:'harbor-ranges',
    nodeArgs:['--experimental-transform-types'],
  });
}
cpu('grove-culling-cpu', ['$atlas']);
cpu('harbor-assembly',['--expect-landmarks=graded'],{nodeArgs:['--experimental-transform-types']});
cpu('frontier-assembly grove-assembly-cpu mirror-startup shared-range-bounds pipeline-variants meadow-warmup',[],{nodeArgs:['--experimental-transform-types']});
cpu('settlement-residents wild-healing', [], { nodeArgs: ['--single-threaded'] });
cpu('partner-contact partner-surface partner-reach-visibility visiting-partner-contact', [], { nodeArgs: ['--single-threaded'] });
add('hd', 'partner-surface', ['--pack', '$pack'], {
  id: 'partner-surface.pack', variantOf: 'partner-surface', nodeArgs: ['--single-threaded'],
});
add('hd', 'visiting-partner-contact', ['$pack'], {
  id: 'visiting-partner-contact.pack', variantOf: 'visiting-partner-contact', nodeArgs: ['--single-threaded'],
});
for (const check of ['pivot','biped']) {
  add('hd', 'visiting-partner-contact', ['$pack','--'+check], {
    id: 'visiting-partner-contact.'+check, variantOf: 'visiting-partner-contact', nodeArgs: ['--single-threaded'],
  });
}
cpu('duel-partners',['--json','$report']);
cpu('hd-basis hd-live-textures-cpu');
cpu('partner-care-live',['--self-test','--json','$report'],{
  id:'partner-care-live.self-test',variantOf:'partner-care-live',
});
cpu('partner-actions-live',['--self-test','--json','$report'],{
  id:'partner-actions-live.self-test',variantOf:'partner-actions-live',
});
const historyEnv = {GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1'};
cpu('painterly-current',['$reference','$report','--cpu-only'],{
  id:'painterly-current.cpu',variantOf:'painterly-current',
  note:'CPU only. Validate weather, film and meadow contracts without WebGL.',
});
cpu('painterly-port',['$reference','--cpu-only'],{
  id:'painterly-port.cpu',variantOf:'painterly-port',story:'legacy',env:historyEnv,
  inputs:['scripts/qa/painterly-output.mjs'],note:'Original port source and weather only. WebGL remains untested.',
});
cpu('sky-passages flight-dynamics companion-progression street-crowd treasureQa treasure-loop weather-clock-cpu');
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
// Geometry and fixture checks only. The review command needs explicit GPU authorization.
rows.push(
  { id: 'final-review', file: 'scripts/final-review.mjs', group: 'cpu', args: ['plan'] },
  { id: 'final-review-probe', file: 'scripts/final-review-probe.mjs', group: 'cpu', args: ['--self-test'] },
);
for (const part of ['capture.mjs', 'evidence.mjs', 'shots.mjs', 'sheet.py']) {
  rows.push({ id: 'final-review-' + part.split('.')[0], file: 'scripts/final-review-' + part,
    group: 'support', args: [], note: 'Used by the authorized final review.' });
}
cpu('atmosphere-cpu enemy-rigs filtered-light hd-actors hd-companions hd-traveller meadow-root-seating meshpack');
cpu('npc-scale rose-clouds sky-whale secret-journal secret-sites secret-world secret-games secret-celebration hd-texture-lifetime city-lindens lake-profiles',[],{nodeArgs:['--single-threaded']});
cpu('partner-camera',['--hd-pier'],{id:'partner-camera.hd-pier',variantOf:'partner-camera',nodeArgs:['--single-threaded']});
cpu('guest-live',['--self-test','--json','$report'],{id:'guest-live.self-test',variantOf:'guest-live',nodeArgs:['--single-threaded']});
cpu('secret-live',['--self-test','--json','$report'],{id:'secret-live.self-test',variantOf:'secret-live',nodeArgs:['--single-threaded']});
cpu('wayside-live',['--self-test','--json','$report'],{id:'wayside-live.self-test',variantOf:'wayside-live',nodeArgs:['--single-threaded']});
cpu('region-palette',['--self-test','--json','$report'],{id:'region-palette.self-test',variantOf:'region-palette',nodeArgs:['--single-threaded']});
cpu('secret-world',['--terrain'],{id:'secret-world.terrain',variantOf:'secret-world',nodeArgs:['--single-threaded']});
cpu('action-panels post-edge-path cliff-strata merchant-stalls action-moves action-ai action-engine action-fighters action-hud action-effects touch-capture mobile-settings sky-capital-travel sky-capital-route wild-overlap gesture-camera battle-medicines merchant-economy dialog-finish item-art adventure-entry festival-exchange treasure-economy town-daily daily-quests spruce-sprays meadow-daylight meadow-spikes lake-falls field-gesture visiting-shore partner-camera citizen-greetings royal-craft dex-counts hillside-craft lodge-craft park-craft townhouse-craft partner-signal partner-call companion-space cloud-lighting field-size field-encounters field-frequencies harbour-saddle dusk-palette meadow-snow-light expanded-dex shore-effects shore-partner region-species highland-forms training-and-park gesture-interruption battle-retry weather-mist-cpu evolution-adventure hd-escort-transitions', [], {
  nodeArgs: ['--single-threaded', '--v8-pool-size=1'],
});
cpu('wandering-friends forage-sites', ['--terrain'], { nodeArgs: ['--single-threaded', '--v8-pool-size=1'] });
cpu('merchant-economy', ['--playtest'], { id: 'merchant-economy.playtest', variantOf:'merchant-economy', nodeArgs: ['--single-threaded'] });
cpu('wind-crags lake-habitat flight-lens dune-light harbor-grain action-courts cavern-stone landmark-light village-relief meadow-mask meadow-frost roaming-gaps street-stride cliff-flocks cliff-routes sunset-maple stone-survey tree-shapes tide-markers polar-corridors amber-tree cut-stone-bevel city-leaf-normals lodge-inlays royal-west-walls market-bridge field-tracks conversation-camera interaction-return mirror-stone facade-visibility royal-lily portal-stone terrace-verge sky-arrival grove-roots market-goods south-shallows frontier-light camp-cloth wind-rails crown-hall roaming-coat sky-palace sky-grove sky-capital-craft stronghold-scale lake-landing market-craft market-shell polar-firs silk-cherry silk-pagoda elder-floor royal-paving meadow-earth creek-overlap camp-stonework street-margins lakehouses-craft', [], { nodeArgs: ['--single-threaded', '--experimental-transform-types'] });
cpu('royal-surface meadow-pass-cache qa-storm-coast', [], { nodeArgs: ['--experimental-transform-types'] });
cpu('qa-storm-coast', ['--compact'], {
  id: 'qa-storm-coast.compact', variantOf: 'qa-storm-coast', nodeArgs: ['--experimental-transform-types'],
});
cpu('outdoor-matrices', ['--crossings'], {
  id: 'outdoor-matrices.crossings', variantOf: 'outdoor-matrices', nodeArgs: ['--single-threaded'],
});
for (const id of ['visiting-shore', 'shore-partner', 'partner-signal', 'partner-call', 'hd-escort-transitions', 'hd-traveller']) {
  add('hd', id, ['--pack', '$pack'], { id: id + '.pack', variantOf: id, nodeArgs: ['--single-threaded'] });
}
add('support', 'grove-range-proof', [], { note: 'Range coverage assertions imported by grove-culling-cpu.' });
cpu('verify-canopy qa-storm-sea');
cpu('verify-world-walks',[],{nodeArgs:['--single-threaded','--experimental-transform-types']});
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
cpu('trail-spacing trail-vignettes quay-footing');
cpu('market-town meadow-height meadow-roots meadow-visibility rain-bridge roaming-pets scene-surfaces');
cpu('settlement-streaming settlement-travel terrain-horizon terrain-sectors town-life traveller-rig');
cpu('camp-footing companion-outing gorge-landing hall-studies headland-contact lodge-framing lodge-walk', report);
cpu('phone-gestures phone-sweep portal-groves realm-footings skill-geometry stronghold-mesh stronghold-walk terrain-plane windward-walk', report);
cpu('world-connectivity', ['$report', '--glide', '--destinations'], { timeout: 1200 });
cpu('landmark-stream', ['$dir'], { note: 'Validates live geometry. A byte comparison additionally requires --landmarks.' });
cpu('meadow-field', ['$dist', '$report']);
cpu('meadow-harbor', ['$atlas'], {nodeArgs:['--single-threaded']});
cpu('meadow-cap', ['$atlas']);
cpu('meadow-cap', ['$atlas','--compact'],{id:'meadow-cap.compact',variantOf:'meadow-cap'});
cpu('scene-index',[]);
cpu('harbor-planks', report, { story:'legacy', env:historyEnv, git: ['feb1442:src/world/render/harborTimber.ts'] });
cpu('tide-construction', report, { story:'legacy', env:historyEnv, git: [
  'tideCrown', 'tideMasonry', 'grottoGarden', 'painterly/cherry', 'dawnHall',
].map(name => '1a0d49e:src/world/render/' + name + '.ts') });
cpu('harbor-planks', ['$report','--current'], {
  id:'harbor-planks.current',variantOf:'harbor-planks',published:'harbor',
  note:'Published Web profile plus independent cold and cached plank cuts.',
});
cpu('tide-construction-current', ['$report','--current'], {
  id:'tide-construction.current',variantOf:'tide-construction',published:'tide',
  note:'Published architecture, tree locations, current synchronous/incremental equality and queue cancellation.',
});
add('support','tide-construction-current',[],{
  id:'tide-construction.head',variantOf:'tide-construction',
  note:'Optional art delta report: node scripts/qa/tide-construction-current.mjs --head-analysis REPORT.json',
});
cpu('gorge-rim-check', ['$probes'], { note: 'Requires world-canyon-dawn numeric ray hits.' });
cpu('quest-snapshot', ['$checkpoint'], { story: 'legacy', note: 'Requires an unmodified pre-victory IndexedDB checkpoint at step 14.' });
const currentSource = {
  inputs: ['index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','src','public',
    'assets/generated','../tools/ossGuard.mjs'],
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
add('support', 'hd-live-probe hd-live-checks hd-live-lods world-frame-routes world-frame-meter field-journey-probe field-journey-checks', [], {
  note: 'Imported diagnostics helper, not a standalone test.',
});
add('support', 'district-render-budget', [], {
  note: 'CPU draw and triangle limits exercised by market-town and high-castle.',
});
add('support','adventure-save',[],{note:'Read-only committed IndexedDB checkpoint for adventure and flight.'});
add('support','action-campaign',[],{note:'Simulates held actions, movement, dodge, skill and party switch on the live battle HUD.'});
add('support','portal-progress',[],{note:'Adventure gate prerequisites for portal tests.'});
add('support','wild-strategy',[],{note:'Battle decisions exercised by wild-healing and wild-fusion-play.'});
add('support','horizon-cost',[],{note:'CPU profile against an explicit baseline source tree and height field.'});
add('support','route-bottlenecks',[],{note:'Offline frame attribution tool for the four world-frame-budget reports.'});
add('support','world-pass-profile-meter',[],{note:'Imported GPU pass diagnostic helper.'});
add('support','painterly-probe partner-actions-probe',[],{note:'WebGL measurements imported by the corresponding scene tests.'});
add('support','world-pass-profile',[],{
  note:'Manual exclusive GPU diagnostic only. Run world-pass-profile.mjs DIST REPORT.json desktop --frames=90 outside the benchmark.',
});
add('hd','hd-outfit-clearance',['--pack','$pack','--case','partner','--check'],{
  nodeArgs:['--single-threaded'],note:'Actual independent hand contact and costume hem clearance.',
});
add('hd','hd-outfit-clearance',['--pack','$pack','--case','ride','--check'],{
  id:'hd-outfit-clearance.ride',variantOf:'hd-outfit-clearance',nodeArgs:['--single-threaded'],
});
add('hd','partner-handover',['--pack','$pack'],{
  nodeArgs:['--single-threaded'],note:'Continuous posture across changes between two partner actions.',
});
add('hd','hd-support',['--pack','$pack','--atlas','$atlas'],{
  nodeArgs:['--single-threaded'],note:'CPU checks for world-space ground support on stage and at habitats.',
});
add('hd','ride-seat-cpu',['--pack','$pack','--all'],{
  nodeArgs:['--single-threaded'],note:'All installed traveller and flying companion pairs, LOD transitions and dismounts.',
});
add('hd','hd-saddle',['--pack','$pack'],{
  nodeArgs:['--single-threaded'],note:'CPU contact, seat, slip and proxy validation using both installed HD levels.',
});
add('hd','phone-hd-lan',['$hd-dist','$report'],{
  nodeArgs:['--single-threaded'],note:'Browser integrity checks for the isolated HTTP phone preview.',
});
add('hd','hd-cornea',['$pack','$report'],{
  nodeArgs:['--single-threaded'], note:'WebGL2 eye chart, aperture and gaze test on both detail levels.',
});
add('hd','hd-live-textures-cpu',['$pack'],{
  id:'hd-live-textures-cpu.pack',variantOf:'hd-live-textures-cpu',nodeArgs:['--single-threaded'],
  note:'CPU validation of GLB metadata for the real HD pack. No image payloads or GPU.',
});

const normal = ['$url', '$dir'];
const play = ['$play-url', '$dir'];
const saved = [...normal, '$save'];
const local = { ECHO_QA_URL: '$url', ECHO_QA_REPORT: '$report' };
const game = (names, args = normal, options) => add('browser', names, args, options);
game('pure-adventure-mode',['$dist','oss'],{ timeout:900,
  note:'Bare URL and old bookmarks enter the game with no additional application downloads.' });
add('hd','pure-adventure-mode',['$hd-dist','hd-only'],{
  id:'pure-adventure-mode.hd',variantOf:'pure-adventure-mode',timeout:900,
});
add('hd', 'hd-live', ['$hd-dist', '$report', 'desktop'], {
  timeout: 1200, note: 'Exclusive live production HD test using real models. Requires the hd-only build.',
});
add('hd', 'hd-live', ['$hd-dist', '$report', 'desktop', '--lods'], {
  id: 'hd-live.lods', variantOf: 'hd-live', timeout: 1500,
  note: 'Require both settled detail levels of every installed actor in the main view.',
});
game('save-service', []);
game('twin-city-campaign', normal, { timeout:1200 });
game('adventure-campaign', ['--url','$url','--route','full','--json','$report','--states','$dir'], {timeout:2700});
game('adventure-campaign', ['--url','$url','--route','fixture','--json','$report'], {
  id:'adventure-campaign.fixture',variantOf:'adventure-campaign',story:'adventure-fixture',timeout:1800,
  note:'Explicit fixture route, separate from the full campaign.',
});
game('field-journey', ['$dist','$report','desktop'], { timeout:1200 });
game('action-touch-live',['$url','$dir','iphone,android','oss'],{timeout:900});
game('air-sprint-touch',['$dist','$report','oss'],{timeout:900});
add('hd','air-sprint-touch',['$hd-dist','$report','hd-only'],{
  id:'air-sprint-touch.hd',variantOf:'air-sprint-touch',timeout:900,
});
game('wayside-live',['--url','$url','--json','$report'],{timeout:480});
game('supply-live',['--url','$url','--json','$report'],{timeout:600});
game('passage-art-live',['--url','$url','--json','$report'],{timeout:600});
game('medicine-trip-live',['--url','$url','--json','$report'],{timeout:600});
game('region-palette',['--url','$url','--json','$report'],{timeout:1200});
game('sky-trail-live', ['--url','$url','--json','$report'], {timeout:900});
game('phone-dual-touch', ['$url'], {timeout:600});
game('phone-icon-response', ['$play-url','$report','iphone'], {timeout:480});
game('phone-icon-webkit', ['$play-url','$report','webkit'], {timeout:240});
game('phone-free-play', ['$play-url','$report','iphone','all'], {timeout:900});
game('pink-episode',['$play-url','$report','iphone','full'],{timeout:900});
game('league-ladder-live',['--url','$url','--json','$report'],{
  story:'adventure-fixture',timeout:1800,note:'Trained party with empty badge wall. All league victories are played in the UI.',
});
for(const name of ['sky-journey-live','secret-live','merchant-live','guest-live']){
  game(name,['--url','$url','--json','$report'],{timeout:900});
}
game('partner-care-live',['$dist','$report','both','oss'],{timeout:900});
add('hd','partner-care-live',['$hd-dist','$report','both','hd-only'],{
  id:'partner-care-live.hd',variantOf:'partner-care-live',timeout:900,
});
game('partner-scene-live',['$dist','$report','both','oss'],{timeout:900});
add('hd','partner-scene-live',['$hd-dist','$report','both','hd-only'],{
  id:'partner-scene-live.hd',variantOf:'partner-scene-live',timeout:900,
});
game('partner-actions-live',['$dist','$report','desktop'],{timeout:480});
add('hd','partner-actions-live',['$hd-dist','$report','desktop'],{
  id:'partner-actions-live.hd',variantOf:'partner-actions-live',timeout:480,
});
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
game('checkpoint-recovery', ['$previous-url','$url','$dir'], {
  timeout:900,note:'Use 55cd960 at previous-url. Separates a real old save from two old-coordinate fixtures.',
});
cpu('checkpoint-recovery',['--self-test'],{
  id:'checkpoint-recovery.cpu',variantOf:'checkpoint-recovery',nodeArgs:['--single-threaded'],
});
game('league-panels.py', ['$dev-port'], { python: ['playwright.sync_api'], note: 'Requires a local Vite development server, not a production preview.' });

// These routes exercise game controls, the local map and scene materials.
game('map-journey paint-finishes phone-rendering visual-surfaces world-motion');
game('chapter-navigation mentor-prompt', [], { env: local });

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
cpu('harbor-wave-current', ['$dist','$report'],{nodeArgs:['--single-threaded','--v8-pool-size=1']});
cpu('harbor-wave-current', ['$hd-dist','$report'],{
  id:'harbor-wave-current.hd',variantOf:'harbor-wave-current',nodeArgs:['--single-threaded','--v8-pool-size=1'],
});
render('harbor-wave-texture-load', ['$url', '$dist', '$report'],{
  note:'Original 4K packet upload. Use a separate OSS build prepared with scripts/materials/prepare_wave_fixture.py.',
});
render('render-probes', ['verify'], { env: { ECHO_RENDER_URL: '$url', ECHO_RENDER_PROBE: '$report' } });
render('painterly-output', ['$reference', '$report'], {
  story:'legacy',note:'Original pixel equality assertions against the working renderer and licensed v2.2.1 reference.',
});
render('painterly-current',['$reference','$report'],{
  nodeArgs:['--single-threaded'],timeout:90,note:'Current palette and WebGL vs independent CPU calculation.',
});
render('painterly-port',['$reference','$report'],{
  nodeArgs:['--single-threaded'],timeout:90,story:'legacy',env:historyEnv,inputs:['scripts/qa/painterly-output.mjs'],
  note:'Historical port at ab5ea05 only. Uses original comparison assertions.',
});
render('terrain-atlas', ['$previous-url', '$url', '$dir', '--baked-reference']);
cpu('terrain-atlas-current',['$atlas','$report'],{nodeArgs:['--single-threaded','--v8-pool-size=1'],timeout:600});
render('terrain-atlas',['--current-proof','$url','$dir','$atlas'],{
  id:'terrain-atlas.current',variantOf:'terrain-atlas',inputs:['scripts/qa/terrain-atlas-current.mjs'],timeout:900,
});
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
add('material', 'compare-1080.py contact-sheet-1080.py crop-1080.py ecology-details.py expedition-review.py', [], {
  note: 'Offline image or presentation material for visual review.',
});
add('material', 'gorge-compare.py grotto-pixels.py journey-review.py meadow-parity.py microblocks.py object_boxes.py review-triptychs.py route-map.py sky-layers.py', [], {
  note: 'Offline analysis of previously captured material.',
});
add('material', 'qa-contact-sheet.py qa-material-stats.py qa-material-stats.mjs', [], { note: 'Offline image sheet or image-statistics tool.' });

// Cover materially different user paths while retaining one inventory entry per file.
const variant = (base, suffix, args) => {
  const job = rows.find(r => r.id === base);
  rows.push({ ...job, id: base + '.' + suffix, args, variantOf: base });
};
for (const id of ['waterfall-grotto', 'mirror-illusion', 'tide-echo-ruins']) variant('sanctuary-traversal', id, [id]);
variant('grotto-review', 'dawn', [...saved, 'dawn-cavern']);
variant('landscape-hud', 'remap', [...saved, '--remap']);
for (const mode of ['fresh', 'legacy', 'fusion', 'flight']) variant('party-play', mode, [...normal, '844', mode]);
variant('habitat-visits', 'normal', [...normal, 'normal']);
variant('chart-warps', 'legacy', [...normal, 'legacy']);
variant('chart-warps','all-playtest',[...play,'playtest']);
variant('phone-icon-response','android',['$play-url','$report','android']);
variant('phone-icon-response','fallback',['$play-url','$report','iphone','--vector-fallback']);
variant('phone-free-play','room',['$play-url','$report','iphone','room']);
variant('phone-free-play','webkit',['$play-url','$report','webkit']);
variant('phone-free-play','small',['$play-url','$report','small']);
variant('phone-free-play','android',['$play-url','$report','android']);
variant('pink-episode','switch',['$play-url','$report','iphone','switch']);
variant('pink-episode','adventure',['$url','$report','small','adventure']);
variant('pink-episode','portrait',['$play-url','$report','portrait','story']);
variant('pink-episode','webkit',['$play-url','$report','webkit','story']);
variant('flight-passages', 'playtest', [...play, 'desktop']);
for (const name of ['phone-motion', 'phone-recovery', 'phone-viewport']) variant(name, 'webkit', [...play, 'webkit']);

variant('world-numeric', 'touch', ['$dist', '$report', 'touch']);
variant('world-numeric.hd', 'touch', ['$hd-dist', '$report', 'touch']);
variant('wayside-live','touch',['--url','$url','--touch','--json','$report']);
variant('supply-live','touch',['--url','$url','--touch','--json','$report']);
variant('passage-art-live','touch',['--url','$url','--touch','--json','$report']);
variant('medicine-trip-live','touch',['--url','$url','--touch','--json','$report']);
variant('region-palette', 'touch', ['--url','$url','--touch','--json','$report']);
variant('sky-trail-live','touch',['--url','$url','--touch','--json','$report']);
variant('hd-live', 'touch', ['$hd-dist', '$report', 'touch']);
for(const name of ['sky-journey-live','secret-live','merchant-live','guest-live']){
  variant(name,'touch',['--url','$url','--touch','--json','$report']);
}
variant('field-journey', 'touch', ['$dist','$report','touch']);
variant('field-journey.hd', 'touch', ['$hd-dist','$report','touch']);
variant('partner-actions-live','touch',['$dist','$report','touch']);
variant('partner-actions-live.hd','touch',['$hd-dist','$report','touch']);
variant('qa-storm-sea', 'desktop', ['--desktop']);
export const manifest = rows;
