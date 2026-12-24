"""Store the title GLB with 16-bit positions and 8-bit normals (KHR_mesh_quantization).

Usage: python scripts/compact-puffy-title.py public/art/kivuno-puffy-title.glb
Each node keeps its original unit in extras.unit, so the page can restore local sizes.
"""

import array
import json
import struct
import sys

path = sys.argv[1]
data = open(path, 'rb').read()
length = struct.unpack('<I', data[12:16])[0]
doc = json.loads(data[20 : 20 + length])
source = data[28 + length :]
if 'KHR_mesh_quantization' in doc.get('extensionsUsed', []):
    sys.exit('Already compact.')

out = bytearray()
views = []


def read(accessor):
    view = doc['bufferViews'][accessor['bufferView']]
    start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    return array.array('f', source[start : start + accessor['count'] * 12])


def add(payload, target, stride=None):
    out.extend(b'\0' * (-len(out) % 4))
    view = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(payload), 'target': target}
    if stride:
        view['byteStride'] = stride
    out.extend(payload)
    views.append(view)
    return len(views) - 1


for node in doc['nodes']:
    if 'mesh' not in node:
        continue
    for primitive in doc['meshes'][node['mesh']]['primitives']:
        position = doc['accessors'][primitive['attributes']['POSITION']]
        normal = doc['accessors'][primitive['attributes']['NORMAL']]
        index = doc['accessors'][primitive['indices']]
        points = read(position)
        unit = max(abs(value) for value in points)
        packed = bytearray()
        for i in range(0, len(points), 3):
            packed += struct.pack('<4h', *(round(v / unit * 32767) for v in points[i : i + 3]), 0)
        directions = read(normal)
        turned = bytearray()
        for i in range(0, len(directions), 3):
            turned += struct.pack('<4b', *(round(v * 127) for v in directions[i : i + 3]), 0)
        view = doc['bufferViews'][index['bufferView']]
        start = view.get('byteOffset', 0) + index.get('byteOffset', 0)
        position.update(
            bufferView=add(packed, 34962, 8),
            componentType=5122,
            normalized=True,
            min=[round(v / unit * 32767) for v in position['min']],
            max=[round(v / unit * 32767) for v in position['max']],
        )
        normal.update(bufferView=add(turned, 34962, 4), componentType=5120, normalized=True)
        index['bufferView'] = add(source[start : start + index['count'] * 2], 34963)
        for accessor in (position, normal, index):
            accessor.pop('byteOffset', None)
        for accessor in (normal,):
            accessor.pop('min', None)
            accessor.pop('max', None)
        node['scale'] = [value * unit for value in node.get('scale', [1, 1, 1])]
        node.setdefault('extras', {})['unit'] = unit

doc['bufferViews'] = views
doc['buffers'] = [{'byteLength': len(out)}]
for key in ('extensionsUsed', 'extensionsRequired'):
    doc.setdefault(key, []).append('KHR_mesh_quantization')
text = json.dumps(doc, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
out.extend(b'\0' * (-len(out) % 4))
with open(path, 'wb') as file:
    file.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(out)))
    file.write(struct.pack('<I4s', len(text), b'JSON') + text)
    file.write(struct.pack('<I4s', len(out), b'BIN\0') + out)
