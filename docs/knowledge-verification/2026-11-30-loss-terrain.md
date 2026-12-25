# 知识核验 · 损失曲面与学习率（第 1.3 章）

> 核验日期：2026-11-30
> 核验范围：`content/courses/1.3.json`、`content/scenes/loss-terrain.json`、`src/scene3d/scenes/lossTerrain/simulation.ts` 中涉及的算法表述、参数含义与教学结论。
> 不评审范围：UI、前端交互、Three.js 渲染实现（按项目核验规则第 7 条）。

---

## 核验主题

1. 梯度下降与动量的更新式；
2. 学习率过大导致震荡 / 发散的机理，以及二次近似下的稳定性阈值；
3. 峡谷（病态曲率）地形与自适应优化器、学习率衰减的关系；
4. 动量对有效步长的放大倍数；
5. 损失曲面二维切片可视化的教学边界；
6. NaN 的成因表述是否过强；
7. 演示数值（0.0015 / 0.01 / 0.24 / 0.86 / 1.05）的适用边界。

## 溯源来源

| 来源 | 版本 / 链接 | 用途 |
|---|---|---|
| PyTorch · `torch.optim.SGD` 官方文档 | https://pytorch.org/docs/stable/generated/torch.optim.SGD.html（stable，2026-11-30 访问） | 动量更新式、`momentum` 参数语义 |
| PyTorch · `torch.optim.Adam` 官方文档 | https://pytorch.org/docs/stable/generated/torch.optim.Adam.html | 自适应步长、`betas` / `eps` |
| Goodfellow, Bengio, Courville · *Deep Learning* | MIT Press, 2016, Ch. 8 Optimization（https://www.deeplearningbook.org/contents/optimization.html） | 梯度下降、动量、病态曲率、局部二次近似 |
| Li, Xu, Taylor, Studer, Goldstein · *Visualizing the Loss Landscape of Neural Nets* | NeurIPS 2018, arXiv:1712.09913 | 损失曲面切片可视化的方法与局限 |
| Loshchilov & Hutter · *SGDR: Stochastic Gradient Descent with Warm Restarts* | ICLR 2017, arXiv:1608.03983 | 余弦退火 / warm restart |
| Vaswani et al. · *Attention Is All You Need* | NeurIPS 2017, arXiv:1706.03762 | Transformer 训练中的 warmup 实践 |
| Cohen, Kaur, Li, Kolter, Talwalkar · *Gradient Descent on Neural Networks Typically Occurs at the Edge of Stability* | ICLR 2021, arXiv:2103.00065 | 真实网络不服从简单的 η<2/L 阈值 |
| Kingma & Ba · *Adam: A Method for Stochastic Optimization* | ICLR 2015, arXiv:1412.6980 | 自适应矩估计 |

## 核验结论

**⚠️ 部分待修正**：核心公式与定性结论成立；3 处表述需要加限定，避免被理解为普适定律。

- 梯度下降 `θₜ₊₁ = θₜ − η∇L(θₜ)`：✅
- 动量形式 `vₜ₊₁ = βvₜ − η∇L(θₜ); θₜ₊₁ = θₜ + vₜ₊₁`：✅（与 PyTorch 的符号约定等价）
- 学习率过小 → 收敛慢；过大 → 震荡；继续增大 → 发散：✅（定性）
- 二次损失 `L=½kθ²` 下 `|1−ηk|>1` 发散：✅（局部二次近似）
- “NaN 就是步子太大”：⚠️ 只是常见原因之一
- “峡谷是训练里最常见的地形”：⚠️ 表述过强
- “动量把有效步长放大 1/(1−β)”：⚠️ 仅恒定梯度下的稳态结论

## 问题清单

