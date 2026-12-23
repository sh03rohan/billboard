# Original, seamlessly tiling PBR textures (albedo + normal) made from filtered noise.
import numpy as np, sys
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
from concurrent.futures import ProcessPoolExecutor
OUT='tex/'; N=1024
def noise(seed, beta=2.0, lo=1, hi=512, ax=1.0, ay=1.0, n=N):
    r=np.random.default_rng(seed); f=np.fft.fft2(r.standard_normal((n,n)))
    k=np.fft.fftfreq(n)*n; kx,ky=np.meshgrid(k,k); q=np.sqrt((kx*ax)**2+(ky*ay)**2); q[0,0]=1
    m=q**(-beta/2); m[(q<lo)|(q>hi)]=0; m[0,0]=0
    x=np.fft.ifft2(f*m).real; x-=x.mean(); return x/x.std()
def n01(x): return np.clip(x*0.25+0.5,0,1)
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def voronoi_edge(seed,cells,warp=0.0):
    r=np.random.default_rng(seed); p=r.random((cells,2))*N
    pts=np.concatenate([p+np.array([i,j])*N for i in(-1,0,1) for j in(-1,0,1)])
    from scipy.spatial import cKDTree
    y,x=np.mgrid[0:N,0:N].astype(float); x+=noise(seed+1,2.6,2,80)*warp; y+=noise(seed+2,2.6,2,80)*warp
    d,i=cKDTree(pts).query(np.stack([x,y],-1),k=2); return d[...,1]-d[...,0], i[...,0]%cells
def save(name,alb,h,strength,q=88):
    a=np.clip(alb,0,1); Image.fromarray((a*255).astype(np.uint8)).save(f'{OUT}{name}_c.jpg',quality=q)
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))*strength; gy=(np.roll(h,-1,0)-np.roll(h,1,0))*strength
    n=np.stack([-gx,gy,np.ones_like(h)],-1); n/=np.linalg.norm(n,axis=-1,keepdims=True)
    Image.fromarray(((n*.5+.5)*255).astype(np.uint8)).save(f'{OUT}{name}_n.jpg',quality=q)
def col(*c): return np.array(c)/255.
def mix(a,b,t): return a*(1-t[...,None])+b*t[...,None]

def asphalt():
    agg=noise(1,0.2,60,512); mid=noise(2,1.6,4,120); big=noise(3,2.4,1,10)
    v=0.29+0.045*agg*0.7+0.018*mid+0.022*big
    a=np.stack([v*1.02,v,v*0.985],-1)
    stones=ss(1.5,2.4,noise(4,0.0,120,400)); a=mix(a,col(150,146,138),stones*0.55)
    e,_=voronoi_edge(5,9,26); gate=ss(-0.2,0.8,noise(6,2.4,1,8)); crack=(1-ss(0.6,3.2,e))*gate
    a=mix(a,col(24,23,23),crack*0.9)
    e2,_=voronoi_edge(9,70,10); al=(1-ss(0.5,2.4,e2))*ss(0.7,1.5,noise(10,2.4,1,8)); a=mix(a,col(30,29,28),al*0.8)
    oil=ss(1.0,2.3,noise(7,2.6,2,30)); a*= (1-0.28*oil)[...,None]
    h=agg*0.5+stones*0.8-crack*5-al*3+mid*0.3; save('asphalt',a,h,0.55)
