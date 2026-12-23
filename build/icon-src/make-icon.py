from PIL import Image, ImageDraw, ImageFilter, ImageChops
import numpy as np
S=1024
IMG='/home/user/ng-femida/src/ui/img/'
def mask_of(p, size, thr=110):
    a=Image.open(IMG+p).convert('RGBA').split()[3]
    a=a.resize(size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(2))
    arr=np.array(a).astype(float)
    # smoothstep around threshold for crisp antialiased edge
    lo,hi=thr-40,thr+40
    arr=np.clip((arr-lo)/(hi-lo),0,1); arr=arr*arr*(3-2*arr)
    return Image.fromarray((arr*255).astype('uint8'))
def grad(size, c1, c2, vertical=True):
    w,h=size; t=np.linspace(0,1,h if vertical else w)
    g=np.array(c1)[None,:]*(1-t)[:,None]+np.array(c2)[None,:]*t[:,None]
    if vertical: arr=np.repeat(g[:,None,:],w,1)
    else: arr=np.repeat(g[None,:,:],h,0)
    return Image.fromarray(arr.astype('uint8'),'RGB')
# background: deep navy rounded square with soft blue glow bottom-left and gold top-right (like original)
bg=Image.new('RGB',(S,S),(10,16,34))
yy,xx=np.mgrid[0:S,0:S]/S
arr=np.array(bg).astype(float)
def glow(cx,cy,r,col,k):
    d=np.sqrt((xx-cx)**2+(yy-cy)**2); w=np.clip(1-d/r,0,1)**2*k
    return w[...,None]*np.array(col)
arr=arr+glow(0.1,0.95,0.75,(30,110,170),0.55)+glow(0.95,0.05,0.7,(200,150,60),0.45)
arr=np.clip(arr,0,255)
bg=Image.fromarray(arr.astype('uint8'))
rr=Image.new('L',(S,S),0); ImageDraw.Draw(rr).rounded_rectangle([40,40,S-40,S-40],radius=200,fill=255)
out=Image.new('RGBA',(S,S),(0,0,0,0)); out.paste(bg,(0,0),rr)
# thin light border
br=Image.new('L',(S,S),0); ImageDraw.Draw(br).rounded_rectangle([40,40,S-40,S-40],radius=200,outline=255,width=6)
out.paste(Image.new('RGB',(S,S),(120,140,180)),(0,0),br.point(lambda v:v*0.35))
# shield: filled lighter navy with gold outline
sw,sh=600,728; sx,sy=(S-sw)//2,(S-sh)//2+10
shield=mask_of('arms.png',(sw,sh),thr=60)
# fill shield interior: flood fill from center of outline mask
fill=Image.new('L',(sw,sh),0)
tmp=shield.point(lambda v:255 if v>80 else 0).convert('L')
ImageDraw.floodfill(tmp,(sw//2,sh//2),128)
inside=tmp.point(lambda v:255 if v==128 else 0).filter(ImageFilter.MaxFilter(5))
# but eagle lines inside also block flood; dilate shield outer: use convex approach - fill holes via outer flood from corner
t2=shield.point(lambda v:255 if v>80 else 0)
ImageDraw.floodfill(t2,(0,0),100); ImageDraw.floodfill(t2,(sw-1,0),100)
inner=t2.point(lambda v:0 if v==100 else 255).filter(ImageFilter.GaussianBlur(1.5))
shfill=grad((sw,sh),(26,44,86),(14,24,52))
layer=Image.new('RGBA',(S,S),(0,0,0,0))
layer.paste(shfill,(sx,sy),inner)
# shadow
sh_a=Image.new('L',(S,S),0); sh_a.paste(inner,(sx,sy+18)); sh_a=sh_a.filter(ImageFilter.GaussianBlur(24)).point(lambda v:v*0.6)
out.paste(Image.new('RGB',(S,S),(0,0,0)),(0,0),sh_a)
out.alpha_composite(layer)
gold=grad((S,S),(255,226,150),(214,150,52))
# outline ring: inner edge - erosion
edge=ImageChops.subtract(inner, inner.filter(ImageFilter.MinFilter(17)))
e=Image.new('L',(S,S),0); e.paste(edge,(sx,sy))
out.paste(gold,(0,0),e)
# eagle
ew=560; ex,ey=(S-ew)//2+10,(S-ew)//2-10
eagle=mask_of('seal-eagle.png',(ew,ew),thr=128)
em=Image.new('L',(S,S),0); em.paste(eagle,(ex,ey))
glowm=em.filter(ImageFilter.GaussianBlur(18)).point(lambda v:v*0.45)
out.paste(Image.new('RGB',(S,S),(255,200,90)),(0,0),ImageChops.multiply(glowm,inner_full:=Image.new('L',(S,S),0)) if False else glowm)
out.paste(gold,(0,0),em)
out.save('/tmp/icon/icon1024.png')
for s in (256,):
    out.resize((s,s),Image.LANCZOS).save(f'/tmp/icon/icon{s}.png')
sizes=[16,24,32,48,64,128,256]
out.resize((256,256),Image.LANCZOS).save('/tmp/icon/icon.ico',sizes=[(s,s) for s in sizes])
# preview on dark and light taskbar
pv=Image.new('RGB',(560,300),(32,32,32))
x=10
for s in (256,128,64,48,32,24,16):
    pv.paste(out.resize((s,s),Image.LANCZOS),(x,20),out.resize((s,s),Image.LANCZOS)); x+=s+10
pv.save('/tmp/icon/preview.png')
# small variant: no shield, big eagle
sm=Image.new('RGBA',(S,S),(0,0,0,0)); sm.paste(bg,(0,0),rr)
sm.paste(Image.new('RGB',(S,S),(120,140,180)),(0,0),br.point(lambda v:v*0.5))
ew2=800; eg=mask_of('seal-eagle.png',(ew2,ew2),thr=128)
m2=Image.new('L',(S,S),0); m2.paste(eg,((S-ew2)//2+15,(S-ew2)//2))
sm.paste(gold,(0,0),m2)
sm.save('/tmp/icon/small1024.png')
big=out
frames={s:(sm if s<=32 else big).resize((s,s),Image.LANCZOS) for s in sizes}
import io,struct
# write multi-image ico manually (PNG frames)
data=[];
for s in sizes:
    b=io.BytesIO(); frames[s].save(b,'PNG'); data.append(b.getvalue())
hdr=struct.pack('<HHH',0,1,len(sizes)); off=6+16*len(sizes); ent=b''
for s,d in zip(sizes,data):
    ent+=struct.pack('<BBBBHHII',s%256,s%256,0,0,1,32,len(d),off); off+=len(d)
open('/tmp/icon/icon.ico','wb').write(hdr+ent+b''.join(data))
pv=Image.new('RGB',(620,300),(32,32,32)); x=10
for s in (256,128,64,48,32,24,16):
    f=frames.get(s, big.resize((s,s),Image.LANCZOS)); pv.paste(f,(x,20),f); x+=s+10
pv2=Image.new('RGB',(620,60),(240,240,240)); x=10
for s in (48,32,24,16):
    f=frames[s]; pv2.paste(f,(x,5),f); x+=s+10
pv.paste(pv2,(0,240)); pv.save('/tmp/icon/preview.png')
