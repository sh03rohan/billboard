import numpy as np, sys; sys.path.insert(0,'src')
from tex import noise, ss
from scipy.ndimage import map_coordinates, zoom
from PIL import Image
W,H=2048,1024; az_target=np.arctan2(.30,.95)
v,u=np.mgrid[0:H,0:W]; el=np.pi/2-(v+.5)/H*np.pi; az=((u+.5)/W-.5)*2*np.pi; d=np.stack([np.cos(el)*np.cos(az),np.sin(el),np.cos(el)*np.sin(az)],-1)
n1=noise(201,3.1,3,400); n2=noise(202,2.3,10,500); n3=noise(203,2.6,2,300,ax=.45,ay=1.6)
def S(n,p): return map_coordinates(n,[(p[...,1]%1)*1024,(p[...,0]%1)*1024],order=1,mode='wrap')
for name,elv,cov in(('gold',13,.25),('noon',52,.55)):
    a=np.load(f'out/sky_{name}.npy'); a=np.minimum(a,np.percentile(a,99.7)); col=int(a[150:255].sum((0,2)).argmax()) if name=='gold' else 255
    a=np.roll(a,int((az_target/(2*np.pi)+.5)*1024)-col,1); a=np.stack([zoom(a[...,c],2,order=1) for c in range(3)],-1); a[H//2:]=a[H//2-3][None]*np.linspace(1,.5,H//2)[:,None,None]
    a/=a[:H//2].mean(); 
    if name=='gold': a=a*np.array([1.08,.98,.90]); a=a**.92
    s=np.array([np.cos(np.radians(elv))*np.cos(az_target),np.sin(np.radians(elv)),np.cos(np.radians(elv))*np.sin(az_target)]); mu=np.clip((d*s).sum(-1),-1,1)
    h=np.maximum(d[...,1],.0)+.075; p=np.stack([d[...,0]/h,d[...,2]/h],-1)*.055
    den=S(n1,p)*.8+S(n2,p*1.7+.3)*.30; off=p+s[[0,2]]*.006; den2=S(n1,off)*.8+S(n2,off*1.7+.3)*.30
    c=ss(cov,cov+1.1,den)*ss(-.005,.07,d[...,1]); lit=np.clip(.55+(den-den2)*1.1,0,1.25); ci=ss(.2,1.6,S(n3,p*.55))*.38*ss(.02,.2,d[...,1])
    if name=='gold': lc=np.array([3.1,1.75,.95])*(.55+1.6*np.clip(mu,0,1)[...,None]**4); sc=np.array([.62,.56,.80])
    else: lc=np.array([2.9,2.85,2.75])*np.ones((H,W,1)); sc=np.array([1.15,1.3,1.55])
    cl=sc+(lc-sc)*lit[...,None]; a=a*(1-ci[...,None])+lc*.72*ci[...,None]; a=a*(1-c[...,None])+cl*c[...,None]
    a+=np.array([5,3,1.4] if name=='gold' else [2,2,1.9])*(np.clip(mu,0,1)[...,None]**900*2+np.clip(mu,0,1)[...,None]**60*.22)
    a[H//2+2:]=a[H//2-60:H//2-4].mean((0,1))*.42
    Image.fromarray((np.sqrt(np.clip(a/9,0,1))*255).astype(np.uint8)).save(f'web/sky_{name}.jpg',quality=90)
g=np.clip(1-d[...,1]*1.6,0,1)[...,None]; a=np.array([.012,.018,.040])+np.array([.16,.085,.06])*g**4; c=ss(.1,1.2,S(n1,np.stack([d[...,0],d[...,2]],-1)/(np.maximum(d[...,1],0)+.09)[...,None]*.055))*ss(0,.1,d[...,1]); a=a*(1-.6*c[...,None])+np.array([.085,.055,.055])*c[...,None]
r=np.random.default_rng(1).random((H,W)); a+=((r>.9994)*(1-c)*.35*ss(.15,.5,d[...,1]))[...,None]
a[H//2+2:]=np.array([.035,.024,.02])
Image.fromarray((np.sqrt(np.clip(a/9*8,0,1))*255).astype(np.uint8)).save('web/sky_night.jpg',quality=92)
s=Image.new('RGB',(1024,1536)); [s.paste(Image.open(f'web/sky_{n}.jpg').resize((1024,512)),(0,i*512)) for i,n in enumerate(('gold','noon','night'))]; s.save('out/skies.jpg')
import os
for f in os.listdir('tex'):
    im=Image.open('tex/'+f); b=f.rsplit('.',1)[0]
    if b=='ground_ao': im.convert('L').save('web/ground_ao.jpg',quality=88)
    else: im.save(f'web/{b}.webp',quality=82 if b.endswith('_c') else (90 if b in('ad','signs') else 78),method=5)
