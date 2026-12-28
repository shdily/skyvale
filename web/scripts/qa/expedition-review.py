"""Create a local review page from the browser's actual screenshots and checkpoints."""
import html
import json
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
escape = html.escape


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def photo(file, title, caption=""):
    if not (root / file).is_file():
        raise FileNotFoundError(root / file)
    return (f'<a class="photo" href="{escape(file)}"><img loading="lazy" src="{escape(file)}" '
            f'alt="{escape(title)}"><b>{escape(title)}</b><small>{escape(caption)}</small></a>')


def section(title, summary, items):
    return f'<section><h2>{escape(title)}</h2><p>{summary}</p><div class="grid">' + ''.join(items) + '</div></section>'


run = read(root / 'journey/main.json')
assert run.get('passed') and not run['errors']
frames = read(root / 'journey/journey/index.json')
chapters = read(Path('src/world/rpg/mainQuestPath.json'))
landmarks = {}
for i, frame in enumerate(frames):
    current = re.search(r'主线\s*(\d+)/14', frame.get('hud') or '')
    if current:
        landmarks.setdefault(int(current[1]), i)
assert set(landmarks) == set(range(1, 15))

# A full campaign can run without resizing the screen. Only associate a
# sampled frame with a duel when its number has been checked in the gallery.
parts = []
battles = []
if len(sys.argv) > 2:
    numbers = [int(i) for i in sys.argv[2:]]
    assert len(numbers) == len(run['duels']) and numbers == sorted(set(numbers))
    for n, duel in zip(numbers, run['duels']):
        frame = frames[n-1]
        assert frame['file'] == f'{n:04d}.jpg'
        heads = duel[0]['heads'].splitlines()
        battles.append(photo('journey/journey/' + frame['file'], f'{heads[0]}　对阵　{heads[6]}',
                            f"第 {n:04d} 张　·　{frame['time']:.1f} 秒"))
if run.get('duelViews'):
    battles.extend([
        photo('journey/duel-1920.png', '苍岚灵狐与蚀噪游灵', '1920 × 1080'),
        photo('journey/duel-844.png', '横屏技能栏', '844 × 390'),
        photo('journey/duel-667.png', '窄横屏', '667 × 375'),
        photo('journey/duel-390.png', '竖屏', '390 × 844'),
    ])
if battles:
    parts.append(section('伙伴出战', '点击画面查看原图，用方向键在相邻画面之间切换。', battles))
quest_photos = []
for number, chapter in enumerate(chapters, 1):
    begin, end = landmarks[number], landmarks.get(number + 1, len(frames))
    image = frames[begin]
    quest_photos.append(photo('journey/journey/' + image['file'], f"{number:02d}　{chapter['title']}",
                              f"沿途画面 {begin+1:04d} – {end:04d}　·　{chapter['desc']}"))
quest_photos.append(photo('journey/ending.png', '主线完成', '返回探索并刷新，再核对进度与奖励'))
parts.append(section('从听风镇到永夜司命',
    f'新档触屏实走，{len(frames)} 张沿途画面，{len(run["duels"])} 场对战。'
    '<a href="journey/journey/index.html">逐帧查看</a>　<a href="journey/main.json">操作与存档核对记录</a>', quest_photos))

trials = [(key, name) for key, name in [('regularization','正则化'), ('finetuning','微调与 LoRA'),
           ('alignment','多模态对齐'), ('architecture','自注意力')]
          if (root / f'journey/trial-{key}.png').is_file()]
if trials:
    parts.append(section('沿途试炼', '查看调整参数后的界面，提交结果见操作记录。',
        [photo(f'journey/trial-{key}.png', name) for key, name in trials]))

