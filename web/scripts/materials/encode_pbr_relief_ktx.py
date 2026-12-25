"""Encode linear PBR scan relief maps into GPU-transcodable UASTC KTX2."""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
SCANS = ROOT / 'assets' / 'pbr'


def digest(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def encode(tool, source, target, threads):
    with Image.open(source) as image:
        if image.mode != 'RGBA' or image.size != (2048, 2048):
            raise ValueError(f'Expected a 2048×2048 RGBA relief image: {source}')
        base = image.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    with TemporaryDirectory(dir=target.parent) as directory:
        scratch = Path(directory)
        input_png = scratch / 'relief.png'
        ktx = scratch / target.name
        raw = scratch / 'rgba8.bin'
        # TextureLoader flips WebP uploads. KTX2 uploads compressed blocks as stored.
        base.save(input_png, compress_level=1)
        subprocess.run([
            tool, 'create', '--format', 'R8G8B8A8_UNORM', '--encode', 'uastc',
            '--uastc-quality', '3', '--threads', str(threads), '--zstd', '9',
            '--assign-tf', 'linear', '--assign-primaries', 'none',
            '--assign-texcoord-origin', 'bottom-left', '--generate-mipmap',
            '--mipmap-filter', 'box', '--mipmap-wrap', 'wrap', input_png, ktx,
        ], check=True)
        subprocess.run([tool, 'validate', ktx], check=True)
        subprocess.run([tool, 'extract', '--transcode', 'rgba8', '--raw', ktx, raw], check=True)
        with ktx.open('rb') as file:
            file.seek(40)
            levels = struct.unpack('<I', file.read(4))[0]
        if levels != 12:
            raise ValueError(f'Expected 12 mip levels, found {levels}: {source}')

        decoded = np.fromfile(raw, dtype=np.uint8).reshape(2048, 2048, 4)
        expected = np.asarray(base, dtype=np.int16)
        error = np.abs(expected - decoded)
        report = {
            'source': source.relative_to(ROOT).as_posix(),
            'sourceBytes': source.stat().st_size,
            'sourceSHA256': digest(source),
            'file': target.relative_to(ROOT).as_posix(),
            'bytes': ktx.stat().st_size,
            'sha256': digest(ktx),
            'mipLevels': levels,
            'origin': 'bottom-left',
            'uncompressedTranscodeMeanAbsoluteByteErrorRGBA': error.mean(axis=(0, 1)).tolist(),
            'uncompressedTranscodeP95AbsoluteByteErrorRGBA': np.quantile(error, 0.95, axis=(0, 1)).tolist(),
            'uncompressedTranscodeOppositeOrientationMeanAbsoluteByteErrorRGBA':
                np.abs(expected[::-1] - decoded).mean(axis=(0, 1)).tolist(),
        }
        ktx.rename(target)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ktx', type=Path, required=True)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--threads', type=int, default=2)
    parser.add_argument('scans', nargs='+', choices=sorted(
        file.parent.name for file in SCANS.glob('*/relief-2k.webp')))
    args = parser.parse_args()
    tool = args.ktx.resolve()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    results = []
    for scan in args.scans:
        source = SCANS / scan / 'relief-2k.webp'
        target = source.with_name('relief-2k-uastc.ktx2')
        if target.exists():
            raise FileExistsError(target)
        result = encode(tool, source, target, args.threads)
        results.append(result)
        args.report.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
        print(f'{scan}: {result["bytes"]:,} bytes, {result["mipLevels"]} levels', flush=True)


if __name__ == '__main__':
    main()
