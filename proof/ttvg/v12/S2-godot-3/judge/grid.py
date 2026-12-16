import sys, glob, os
from PIL import Image, ImageDraw
d = sys.argv[1]
fs = sorted(glob.glob(os.path.join(d, 'shot-*.png')))
for i in range(0, len(fs), 8):
    g = fs[i:i+8]
    im = Image.new('RGB', (960*2, 540*4))
    for j, f in enumerate(g):
        im.paste(Image.open(f), ((j % 2)*960, (j//2)*540))
        ImageDraw.Draw(im).text(((j % 2)*960+400, (j//2)*540+500), os.path.basename(f), fill=(255, 255, 0))
    im.resize((960, 1080)).save(os.path.join(d, 'grid%d.png' % (i//8)))
print(len(fs))
