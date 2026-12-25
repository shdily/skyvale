"""Build a local review from untouched production screenshots and input logs."""
import json
import sys
from pathlib import Path

root, earlier, previous = map(Path, sys.argv[1:4])
report = json.loads((root / 'stations/report.json').read_text(encoding='utf8'))
courses = json.loads((root / 'courses/report.json').read_text(encoding='utf8'))
assert len(report['stations']) == 21 and not report['errors']
assert len(courses['views']) == 12 and not courses['errors']
records = []


def record(tab, label, left, right, caption):
    assert left.is_file() and right.is_file()
    records.append([tab, label, '../' + left.parent.parent.name + '/' + left.parent.name + '/' + left.name,
                    right.relative_to(root).as_posix(), caption])


for station in report['stations']:
    number = station['id']
    image = number + '.png'
    count = len(station['modes'])
    assert station['exited'] and count == len(station['picks'])
    record('群岛演示台', number, earlier / 'stations' / image, root / 'stations' / image,
           '、'.join(station['modes']) + f'。已点中 {count} 个立体按钮，推进八步，回到第四步播放，再返回探索。')
for view in courses['views']:
    number, size = view['id'].split('-')
    assert view['returned'] and not view['rendered']['paints'] and not view['rendered']['environment']
    for suffix, label in [('', '章节'), ('-demo', '演示')]:
        image = view['id'] + suffix + '.png'
        record('教学与演示', number + ' · ' + size + ' · ' + label, previous / 'courses' / image, root / 'courses' / image,
               '截图来自独立章节入口，比较配色和可见范围。两版时间轴没有逐帧对齐。')
for viewport in ['844x390', '390x844']:
    for pic in sorted((root / viewport).glob('[1-3].*.png')):
        source = previous / viewport / pic.name
        if source.exists():
            record('小屏操作', pic.stem + ' · ' + viewport, source, pic,
                   '操作面板与演示台来自同一张实机截图。横屏检查右侧按钮，竖屏检查两端的构件。')

html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>晴岚物语 · 演示台巡检</title>
<style>
*{box-sizing:border-box}body{background:#081924;color:#f6efdc;font:15px/1.6 system-ui;margin:0;padding:clamp(14px,3vw,42px)}
main{max-width:1900px;margin:auto}small{color:#84d7ce;letter-spacing:.12em}h1{font:600 clamp(24px,3vw,40px) serif;margin:4px 0 18px}
nav,header{display:flex;align-items:center;flex-wrap:wrap;gap:9px}header{justify-content:space-between}a{color:#9ee6d9;text-underline-offset:4px}
button,select{border-radius:10px;border:1px solid #375461;background:#122e3b;color:inherit;font:inherit;padding:8px 15px;cursor:pointer}
button[aria-pressed=true]{background:#f7d392;color:#172430;border-color:#ffe5b5}button:hover,select:hover{border-color:#89dad0}
section{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0}figcaption{padding:14px 0;color:#f7d392}
img{width:100%;max-height:68vh;object-fit:contain;display:block;background:#06141b;border-radius:10px;cursor:zoom-in}
p{color:#c9d9da}footer{border-top:1px solid #33515a;padding-top:12px;color:#97afb6;font-size:13px}nav+nav{margin-top:12px}
@media(max-width:850px){section{grid-template-columns:1fr}button,select{padding:6px 10px}}
</style><main><header><div><small>晴岚物语　/　实机记录</small><h1>演示台巡检</h1></div>
<nav><a href="stations/report.json">逐站记录</a><a href="courses/report.json">章节记录</a><a href="rigs.json">构件检查</a></nav></header>
<nav id="groups"></nav><nav><button id="prev">上一处</button><select aria-label="机位" id="spot"></select><button id="next">下一处</button><span id="position"></span></nav>
<section><figure><figcaption id="left"></figcaption><a target="_blank"><img alt="早期实机画面"></a></figure>
<figure><figcaption>本批复测　·　点击查看原图</figcaption><a target="_blank"><img alt="复测实机画面"></a></figure></section>
<p id="caption"></p><footer>开放世界使用章节直达入口。立体按钮响应和画面可读性分别核对。以上评分是施工方自己的判读，没有独立盲评。</footer></main>
<script>
const data = RECORDS;
const $ = id => document.getElementById(id);
let entries=[], index=0;
function show(i){
  index=(i+entries.length)%entries.length;
  $('spot').selectedIndex=index;
  const [tab,title,a,b,note]=entries[index];
  $('position').textContent=(index+1)+' / '+entries.length;
  $('caption').textContent=note;
  $('left').textContent=tab==='群岛演示台'?'初次装配　·　场地避让与面板调整前':'上轮画面　·　构图调整前';
  document.querySelectorAll('figure a').forEach((link,j)=>{link.href=j?b:a;link.firstChild.src=link.href;});
}
for(const tag of new Set(data.map(x=>x[0]))){
  const button=document.createElement('button');
  button.textContent=tag;
  button.onclick=()=>{
    for(const b of $('groups').children)b.setAttribute('aria-pressed',String(button===b));
    entries=data.filter(x=>x[0]===tag);
    $('spot').replaceChildren(...entries.map(x=>new Option(x[1])));
    show(0);
  };
  $('groups').append(button);
}
$('next').onclick=()=>show(index+1);
$('prev').onclick=()=>show(index-1);
$('spot').onchange=()=>show($('spot').selectedIndex);
document.addEventListener('keydown',e=>{
  if(e.target.tagName==='SELECT')return;
  if(e.key==='ArrowLeft')show(index-1);
  if(e.key==='ArrowRight')show(index+1);
});
$('groups').firstChild.click();
</script></html>"""
(root / 'atelier.html').write_text(html.replace('RECORDS', json.dumps(records, ensure_ascii=False).replace('</', '<\\/')), encoding='utf8')
print(len(records), 'pairs')
