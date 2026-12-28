"""Match self-contained GLBs to reference triples and the active game catalog.

Run python -B tools/hd/analyze_sources.py --root <project>. All generated data,
including thumbnails, geometry caches and manual overrides, stays in the private
work directory. Requires Python 3.11+, numpy, scipy, Pillow, trimesh and opencv.
"""

import argparse
import json
import math
import os
import re
import statistics
from pathlib import Path

for variable in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[variable] = "1"

import numpy as np

from analyze_geometry import VIEWS, scan
from analyze_views import assign, reference_views


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def save(path, value):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                    encoding="utf-8")
    temp.replace(path)


def private_dir(root):
    work = root / "web/private-assets/work"
    if work.resolve() != work:
        raise ValueError("Private workspace must not be redirected")
    work.mkdir(parents=True, exist_ok=True)
    return work


def decode_dir(name):
    try:
        return name.encode("gb18030").decode("utf-8")
    except UnicodeError:
        return name


def reference_heights(folder):
    heights = {}
    for path in sorted(folder.glob("README*.md")):
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            cols = [cell.strip(" \t" + chr(96)) for cell in line.split("|")]
            if len(cols) < 6:
                continue
            match = re.search(r"\d+(?:\.\d+)?\s*×\s*([\d.]+)\s*×", cols[5])
            if match:
                heights[cols[2]] = float(match.group(1))
    return heights


class Catalog:
    """Resolve stable keys through the game files, independently of translated labels."""

    def __init__(self, root):
        world = root / "web/src/world"
        rpg = world / "rpg"
        self.travellers = set(re.findall(r"\bid:\s*['" + '"' + r"]([\w-]+)",
                                         (rpg / "travellers.ts").read_text(encoding="utf-8")))
        self.npcs = {d["id"] for d in read(rpg / "residents.json")}
        self.pets = read(rpg / "companionSpecies.json")["species"]
        self.roaming = read(rpg / "petSpeciesExpanded.json")["species"]
        self.adversaries = read(rpg / "adversaries.json")
        guardian_code = (world / "nodes/SanctuaryGuardians.ts").read_text(encoding="utf-8")
        self.guardians = {key: ident for ident, key in re.findall(
            r"\[\s*'([\w-]+)'\s*,\s*(\w+)\s*\]", guardian_code)}
        self.guardian_ids = {d["eliteEnemy"]["id"] for d in read(rpg / "sanctuaryContent.json")}
        self.sky = [p.stem for p in (world / "render").glob("*.ts")]

    def identify(self, ref):
        rid = ref["model_id"]
        kind, _, key = rid.partition("_")
        shape, height, extension = key, None, False
        if kind == "traveller":
            if key not in self.travellers:
                raise ValueError(f"Missing traveller {key}")
            source = "rpg/travellers.ts"
        elif kind == "character":
            key, kind = rid, "traveller"
            extension = key not in self.travellers
            source = "extension" if extension else "rpg/travellers.ts"
        elif kind == "npc":
            key = rid.replace("_", "-")
            if key not in self.npcs:
                raise ValueError(f"Missing NPC {key}")
            source = "rpg/residents.json"
        elif kind == "pet":
            shape = self.pets[key]["shape"]
            source = "rpg/companionSpecies.json"
        elif kind == "roaming":
            species = [(info["dex"], ident) for ident, info in self.roaming.items()
                       if info["shape"] == shape]
            _, key = min(species)
            height = self.roaming[key].get("height")
            source = "rpg/petSpeciesExpanded.json"
        elif kind == "guardian":
            key = self.guardians[key]
            if key not in self.guardian_ids:
                raise ValueError(f"Missing guardian {key}")
            source = "rpg/sanctuaryContent.json"
        elif kind in ("boss", "enemy"):
            archetype = key + ("-boss" if kind == "boss" else "")
            key = next(e["id"] for e in self.adversaries if e["archetype"] == archetype)
            source = "rpg/adversaries.json"
        elif kind == "sky":
            module = next(name for name in self.sky if name.lower() == rid.replace("_", "").lower())
            source = f"render/{module}.ts"
            key = rid.replace("_", "-")
            extension = True
        else:
            raise ValueError(f"Unrecognized category {kind}")
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}", key):
            raise ValueError("Unusable catalog identifier")
        return {"kind": kind, "entityId": key, "gameId": key, "catalogSource": source,
                "extension": extension, "shape": shape, "heightM": height}


def default_rig(entry):
    if entry["kind"] in ("traveller", "npc"):
        return "humanoid"
    shape = entry["shape"]
    if shape in ("bird", "bug", "griffin") or "moth" in entry["entityId"]:
        return "winged"
    if shape in ("fox", "bear", "foundation", "shell"):
        return "quadruped"
    if shape in ("ray", "whale", "fish", "jelly", "shark", "snail"):
        return "aquatic"
    if shape == "hydra":
        return "serpentine"
    return "biped"


def input_files(folder):
    files = []
    for path in folder.rglob("*.glb"):
        if "__MACOSX" in path.parts or path.name.startswith("._"):
            continue
        if not path.resolve().is_relative_to(folder.resolve()):
            raise ValueError("Source symlink outside asset directory")
        files.append(path)
    if not files:
        raise ValueError("No GLB inputs")
    return sorted(files)


