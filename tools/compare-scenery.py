"""Compare a local scenery rebuild with the shipped art, including every mip.

Run from the repository root after rebuild-scenery.py. Nothing is installed.
Reports per-level differences after a KTX-Software RGBA8 transcode. GPU block
formats have separate encoder error. Set --exact for a byte identity check.
"""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image


def compare_level(a, b, normal):
    with Image.open(a) as reference, Image.open(b) as candidate:
        if candidate.size != reference.size:
            raise ValueError(f'Different mip dimensions at {a.name}')
        left = np.asarray(reference.convert('RGBA'))
        right = np.asarray(candidate.convert('RGBA'))
    changed = np.any(left != right, axis=2)
    count = int(changed.sum())
    if not count:
        return None
    lhs, rhs = [image[changed].astype(np.float64) for image in (left, right)]
    info = dict(level=a.name, width=left.shape[1], height=left.shape[0],
                pixels=count, maxChannelDelta=int(np.max(np.abs(lhs - rhs))))
    if normal:
        u, v = [rgb[:, :3] / 127.5 - 1 for rgb in (lhs, rhs)]
        length = np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1)
        cosine = np.sum(u * v, axis=1) / np.maximum(1e-12, length)
        info['maxDegrees'] = round(float(np.degrees(np.arccos(cosine.clip(-1, 1))).max()), 5)
    return info


def compare_texture(reference, candidate):
    with TemporaryDirectory() as folder:
        left, right = Path(folder) / 'reference', Path(folder) / 'candidate'
        for path, dest in ((reference, left), (candidate, right)):
            run([os.getenv('KTX', 'ktx'), 'extract', '--level', 'all',
                 '--transcode', 'rgba8', path, dest], check=True)
        levels = {file.name for file in left.glob('*.png')}
        if not levels or levels != {file.name for file in right.glob('*.png')}:
            raise ValueError(f'Different or unreadable mip chains for {reference.name}')
        normal = reference.stem.endswith(('-normal', '-tangent'))
        rows = (compare_level(left / name, right / name, normal) for name in sorted(levels))
        return {'levels': len(levels), 'differences': [row for row in rows if row]}


def compare(reference, candidate):
    summary = {}
    for name in ('models', 'textures', 'regions'):
        def inventory(root):
            return {p.name for p in (root / name).iterdir() if p.is_file()}
        files = inventory(reference)
        other = inventory(candidate)
        if not files or files != other:
            raise ValueError(f'Different or missing {name} files: {sorted(files ^ other)}')
        changed = {}
        for file in sorted(files):
            before, after = [root / name / file for root in (reference, candidate)]
            if sha256(before.read_bytes()).digest() != sha256(after.read_bytes()).digest():
                changed[file] = compare_texture(before, after) if file.endswith('.ktx2') else {}
        summary[name] = {'files': len(files), 'byteIdentical': len(files) - len(changed), 'changed': changed}
    return summary


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('candidate', nargs='?', type=Path, default=Path('build/prepared/public'))
    parser.add_argument('--reference', type=Path, default=Path('public'))
    parser.add_argument('--exact', action='store_true')
    args = parser.parse_args()
    report = compare(args.reference, args.candidate)
    print(json.dumps(report, indent=2))
    if args.exact and any(entry['changed'] for entry in report.values()):
        raise SystemExit(1)
