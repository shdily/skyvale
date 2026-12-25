# 内置小样本数据集说明 / Built-in Datasets

本目录登记仓库内的小样本教学数据集。**本仓库永不提交任何预训练模型权重**（`.pt/.pth/.onnx/.safetensors/.bin/.h5/.ckpt`）。

## 已内置：Skyvale Synthetic Handwritten Digits（原创合成手写数字集）

- **Web 运行路径**：`web/public/datasets/mnist-lite.json`（1.80 MB，懒加载）
- **Godot 同步副本**：`godot/data/mnist_lite.json`（1.80 MB）
- **生成脚本**：`tools/generate_synthetic_digits.mjs`（可随时无依赖重新生成）
- **许可协议**：**CC0-1.0 / MIT**（100% 由本项目程序化矢量笔触与形变合成，不含第三方 MNIST 原图数据，无商业使用限制）
- **数据结构**：1,500 张训练 + 300 张测试（0–9 每类 150/30 均衡抽样），28×28 uint8 灰度图（base64 打包），用于 Web 端 `#/first` 画板、`#/lab` TensorFlow.js 实时训练及 Godot 端 `godot/core/ml/MnistPipeline.gd`。

> 历史基于第三方 MNIST 抽样的旧数据集已移至仓库外隔离目录，不再随本公开仓库分发。
