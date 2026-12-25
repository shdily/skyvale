"""Locate ecology details using frozen controls. Never grade recognisability from masks."""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

root = Path(sys.argv[1])
rows = []
for name, entry in json.loads((root / 'report.json').read_text(encoding='utf8')).items():
    if entry['shot'].get('sanctuary'):
        continue
    def load(path):
        return cv2.imdecode(np.fromfile(root / path, dtype=np.uint8), cv2.IMREAD_COLOR)
    frame = load(entry['file'])

    def delta(layer):
        control = load('controls/' + name + '-' + layer + '.png')
        return cv2.absdiff(control, frame).max(axis=2)

    background = cv2.dilate(delta('repeat'), np.ones((3, 3), np.uint8))
    def mask(layer):
        return ((delta(layer)>22) & (background<9)).astype(np.uint8)
    grass = mask('grass')
    heads = mask('heads')
    wings = mask('butterflies')
    # Keep weak candidates for manual rejection. The thumbnails contain only
    # the original pixels from the unmodified, fully populated frame.
    blobs = cv2.connectedComponentsWithStats(cv2.dilate(wings, np.ones((3,3),np.uint8)))[2][1:]
    boxes = sorted([list(map(int, b)) for b in blobs if b[4]>=20], key=lambda b:-b[4])[:6]
    original = Image.fromarray(cv2.cvtColor(frame,cv2.COLOR_BGR2RGB))
    board = Image.new('RGB',(780,184),'#102630')
    draw = ImageDraw.Draw(board)
    draw.text((5,5),name+' / intact detail crops',fill='#fffde3')
    for i,(x,y,w,h,area) in enumerate(boxes):
        cx,cy = x+w//2,y+h//2
        sx,sy = min(1792,max(0,cx-64)),min(952,max(0,cy-64))
        board.paste(original.crop((sx,sy,sx+128,sy+128)),(i*130,26))
        draw.text((i*130+6,158),f'{cx} / {cy}',fill='#fffde3')
    board.save(root / (name+'-wing-locations.png'))
    # Find dense patches by hue only as a guide to inspect the source pixels.
    hue,sat,val = cv2.split(cv2.cvtColor(frame,cv2.COLOR_BGR2HSV))
    bands = [(hue<10)&(sat>135), (hue>=14)&(hue<35)&(sat>90),
             (hue>97)&(hue<132)&(sat>100), (hue>=143)&(hue<=177)&(sat>37),
             (sat<57)&(val>155)]
    blooms = Image.new('RGB',(780,184),'#102630')
    brush = ImageDraw.Draw(blooms)
    brush.text((5,5),name+' / flower patch candidates',fill='#fffde3')
    for i,band in enumerate(bands):
        visible = ((heads>0)&band&(val>84)).astype(np.float32)
        counts = cv2.boxFilter(visible,-1,(150,130),normalize=False,borderType=cv2.BORDER_CONSTANT)
        _,cnt,_,(cx,cy) = cv2.minMaxLoc(counts)
        if cnt<10:continue
        sx,sy = min(1770,max(0,cx-75)),min(950,max(0,cy-65))
        blooms.paste(original.crop((sx,sy,sx+150,sy+130)),(i*156,26))
        brush.text((i*156+6,158),f'{cx} / {cy}',fill='#fffde3')
    blooms.save(root / (name+'-patches.png'))
    rows.append(dict(name=name, grassPixels=int(grass.sum()), flowerPixels=int(heads.sum()),
                     candidatePixels=int(wings.sum()), boxes=boxes, unstablePixels=int((background>=9).sum())))
    print(name, rows[-1]['grassPixels'],rows[-1]['flowerPixels'],rows[-1]['candidatePixels'],boxes[:1])
(root/'ecology.json').write_text(json.dumps(rows,indent=2),encoding='utf8')

# Keep the reviewed positions fixed across batches. A changed pose, missing
# butterfly or misplaced flower patch remains visible for manual inspection.
if '--field' in sys.argv:
    probes = [
        ('world-canyon-arch', 518, 985), ('world-arch-basin', 806, 883),
        ('world-canyon-dawn', 1341, 722), ('world-canyon-tide', 437, 685),
        ('world-sky', 244, 662), ('showcase-rain-bridge', 103, 987),
        ('showcase-snow-blizzard', 202, 781), ('showcase-portal-ref20', 1736, 962),
    ]
    sheet = Image.new('RGB',(940,166*len(probes)),'#122630')
    labels = ImageDraw.Draw(sheet)
    for i,(name,x,y) in enumerate(probes):
        top = 166*i
        labels.text((4,top+4),f'{name}   {x} / {y}',fill='#fffde3')
        with Image.open(root / (name+'-1080p.png')) as frame:
            assert frame.size == (1920,1080)
            sheet.paste(frame.crop((x-75,y-66,x+75,y+66)),(4,top+26))
        with Image.open(root / (name+'-patches.png')) as patches:
            sheet.paste(patches.crop((0,26,780,156)),(160,top+26))
    sheet.save(root/'field.png')
