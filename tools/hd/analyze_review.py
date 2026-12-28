"""Generate a self-contained review page using only CPU projections and local files."""

from html import escape

import cv2
import numpy as np


def thumbnail(path, pixels):
    y, x = np.nonzero(pixels[:, :, 3])
    crop = pixels[y.min():y.max()+1, x.min():x.max()+1]
    if max(crop.shape) > 300:
        ratio = 300 / max(crop.shape)
        crop = cv2.resize(crop, None, fx=ratio, fy=ratio, interpolation=cv2.INTER_AREA)
    success, encoded = cv2.imencode(".png", cv2.cvtColor(crop, cv2.COLOR_RGBA2BGRA))
    if not success:
        raise ValueError("Cannot encode review thumbnail")
    path.write_bytes(encoded.tobytes())


def build_review(work, report, views, targets, matches):
    folder = work / "review"
    folder.mkdir(exist_ok=True)
    cards = []
    for i, (model, match) in enumerate(zip(report["models"], matches)):
        key = model["entityId"]
        confidence = model["confidence"]
        status = "待确认 · 颜色偏差" if confidence != "high" else "高置信"
        th = model["topology"]
        texture = model["texture"]
        items = []
        for slot, label in enumerate(("正面", "侧面", "斜侧")):
            for group, pixels in [("参考", targets[match["target"]][slot]),
                                  ("模型", views[i][match["views"][slot]])]:
                name = f"{key}-{slot}-{'ref' if group == '参考' else 'glb'}.png"
                thumbnail(folder / name, pixels)
                items.append(f'<figure><img alt="{label}{group}" loading="lazy" src="review/{name}">'
                             f'<figcaption>{label} · {group}</figcaption></figure>')
        alternatives = model["structuralAlternatives"]
        diagnostics = ""
        if alternatives:
            text = " / ".join(f"{escape(a['referenceId'])} {a['cost']:.4f}" for a in alternatives)
            diagnostics = f"<p>上缘轮廓与双眼位置距离（越小越近） · {text}</p>"
        cards.append(f"""
            <article class="{confidence}">
            <header><h2>{escape(key)}</h2><strong>{status}</strong></header>
            <p>{escape(model['referenceId'])} · {escape(model['rig'])} · {model['heightM']:.2f} m
               · {model['sourceUp']} 向上 · {model['sourceForward']} 向前</p>
            <div>{''.join(items)}</div>
            <p>相似度 {model['score']:.3f}　领先幅度 {model['margin']:+.3f}　
              {th['triangles']:,} 面　开边 {th['openEdges']}　非流形边 {th['nonManifoldEdges']}</p>
            <p>饱和度 {texture.get('meanSaturation', 0):.3f}　
              明度标准差 {texture.get('valueStd', 0):.3f}　源纹理 {texture.get('width', 0)} × {texture.get('height', 0)}</p>
            {diagnostics}<code>{escape(model['source'])}</code></article>""")
    content = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src 'self' file:;style-src 'unsafe-inline'">
    <title>苍岚之境 · 私有模型核对</title>
    <style>
      *{box-sizing:border-box}body{font:15px/1.55 system-ui,sans-serif;margin:auto;max-width:1140px;
      padding:2vw 3vw;background:#eff3f2;color:#213547}article{margin:18px 0;padding:20px;background:white;
      border-radius:12px;break-inside:avoid}header{display:flex;justify-content:space-between;align-items:center}
      h2,p{margin:5px 0}div{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin:16px 0}
      figure{margin:0;background:#e7ebf1;border-radius:8px;text-align:center;padding:10px 0}
      figcaption{font-size:.84em}img{width:95%;height:180px;object-fit:contain}strong{color:#1d705a}
      article.low{outline:2px solid #d48d26}.low strong{color:#a05408}code{font-size:.84em;overflow-wrap:anywhere}
      input:checked~article.high{display:none}@media(max-width:700px){div{grid-template-columns:repeat(2,1fr)}}
    </style><main><h1>苍岚之境 · 私有模型核对</h1>"""
    content += f"""<p>共 {len(cards)} 份　待复核 {len(report["review"])} 份　
        未匹配参考 {len(report["unmatchedReferences"])} 份</p>
        <p>比较源模型与参考三视图。相似度取自宽高比、色调、轮廓与局部颜色，分值不代表概率。
        拓扑统计按源位置焊接后计算，尚未修复。</p>
        <input type="checkbox" id="review"><label for="review">只看待复核项</label>
        {''.join(cards)}<h2>未匹配的参考</h2><p>{escape(' · '.join(report["unmatchedReferences"]))}</p>
        </main></html>"""
    (work / "index.html").write_text(content, encoding="utf-8")
