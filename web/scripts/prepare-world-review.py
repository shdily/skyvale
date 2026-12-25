"""Prepare two independently masked review packs from native game captures."""
import argparse
import json
import os
from pathlib import Path
import random
import shutil

from PIL import Image

PROBES = {
    "world-canyon-arch": [(4820, 1960), (3860, 2010), (4180, 3760)],
    "world-arch-basin": [(3940, 1650)],
    "world-canyon-dawn": [(5060, 880), (4880, 1780)],
    "world-canyon-tide": [(4700, 2380)],
    "world-sky": [(4600, 425), (7020, 3510)],
    "showcase-harbor-sunset": [(4370, 3750), (6500, 2710), (4780, 1250)],
    "showcase-mirror-spires": [(4000, 2790)],
    "showcase-rain-bridge": [(3100, 1800), (1750, 2540)],
    "showcase-snow-blizzard": [(2800, 1750), (5200, 1050), (1700, 2400)],
    "showcase-storm-citadel": [(4550, 900)],
    "showcase-portal-ref20": [(6580, 2970), (3210, 2000), (3210, 3450)],
    "sanctuary-cavern-gorge": [(4500, 3320)],
    "sanctuary-grotto-curtain": [(4200, 1750), (4740, 2690), (4880, 3120)],
    "sanctuary-grotto-lagoon": [(4310, 2530), (3750, 620)],
    "sanctuary-illusion-ocean": [(555, 2320), (6060, 2290), (3520, 4150), (3590, 3930)],
    "sanctuary-ruins-citadel": [(2450, 3660), (3800, 800), (6120, 2650)],
}


def find_capture(directory, scene):
    for name in (f"{scene}-8k.png", f"gv29-{scene}-8k.png"):
        file = directory / name
        if file.is_file():
            return file
    raise FileNotFoundError(directory / (scene + "-8k.png"))


def link_or_copy(source, destination):
    try:
        os.link(source, destination)
    except OSError:
        shutil.copyfile(source, destination)


def make_pack(root, name, refs, inputs, randomizer):
    run = root / name
    if run.exists():
        raise FileExistsError(run)
    ref_dir = run / "references"
    ref_dir.mkdir(parents=True)
    for index, path in enumerate(refs):
        link_or_copy(path, ref_dir / f"REF{index:02}.png")
    key = {}
    for scene, pair in inputs.items():
        labels = ["A", "B"]
        randomizer.shuffle(labels)
        key[scene] = labels[1]
        for file, label in zip(pair, labels):
            dest = run / scene / label
            dest.mkdir(parents=True)
            link_or_copy(file, dest / "native.png")
            with Image.open(file) as picture:
                if picture.size != (7680, 4320):
                    raise ValueError(f"{file} has dimensions {picture.size}")
                overview = picture.copy()
                overview.thumbnail((960, 540), Image.Resampling.LANCZOS)
                overview.convert("RGB").save(dest / "overview.jpg", quality=92)
                for index, (x, y) in enumerate(PROBES[scene], 1):
                    box = (x - 256, y - 160, x + 256, y + 160)
                    picture.crop(box).save(dest / f"crop-{index}-{x}-{y}.png")
    (root / f"{name}-key.json").write_text(json.dumps(key, indent=2), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--references", type=Path, default=Path("高画质终版"))
    parser.add_argument("--baseline-capture", action="append", nargs=2, metavar=("SCENE", "FILE"), default=[],
                        help="Replace a baseline frame with a retake from the same camera as the candidate.")
    options = parser.parse_args()
    refs = sorted(options.references.glob("*.png"))
    if len(refs) != 22:
        raise ValueError(f"Expected 22 references, found {len(refs)}")
    retakes = {scene: Path(file) for scene, file in options.baseline_capture}
    invalid = set(retakes) - PROBES.keys()
    if invalid:
        parser.error(f"Unknown baseline retakes: {', '.join(sorted(invalid))}")
    inputs = {
        scene: (retakes[scene] if scene in retakes else find_capture(options.baseline, scene),
                find_capture(options.candidate, scene))
        for scene in PROBES
    }
    for reviewer in ("blind-a", "blind-b"):
        make_pack(options.candidate, reviewer, refs, inputs, random.SystemRandom())


if __name__ == "__main__":
    main()