def analyze(root):
    work = private_dir(root)
    source_dir = root / "model/模型"
    ref_dir = root / "model/建模参考_整理版"
    files = input_files(source_dir)
    refs = [ref for ref in read(ref_dir / "manifest.json") if not ref["category"].startswith("99")]
    catalog = Catalog(root)
    records = [catalog.identify(ref) for ref in refs]
    heights = reference_heights(ref_dir)
    player_default = statistics.median(h for key, h in heights.items() if key.startswith("traveller_"))
    policy = read(work / "analysis-policy.json") if (work / "analysis-policy.json").is_file() else {}
    metadata, views = zip(*(scan(path, work / "analysis") for path in files))
    folders = [ref_dir / ref["category"] / ref["folder"] for ref in refs]
    if any(not folder.resolve().is_relative_to(ref_dir.resolve()) for folder in folders):
        raise ValueError("Reference folder outside model directory")
    targets = [reference_views(folder, work / "analysis") for folder in folders]
    categories = [decode_dir(f.parent.name) for f in files]
    allowed = np.array([[label not in ("人物", "生物") or
                         ((label == "人物") == (entry["kind"] in ("traveller", "npc")))
                         for entry in records] for label in categories])
    matches = assign(views, targets, allowed)
    result = []
    for i, match in enumerate(matches):
        j = match["target"]
        key = refs[j]["model_id"]
        entry = records[j].copy()
        asset_policy = policy.get(entry["entityId"], {})
        if "heightM" in asset_policy:
            entry["heightM"], unit_source = float(asset_policy["heightM"]), "policy"
        elif entry["heightM"]:
            unit_source = "catalog"
        elif key in heights:
            entry["heightM"], unit_source = heights[key], "reference"
        elif entry["kind"] == "traveller":
            entry["heightM"], unit_source = player_default, "median traveller"
        else:
            raise ValueError(f"Supply private heightM policy for {entry['entityId']}")
        height = entry["heightM"]
        if not 0 < height < 1000:
            raise ValueError("Invalid target height")
        rig = asset_policy.get("rig", default_rig(entry))
        if rig not in ("humanoid", "quadruped", "winged", "aquatic", "serpentine", "biped"):
            raise ValueError(f"Invalid rig for {entry['entityId']}")
        angle = match["views"][0]
        yaw = (2 * math.pi * angle / VIEWS + math.pi) % (2 * math.pi) - math.pi
        forward = [-math.sin(yaw), 0., math.cos(yaw)]
        axis = {0: "+Z", VIEWS//4: "-X", VIEWS//2: "-Z", 3*VIEWS//4: "+X"}.get(angle, "oblique")
        model = dict(metadata[i])
        # A suspended fin or wing-tip is not the pivot of a swimming or flying rig.
        origin = model["origin"]
        model["footOrigin"] = origin
        if rig in ("aquatic", "winged", "serpentine"):
            model["origin"] = [float((a+b)*.5) if n != 1 else float(a)
                               for n, (a, b) in enumerate(zip(*model["bounds"]))]
        model.update(entry)
        model.update({
            "referenceId": key, "referenceDir": folders[j].relative_to(root).as_posix(),
            "source": files[i].relative_to(root).as_posix(), "sourceCategory": categories[i],
            "sourceUp": "+Y", "sourceForward": axis, "forwardVector": forward, "yawRad": yaw,
            "scale": height / model["dimensions"][1], "heightSource": unit_source, "rig": rig,
            "confidence": match["confidence"], "score": round(1 - match["cost"], 6),
            "margin": round(match["margin"], 6), "reverseMargin": round(match["reverseMargin"], 6),
            "viewIndices": match["views"], "terms": match["terms"],
        })
        for field in ("alternatives", "structuralAlternatives"):
            model[field] = [{"referenceId": refs[k]["model_id"], "cost": round(score, 6)}
                            for k, score in match[field]]
        result.append(model)
    if len({item["entityId"] for item in result}) != len(files):
        raise ValueError("Repeated target key")
    matched = {m["target"] for m in matches}
    report = {
        "version": 1, "models": result, "totalBytes": sum(item["bytes"] for item in result),
        "scoreDefinition": "1 - weighted distance. Not a probability.",
        "distanceTerms": ["logAspect", "hsv", "silhouette", "lab"],
        "transform": "v' = Ry(yawRad) * (v - origin) * scale",
        "unmatchedReferences": [ref["model_id"] for j, ref in enumerate(refs) if j not in matched],
        "unmatchedEntities": [e["entityId"] for j, e in enumerate(records) if j not in matched],
        "extensions": [e["entityId"] for e in result if e["extension"]],
        "review": [e["entityId"] for e in result if e["confidence"] != "high"],
    }
    save(work / "mapping.json", report)
    print(json.dumps({"models": len(result), "bytes": report["totalBytes"], "review": len(report["review"]),
                      "needsPaint": sum(item["texture"]["needsPaint"] for item in result)}), flush=True)
    from analyze_review import build_review
    build_review(work, report, views, targets, matches)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    analyze(parser.parse_args().root.resolve())
