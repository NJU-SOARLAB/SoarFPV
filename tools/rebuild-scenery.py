"""Rebuild the checked-in WebGPU scenery from the optional source pack.

Run from the project root. The default output stays under build/.
See docs/art-pipeline.md for software versions and provenance.
"""
import argparse
from hashlib import sha256
from pathlib import Path
import shutil
from subprocess import run
import sys

from build_quads import QUADS, author_quads

# Starting triangles, square texture side and Cycles ambient occlusion samples.
# bake-machinery can spend additional triangles until the worst silhouette
# passes. pack-geometry checks the category ceiling on the actual result.
BUDGETS = {
    'forklift': (45100, 2048, 32),
    'tug': (29000, 1536, 24),
    'crane': (62200, 2048, 24),
    'fire': (41100, 1536, 24),
    'van': (21100, 1024, 20),
    'cabinet': (19100, 1024, 20),
    'tower': (37100, 2048, 24),
    'satel': (29900, 1536, 24),
    'cargo': (42100, 2048, 20),
    'lighthouse': (29200, 1536, 20),
    'coupe': (15700, 1024, 20),
    'hatch': (16600, 1024, 20),
    'utility': (24100, 1536, 20),
    'villa': (25700, 1536, 20),
}


def confirm_input(root):
    for entry in (root / 'SHA256SUMS').read_text(encoding='utf-8').splitlines():
        digest, name = entry.split('  ', 1)
        item = (root / name).resolve()
        if not item.is_relative_to(root) or sha256(item.read_bytes()).hexdigest() != digest:
            raise ValueError(f'Unexpected contents of {name}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sources', type=Path, default=Path('build/sources'))
    parser.add_argument('--work', type=Path, default=Path('build/prepared'))
    parser.add_argument('--threads', type=int, default=3)
    parser.add_argument('--resume', action='store_true', help='Reuse completed bakes in the same working folder')
    parser.add_argument('--verify-only', action='store_true', help='Check the original archive only')
    opts = parser.parse_args()
    if opts.threads < 1:
        parser.error('Thread count must be positive')
    reference = opts.sources.resolve()
    scratch = opts.work.resolve()
    if scratch.is_relative_to(reference) or scratch.is_relative_to(Path('public').resolve()):
        parser.error('Use a separate work directory outside the input and live assets')
    confirm_input(reference)
    if opts.verify_only:
        return
    models = reference / 'public/models'
    masters = reference / 'scenery'
    bakes = scratch / 'bakes'
    textures = scratch / 'textures'
    destination = scratch / 'public'
    scratch.mkdir(exist_ok=True, parents=True)

    for name, (start, size, samples) in BUDGETS.items():
        folder = bakes / name
        baseline = models / (('' if name == 'forklift' else 'mesh-') + name + '.glb')
        if not (opts.resume and (folder / 'bake.json').is_file() and (folder / 'game.glb').is_file()):
            run([sys.executable, 'tools/bake-machinery.py', masters / (name + '.glb'), folder,
                 '--reference', baseline, '--triangles', str(start), '--size', str(size),
                 '--samples', str(samples), '--threads', str(opts.threads)], check=True)
            (folder / 'finish.json').unlink(missing_ok=True)

    arguments = ['--threads', str(opts.threads), '--quality', '3']
    if opts.resume:
        arguments.append('--resume')
    run([sys.executable, 'tools/finish-machinery.py', masters, bakes, *BUDGETS, *arguments], check=True)
    run([sys.executable, 'tools/texture_mips.py', reference / 'public/textures', textures, *arguments], check=True)
    rock_indices = scratch / 'rock-indices.json'
    run(['node', 'tools/rock-lods.mjs', models, rock_indices], check=True)
    if rock_indices.read_bytes() != (models / 'rock-indices.json').read_bytes():
        raise ValueError('Rock indices differ from the reference. Check the pinned meshoptimizer package.')
    # The original scenery archive predates the moving motor assemblies.
    # Keep the verified sources immutable and always regenerate the aircraft.
    staging = scratch / 'source-models'
    staging.mkdir(exist_ok=True, parents=True)
    for source in models.glob('*.glb'):
        if source.stem not in QUADS:
            shutil.copyfile(source, staging / source.name)
    shutil.copyfile(rock_indices, staging / 'rock-indices.json')
    author_quads(scratch / 'quads', staging)
    run(['node', 'tools/pack-geometry.mjs', staging, bakes, destination, scratch / 'mesh-report.json'], check=True)
    output = destination / 'textures'
    output.mkdir(exist_ok=True, parents=True)
    for image in textures.glob('*.ktx2'):
        shutil.copyfile(image, output / image.name)
    print(f'Review the candidate scenery at {destination} before installing.')


if __name__ == '__main__':
    main()
