"""Encode harbor wave packet textures with the Khronos KTX command line tool."""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
from tempfile import mkdtemp

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
GENERATED = ROOT / 'assets' / 'generated'
SIZES = {'4k': 4096, '2k': 2048, '1k': 1024, '512': 512}
PACKET_HEIGHT = GENERATED / 'harbor-wave-packets-height-4k.png'
PACKET_RELIEF = GENERATED / 'harbor-wave-packets-normal-roughness-4k.png'
LINEAR = ['--assign-tf', 'linear', '--assign-primaries', 'none']


def run(tool, *arguments):
    result = subprocess.run([tool, *(str(argument) for argument in arguments)],
                            check=False, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())


def digest(path):
    with path.open('rb') as image:
        return hashlib.file_digest(image, 'sha256').hexdigest()


def downsample_scalar(heights):
    size = heights.shape[0] // 2
    sums = heights.reshape(size, 2, size, 2).sum(axis=(1, 3), dtype=np.uint32)
    return ((sums + 2) // 4).astype(np.uint16)


def encode_height(tool, source, size, output, scratch):
    with Image.open(source) as image:
        pixels = np.asarray(image, dtype=np.uint16)
    heights = (pixels[:, :, 0] << 8) | pixels[:, :, 1]
    while heights.shape[0] > size:
        heights = downsample_scalar(heights)

    mip_files = []
    current = heights
    while True:
        channels = np.empty((*current.shape, 2), dtype=np.uint8)
        channels[:, :, 0] = current >> 8
        channels[:, :, 1] = current & 255
        level_file = scratch / f'level-{len(mip_files)}.rg'
        channels.tofile(level_file)
        mip_files.append(level_file)
        if current.shape == (1, 1):
            break
        current = downsample_scalar(current)

    run(tool, 'create', '--format', 'R8G8_UNORM', '--raw', '--width', size, '--height', size,
        '--levels', len(mip_files), *LINEAR, '--assign-texcoord-origin', 'top-left',
        '--zstd', 9, *mip_files, output)
    decoded_file = scratch / 'decoded.rg'
    for index, level_file in enumerate(mip_files):
        run(tool, 'extract', '--raw', '--level', index, output, decoded_file)
        if digest(level_file) != digest(decoded_file):
            raise ValueError(f'Height bytes changed at level {index}')
    return {'format': 'RG8 UNORM + Zstd', 'exactStoredMipLevels': len(mip_files)}


def encode_surface(tool, source, size, output, scratch, threads):
    with Image.open(source) as image:
        base = image.convert('RGB').resize((size, size), Image.Resampling.BOX)
    input_file = scratch / 'slopes-and-roughness.png'
    base.save(input_file)
    run(tool, 'create', '--format', 'R8G8B8_UNORM', '--encode', 'uastc',
        '--uastc-quality', 3, '--threads', threads, '--zstd', 9,
        *LINEAR, '--assign-texcoord-origin', 'top-left',
        '--generate-mipmap', '--mipmap-wrap', 'wrap', input_file, output)

    decoded_file = scratch / 'decoded.rgb'
    run(tool, 'extract', '--transcode', 'rgb8', '--raw', output, decoded_file)
    decoded = np.fromfile(decoded_file, dtype=np.uint8).reshape(size, size, 3)
    error = np.abs(np.asarray(base, dtype=np.int16) - decoded)
    slope_angle = 2 * np.arctan(np.hypot(error[:, :, 0], error[:, :, 1]) * 0.26 / 127)
    return {
        'format': 'UASTC + Zstd',
        'uncompressedTranscodeMeanAbsoluteByteErrorRGB': error.mean(axis=(0, 1)).tolist(),
        'uncompressedTranscodeP95AbsoluteByteErrorRGB': np.quantile(error, 0.95, axis=(0, 1)).tolist(),
        'uncompressedTranscodeReflectionAngleApproxP95Radians': float(np.quantile(slope_angle, 0.95)),
    }


def encode_surface_exact(tool, source, size, output, scratch):
    with Image.open(source) as image:
        base = image.convert('RGB').resize((size, size), Image.Resampling.BOX).convert('RGBA')
    input_file = scratch / 'slopes-and-roughness.png'
    base.save(input_file)
    run(tool, 'create', '--format', 'R8G8B8A8_UNORM', '--zstd', 9,
        *LINEAR, '--assign-texcoord-origin', 'top-left',
        '--generate-mipmap', '--mipmap-filter', 'box', '--mipmap-wrap', 'wrap', input_file, output)
    decoded_file = scratch / 'decoded.rgba'
    run(tool, 'extract', '--raw', output, decoded_file)
    if base.tobytes() != decoded_file.read_bytes():
        raise ValueError('Surface data changed at base level')
    return {'format': 'RGBA8 UNORM + Zstd', 'exactStoredBaseLevel': True}


def encode(tool, source, size, target, threads, variant, scratch):
    output = scratch / target.name
    if variant == 'height':
        result = encode_height(tool, source, size, output, scratch)
    elif variant == 'uastc':
        result = encode_surface(tool, source, size, output, scratch, threads)
    else:
        result = encode_surface_exact(tool, source, size, output, scratch)
    run(tool, 'validate', output)
    with output.open('rb') as file:
        file.seek(40)
        levels = struct.unpack('<I', file.read(4))[0]
    if levels != size.bit_length():
        raise ValueError(f'Expected {size.bit_length()} mip levels, found {levels}')
    result.update({
        'source': source.relative_to(ROOT).as_posix(),
        'sourceBytes': source.stat().st_size,
        'sourceSHA256': digest(source),
        'file': target.relative_to(ROOT).as_posix(),
        'bytes': output.stat().st_size,
        'sha256': digest(output),
        'size': size,
        'mipLevels': levels,
    })
    output.rename(target)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ktx', type=Path, required=True)
    parser.add_argument('--sizes', nargs='+', choices=SIZES, default=['2k', '1k', '512'])
    parser.add_argument('--threads', type=int, default=3)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--maps', nargs='+', choices=['height', 'uastc', 'exact'],
                        default=['height', 'uastc'])
    arguments = parser.parse_args()
    tool = arguments.ktx.resolve()
    scratch = arguments.report.parent / 'scratch'
    scratch.mkdir(parents=True, exist_ok=True)
    results = json.loads(arguments.report.read_text(encoding='utf-8')) if arguments.report.exists() else []
    for label in arguments.sizes:
        size = SIZES[label]
        maps = {
            'height': (PACKET_HEIGHT, GENERATED / f'harbor-wave-packets-height-{label}-zstd.ktx2'),
            'uastc': (PACKET_RELIEF, GENERATED / f'harbor-wave-packets-normal-roughness-{label}-uastc.ktx2'),
            'exact': (PACKET_RELIEF, GENERATED / f'harbor-wave-packets-normal-roughness-{label}-zstd.ktx2'),
        }
        for variant in arguments.maps:
            source, target = maps[variant]
            if target.exists():
                raise FileExistsError(target)
            work = Path(mkdtemp(prefix=f'{variant}-{label}-', dir=scratch))
            result = encode(tool, source, size, target, arguments.threads, variant, work)
            results.append(result)
            arguments.report.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
            print(f'{target.name}  {result["bytes"]:,} bytes  {result["mipLevels"]} levels', flush=True)


if __name__ == '__main__':
    main()
