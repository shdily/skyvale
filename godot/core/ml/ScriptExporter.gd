class_name ScriptExporter
extends RefCounted
## 训练脚本导出 —— 对应 Three.js 源 src/train/exportScript.ts（149 行）。
## 把浏览器里调好的实验导出为可运行的 PyTorch 脚本——「你在浏览器里调的，
## 就是脚本做的」，诚实性是这个模块存在的全部意义。
##
## 输出字符串与 TS 模板逐字符一致（含插值）；数字→字符串采用 JS String() 语义
## （整数无小数点；浮点最短往返表示）。极端指数值（<1e-6 或 ≥1e21）JS 用科学计数法
## 而 Godot 格式不同——导出场景的学习率/轮数不会落入该区间。

## JS String(number) 语义：整数 → 无小数点；浮点 → 最短十进制表示。
static func _js_num_str(value: Variant) -> String:
	if value is int:
		return str(value)
	var f := float(value)
	if f == floor(f) and absf(f) < 9.0e15:
		return str(int(f))
	return str(f)


## Export the current experiment as a runnable PyTorch script.
## config: {dataset: 'mnist'|'moons', hidden: int, lr: float, batch: int, epochs: int}
static func build_pytorch_script(config: Dictionary) -> String:
	var dataset := str(config.get("dataset", "moons"))
	var hidden := _js_num_str(config.get("hidden", 128))
	var lr := _js_num_str(config.get("lr", 0.001))
	var batch := _js_num_str(config.get("batch", 16))
	var epochs := _js_num_str(config.get("epochs", 3))
	var dataset_desc := "MNIST (handwritten digits)" if dataset == "mnist" else "two moons (2-D toy data)"

	var header_lines := [
		'"""',
		"ModelTrainLab 3D — exported training script",
		"Dataset : %s" % dataset_desc,
		"Model   : MLP hidden=%s" % hidden,
		"Optim   : Adam(lr=%s)" % lr,
		"Batch   : %s" % batch,
		"Epochs  : %s" % epochs,
		"",
		"This mirrors the in-browser experiment. Run:",
		"    pip install torch torchvision scikit-learn",
		"    python train_export.py",
		'"""',
	]
	var header := "\n".join(header_lines) + "\n"

	if dataset == "mnist":
		var body := "\n".join([
			"import torch",
			"import torch.nn as nn",
			"from torch.utils.data import DataLoader",
			"from torchvision import datasets, transforms",
			"",
			'DEVICE = "cuda" if torch.cuda.is_available() else "cpu"',
			"",
			"transform = transforms.Compose([",
			"    transforms.ToTensor(),                      # [0,1], shape (1,28,28)",
			"    transforms.Normalize((0.1307,), (0.3081,)), # MNIST mean/std",
			"])",
			"",
			'train_set = datasets.MNIST(root="./data", train=True, download=True, transform=transform)',
			'test_set = datasets.MNIST(root="./data", train=False, download=True, transform=transform)',
			"",
			"train_loader = DataLoader(train_set, batch_size=%s, shuffle=True, num_workers=2)" % batch,
			"test_loader = DataLoader(test_set, batch_size=512, shuffle=False)",
			"",
			"class MLP(nn.Module):",
			"    def __init__(self, hidden=%s):" % hidden,
			"        super().__init__()",
			"        self.net = nn.Sequential(",
			"            nn.Flatten(),",
			"            nn.Linear(28 * 28, hidden),",
			"            nn.ReLU(),",
			"            nn.Linear(hidden, 10),",
			"        )",
			"",
			"    def forward(self, x):",
			"        return self.net(x)",
			"",
			"model = MLP().to(DEVICE)",
			"optimizer = torch.optim.Adam(model.parameters(), lr=%s)" % lr,
			"criterion = nn.CrossEntropyLoss()",
			"",
			"def evaluate():",
			"    model.eval()",
			"    correct = total = 0",
			"    with torch.no_grad():",
			"        for images, labels in test_loader:",
			"            images, labels = images.to(DEVICE), labels.to(DEVICE)",
			"            preds = model(images).argmax(dim=1)",
			"            correct += (preds == labels).sum().item()",
			"            total += labels.size(0)",
			"    model.train()",
			"    return correct / total",
			"",
			"for epoch in range(%s):" % epochs,
			"    running = 0.0",
			"    for step, (images, labels) in enumerate(train_loader, start=1):",
			"        images, labels = images.to(DEVICE), labels.to(DEVICE)",
			"        optimizer.zero_grad()",
			"        loss = criterion(model(images), labels)",
			"        loss.backward()",
			"        optimizer.step()",
			"        running += loss.item()",
			"        if step % 100 == 0:",
			'            print(f"epoch {epoch + 1} step {step}: loss={running / 100:.4f}")',
			"            running = 0.0",
			'    print(f"epoch {epoch + 1} done, test acc = {evaluate() * 100:.2f}%")',
			"",
			'torch.save(model.state_dict(), "mnist_mlp.pt")',
			'print("saved -> mnist_mlp.pt")',
			"",
		])
		return header + "\n" + body

	# moons 分支：lr 下限 0.01、epochs 下限 50（与源码 Math.max 一致）。
	var moons_lr := _js_num_str(maxf(float(config.get("lr", 0.001)), 0.01))
	var moons_epochs := _js_num_str(maxf(float(config.get("epochs", 3)), 50.0))
	var moons_body := "\n".join([
		"import torch",
		"import torch.nn as nn",
		"from sklearn.datasets import make_moons",
		"from sklearn.model_selection import train_test_split",
		"from sklearn.preprocessing import StandardScaler",
		"",
		'DEVICE = "cpu"',
		"",
		"X, y = make_moons(n_samples=600, noise=0.12, random_state=7)",
		"X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=7)",
		"",
		"scaler = StandardScaler().fit(X_train)",
		"X_train = torch.tensor(scaler.transform(X_train), dtype=torch.float32)",
		"X_test = torch.tensor(scaler.transform(X_test), dtype=torch.float32)",
		"y_train = torch.tensor(y_train, dtype=torch.long)",
		"y_test = torch.tensor(y_test, dtype=torch.long)",
		"",
		"class MLP(nn.Module):",
		"    def __init__(self, hidden=%s):" % hidden,
		"        super().__init__()",
		"        self.net = nn.Sequential(",
		"            nn.Linear(2, hidden),",
		"            nn.ReLU(),",
		"            nn.Linear(hidden, hidden),",
		"            nn.ReLU(),",
		"            nn.Linear(hidden, 2),",
		"        )",
		"",
		"    def forward(self, x):",
		"        return self.net(x)",
		"",
		"model = MLP().to(DEVICE)",
		"optimizer = torch.optim.Adam(model.parameters(), lr=%s)" % moons_lr,
		"criterion = nn.CrossEntropyLoss()",
		"",
		"for epoch in range(%s):" % moons_epochs,
		"    permutation = torch.randperm(X_train.size(0))",
		"    for i in range(0, X_train.size(0), %s):" % batch,
		"        idx = permutation[i : i + %s]" % batch,
		"        optimizer.zero_grad()",
		"        loss = criterion(model(X_train[idx]), y_train[idx])",
		"        loss.backward()",
		"        optimizer.step()",
		"    with torch.no_grad():",
		"        acc = (model(X_test).argmax(dim=1) == y_test).float().mean().item()",
		"    if (epoch + 1) % 10 == 0:",
		'        print(f"epoch {epoch + 1}: loss={loss.item():.4f}, test acc={acc * 100:.1f}%")',
		"",
		'torch.save(model.state_dict(), "moons_mlp.pt")',
		'print("saved -> moons_mlp.pt")',
		"",
	])
	return header + "\n" + moons_body