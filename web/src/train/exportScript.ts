/**
 * Export the current experiment as a runnable PyTorch script.
 * The point is honesty: what you tuned in the browser is what the script does.
 */

export interface ExportConfig {
  dataset: 'mnist' | 'moons';
  hidden: number;
  lr: number;
  batch: number;
  epochs: number;
}

export function buildPyTorchScript(config: ExportConfig): string {
  const header = `"""
ModelTrainLab 3D — exported training script
Dataset : ${config.dataset === 'mnist' ? 'MNIST (handwritten digits)' : 'two moons (2-D toy data)'}
Model   : MLP hidden=${config.hidden}
Optim   : Adam(lr=${config.lr})
Batch   : ${config.batch}
Epochs  : ${config.epochs}

This mirrors the in-browser experiment. Run:
    pip install torch torchvision scikit-learn
    python train_export.py
"""
`;

  if (config.dataset === 'mnist') {
    return `${header}
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, transforms

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

transform = transforms.Compose([
    transforms.ToTensor(),                      # [0,1], shape (1,28,28)
    transforms.Normalize((0.1307,), (0.3081,)), # MNIST mean/std
])

train_set = datasets.MNIST(root="./data", train=True, download=True, transform=transform)
test_set = datasets.MNIST(root="./data", train=False, download=True, transform=transform)

train_loader = DataLoader(train_set, batch_size=${config.batch}, shuffle=True, num_workers=2)
test_loader = DataLoader(test_set, batch_size=512, shuffle=False)

class MLP(nn.Module):
    def __init__(self, hidden=${config.hidden}):
        super().__init__()
        self.net = nn.Sequential(
            nn.Flatten(),
            nn.Linear(28 * 28, hidden),
            nn.ReLU(),
            nn.Linear(hidden, 10),
        )

    def forward(self, x):
        return self.net(x)

model = MLP().to(DEVICE)
optimizer = torch.optim.Adam(model.parameters(), lr=${config.lr})
criterion = nn.CrossEntropyLoss()

def evaluate():
    model.eval()
    correct = total = 0
    with torch.no_grad():
        for images, labels in test_loader:
            images, labels = images.to(DEVICE), labels.to(DEVICE)
            preds = model(images).argmax(dim=1)
            correct += (preds == labels).sum().item()
            total += labels.size(0)
    model.train()
    return correct / total

for epoch in range(${config.epochs}):
    running = 0.0
    for step, (images, labels) in enumerate(train_loader, start=1):
        images, labels = images.to(DEVICE), labels.to(DEVICE)
        optimizer.zero_grad()
        loss = criterion(model(images), labels)
        loss.backward()
        optimizer.step()
        running += loss.item()
        if step % 100 == 0:
            print(f"epoch {epoch + 1} step {step}: loss={running / 100:.4f}")
            running = 0.0
    print(f"epoch {epoch + 1} done, test acc = {evaluate() * 100:.2f}%")

torch.save(model.state_dict(), "mnist_mlp.pt")
print("saved -> mnist_mlp.pt")
`;
  }

  return `${header}
import torch
import torch.nn as nn
from sklearn.datasets import make_moons
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

DEVICE = "cpu"

X, y = make_moons(n_samples=600, noise=0.12, random_state=7)
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=7)

scaler = StandardScaler().fit(X_train)
X_train = torch.tensor(scaler.transform(X_train), dtype=torch.float32)
X_test = torch.tensor(scaler.transform(X_test), dtype=torch.float32)
y_train = torch.tensor(y_train, dtype=torch.long)
y_test = torch.tensor(y_test, dtype=torch.long)

class MLP(nn.Module):
    def __init__(self, hidden=${config.hidden}):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(2, hidden),
            nn.ReLU(),
            nn.Linear(hidden, hidden),
            nn.ReLU(),
            nn.Linear(hidden, 2),
        )

    def forward(self, x):
        return self.net(x)

model = MLP().to(DEVICE)
optimizer = torch.optim.Adam(model.parameters(), lr=${Math.max(config.lr, 0.01)})
criterion = nn.CrossEntropyLoss()

for epoch in range(${Math.max(config.epochs, 50)}):
    permutation = torch.randperm(X_train.size(0))
    for i in range(0, X_train.size(0), ${config.batch}):
        idx = permutation[i : i + ${config.batch}]
        optimizer.zero_grad()
        loss = criterion(model(X_train[idx]), y_train[idx])
        loss.backward()
        optimizer.step()
    with torch.no_grad():
        acc = (model(X_test).argmax(dim=1) == y_test).float().mean().item()
    if (epoch + 1) % 10 == 0:
        print(f"epoch {epoch + 1}: loss={loss.item():.4f}, test acc={acc * 100:.1f}%")

torch.save(model.state_dict(), "moons_mlp.pt")
print("saved -> moons_mlp.pt")
`;
}
