# Makes the .hdr files here with tools other than Kiln's (provenance; not run by the tests).
#   python -m venv v && v/bin/pip install opencv-python-headless   (OpenCV 5.1.0 made these)
#   v/bin/python make.py && convert magick.ppm magick.hdr && rm magick.ppm   (ImageMagick 6.9.12)
# tests/envmap.test.ts holds the same two pictures as formulas and checks what is read.
import math
import numpy as np, cv2

def light(x, y):
    """128x64, linear, above 1: a bright panel, warm-to-cool bands, a sky-to-floor ramp in steps of 4."""
    if 40 <= x < 56 and 8 <= y < 20: return (40.0, 36.0, 30.0)
    bx, by = x >> 2, y >> 2
    return (0.05 + bx / 32 * 3.0, 0.02 + by / 16 * 0.8, 0.5 + 0.25 * math.sin(bx * 0.4))

img = np.zeros((64, 128, 3), np.float32)
for y in range(64):
    for x in range(128): img[y, x] = light(x, y)[::-1]  # OpenCV is BGR
cv2.imwrite('opencv.hdr', img)

# 200x100 (not a multiple of 128x64), eight bits a channel: ImageMagick writes them as they are.
with open('magick.ppm', 'w') as f:
    f.write('P3 200 100 255\n')
    for y in range(100):
        for x in range(200): f.write(f'{(x >> 3) * 10 % 256} {(y >> 2) * 10 % 256} {((x >> 4) * (y >> 4) * 17) % 256}\n')
