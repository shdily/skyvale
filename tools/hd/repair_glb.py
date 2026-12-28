"""Write a normalized, uncompressed staging mesh without recompressing source albedo."""

import json
import struct
from pathlib import Path

import numpy as np

from analyze_geometry import glb_header


def albedo(path: Path):
    doc = glb_header(path)
    if len(doc.get("images", [])) != 1 or len(doc.get("materials", [])) != 1:
        raise ValueError("The staging writer requires one embedded albedo and one material")
    image = doc["images"][0]
    view = doc["bufferViews"][image["bufferView"]]
    material = doc["materials"][0]
    if "baseColorTexture" not in material.get("pbrMetallicRoughness", {}):
        raise ValueError("Unrecognized source material")
    if any(key in material for key in ("normalTexture", "occlusionTexture", "emissiveTexture")):
        raise ValueError("Unexpected auxiliary maps on an input GLB")
    with path.open("rb") as stream:
        stream.seek(12)
        length, = struct.unpack("<I", stream.read(4))
        stream.seek(20 + length)
        size, chunk = struct.unpack("<I4s", stream.read(8))
        offset = view.get("byteOffset", 0)
        if chunk != b"BIN\0" or offset + view["byteLength"] > size:
            raise ValueError("Invalid embedded image range")
        stream.seek(offset, 1)
        data = stream.read(view["byteLength"])
    return image["mimeType"], data, bool(material.get("doubleSided", False))


def encode(entity, pos, faces, normals, uv, original):
    mime, payload, double_sided = original
    blobs, buffers, accessors = bytearray(), [], []

    def append(raw, target=None):
        view = {"buffer": 0, "byteOffset": len(blobs), "byteLength": len(raw)}
        if target:
            view["target"] = target
        buffers.append(view)
        blobs.extend(raw)
        blobs.extend(b"\x00" * (-len(raw) % 4))

    def floats(data, kind, bounds=False):
        append(data.astype("<f4").tobytes(), 34962)
        attr = {"bufferView": len(buffers)-1, "componentType": 5126,
                "count": len(data), "type": kind}
        if bounds:
            attr.update(min=data.min(axis=0).tolist(), max=data.max(axis=0).tolist())
        accessors.append(attr)

    floats(pos, "VEC3", True)
    floats(normals, "VEC3")
    floats(uv * [1., -1.] + [0., 1.], "VEC2")
    small = len(pos) <= 65535
    append(faces.astype("<u2" if small else "<u4").tobytes(), 34963)
    accessors.append({"bufferView": 3, "componentType": 5123 if small else 5125,
                      "count": faces.size, "type": "SCALAR"})
    append(payload)
    doc = {
        "asset": {"version": "2.0", "generator": "Skyvale offline mesh preparation"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": entity, "mesh": 0}],
        "meshes": [{"name": entity, "primitives": [{
            "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
            "mode": 4, "indices": 3, "material": 0}]}],
        "materials": [{"name": "surface", "doubleSided": double_sided,
                       "pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
                                                "metallicFactor": 0, "roughnessFactor": .9}}],
        "textures": [{"sampler": 0, "source": 0}], "samplers": [{"magFilter": 9729, "minFilter": 9987}],
        "images": [{"mimeType": mime, "bufferView": 4}],
        "accessors": accessors, "bufferViews": buffers, "buffers": [{"byteLength": len(blobs)}],
    }
    table = json.dumps(doc, ensure_ascii=True, allow_nan=False, separators=(",", ":")).encode()
    table += b" " * (-len(table) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(table) + len(blobs), len(table), b"JSON")
    return header + table + struct.pack("<I4s", len(blobs), b"BIN\0") + blobs
