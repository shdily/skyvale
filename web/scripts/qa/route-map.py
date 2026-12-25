"""Make a stand-alone X/Z route viewer from the controller replay, without tile data."""
import json
import math
import re
import sys
from pathlib import Path

base = Path(sys.argv[1])
data = json.loads((base / 'paths.json').read_text(encoding='utf8'))
names = {'harbor-gate':'海港门楼','summit-citadel':'雪岭城堡','rain-bridge':'雨桥',
         'western-grove':'西侧林地','eastern-grove':'东侧林地'}
at = {}
for line in (base / 'scene-index.md').read_text(encoding='utf8').splitlines():
    if not line.startswith('|'):
        continue
    cols = line.strip('|').split('|')
    if len(cols) >= 3:
        cols[2] = cols[2].split(' → ')[0]
    if len(cols) < 3 or not re.fullmatch(r'[\d. -]+,[\d. -]+',cols[2]):
        continue
    at[tuple(map(float,cols[2].split(',')))] = cols[1]
    if re.fullmatch(r'\d\.\d',cols[0]):
        names['island-'+cols[0].replace('.','-')] = cols[0] + '　' + cols[1]

for point in data['routes']:
    key = point['id']
    if key.startswith('gate-'):
        names[key] = '第'+key[5]+'道渡门'
    names.setdefault(key, at.get((point['x'],point['z']),key))

for table in ['routes','connections']:
    assert all(r.get('passed') and r['path'] for r in data[table])
assert len(data['routes']) == len(names)*2
assert set(r['id'] for r in data['routes']) == set(names)

