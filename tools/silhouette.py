"""Compare two local, uncompressed, single-mesh glTFs in a common orthographic frame."""
import argparse
import json
import math
from pathlib import Path
from struct import unpack_from

import numpy as np
from PIL import Image, ImageDraw


def geometry(path):
    data = Path(path).read_bytes()
    length, = unpack_from('<I', data, 12)
    gltf = json.loads(data[20:20+length])
    start = 28 + length
    assert len(gltf['meshes']) == 1 and len(gltf['meshes'][0]['primitives']) == 1
    node = next(n for n in gltf['nodes'] if 'mesh' in n)
    assert 'matrix' not in node and 'rotation' not in node

    def unpack(i, dim):
        a = gltf['accessors'][i]
        view = gltf['bufferViews'][a['bufferView']]
        dtype = np.dtype({5121:'u1', 5123:'<u2', 5125:'<u4', 5126:'<f4'}[a['componentType']])
        offset = start + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.ndarray((a['count'], dim), dtype=dtype, buffer=data, offset=offset,
                          strides=(view.get('byteStride', dim*dtype.itemsize), dtype.itemsize))

    primitive = gltf['meshes'][0]['primitives'][0]
    points = unpack(primitive['attributes']['POSITION'], 3)
    points = points * node.get('scale', [1,1,1]) + node.get('translation', [0,0,0])
    return points, unpack(primitive['indices'], 1).reshape(-1,3)


def mask(xy, triangles, edge):
    coverage = Image.new('1', (edge,edge))
    draw = ImageDraw.Draw(coverage)
    points = np.rint(xy).astype(np.int32)
    for coords in points[triangles].reshape(-1,6).tolist():
        draw.polygon(coords,fill=1)
    return np.asarray(coverage)


def compare(source, candidate, edge=768):
    high, base = geometry(source)
    low, faces = geometry(candidate)
    overlaps = []
    # Axial views and slightly elevated oblique views expose stairs, forks
    # and bent boom silhouettes. Both meshes use the same scale and centre.
    for heading, elevation in [(0,0),(90,0),(0,90),(35,20),(-35,20),(135,-14),(-135,-14),(70,35)]:
        a,b = map(math.radians, (heading,elevation))
        projection = np.array([[math.cos(a),0,-math.sin(a)],
                               [-math.sin(a)*math.sin(b),math.cos(b),-math.cos(a)*math.sin(b)]]).T
        first, second = high@projection, low@projection
        span = np.ptp(first, axis=0)
        origin = first.min(axis=0)+span*.5
        scale = (edge-10)/max(span)
        a = mask((first-origin)*scale+edge*.5,base,edge)
        b = mask((second-origin)*scale+edge*.5,faces,edge)
        overlaps.append(round(float(np.count_nonzero(a & b)/np.count_nonzero(a | b)),6))
    return dict(reference=len(base),candidate=len(faces),resolution=edge,maskIoU=overlaps,
                worst=min(overlaps),mean=round(float(np.mean(overlaps)),6))


if __name__ == '__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('high')
    p.add_argument('low')
    p.add_argument('--size',type=int,default=768)
    args=p.parse_args()
    print(json.dumps(compare(args.high,args.low,args.size),indent=2))
