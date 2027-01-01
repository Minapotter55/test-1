# Makes a camera video out of pictures: fake-camera.py out.y4m a.png b.png ...
import sys,base64,io
from PIL import Image
# each image shown 1.6s then blank .5s, at 10fps, 1280x720
out=open(sys.argv[1],'wb'); W,H=1280,720; out.write(f'YUV4MPEG2 W{W} H{H} F10:1 Ip A1:1 C420jpeg\n'.encode())
for f in sys.argv[2:]:
    im=Image.open(f).convert('L'); im.thumbnail((620,560)); bg=Image.new('L',(W,H),150); bg.paste(im,((W-im.width)//2,(H-im.height)//2))
    bg=bg.rotate(4,fillcolor=150)
    for fr,n in((bg,16),(Image.new('L',(W,H),150),5)):
        for _ in range(n): out.write(b'FRAME\n'+fr.tobytes()+bytes([128])*(W*H//2))
