"""Gives the glows in a test publication a colour (see makeprobe34.vbs): Publisher lets a program
set a glow's size but not its colour, and draws none without. The list of a shape's settings is
rewritten in place: 0x640, 0x642, 0x6ff, 0x842, 0x843 become 0x640, 0x840 (the colour), 0x842,
0x843, 0x87f (glow on)."""
import re, struct, sys

path = sys.argv[1]
data = bytearray(open(path, 'rb').read())
e = lambda i: struct.pack('<H', i) + b'(.{4})'
pat = re.compile(b''.join(re.escape(struct.pack('<H', i)) + b'(.{4})' for i in (0x640, 0x642, 0x6FF, 0x842, 0x843)), re.S)
one = re.compile(b''.join(re.escape(struct.pack('<H', i)) + b'(.{4})' for i in (0x640, 0x642, 0x6FF, 0x843)), re.S)
n = 0
for m in list(pat.finditer(data)):
    a, _, _, t, r = m.groups()
    data[m.start():m.end()] = b''.join(struct.pack('<H', i) + v for i, v in ((0x640, a), (0x840, bytes([0xFF, 0x80, 0, 0])), (0x842, t), (0x843, r), (0x87F, struct.pack('<I', 0x10001))))
    n += 1
for m in list(one.finditer(data)):
    a, _, _, r = m.groups()
    data[m.start():m.end()] = b''.join(struct.pack('<H', i) + v for i, v in ((0x640 + 0x200, bytes([0xFF, 0x80, 0, 0])), (0x842, struct.pack('<I', 0x10000)), (0x843, r), (0x87F, struct.pack('<I', 0x10001))))
    n += 1
open(path, 'wb').write(data)
print(n, 'glows given a colour')