def sidewalk():
    S=N//2; y,x=np.mgrid[0:N,0:N]; dx=np.minimum(x%S,S-x%S); dy=np.minimum(y%S,S-y%S); d=np.minimum(dx,dy)+noise(20,1.6,8,200)*0.5
    j=1-ss(2.2,5.0,d); r=np.random.default_rng(3).random((2,2)); slab=r[y//S,x//S]-.5
    v=0.55+0.02*noise(21,0.6,30,400)+0.035*noise(22,2.2,2,60)+slab*0.07
    a=np.stack([v*1.02,v*0.995,v*0.95],-1)
    st=ss(0.4,1.9,noise(23,2.5,1,20)); a*=(1-0.22*st)[...,None]
    gum=np.zeros((N,N)); rr=np.random.default_rng(8)
    for _ in range(46):
        cx,cy=rr.integers(12,N-12,2); s=rr.integers(3,8); yy,xx=np.ogrid[-12:12,-12:12]; gum[cy-12:cy+12,cx-12:cx+12]=np.maximum(gum[cy-12:cy+12,cx-12:cx+12],(xx**2+yy**2<s*s)*rr.uniform(.3,.7))
    gum=nd.gaussian_filter(gum,1.0); a=mix(a,col(60,57,54),gum*0.7); a=mix(a,col(52,49,45),j*0.85)
    e,_=voronoi_edge(25,5,30); cr=(1-ss(0.5,2.4,e))*ss(0.3,1.2,noise(26,2.4,1,7)); a=mix(a,col(60,56,52),cr*0.8)
    save('sidewalk',a,noise(21,0.6,30,400)*0.35-j*7-cr*4,0.5)
def stone():
    y,x=np.mgrid[0:N,0:N]; H=N//4; W=N//2; row=y//H; xx=(x+(row%2)*(W//2))%N; bx=xx//W
    d=np.minimum(np.minimum(xx%W,W-xx%W),np.minimum(y%H,H-y%H))+noise(30,1.6,10,200)*0.35
    j=1-ss(1.2,3.2,d); r=np.random.default_rng(4).random((4,2,2))-.5
    v=0.70+r[row,bx,0]*0.06+0.022*noise(31,2.0,3,90)+0.014*noise(32,0.4,60,512)
    w=r[row,bx,1]*0.03; a=np.stack([v*(1.03+w),v*0.965,v*(0.865-w)],-1)
    pit=ss(1.7,2.6,noise(33,0.6,40,300)); a=mix(a,col(120,106,86),pit*0.4); a=mix(a,col(98,88,74),j*0.65)
    save('stone',a,noise(32,0.4,60,512)*0.25-pit*1.6-j*5+noise(31,2.0,3,90)*0.3,0.45)
def brick(name,base,var,seed):
    y,x=np.mgrid[0:N,0:N]; rows=32; cols=10; H=N/rows; row=(y//H).astype(int); W=N/cols; xx=(x+(row%2)*W/2)%N; bx=(xx//W).astype(int)
    d=np.minimum(np.minimum(xx%W,W-xx%W),np.minimum(y%H,H-y%H))+noise(seed,1.4,12,260)*0.55
    m=1-ss(1.5,3.4,d); r=np.random.default_rng(seed).random((rows,cols,3))
    t=r[row,bx]; b=col(*base)[None,None]*(1+(t[...,0:1]-.5)*var)+np.stack([(t[...,1]-.5)*.05,(t[...,1]-.5)*.03,(t[...,2]-.5)*.03],-1)
    burnt=(t[...,2]>0.9)*0.35; b=b*(1-burnt[...,None]); b*= (1+0.05*noise(seed+1,1.0,20,512)+0.05*noise(seed+2,2.2,2,30))[...,None]
    a=mix(b,col(152,142,128)*(0.92+0.06*n01(noise(seed+3,1,20,300)))[...,None],m*0.9)
    save(name,a,(1-m)*4.5+t[...,0]*1.2+noise(seed+1,1.0,20,512)*0.45,0.42)
def stucco():
    v=0.80+0.012*noise(41,0.5,50,512)+0.024*noise(42,2.2,1,40); a=np.stack([v,v*0.99,v*0.965],-1)
    e,_=voronoi_edge(43,6,40); cr=(1-ss(0.4,1.8,e))*ss(0.6,1.5,noise(44,2.4,1,6)); a=mix(a,col(120,112,100),cr*0.6)
    pe=ss(1.75,2.05,noise(45,2.3,2,40)); a=mix(a,col(150,140,126),pe*0.5)
    save('stucco',a,noise(41,0.5,50,512)*0.7+noise(46,1.2,20,200)*0.6-cr*3-pe*2.5,0.4)
def roof():
    v=0.42+0.05*noise(51,0.2,80,512)+0.03*noise(52,2.2,1,30); a=np.stack([v*1.02,v,v*.96],-1)
    y,x=np.mgrid[0:N,0:N]; d=np.minimum(x%256,256-x%256)+noise(53,1.8,3,60)*1.2; s=1-ss(3,7,d); a=mix(a,col(70,68,66),s*.6)
    p=ss(0.6,1.4,noise(54,2.6,1,12)); a*=(1-.2*p)[...,None]; save('roof',a,noise(51,.2,80,512)*.5+s*2.5,.4)
def grime():
    st=noise(61,1.5,3,400,ax=1.0,ay=9.0); st2=noise(62,2.4,1,24); f=noise(63,1.6,6,300)
    R=n01(st*0.9+st2*0.6); G=n01(st2*0.9+f*0.35); B=n01(noise(64,2.0,1,60))
    Image.fromarray((np.stack([R,G,B],-1)*255).astype(np.uint8)).resize((512,512),3).save(OUT+'grime.jpg',quality=86)
def metal():
    v=.62+.03*noise(71,1.6,3,300)+.02*noise(72,.6,40,512); a=np.stack([v,v*1.0,v*1.01],-1)
    ru=ss(1.3,2.3,noise(73,2.0,2,120)); a=mix(a,col(120,72,42),ru*.75); save('metal',a,noise(72,.6,40,512)*.2-ru*1.2,.4)
def bark():
    y,x=np.mgrid[0:N,0:N]; w=y+noise(81,2.4,2,40)*7; r=np.abs((w%64)/64-.5)*2; v=.42+.07*noise(82,1.4,4,300,ax=2.5)+.10*(r-.5)
    save('bark',np.stack([v*1.06,v*.97,v*.84],-1),r*7+noise(82,1.4,4,300,ax=2.5)*1.0,.45)
J=[(asphalt,()),(sidewalk,()),(stone,()),(brick,('brick',(142,74,54),.34,90)),(brick,('brick2',(168,142,112),.24,95)),(stucco,()),(roof,()),(grime,()),(metal,()),(bark,())]
def run(j): j[0](*j[1]); return j[0].__name__
if __name__=='__main__':
    with ProcessPoolExecutor(4) as ex: print(list(ex.map(run,J)))
    ims=[Image.open(OUT+f+'_c.jpg').resize((320,320)) for f in('asphalt','sidewalk','stone','brick','brick2','stucco','roof','metal','bark')]
    s=Image.new('RGB',(320*5,640)); [s.paste(i,((k%5)*320,(k//5)*320)) for k,i in enumerate(ims)]; s.save('out/texsheet.jpg')