for realm in read(Path('src/world/rpg/sanctuaryContent.json')):
    sub = 'play/' + realm['id'] + '/'
    if not (root / sub / 'journey.json').exists():
        continue
    r = read(root / sub / 'journey.json')
    pictures = [photo(sub+'00-entrance.png', '原入口')]
    for n, step in enumerate(r['steps']):
        if step.get('file'):
            pictures.append(photo(sub + step['file'], f"{n+1:02d}　{step['cue']}",
                                  f"X {step['x']:.1f}　Z {step['z']:.1f}"))
    for extra, label in [('duel-start','进入对战'), ('duel-team','队伍状态'), ('duel-swap','换宠后'),
                         ('exit-gate','通关出口'), ('outdoors','回到地表'), ('resumed','重载后')]:
        if (root / sub / (extra + '.png')).exists():
            pictures.append(photo(sub + extra + '.png', label))
    state = '操作通过' if r.get('passed') and not r['errors'] else '未通过'
    parts.append(section(realm['name'], '以门外预置进度单独测试，入场后触控操作。'
                         f'<a href="{sub}journey.json">{state} · 原始记录</a>', pictures))

if (root / 'comparison').is_dir():
    parts.append(section('同机位对照', '左为上一批，中为本批，右为参考。', [
        photo(f'comparison/{key}-preview.png', label) for key, label in [
            ('showcase-harbor-sunset','海港日落'), ('sanctuary-ruins-citadel','潮汐圣殿'),
            ('sanctuary-illusion-ocean','月镜水廊')]]))

page = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>苍岚之境 · 实机回放</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1460px;padding:4vw;background:#0b1b25;color:#fdf3da;
font:16px/1.7 system-ui,sans-serif}h1,h2{font-family:Georgia,'SimSun',serif;letter-spacing:.08em}
h1{font-size:clamp(32px,5vw,66px);margin:0}h2{margin:0}section{border-top:1px solid #6e83825e;padding:28px 0}
p,small{color:#b4cccd}a{color:#87e3d1;text-underline-offset:.24em}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,350px),1fr));gap:20px}
.photo{display:block;text-decoration:none;color:#fae4b3;border:1px solid #acced02b;border-radius:14px;
background:#112d38;overflow:hidden;padding-bottom:12px}.photo:hover,.photo:focus-visible{border-color:#e6c582}
.photo b,small{display:block;padding:6px 16px 0}small{font-size:13px}
.photo img{display:block;width:100%;aspect-ratio:2;object-fit:contain;background:#08151e}
dialog{background:#0b1b25;color:#fff;border:1px solid #6a9ba1;max-width:99vw;padding:8px}
dialog::backdrop{background:#06151de8}dialog img{display:block;max-height:80vh;max-width:94vw;margin:auto}
nav{display:flex;gap:10px;align-items:center;justify-content:center;margin:6px auto;flex-wrap:wrap}
button{font:inherit;color:#ffe4ae;background:#173847;padding:8px 14px;border:1px solid #789b9b;border-radius:10px}
</style><header>苍岚之境　/　触屏实测<h1>沿途画面与对战</h1>
<p>这些画面来自游戏运行时。沿途采样有时间间隔，不涵盖每个渲染帧。 <a href="routes.html">步行路线图</a></p></header>"""
page += ''.join(parts)
page += """<p>以上评分是施工方自己的判读，没有独立盲评。</p>
<dialog><img alt=""><nav><button id="prev">上一张</button><button id="next">下一张</button>
<a id="full" target="_blank">原图</a><button id="dismiss">关闭</button></nav></dialog>
<script>
const pics=[...document.querySelectorAll('.photo')],dlg=document.querySelector('dialog')
let index=0
function show(i){
  index=(i+pics.length)%pics.length
  const a=pics[index],img=dlg.querySelector('img')
  img.src=a.href
  img.alt=a.querySelector('b').textContent
  document.querySelector('#full').href=a.href
  if(!dlg.open)dlg.showModal()
}
pics.forEach((a,i)=>a.onclick=e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();show(i)}})
document.querySelector('#prev').onclick=()=>show(index-1)
document.querySelector('#next').onclick=()=>show(index+1)
document.querySelector('#dismiss').onclick=()=>dlg.close()
dlg.onkeydown=e=>{if(e.key==='ArrowLeft')show(index-1);if(e.key==='ArrowRight')show(index+1)}
</script></html>"""
(root / 'expedition.html').write_text(page, encoding='utf8')
