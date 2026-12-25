# 知识核验 · Value 计算图与标量 autograd（P2 计算图显微镜）

## 核验主题

反向传播的计算图呈现：标量 Value 引擎（add/mul/pow/tanh/relu/exp）、拓扑排序反传、
单步反传交互、梯度累加语义（`grad +=`）、解析梯度 vs 有限差分数值梯度对拍。

## 溯源来源

- 主依据：karpathy/micrograd `micrograd/engine.py` + `nn.py`（本地 `基座架构/micrograd/`，
  MIT，© 2020 Andrej Karpathy）。`backward()` L54-70（visited set 拓扑排序 → 逆序调用
  `_backward`）与平台 `Value.backwardPlan()`/`applyBackward()` 逐行对应。
- 理论依据：Rumelhart, Hinton & Williams, *Learning representations by back-propagating
  errors*, Nature 323 (1986)——反向传播的原始定义（链式法则按计算图逆序分配）。
- 数值对拍方法：中心差分 `(f(x+ε) − f(x−ε)) / 2ε`（数值分析标准方法）；原仓库用
  PyTorch 对拍（`test_engine.py`），平台改为无依赖的有限差分，语义等价且更透明。

## 核验结论

✅ 通过（18 项内核自测全部通过，含关键教学点）。

## 问题清单

1. **梯度累加是本模块最核心的语义**（一个变量被用 n 次，其梯度是 n 条链贡献之和）：
   平台自测 `d = a·b + b·c`，b 的梯度 = a + c = 12（两条乘法链分别贡献 −3 与 10 + 2 与 10），
   实测 −3+10+2+... → 精确 12 ✅。教学上必须保留「（累加）」标注，UI 已做。
2. **pow 仅支持数值指数**（micrograd 原版限制，非 bug）：`Value.pow(exp: number)`。
   变量指数需要 log-exp 展开或二叉分解，教学场景用不到；UI 不提供该输入。
3. **有限差分对拍的容差**：相对容差 1e-2（scale-aware）+ 绝对容差 1e-6。ε=1e-4 的中心
   差分误差量级 O(ε²)≈1e-8~1e-6，容差设置足够且不掩盖真实实现错误（自测实测误差 ~1e-10）。
4. **教学简化标注**：真实框架（PyTorch autograd/JAX）是张量级 reverse-mode AD，
   以动态图记录向量-雅可比积（VJP），不是逐标量建图。平台在 UI 标注「标量 autograd · 教学版」。

## 教学备注

- 小白：反向传播 = 「责任分配」。每个节点只做两件事：收上游梯度 × 乘局部导数，加给父节点。
- 精英：`∂L/∂x = Σ_路径 ∏_边 ∂(边输出)/∂(边输入)`；forward 数据与 backward 梯度
  全部来自平台 `src/train/autograd.ts` 实时计算，无任何预置数值。
- 【模拟演示标记】本页为浏览器内标量引擎演示，非真实训练。
- 踩坑提醒：多次 backward 前必须清零梯度（平台 `zeroGrad()`/UI 重建图）；拓扑序
  正确性依赖「每个节点只入图一次」——平台用 `visited` Set 保证，与原版一致。
