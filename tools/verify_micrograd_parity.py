"""Verify exact numerical parity (< 1e-12) between Godot 4.8 CompanionTrainingEngine
and real Karpathy micrograd automatic differentiation across all 90 training cases
(6 companion families x 3 datasets x 5 hyperparameter presets), plus optional cross-check
against legacy src/world/learning/companionTraining.ts.

Usage:
    GODOT_BIN=/path/to/godot MICROGRAD_PATH=/path/to/micrograd python tools/verify_micrograd_parity.py
"""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True

REPO_ROOT = Path(__file__).resolve().parents[1]
GAME_DIR = REPO_ROOT / "godot"
CONFIG_PATH = GAME_DIR / "data" / "companion_training.json"
DEFAULT_GODOT_BIN = Path(os.environ.get("GODOT_BIN", shutil.which("godot") or "godot"))

GRAD_TOL = 1e-12
WEIGHT_TOL = 1e-12


def _import_micrograd_value():
    """Import real Karpathy micrograd.engine.Value via pip package or MICROGRAD_PATH."""
    try:
        from micrograd.engine import Value  # type: ignore
        import micrograd.engine as mod  # type: ignore
        return Value, Path(mod.__file__).resolve()
    except ImportError:
        pass
    env_path = os.environ.get("MICROGRAD_PATH")
    candidates = [Path(env_path)] if env_path else []
    for candidate in candidates:
        engine_py = candidate / "micrograd" / "engine.py"
        if engine_py.is_file():
            sys.path.insert(0, str(candidate.resolve()))
            from micrograd.engine import Value  # type: ignore
            return Value, engine_py.resolve()
    raise FileNotFoundError(
        "Could not locate karpathy/micrograd. Install `micrograd` or set MICROGRAD_PATH to a local clone."
    )


def _run_godot_parity_dump() -> list[dict]:
    if not DEFAULT_GODOT_BIN.is_file():
        raise FileNotFoundError(f"Godot 4.8 CLI not found at {DEFAULT_GODOT_BIN}")
    cmd = [
        str(DEFAULT_GODOT_BIN),
        "--headless",
        "--path",
        str(GAME_DIR),
        "--script",
        "res://tests/run_core_tests.gd",
        "--",
        "--dump-training-parity",
    ]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"Godot parity dump exited with code {proc.returncode}\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    stdout = proc.stdout
    start_marker = "__PARITY_JSON_START__"
    end_marker = "__PARITY_JSON_END__"
    s_idx = stdout.find(start_marker)
    e_idx = stdout.find(end_marker)
    if s_idx == -1 or e_idx == -1 or e_idx <= s_idx:
        raise RuntimeError(f"Parity markers missing in Godot output:\n{stdout}\n{proc.stderr}")
    payload = stdout[s_idx + len(start_marker):e_idx].strip()
    return json.loads(payload)


