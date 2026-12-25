# 知识核验 · 正弦位置编码

## 核验主题

Transformer 正弦位置编码（sinusoidal positional encoding）的公式、维度约定与当前定位。

## 溯源来源

- 原始论文：Vaswani et al., 2017, *Attention Is All You Need*, §3.5（arXiv:1706.03762）：
  PE(pos, 2i) = sin(pos / 10000^(2i/d_model))；PE(pos, 2i+1) = cos(pos / 10000^(2i/d_model))。
- 移植实现：poloclub/transformer-explainer `computePositionalEncodings`（MIT），
  公式与论文一致（偶维 sin / 奇维 cos，同一频率 10000^(2k/d)）。
- 交叉验证：labml.ai annotated implementations `transformers/positional_encoding.py`（MIT）
  与 Karpathy *nn-zero-to-hero* lecture 6（GPT 讲座）中的写法一致。

## 核验结论

✅ 通过。

## 问题清单

1. **「偶维 sin、奇维 cos」只是论文的交错约定**：数学上等价于「前一半 sin、后一半 cos」。
   平台 `src/train/positional.ts` 遵循论文交错约定（与移植源一致）；教学时应说明这只是约定，
   不是本质区别。
2. **版本区分（必须标注）**：正弦编码是 2017 原始 Transformer 的方案；当前主流开源 LLM
   （LLaMA / Qwen / Mistral 等）普遍采用 **RoPE（旋转位置编码）**，GPT-2 时代用可学习
   位置嵌入。【当前主流推荐 RoPE（LLM 场景）；正弦编码作为教学基准与外推性质演示保留】。
   两者都做过的探索（如 ALiBi）在 2.5 章如需展开，另行核验。
3. **外推性质表述**：正弦编码对更长序列有一定外推能力，但「可以完美外推」是错误说法——
   论文只证明了它是确定性函数且相对位置可由线性变换表示。平台文案避免该表述。

## 教学备注

- 小白：给每个词发一张「位置身份证」，身份证上的数字由 sin/cos 生成，相邻位置相似、
  远处不同——模型靠它知道词的先后顺序。
- 精英：频率呈几何级数 10000^(-2k/d)，低维高频、高维低频，构成类似二进制的多尺度编码。
- 【模拟演示标记】`peMatrix` 输出供 3D 曲面/热图演示，无训练语义。
- 自检：`peSelfTest()` 校验 PE(0,0)=0、PE(0,1)=1、同频 sin²+cos²=1。
