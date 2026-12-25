"""Read-only diagnostic for matched PNGs. Thresholds are screening aids, not art approval."""
import argparse
from pathlib import Path
from PIL import Image
import json,numpy as np
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("before",type=Path)
parser.add_argument("after",type=Path)
parser.add_argument('--realm',choices=['grotto','dawn','gorge'],default='grotto')
args=parser.parse_args()
old,root=args.before,args.after
def probe(path):
    a=np.array(Image.open(path).convert('RGB'))
    assert a.shape==(1080,1920,3)
    luma=a.astype('f')@np.array([.2126,.7152,.0722],dtype='f')
    dark=(a.max(2)<=8)
    # Single-pixel voids in much lighter surroundings, with a full ring of neighbours.
    pin=dark[1:-1,1:-1].copy()
    for y in range(3):
        for x in range(3):
            if (y,x)!=(1,1):
                pin &= luma[y:1078+y,x:1918+x]>75
    return dict(pinhole=int(pin.sum()), RGBmaxLE8=int(dark.sum()), RGBminGE245=int((a.min(2)>=245).sum()), lumaP05P50P95=[float(f'{x:.1f}') for x in np.percentile(luma,[5,50,95])])
rows={}
views = {'grotto':['*grotto*'],'dawn':['dawn-*','*cavern*'],
         'gorge':['gorge-*','world-canyon-*','world-arch-basin']}[args.realm]
if args.realm=='gorge':
    # With ECHO_REVIEW_GORGE=1 the report includes a digest of each rendered
    # waterfall/pool mesh (index and every attribute), plus scene ray hits.
    def captures(folder):
        return json.loads((folder/'gorge-probes.json').read_text(encoding='utf-8'))
    a,b=captures(old),captures(root)
    water={}
    for name in [k for k,v in a.items() if 'gorge' in v]:
        assert a[name]['shot']==b[name]['shot'] and not b[name]['errors'],name
        first,last=[record[name]['gorge'] for record in (a,b)]
        assert first['water'] and first['water']==last['water'],name
        water[name]={'water':first['water'],'hits':[len(o['samples']) for o in (first,last)]}
    assert len(water)==11
    assert {k for v in water.values() for k in v['water']}=={
        region+'-cascade-pools' for region in ['golden-rim','mirror-falls','amethyst-coast']}
    (root/'water-check.json').write_text(json.dumps(water,indent=2),encoding='utf-8')
for before in sorted(p for name in views for p in old.rglob(name+'-1080p.png')):
    after=root/before.name
    rows[before.stem]={'previous':probe(before),'current':probe(after)}
assert len(rows)=={'grotto':13,'dawn':16,'gorge':11}[args.realm], 'Capture all matched views first'
(root/'pixel-checks.json').write_text(json.dumps(rows,indent=2),encoding='utf-8')
for key in ['previous','current']:
    print(key,[(k,sum(row[key][k] for row in rows.values())) for k in ['pinhole','RGBmaxLE8','RGBminGE245']])
assert not any(row['current']['pinhole'] for row in rows.values()), 'Inspect dark pinholes in pixel-checks.json'