| # | 位置 | 问题 | 修正方案 | 状态 |
|---|---|---|---|---|
| 1 | 场景字幕 28s | “你以后在日志里看到的 NaN，就是小车摔出去的声音”容易被理解为 NaN 的唯一原因 | 改为“常常就是步子太大摔出去的信号”；精英注释补充 log(0)、除零、混合精度溢出、脏数据等原因 | 已修正 |
| 2 | 场景字幕 50s | “峡谷是训练里最常见的地形”过强 | 改为“峡谷这种又窄又陡的地形，在训练里很常见” | 已修正 |
| 3 | 精英注释 / 教学文案 | 二次稳定性阈值 `η>2/k` 被当作真实网络的定律 | 明确标注“局部二次近似下”；补充 edge-of-stability：真实网络常在被稳定性边缘训练，阈值不能直接外推 | 已修正 |
| 4 | 精英注释 | 动量等效步长 `1/(1−β)` 未说明前提 | 注明“恒定梯度下的稳态等效”；非常数梯度时只是直觉 | 已修正 |
| 5 | 场景参数 | 0.86 / 1.05 等数值容易被当成真实推荐学习率 | 所有面板与注释标注“曲面已归一化，η 不对应真实网络”；导出脚本阶段另行给出官方默认值 | 已标注 |
| 6 | 自检 Q2 | “自适应优化器 + 衰减”被表述为峡谷的通用解 | 解释中补充“缓解而非消除病态曲率；Adam 也可能震荡” | 已修正 |
| 7 | 损失曲面 | 二维切片是示意曲面，不是真实网络的损失面 | UI 标注“演示回放”；精英注释说明切片方法与 Li et al. 2018 的差异 | 已标注 |
| 8 | 数据来源 | 本章不涉及真实数据集，无数据集协议问题 | 无需处理；后续 MNIST-lite 入库时单独登记 | — |

## 教学备注

**适合小白**

- 用“下山 / 步子”建立直觉是安全的，但不要把“步子大小”类比成“学习率越大学习越快”；正确方向是“太小学得慢，太大会震荡，再大直接发散”。
- “小车飞出地图 = NaN”只作为记忆钩子，随后用一句“NaN 也可能是别的数值问题”补上边界。

**适合精英**

- 二次近似：`θ←(1−ηk)θ`，`η>2/k` 时 |1−ηk|>1；这里的 `k` 是该方向曲率（Hessian 特征值）。真实网络是非凸、非二次、随机梯度的，不能把这个阈值当作调参公式。
- Edge of stability（Cohen et al., 2021）：真实网络的全批量梯度下降常稳定在 `η·λ_max ≈ 2` 附近，并伴随损失尖峰 / 周期性行为；小批量与自适应优化器会改变图景。
- 动量：PyTorch 的 `v = ρv + g; θ ← θ − lr·v` 与本页 `v ← βv − ηg; θ ← θ + v` 等价（符号约定不同）。恒定梯度下稳态速度 = `−ηg/(1−β)`，所以开动量要同步调小 η；非常数梯度时“放大 1/(1−β)”只是直觉。
- 自适应优化器按坐标缩放步长，能缓解不同方向曲率差异，但不是病态曲率的万能解；常与 warmup / decay 组合使用，最终仍需实测。
- 损失曲面可视化：Li et al. (2018) 使用滤归一化与随机方向切片；本页是解析曲面 + 两参数切片，目的是教学，不是测量真实模型。

**前沿研究方向（仅作科普，不纳入正式教学结论）**

- 真实网络的学习率稳定性与 sharpness、edge of stability、muP / 谱条件等仍在研究中，尚无跨架构的统一配方。
- 自适应优化器的泛化差异、warmup 的理论解释仍存在争议。

**踩坑提醒**

- 不要把本页的 η 数值复制到真实训练脚本；真实值取决于模型、初始化、批大小、优化器与精度。
- NaN 排查顺序：先看是否有 log(0)/除零/混合精度溢出，再看学习率与梯度裁剪，最后看数据与标签。
- 学习率日程（warmup / cosine）不是免费午餐；小模型、短训练上收益可能不明显。

## 本次核验的落地修改

1. `content/scenes/loss-terrain.json` 字幕 28s / 50s 的措辞已加限定。
2. `content/courses/1.3.json` 的 `expertNotes.details` 增加 NaN 多因、edge-of-stability、动量稳态前提三条。
3. 自检 Q2 解释补充“缓解而非消除”。
4. UI 的“演示回放”标签与“η 已归一化”注释保留。
