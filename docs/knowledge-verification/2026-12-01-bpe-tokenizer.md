# 知识核验 · BPE 分词（P2 分词动画）

## 核验主题

字节对编码（BPE）训练算法的逐步合并语义：预切分 → 字符级起点 → 相邻词对计数 →
合并最高频对 → 记录 merge 规则；merge 顺序敏感的编码过程；压缩比。

## 溯源来源

- 算法出处：Sennrich, Haddow & Birch, *Neural Machine Translation of Rare Words with
  Subword Units*, ACL 2016（arXiv:1607.04646 §3）——BPE 引入 NLP 的原始论文。
  核心循环与平台实现一致：`stats = 统计词对；merge 最高频对；重复`。
- 主流变体：Radford et al., *Language Models are Unsupervised Multitask Learners*
  (GPT-2, 2019) §2.2——byte-level BPE（先按 UTF-8 字节切，词表 50257，无 OOV）。
  Hugging Face Tokenizers / OpenAI tiktoken 均为 byte 级实现。
- 实现语义：rasbt/LLMs-from-scratch ch02 `BPETokenizerSimple`
  （本地 `基座架构/LLMs-from-scratch/`，Apache-2.0，© Sebastian Raschka）：
  预切分正则、词对计数、贪心合并、按训练顺序应用 merge。

## 核验结论

✅ 通过（带实现范围标注，见问题清单）。

## 问题清单

1. **平台实现是「字符级经典 BPE」，不是 GPT-2 byte-level BPE**：教学范围限定。
   差异点：GPT-2 以 UTF-8 字节为初始符号（任意文字可编码、无 OOV），平台以可见字符
   为初始符号。UI 在精英模式明确标注「GPT-2 用的是 byte 级变体」，不冒充真实分词器。
2. **预切分简化**：LLMs-from-scratch 正则 `([,.:;?_!"()\']|--|\s)` 保留空格 token；
   平台去掉纯空格 token（动画可读性优先），词/标点切分语义不变。已在 UI 标注。
3. **并列频次的选择顺序**：原论文与 LLMs-from-scratch 均取「最高频，并列时取先出现」，
   平台用 `count > bestFreq` 严格大于比较，等价于「先插入者优先」，语义一致。
4. **合并提前终止条件**：平台在最高频 < 2 时停止（无重复对可合并），与教材
   「无 pair 出现两次即结束」一致。演示语料 7 步后终止（自测通过）。
5. **编码必须按训练顺序应用 merge**（BPE 的顺序敏感性）：平台 `bpeEncode` 依
   steps 顺序逐个应用，与 `BPETokenizerSimple.encode` 一致。自测：'the cat sat'
   用训练出的规则编码为 3 个词级 token ✅。

## 教学备注

- 小白：BPE 反复做一件事——「把语料里最常一起出现的两个 token 焊成一个新 token」。
  词表从 26 个字母长到几万个「常用零件」，句子越切越省。
- 精英：训练复杂度 O(步数 × 语料)；真实分词器用增量更新与优先队列加速。
  压缩比是评价 BPE 训练的直接指标（平台实时显示 before → after）。
- 【模拟演示标记】教学语料预置、算法实时运行；本页非真实训练。
- 踩坑提醒：① merge 顺序错了编码就错了（必须按训练顺序）；② byte-level 才能覆盖
  中文/emoji（字符级 BPE 遇到未见字符会 OOV）；③ 子词不等于语义单元——
  「cat」可能被切成「ca」「t」，高频英语词通常完整保留。
