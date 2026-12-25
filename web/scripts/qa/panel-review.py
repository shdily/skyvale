"""Local panel inspection with full-resolution links, independent of a web server."""
import json
import sys
from pathlib import Path

base = Path(sys.argv[1])
report = json.loads((base / 'panels.json').read_text(encoding='utf8'))
assert report['memoryRetry'] and not report['errors']
names = {'data':'封藏样本','training':'择步下谷','evaluation':'双谷验真','regularization':'收束枝影',
         'finetuning':'冷芯添翼','alignment':'双镜对语','architecture':'回廊观星','forgetting':'学新忘旧',
         'partner':'伙伴训练','contest':'知识大赛'}
sizes = {}
for v in report['views']:
    assert not v['clipped'] and not v['outside'] and v['overflow'] <= 1
    assert (base / v['file']).is_file()
    sizes.setdefault(v['width'], []).append(v)
assert len(sizes) == 5 and all(set(v['id'] for v in views)==set(names) for views in sizes.values())
options = ''.join(f'<option value="{key}">{title}</option>' for key,title in names.items())
tabs = ''
cards = ''
for w, views in sizes.items():
    h = views[0]['height']
    theme = '浅色' if views[0]['theme']=='light' else '深色'
    tabs += f'<button data-size="{w}">{w} × {h} · {theme}</button>'
    for view in views:
        key, file = view['id'], view['file']
        scroll = view['scroll']
        note = f'竖向滚动 {scroll} px' if scroll else '同屏显示'
        cards += f'<article data-view="{w}" data-id="{key}"><header><b>{names[key]}</b> · {w} × {h} · {note}</header><a href="{file}"><img src="{file}" alt="{names[key]}" loading="lazy"></a></article>'
page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>晴岚物语 · 试炼界面巡检</title>
<style>
body{margin:4vw auto;padding:0 4vw;max-width:1400px;background:#0a1b28;color:#ecf2ed;font:16px/1.65 system-ui}
h1,h2,b{font-family:Georgia,SimSun,serif;letter-spacing:.06em;color:#ffe0a7}
header{margin:.6rem 0}button,select{padding:.6rem .9rem;border-radius:1.2rem;color:inherit;
background:#153043;border:1px solid #527077;font:inherit;margin:.1rem;cursor:pointer}
[aria-pressed=true]{color:#111e26;background:#9be1d7}a{color:#9be1d7}img{max-width:100%;display:block}
main,section{margin-top:1rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,490px),1fr));gap:1.2rem}
article{padding-bottom:12px;border-top:1px solid #937858}nav{position:sticky;top:0;padding:10px 0;background:#0a1b28}
</style><h1>晴岚物语 · 试炼界面巡检</h1>
<p>10 个界面，5 种尺寸。按屏幕查看，或选择一个课题横向比较。点击图片打开原始截图。</p>
<p>单独挂载实际组件。核对面板边界、横向溢出、按钮高度、滑杆键盘操作和检查点位置。截图显示可见区域，部分界面需要上下滚动。<a href="panels.json">检查记录</a></p>
<nav>""" + tabs + '<select aria-label="课题"><option value="">全部课题</option>' + options + '</select></nav><main>' + cards + """</main>
<h2>学新忘旧</h2><p>载入本地 MNIST 子集，比较直接续训与旧样本回放。先提交空白说明，再根据读数填写、提交和重试。</p>
<section><a href="replay.png"><img alt="策略对照" src="replay.png"></a><a href="answer.png"><img alt="填写解释" src="answer.png"></a></section>
<p>以上评分是施工方自己的判读，没有独立盲评。</p>
<script>
const select=document.querySelector('select'), pills=[...document.querySelectorAll('button')];
let size='844';
function draw(){
  for(const b of pills)b.setAttribute('aria-pressed',!select.value && b.dataset.size===size?'true':'false');
  for(const c of document.querySelectorAll('article'))c.hidden=select.value?c.dataset.id!==select.value:c.dataset.view!==size;
}
for(const b of pills)b.onclick=()=>{size=b.dataset.size;select.value='';draw()};
select.onchange=draw;draw()
</script></html>"""
(base/'index.html').write_text(page, encoding='utf8')