def _optional_ts_crosscheck(godot_cases: list[dict]) -> dict | None:
    node_bin = shutil.which("node")
    ts_path = REPO_ROOT / "web" / "src" / "world" / "learning" / "companionTraining.ts"
    if not node_bin or not ts_path.is_file():
        return None
    source = r"""
import { TRAINING_DATASETS, TRAINING_FAMILIES, simulateCompanionTraining }
  from './web/src/world/learning/companionTraining.ts';
const cases = [];
for (const family of Object.keys(TRAINING_FAMILIES))
  for (const { id: datasetId } of TRAINING_DATASETS)
    for (const [batchSize, learningRate, l2, earlyStop] of [
      [2, .02, 0, false], [4, .32, .05, true], [8, .32, 0, true], [16, 1.6, 1.2, false], [16, .62, .3, true]
    ]) {
      const settings = { datasetId, learningRate, batchSize, l2, earlyStop };
      const access = { training: true, data: true, evaluation: true, regularization: true };
      const preview = simulateCompanionTraining(settings, access, family, 'validation');
      const committed = simulateCompanionTraining(settings, access, family, 'independent');
      cases.push({
        family,
        settings,
        series: preview.series,
        preview: preview.summary,
        committed: committed.summary,
        updates: preview.updates,
      });
    }
process.stdout.write(JSON.stringify(cases));
"""
    hook_js = (
        "import { registerHooks } from 'node:module';"
        "import { existsSync } from 'node:fs';"
        "import { fileURLToPath, pathToFileURL } from 'node:url';"
        "import path from 'node:path';"
        "registerHooks({"
        "  resolve(specifier, context, nextResolve) {"
        "    if (specifier.startsWith('.') && !path.extname(specifier) && context.parentURL) {"
        "      const candidate = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier + '.ts');"
        "      if (existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };"
        "    }"
        "    return nextResolve(specifier, context);"
        "  }"
        "});"
    )
    hook_url = "data:text/javascript," + hook_js.replace("%", "%25").replace("#", "%23")
    proc = subprocess.run(
        [node_bin, f"--import={hook_url}", "--input-type=module", "-"],
        input=source,
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        return {"skipped": True, "reason": proc.stderr.strip()[:200]}

    ts_cases = json.loads(proc.stdout)
    assert len(ts_cases) == len(godot_cases), f"Case count mismatch TS={len(ts_cases)} vs Godot={len(godot_cases)}"

    max_ts_grad_diff = 0.0
    max_ts_loss_diff = 0.0
    max_ts_scale_diff = 0.0
    for gd_c, ts_c in zip(godot_cases, ts_cases):
        assert gd_c["family"] == ts_c["family"]
        assert gd_c["preview"]["quality"] == ts_c["preview"]["quality"]
        assert gd_c["committed"]["quality"] == ts_c["committed"]["quality"]
        assert gd_c["preview"]["chosenStep"] == ts_c["preview"]["chosenStep"]
        assert gd_c["committed"]["chosenStep"] == ts_c["committed"]["chosenStep"]
        for split in ("preview", "committed"):
            for key in ("assistScale", "guardScale", "cooldownScale", "validationLoss", "trainLoss"):
                g_val = float(gd_c[split][key])
                t_val = float(ts_c[split][key])
                diff = abs(g_val - t_val)
                assert math.isclose(g_val, t_val, rel_tol=1e-12, abs_tol=1e-12), (
                    f"TS vs Godot mismatch on {gd_c['family']} {split}.{key}: "
                    f"godot={g_val}, ts={t_val}, diff={diff}"
                )
                max_ts_scale_diff = max(max_ts_scale_diff, diff / max(1.0, abs(t_val)))
        for s_idx in range(2):
            for g_v, t_v in zip(gd_c["series"][s_idx]["values"], ts_c["series"][s_idx]["values"]):
                g_val, t_val = float(g_v), float(t_v)
                diff = abs(g_val - t_val)
                assert math.isclose(g_val, t_val, rel_tol=1e-12, abs_tol=1e-12), (
                    f"TS vs Godot loss series mismatch: godot={g_val}, ts={t_val}, diff={diff}"
                )
                max_ts_loss_diff = max(max_ts_loss_diff, diff / max(1.0, abs(t_val)))
        assert len(gd_c["updates"]) == len(ts_c["updates"])
        for g_u, t_u in zip(gd_c["updates"], ts_c["updates"]):
            for i in range(3):
                g_val, t_val = float(g_u["gradient"][i]), float(t_u["gradient"][i])
                diff = abs(g_val - t_val)
                assert math.isclose(g_val, t_val, rel_tol=1e-12, abs_tol=1e-12), (
                    f"TS vs Godot gradient mismatch: godot={g_val}, ts={t_val}, diff={diff}"
                )
                max_ts_grad_diff = max(max_ts_grad_diff, diff / max(1.0, abs(t_val)))

    return {
        "compared": len(ts_cases),
        "max_ts_grad_diff": max_ts_grad_diff,
        "max_ts_loss_diff": max_ts_loss_diff,
        "max_ts_scale_diff": max_ts_scale_diff,
    }


def main() -> int:
    Value, micrograd_path = _import_micrograd_value()
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    expected_cases = len(config["families"]) * len(config["datasets"]) * 5

    godot_cases = _run_godot_parity_dump()
    assert len(godot_cases) == expected_cases, (
        f"Expected {expected_cases} training cases from Godot, got {len(godot_cases)}"
    )

    total_steps = 0
    max_grad_error = 0.0
    max_weight_error = 0.0

    for case in godot_cases:
        assert case["committedUpdatesMatch"], f"Assessment leaked into updates for {case['family']}"
        assert case["committedSeriesMatch"], f"Assessment leaked into series for {case['family']}"

        settings = case["settings"]
        updates = case["updates"]
        train_losses = case["series"][0]["values"]
        val_losses = case["series"][1]["values"]
        assert len(val_losses) == len(updates) + 1
        assert len(train_losses) == len(updates) + 1

        expected_chosen = val_losses.index(min(val_losses)) if settings["earlyStop"] else len(updates)
        for split in ("preview", "committed"):
            assert case[split]["chosenStep"] == expected_chosen
            assert abs(case[split]["validationLoss"] - val_losses[expected_chosen]) < 1e-12
            assert abs(case[split]["trainLoss"] - train_losses[expected_chosen]) < 1e-12

        previous = [0.0, 0.0, 0.0]
        l2 = float(settings["l2"])
        lr = float(settings["learningRate"])
        batch_size = int(settings["batchSize"])

        for step_idx, update in enumerate(updates):
            for i in range(3):
                assert abs(float(update["before"][i]) - previous[i]) < 1e-12, (
                    f"Weight continuity broken at {case['family']} step {step_idx}"
                )
            batch = update["batch"]
            assert len(batch) == batch_size

            # Independent Karpathy micrograd autograd over batch MSE + L2 on w0, w1 ONLY.
            w = [Value(x) for x in previous]
            errors = []
            for row in batch:
                x0, x1, bias = row["features"]
                assert bias == 1.0 and row["label"] in (-1, 1)
                pred = w[0] * float(x0) + w[1] * float(x1) + w[2]
                errors.append((pred - float(row["label"])) ** 2)
            objective = sum(errors) / len(errors) + l2 * (w[0] ** 2 + w[1] ** 2)
            objective.backward()

            for i, weight in enumerate(w):
                grad_err = abs(weight.grad - float(update["gradient"][i]))
                assert math.isfinite(grad_err) and grad_err < GRAD_TOL, (
                    f"Gradient parity failed ({case['family']} step {step_idx} dim {i}): "
                    f"micrograd={weight.grad}, godot={update['gradient'][i]}, err={grad_err}"
                )
                expected_after = weight.data - lr * weight.grad
                weight_err = abs(expected_after - float(update["after"][i]))
                assert math.isfinite(weight_err) and weight_err < WEIGHT_TOL, (
                    f"Weight update parity failed ({case['family']} step {step_idx} dim {i}): "
                    f"micrograd={expected_after}, godot={update['after'][i]}, err={weight_err}"
                )
                max_grad_error = max(max_grad_error, grad_err)
                max_weight_error = max(max_weight_error, weight_err)

            total_steps += 1
            previous = [float(x) for x in update["after"]]

    ts_report = _optional_ts_crosscheck(godot_cases)

    report = {
        "status": "PASS",
        "micrograd_source": str(micrograd_path),
        "cases_verified": len(godot_cases),
        "families": sorted(set(c["family"] for c in godot_cases)),
        "total_minibatch_steps": total_steps,
        "max_abs_grad_error": max_grad_error,
        "max_abs_weight_error": max_weight_error,
        "grad_tolerance": GRAD_TOL,
        "ts_parity": ts_report,
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
