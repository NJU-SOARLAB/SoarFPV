"""Turn Blender bake channels into glTF PBR maps for commercial machinery.

Work in linear light and original UV space. Metal is exposed mostly on convex
worn paint. Occluded recesses and upward faces collect dust. Sparse scratches
perturb the tangent frame and the roughness as well as the albedo.
"""
import argparse
import io
import json
import math
import os
from pathlib import Path
import struct
import subprocess as sp
import zlib

import numpy as np
from PIL import Image

from texture_mips import encode
from silhouette import compare


def smooth(lo, hi, x):
    t = np.clip((x-lo)/(hi-lo), 0, 1)
    return t*t*(3-2*t)


def maps(root, master):
    def pixels(p):
        return np.asarray(Image.open(p).convert('RGB'), dtype=np.float32)/255

    colour, normal, orm, surface = (pixels(root/(p+'.png')) for p in ('colour','normal','orm','surface'))
    n = len(colour)
    assert all(a.shape == (n,n,3) for a in (colour, normal, orm, surface))
    # Empty cage hits have a zero in the unused red channel of the original
    # metal/rough bake. Fill only those texels with the original atlas.
    invalid = (surface[:,:,1] < .015) & (orm[:,:,0] < .03)
    if invalid.any():
        source = master.read_bytes()
        length, = struct.unpack_from('<I', source, 12)
        doc = json.loads(source[20:20+length])
        mat = doc['materials'][0]
        pbr = mat['pbrMetallicRoughness']
        for dest, item in [(colour,pbr['baseColorTexture']), (normal,mat['normalTexture']),
                           (orm,pbr['metallicRoughnessTexture'])]:
            v = doc['bufferViews'][doc['images'][doc['textures'][item['index']]['source']]['bufferView']]
            start = 28 + length + v.get('byteOffset',0)
            im = Image.open(io.BytesIO(source[start:start+v['byteLength']]))
            original = np.asarray(im.convert('RGB').resize((n,n),Image.Resampling.LANCZOS), dtype=np.float32)
            dest[invalid] = original[invalid] / 255
        surface[invalid] = (1,.5,0)
    rng = np.random.default_rng(zlib.crc32(master.stem.encode()))

    def noise(size):
        field = rng.random((size,size), dtype=np.float32)
        return np.asarray(Image.fromarray(field).resize((n,n),Image.Resampling.BICUBIC))

    # Keep complete opacity and avoid touching masks for non-metal surfaces.
    amount = {'tower':.29,'villa':.05,'lighthouse':.24,'coupe':.36,'hatch':.38,
              'crane':1.,'cargo':.96,'tug':.82,'forklift':.87}.get(master.stem,.65)
    ao, bend, up = surface.transpose(2,0,1)
    broad = noise(max(8,n//96))
    fine = noise(n//5)
    grain = rng.random((n,n),dtype=np.float32)
    variation = np.clip(.55*broad+.32*fine+.13*grain,0,1)
    edge = smooth(.518,.62,bend)
    metal = orm[:,:,2]
    rough = orm[:,:,1]
    paint = smooth(.035,.26,colour.max(axis=2)) * (1-smooth(.77,.98,rough))
    worn = edge * smooth(.37,.68,variation) * (.33+.67*ao) * paint * amount
    # Thin irregular scuffs in UV space with a loose grain direction.
    stripes = np.zeros((n,n), np.float32)
    for _ in range(n//2):
        x,y = rng.integers(0,n,2)
        angle = rng.normal(.17,.52) + int(rng.integers(0,2))*math.pi/2
        length = int(rng.uniform(.002,.034)*n)
        steps = np.arange(length,dtype=np.float32)
        xp = (x + steps*math.cos(angle)).astype(int).clip(0,n-1)
        yp = (y + steps*math.sin(angle)).astype(int).clip(0,n-1)
        stripes[yp,xp] = np.sin(steps*math.pi/length) * rng.uniform(.25,.9)
    scratches = stripes * amount * paint * (.43+.57*grain)
    dust = np.clip((.17*up+.087*(1-ao)) * (.28+.95*variation),0,.17)
    wear = np.clip(.52*worn+.42*scratches,0,.79)
    colour = np.where(colour<=.04045,colour/12.92,((colour+.055)/1.055)**2.4)
    steel = np.array([.36,.37,.365],dtype=np.float32)
    grit = np.array([.26,.195,.114],dtype=np.float32)
    colour += (steel-colour)*wear[:,:,None]
    colour += (grit-colour)*dust[:,:,None]
    colour = np.clip(colour*(1+.026*(fine-.5))[:,:,None],0,1)
    colour = np.where(colour<=.0031308,colour*12.92,1.055*colour**(1/2.4)-.055)
    rough += (.39-rough)*wear + (.9-rough)*dust + .058*(fine-.5) + .046*(grain-.5)
    orm[:,:,1] = np.clip(rough,.085,.965)
    orm[:,:,2] = np.clip((metal+(.9-metal)*wear)*(1-dust),0,1)
    orm[:,:,0] = np.clip(ao,.04,1)
    normal = normal*2-1
    slope_y,slope_x = np.gradient(-.27*scratches-.035*worn+.009*grain)
    normal[:,:,0] -= slope_x
    normal[:,:,1] += slope_y
    normal[:,:,2] = np.maximum(normal[:,:,2],.012)
    normal /= np.maximum(.001,np.linalg.norm(normal,axis=2,keepdims=True))
    normal = normal*.5+.5
    def rgb(p):
        return Image.fromarray(np.rint(255*np.clip(p,0,1)).astype(np.uint8))
    return (rgb(colour),rgb(normal),rgb(orm)),dict(
        unmappedFraction=round(float(invalid.mean()),6),
        meanWear=round(float(wear.mean()),5),meanDust=round(float(dust.mean()),5),
        roughnessStd=round(float(orm[:,:,1].std()),5),
        aoStd=round(float(orm[:,:,0].std()),5))


def finish(folder, source, threads, quality):
    record=json.loads((folder/'bake.json').read_text())
    master=source/(folder.name+'.glb')
    geometry=folder/'packed.glb'
    sp.run([os.environ.get('GLTFPACK','gltfpack'),'-i',folder/'game.glb','-o',geometry,
            '-kv','-km','-vp','16','-vn','12','-vtf'],check=True)
    shape=compare(master,geometry)
    reference=record.get('previous')
    if reference and (shape['worst'] < reference['worst'] or shape['mean'] < reference['mean']):
        raise ValueError('Near mesh silhouette failed after quantization: '+folder.name+' '+str(shape))
    images, surface=maps(folder, master)
    report = dict(silhouette=shape, surface=surface, maps={})
    for im, name, kind in zip(images,['base','tangent','orm'],['colour','normal','data']):
        output = folder/(name+'.ktx2')
        report['maps'][name]=encode(im,kind,output,quality=quality,threads=threads)
        print(folder.name, name, report['maps'][name]['psnr'],output.stat().st_size,flush=True)
    (folder/'finish.json').write_text(json.dumps(report,indent=2)+'\n')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('bakes',type=Path)
    parser.add_argument('names',nargs='+')
    parser.add_argument('--quality',type=int,default=3)
    parser.add_argument('--threads',type=int,default=3)
    parser.add_argument('--resume',action='store_true')
    args=parser.parse_args()
    for name in args.names:
        if args.resume and (args.bakes/name/'finish.json').exists():
            continue
        finish(args.bakes/name,args.source,args.threads,args.quality)
