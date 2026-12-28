"""Run from the repo root. python -B scripts/qa/training-gradient.py OUT [BEFORE]"""
import json
import math
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path('基座架构/micrograd').resolve()))
from micrograd.engine import Value

source = r"""
// Mirror the Vite TypeScript import resolution in this standalone Node check.
import { build } from 'esbuild';
const {outputFiles} = await build({
  entryPoints: ['./src/world/learning/companionTraining.ts'], bundle: true,
  platform: 'node', format: 'esm', target: 'es2022', write: false, logLevel: 'error'
});
const { TRAINING_DATASETS, TRAINING_FAMILIES, simulateCompanionTraining } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const cases=[];
for(const family of Object.keys(TRAINING_FAMILIES))
  for(const {id: datasetId} of TRAINING_DATASETS)
    for(const [batchSize,learningRate,l2,earlyStop] of [
      [2,.02,0,false],[4,.32,.05,true],[8,.32,0,true],[16,1.6,1.2,false],[16,.62,.3,true]
    ]){
      const settings={datasetId,learningRate,batchSize,l2,earlyStop};
      const access={training:true,data:true,evaluation:true,regularization:true};
      const preview=simulateCompanionTraining(settings,access,family,'validation');
      const committed=simulateCompanionTraining(settings,access,family,'independent');
      if(JSON.stringify(preview.updates)!==JSON.stringify(committed.updates)
        || JSON.stringify(preview.series)!==JSON.stringify(committed.series))throw Error('Assessment leaked into training');
      cases.push({family,settings,series:preview.series,preview:preview.summary,committed:committed.summary,updates:preview.updates});
    }
process.stdout.write(JSON.stringify(cases));
"""
cases = json.loads(subprocess.check_output(['node', '--input-type=module', '-'], input=source.encode()))
assert len(cases) == 90
prior = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8-sig")) if len(sys.argv) > 2 else None
if prior is not None:
    assert [{k:v for k,v in case.items() if k != 'updates'} for case in cases] == prior
report = {'cases': len(cases), 'comparedBaseline': prior is not None, 'steps': 0, 'maxDelta': 0.0,
          'families': sorted(set(c['family'] for c in cases)), 'maxWeightDelta': 0.0}
for case in cases:
    settings, updates = case['settings'], case['updates']
    previous = [0, 0, 0]
    losses = case['series'][1]['values']
    assert len(losses) == len(updates) + 1
    chosen = losses.index(min(losses)) if settings['earlyStop'] else len(updates)
    for split in ('preview', 'committed'):
        assert case[split]['chosenStep'] == chosen
        assert case[split]['validationLoss'] == losses[chosen]
        assert case[split]['trainLoss'] == case['series'][0]['values'][chosen]
    for update in updates:
        assert update['before'] == previous
        w = [Value(x) for x in previous]
        batch = update['batch']
        assert len(batch) == settings['batchSize']
        # Independent autodiff of batch MSE plus L2 on the two features only.
        errors = []
        for row in batch:
            x, y, bias = row['features']
            assert bias == 1 and row['label'] in (-1, 1)
            errors.append((w[0]*x + w[1]*y + w[2] - row['label'])**2)
        objective = sum(errors) / len(errors) + settings['l2'] * (w[0]**2 + w[1]**2)
        objective.backward()
        for i, weight in enumerate(w):
            diff = abs(weight.grad - update['gradient'][i])
            assert math.isfinite(diff) and diff < 1e-10
            delta = abs(weight.data - settings['learningRate']*weight.grad - update['after'][i])
            assert math.isfinite(delta) and delta < 1e-10
            report['maxDelta'] = max(diff, report['maxDelta'])
            report['maxWeightDelta'] = max(delta, report['maxWeightDelta'])
        report['steps'] += 1
        previous = update['after']
Path(sys.argv[1]).write_text(json.dumps(report, indent=2), encoding='utf8')
print(report)
