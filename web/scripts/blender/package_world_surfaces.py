"""Move identical embedded PBR images into a shared library after a Blender export."""

import hashlib
import json
import struct
from pathlib import Path


MODELS = Path(__file__).resolve().parents[2] / "public" / "models"
WORLD_MODELS = (
    "alpine_pine", "floating_island_rock", "grand_citadel", "tree_of_knowledge",
    "boss_hydra", "boss_titan", "boss_overlord",
)


def align(data, padding=b"\0"):
    return data + padding * (-len(data) % 4)


def package_model(path):
    source = path.read_bytes()
    magic, version, total, json_size, json_tag = struct.unpack_from("<4s4I", source)
    assert (magic, version, total, json_tag) == (b"glTF", 2, len(source), 0x4E4F534A)
    doc = json.loads(source[20:20 + json_size])
    binary_size, binary_tag = struct.unpack_from("<2I", source, 20 + json_size)
    binary = source[28 + json_size:]
    assert len(binary) == binary_size and binary_tag == 0x004E4942 and len(doc["buffers"]) == 1

    views = doc["bufferViews"]
    extracted = set()
    for image in doc["images"]:
        if "bufferView" not in image:
            if not (path.parent / image["uri"]).is_file():
                raise FileNotFoundError(image["uri"])
            continue
        index = image.pop("bufferView")
        view = views[index]
        start = view.get("byteOffset", 0)
        data = binary[start:start + view["byteLength"]]
        extension = {"image/jpeg": "jpg", "image/png": "png"}[image["mimeType"]]
        digest = hashlib.sha256(data).hexdigest()[:16]
        role = image["name"].rsplit("_", 1)[-1]
        relative = Path("surfaces") / f"{role}-{digest}.{extension}"
        target = path.parent / relative
        target.parent.mkdir(exist_ok=True)
        if target.exists():
            if target.read_bytes() != data:
                raise ValueError(f"Texture name collision: {target}")
        else:
            target.write_bytes(data)
        image["uri"] = relative.as_posix()
        extracted.add(index)

    if not extracted:
        return
    # These Blender exports contain standard accessors and static, uncompressed geometry.
    kept, remap, packed = [], {}, bytearray()
    for index, view in enumerate(views):
        if index in extracted:
            continue
        assert view["buffer"] == 0 and "extensions" not in view
        start = view.get("byteOffset", 0)
        remap[index] = len(kept)
        kept.append({**view, "byteOffset": len(packed)})
        packed.extend(align(binary[start:start + view["byteLength"]]))
    for accessor in doc["accessors"]:
        assert "sparse" not in accessor
        accessor["bufferView"] = remap[accessor["bufferView"]]
    doc["bufferViews"] = kept
    doc["buffers"][0]["byteLength"] = len(packed)
    encoded = align(json.dumps(doc, separators=(",", ":")).encode(), b" ")
    header = struct.pack("<4s4I", b"glTF", 2, 28 + len(encoded) + len(packed), len(encoded), json_tag)
    replacement = path.with_suffix(".glb.tmp")
    replacement.write_bytes(header + encoded + struct.pack("<2I", len(packed), binary_tag) + packed)
    replacement.replace(path)


if __name__ == "__main__":
    for model in WORLD_MODELS:
        package_model(MODELS / f"{model}.glb")
