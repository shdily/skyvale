"""Build a disposable copy of an OSS distribution for harbor-wave-texture-load.mjs.

From web, run python -B scripts/materials/prepare_wave_fixture.py OSS_DIST OUTPUT.
Requires Node, Python 3.11+, NumPy and Pillow. OUTPUT must be a new directory
outside OSS_DIST. Serve OUTPUT locally for the default PNG benchmark.
"""

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import runpy
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory


WEB = Path(__file__).resolve().parents[2]
GENERATOR = WEB / "assets/generated/harbor-wave-packets.py"
STEMS = ("harbor-wave-packets-height-4k", "harbor-wave-packets-normal-roughness-4k")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def check_source(source):
    require((source / "index.html").is_file() and (source / "assets").is_dir(),
            "Expected an OSS build with index.html and assets/")
    require(not (source / "hd-pack").exists(), "OSS_DIST must not include an HD pack")
    require(not any(p.name.startswith(STEMS) for p in (source / "assets").iterdir()),
            "The build already contains legacy packets. Supply a clean OSS build.")
    # Reuse the same file, link and embedded-asset checks as the Vite plugin.
    subprocess.run([
        "node", "--single-threaded", "--v8-pool-size=1", "--input-type=module", "--eval",
        "import {assertPublicClean} from '../tools/ossGuard.mjs'; assertPublicClean(process.argv[1]);",
        str(source),
    ], cwd=WEB, check=True)


def fingerprint(directory):
    return {p.relative_to(directory).as_posix(): digest(p) for p in directory.rglob("*") if p.is_file()}


def prepare_maps(work, assets):
    # Use the original full-resolution bake. Crest faces are a different 820-packet preset.
    sys.dont_write_bytecode = True
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"
    import numpy as np
    import PIL
    generator_hash = digest(GENERATOR)
    runpy.run_path(str(GENERATOR))["bake"](work, crest_faces=False)
    require(generator_hash == digest(GENERATOR), "Generator changed during bake")
    packet = json.loads((work / "harbor-wave-packets.json").read_text("utf-8"))
    expected = {"seed": 2026120940, "packets": 3400, "size": 4096, "heightRangeMeters": .004,
                "slopeRange": .26, "sideMeters": 8.192, "texelMeters": .002}
    for key, value in expected.items():
        require(packet[key] == value, f"Unexpected {key}={packet[key]}")
    require(abs(math.hypot(*packet["slopeRmsXZ"]) - .08) < 1e-6, "Slope calibration changed")
    require(0 < packet["heightRmsMeters"] < packet["heightRangeMeters"], "No height variation")
    require(all(.35 < r < 2.5 for r in packet["heightSeamToInteriorStepRmsXZ"]), "Height seam mismatch")
    require(all(0 < e < .02 for e in packet["slopeFiniteDifferenceRmsErrorXZ"]), "Slope mismatch")
    q05, q50, q95 = packet["roughnessP05P50P95"]
    require(.003 - 1e-7 <= q05 <= q50 < q95 <= .015, "Unexpected roughness distribution")
    require(set(packet["sha256"]) == {stem + ".png" for stem in STEMS}, "Unexpected texture pair")

    files = {}
    for stem in STEMS:
        file = work / (stem + ".png")
        sha = packet["sha256"][file.name]
        require(digest(file) == sha, f"Generator hash mismatch for {file.name}")
        with file.open("rb") as stream:
            head = stream.read(33)
        require(head[:16] == bytes.fromhex("89504e470d0a1a0a0000000d49484452") and
                struct.unpack(">IIBBBBB", head[16:29]) == (4096, 4096, 8, 2, 0, 0, 0),
                f"Invalid 4K RGB8 header for {file.name}")
        target = assets / f"{stem}-{sha[:16]}.png"
        file.rename(target)
        files["assets/" + target.name] = {"sha256": sha, "bytes": target.stat().st_size}
    return {"generator": GENERATOR.relative_to(WEB).as_posix(), "generatorSha256": generator_hash,
            "python": sys.version.split()[0], "numpy": np.__version__, "Pillow": PIL.__version__,
            "seed": packet["seed"], "packets": packet["packets"], "files": files}


def prepare(source, destination):
    source = source.resolve(strict=True)
    require(not os.path.lexists(destination), "OUTPUT already exists. Choose a new directory.")
    destination = destination.resolve()
    require(not destination.is_relative_to(source), "OUTPUT may not be inside OSS_DIST")
    check_source(source)
    before = fingerprint(source)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".wave-fixture-", dir=destination.parent) as scratch:
        work = Path(scratch)
        stage = work / "dist"
        shutil.copytree(source, stage)
        result = prepare_maps(work, stage / "assets")
        additions = {name: info["sha256"] for name, info in result["files"].items()}
        require(fingerprint(stage) == before | additions, "Inexact build copy or unexpected files")
        require(fingerprint(source) == before, "OSS_DIST changed while preparing the fixture")
        require(not os.path.lexists(destination), "OUTPUT appeared during preparation")
        stage.rename(destination)
    return {"output": str(destination), "copiedFiles": len(before), **result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("OSS_DIST", type=Path)
    parser.add_argument("OUTPUT", type=Path)
    args = parser.parse_args()
    try:
        result = prepare(args.OSS_DIST, args.OUTPUT)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