html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>晴岚物语 · 步行路线</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:4vw;max-width:1420px;background:#0c1e29;color:#fff2c9;
font:16px/1.65 system-ui,sans-serif}h1{font-family:Georgia,SimSun,serif;letter-spacing:.1em;margin:.2em 0}
p,small{color:#b5cbd0}select,button{font:inherit;color:inherit;background:#153341;border:1px solid #497382;
padding:9px 13px;border-radius:10px;max-width:100%;cursor:pointer}label{display:flex;align-items:center;gap:6px}
select{color:#adf2e5}nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:20px 0}
svg{background:#112935;border-radius:18px;border:1px solid #244854}path,polyline{fill:none;stroke-linejoin:round;
stroke-linecap:round}circle{cursor:pointer;stroke:#0d2231;stroke-width:1}circle:hover{stroke:white}
a{color:#8de6ce}output{display:block;padding:1em 0;color:#c9e8ee}#dest{flex:1;min-width:min(265px,100%)}
</style><body>晴岚物语　/　连通性检查<h1>步行路线</h1>
<p>选择地点或点击圆点。金线是控制器的实际轨迹，罗盘路线每秒采样一次并记录终点，青色圆点为场景锚点。
虚线圆圈表示到达判定范围。测试分开验证路面和方向指引，剧情解锁、机关和奖励另见主线与秘境记录。</p>
<nav><select id="source" aria-label="路线类别"><option value="routes">营地出发</option>
<option value="connections">相邻站点</option>COMPASS_OPTION</select><select id="dest" aria-label="选择路线"></select>
<button id="prev">上一条</button><button id="next">下一条</button>
<label><input type="checkbox" id="compact">低配场景</label></nav>
<svg viewBox="-201 -164 800 442" width="100%" role="group" aria-label="地表 X Z 路线图">
<defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
<path d="M40 0H0V40" stroke="#224350" stroke-width=".6"/></pattern></defs>
<rect x="-201" y="-164" width="800" height="442" fill="url(#grid)"/>
<g fill="#80aab4" font-size="13" text-anchor="middle">
<text x="-30" y="-138">铃风原野</text><text x="214" y="-138">银叶林海</text><text x="440" y="-138">星落海岸</text></g>
<g id="lines"></g><g id="nodes"></g></svg>
<output aria-live="polite"></output>
<small>点位取自世界配置，背景网格间距为 40 个世界单位。相同渡门在两个营地各有一条路线。
<a href="paths.json">控制器记录</a>　<a href="scene-index.md">场景清单</a></small>
<p>以上评分是施工方自己的判读，没有独立盲评。</p>
<script>const report=REPORT_DATA
const $=s=>document.querySelector(s), dest=$('#dest'), source=$('#source')
let list=[]
function draw(){
 const n=dest.selectedIndex,r=list[n], line=(p,color,w)=>'<polyline points="'+p.join(' ')+'" stroke="'+color+'" stroke-width="'+w+'"/>'
 $('#lines').innerHTML=list.map(a=>line(a.path,'#2b5562',1)).join('')+line(r.path,'#f8c779',2.6)
 $('#nodes').innerHTML=list.map((a,i)=>'<circle data-i="'+i+'" cx="'+a.x+'" cy="'+a.z+'" r="'+(n===i?5:3.8)+'" fill="'+(n===i?'#ffd78d':'#73d5c8')+'"><title>'+report.names[a.id]+'</title></circle>').join('')+
 '<circle cx="'+r.x+'" cy="'+r.z+'" r="'+r.reach+'" fill="none" style="stroke:#f8c779;pointer-events:none" stroke-dasharray="3 2"/>'+
 '<circle cx="'+r.path[0][0]+'" cy="'+r.path[0][1]+'" r="4" style="pointer-events:none" fill="white"/>'
 $('output').textContent=(n+1)+' / '+list.length+'　·　X '+r.x+'　Z '+r.z+
   (source.value==='compass'?'　·　罗盘单程通过　约 '+r.distance.toFixed(1)+'　·　'+r.seconds.toFixed(1)+' 秒':
    '　·　单程 '+r.distance.toFixed(1)+'　·　到达半径 '+r.reach.toFixed(1)+'　·　往返通过')
}
function fill(){
 const old=dest.selectedIndex
 list=report[source.value].filter(r=>r.compact===$('#compact').checked)
 dest.replaceChildren(...list.map(r=>new Option((r.origin?r.origin+' → ':r.from?report.names[r.from]+' → ':'')+report.names[r.id]+'　·　'+({'sector-start':'铃风原野','sector-arch':'银叶林海','sector-deep':'星落海岸'})[r.sectorId])))
 dest.selectedIndex=Math.max(0,Math.min(old,list.length-1))
 draw()
}
$('#nodes').onclick=e=>{if(e.target.dataset.i!==undefined){dest.selectedIndex=Number(e.target.dataset.i);draw()}}
$('#prev').onclick=()=>{dest.selectedIndex=(dest.selectedIndex-1+list.length)%list.length;draw()}
$('#next').onclick=()=>{dest.selectedIndex=(dest.selectedIndex+1)%list.length;draw()}
$('#compact').onchange=source.onchange=fill
dest.onchange=draw
fill()
</script>"""
payload = {k:data[k] for k in ('routes','connections')}
payload['names'] = names
if data.get('compass'):
    anchors = {(r['id'],r['compact']):r for r in data['routes']}
    payload['compass'] = []
    for run in data['compass']:
        assert run['passed']
        anchor = anchors[run['id'],run['compact']]
        points = [(s['x'],s['z']) for s in [*run['samples'],run['arrival']]]
        payload['compass'].append({
            'id':run['id'], 'compact':run['compact'], 'sectorId':anchor['sectorId'],
            'origin':f"({points[0][0]:.0f}, {points[0][1]:.0f})", 'path':points,
            'x':anchor['x'], 'z':anchor['z'], 'reach':0,
            'distance':sum(math.dist(a,b) for a,b in zip(points,points[1:])),
            'seconds':run['frames']/data['fps']
        })
html = html.replace('COMPASS_OPTION','<option value="compass">罗盘引导</option>' if data.get('compass') else '')
serialized = json.dumps(payload, ensure_ascii=False, separators=(',',':')).replace('<','\\u003c')
(base / 'routes.html').write_text(html.replace('REPORT_DATA',serialized),encoding='utf8')
print(len(names), [k for k in names if k == names[k]])
