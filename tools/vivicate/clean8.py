import sys, subprocess, numpy as np
from PIL import Image, ImageFilter
W,H=1440,2560; src,dst=sys.argv[1:3]
rd=subprocess.Popen(['ffmpeg','-v','error','-i',src,'-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE)
wr=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-c:v','libx264','-crf','12','-preset','slow','-pix_fmt','yuv420p',dst],stdin=subprocess.PIPE)
n=0
while True:
    b=rd.stdout.read(W*H*3)
    if len(b)<W*H*3: break
    a=np.frombuffer(b,np.uint8).reshape(H,W,3)
    im=Image.fromarray(a)
    mx=a.max(2).astype(int); mn=a.min(2).astype(int)
    keep=((mx-mn)>22)|(mx>185)            # 금색·하이라이트
    km=Image.fromarray((keep*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(31)).filter(ImageFilter.GaussianBlur(6))
    sm=im.filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(1.5))
    out=Image.composite(im,sm,km)
    wr.stdin.write(out.tobytes()); n+=1
wr.stdin.close(); wr.wait(); print('frames',n)
