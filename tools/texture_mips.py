"""Create offline high-quality KTX2 mip chains. Requires KTX-Software 4.4.2.

TextureLoader used top-origin JPEG/WebP plus flipY. Bake that flip into
the standalone textures. glTF texture coordinates never use this flip.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess as sp
import tempfile

import numpy as np
from PIL import Image

KTX = os.environ.get('KTX', 'ktx')


def encode(image, kind, path, repeat=False, quality=3, threads=3):
    assert kind in ('colour', 'normal', 'data')
    colour = kind == 'colour'
    alpha = 'A' in image.getbands()
    image = image.convert('RGBA' if alpha else 'RGB')
    fmt = ('R8G8B8A8' if alpha else 'R8G8B8') + ('_SRGB' if colour else '_UNORM')
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as temp:
        temp = Path(temp)
        input_png = temp / 'original.png'
        result = temp / 'packed.ktx2'
        check = temp / 'check.png'
        image.save(input_png, compress_level=1)
        # The runtime samples RGB tangent normals. --normal-mode would
        # move Y to alpha and require a different shader.
        command = [KTX, 'create', '--format', fmt, '--encode', 'uastc',
                   '--assign-tf', 'srgb' if colour else 'linear',
                   '--assign-primaries', 'bt709' if colour else 'none',
                   '--generate-mipmap', '--mipmap-filter', 'lanczos4',
                   '--mipmap-wrap', 'wrap' if repeat else 'clamp',
                   '--threads', str(threads), '--uastc-quality', str(quality),
                   '--zstd', '15']
        if kind=='normal':
            command.append('--normalize')
        sp.run([*command, input_png, result], check=True)
        sp.run([KTX,'validate','--gltf-basisu', result], check=True)
        sp.run([KTX,'extract','--transcode','rgba8',result,check], check=True)
        # Score the mip-0 Basis round trip. This is not a device-specific
        # BC7, ASTC or ETC2 comparison. Sample in strips on 4K surfaces.
        reference = np.asarray(image)
        decoded = np.asarray(Image.open(check).convert(image.mode))
        assert reference.shape == decoded.shape
        mse = 0
        angle = []
        for y in range(0,image.height,64):
            a = reference[y:y+64].astype('float32')
            b = decoded[y:y+64].astype('float32')
            mse += np.square(a-b).sum(dtype=np.float64)
            if kind=='normal':
                va, vb = a/127.5-1, b/127.5-1
                cosine = np.sum(va*vb,axis=-1) / np.maximum(1e-6, np.linalg.norm(va,axis=-1)*np.linalg.norm(vb,axis=-1))
                angle.append(np.degrees(np.arccos(np.clip(cosine,-1,1))).ravel())
        psnr = 10 * math.log10(255**2 / max(1e-8, mse / reference.size))
        meta = dict(width=image.width, height=image.height, kind=kind, size=result.stat().st_size,
                    psnr=round(psnr,2), sha256=hashlib.sha256(result.read_bytes()).hexdigest())
        if angle:
            meta['normalAngleP95'] = round(float(np.quantile(np.concatenate(angle),.95)),2)
        result.replace(path)
        return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--threads', type=int, default=3)
    parser.add_argument('--quality',type=int,default=3)
    parser.add_argument('--resume', action='store_true')
    cfg=parser.parse_args()
    cfg.output.mkdir(exist_ok=True,parents=True)
    report=cfg.output/'report.json'
    records=json.loads(report.read_text()) if cfg.resume and report.exists() else {}
    for p in sorted(cfg.source.iterdir(),key=lambda f:(f.stem in ['sierra','canyon'],f.stem)):
        if p.suffix not in ('.jpg','.webp','.png'): continue
        path=cfg.output/(p.stem+'.ktx2')
        if cfg.resume and p.stem in records and path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==records[p.stem]['sha256']:
            continue
        kind='normal' if p.stem.endswith('-normal') else 'data' if p.stem.endswith('-rough') else 'colour'
        flipped=Image.open(p).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        records[p.stem]=encode(flipped,kind,path,True,cfg.quality,cfg.threads)
        print(p.stem, records[p.stem]['psnr'], path.stat().st_size, flush=True)
        report.write_text(json.dumps(records,indent=2)+'\n')


if __name__=='__main__':
    main()
