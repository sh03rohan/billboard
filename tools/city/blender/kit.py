# Small mesh kit: everything is authored in three.js coordinates (y up) and converted for Blender.
import math, random, numpy as np, bpy
R=random.Random(7)
class MB:
    def __init__(s): s.m={}
    def q(s,mat,p,uv,uv1=(0,0)):
        g=s.m.setdefault(mat,([],[],[],[])); b=len(g[0]); g[0].extend(p); g[1].append(tuple(range(b,b+len(p)))); g[2].extend(uv); g[3].extend([uv1]*len(p))
    def smooth(s,mat,V,F,UV):  # shared-vertex patch, smooth shaded
        g=s.m.setdefault(mat+'~',([],[],[],[])); b=len(g[0]); g[0].extend(V); g[1].extend(tuple(i+b for i in f) for f in F); g[2].append((F,UV,b))
    def build(s,prefix,join_smooth=True):
        out=[]
        for mat,g in s.m.items():
            sm=mat.endswith('~'); name=prefix+mat.replace('~','_s')
            me=bpy.data.meshes.new(name); me.from_pydata([(x,-z,y) for x,y,z in g[0]],[],g[1])
            ul=me.uv_layers.new(name='UVMap')
            if sm:
                uvs=[u for F,UV,b in g[2] for f in F for u in (UV[i] for i in f)]
            else:
                uvs=[u for f in g[1] for u in (g[2][i] for i in f)]
                u1=me.uv_layers.new(name='UV1'); u1.data.foreach_set('uv',np.array([c for f in g[1] for c in (g[3][i] for i in f)],dtype=np.float32).ravel())
            ul.data.foreach_set('uv',np.array(uvs,dtype=np.float32).ravel())
            me.polygons.foreach_set('use_smooth',[sm]*len(me.polygons))
            mt=bpy.data.materials.get(mat.replace('~','')) or bpy.data.materials.new(mat.replace('~',''))
            me.materials.append(mt); me.update(); o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o); out.append(o)
        return out
class Line:
    def __init__(s,ox,oz,dx,dz,L): s.o=(ox,oz); s.d=(dx,dz); s.length=L
    def P(s,a,y,d): dx,dz=s.d; return (s.o[0]+dx*a-dz*d, y, s.o[1]+dz*a+dx*d)
    def cuts(s,a,b,t=99): n=max(1,math.ceil((b-a)/t-1e-6)); return [a+(b-a)*i/n for i in range(n+1)]
class Corner:
    def __init__(s,r,flat): s.r=r; s.flat=flat; s.arc=math.pi/2*r; s.length=flat*2+s.arc
    def P(s,a,y,d):
        r=s.r+d
        if a<=s.flat: return (-s.flat+a,y,r)
        if a>=s.flat+s.arc: return (r,y,-(a-s.flat-s.arc))
        t=math.pi/2-(a-s.flat)/s.r; return (r*math.cos(t),y,r*math.sin(t))
    def cuts(s,a,b,t=99):
        pts={a,b}; n=max(1,math.ceil((b-a)/t-1e-6)); pts|={a+(b-a)*i/n for i in range(1,n)}
        k0=max(a,s.flat); k1=min(b,s.flat+s.arc)
        if k1>k0+1e-6:
            m=max(1,math.ceil((k1-k0)/.42)); pts|={k0+(k1-k0)*i/m for i in range(m+1)}
        o=[]
        for v in sorted(pts):
            if not o or v-o[-1]>1e-4: o.append(v)
        return o
def wall(M,m,mat,s0,s1,y0,y1,d=0,t=2.2):
    if s1-s0<1e-4 or y1-y0<1e-4: return
    c=m.cuts(s0,s1,t); k=max(1,math.ceil((y1-y0)/t-1e-6))
    for a,b in zip(c,c[1:]):
        for j in range(k):
            u=y0+(y1-y0)*j/k; v=y0+(y1-y0)*(j+1)/k
            M.q(mat,[m.P(a,u,d),m.P(b,u,d),m.P(b,v,d),m.P(a,v,d)],[(a,u),(b,u),(b,v),(a,v)])
def fbox(M,m,mat,s0,s1,y0,y1,d0,d1,f='FTBLR',t=3,bev=0):
    c=m.cuts(s0,s1,t)
    if bev:
        for a,b in zip(c,c[1:]):
            e=bev; M.q(mat,[m.P(a,y1-e,d1),m.P(b,y1-e,d1),m.P(b,y1,d1-e),m.P(a,y1,d1-e)],[(a,y1),(b,y1),(b,y1+e),(a,y1+e)])
            M.q(mat,[m.P(a,y0,d1-e),m.P(b,y0,d1-e),m.P(b,y0+e,d1),m.P(a,y0+e,d1)],[(a,y0),(b,y0),(b,y0+e),(a,y0+e)])
    fy0,fy1,dt=y0+bev,y1-bev,d1-bev; ky=max(1,math.ceil((fy1-fy0)/2.0-1e-6)); Y=[fy0+(fy1-fy0)*i/ky for i in range(ky+1)]
    for a,b in zip(c,c[1:]):
        if 'F' in f:
            for u,v in zip(Y,Y[1:]): M.q(mat,[m.P(a,u,d1),m.P(b,u,d1),m.P(b,v,d1),m.P(a,v,d1)],[(a,u),(b,u),(b,v),(a,v)])
        if 'T' in f: M.q(mat,[m.P(a,y1,dt),m.P(b,y1,dt),m.P(b,y1,d0),m.P(a,y1,d0)],[(a,0),(b,0),(b,d1-d0),(a,d1-d0)])
        if 'B' in f: M.q(mat,[m.P(a,y0,d0),m.P(b,y0,d0),m.P(b,y0,dt),m.P(a,y0,dt)],[(a,0),(b,0),(b,d1-d0),(a,d1-d0)])
    for u,v in zip([y0]+Y[1:-1],Y[1:-1]+[y1]):
        if 'L' in f: M.q(mat,[m.P(s0,u,d0),m.P(s0,u,d1),m.P(s0,v,d1),m.P(s0,v,d0)],[(0,u),(d1-d0,u),(d1-d0,v),(0,v)])
        if 'R' in f: M.q(mat,[m.P(s1,u,d1),m.P(s1,u,d0),m.P(s1,v,d0),m.P(s1,v,d1)],[(0,u),(d1-d0,u),(d1-d0,v),(0,v)])
def box(M,mat,x0,x1,y0,y1,z0,z1,bev=0):
    w=x1-x0; d=z1-z0
    for m,L in((Line(x0,z1,1,0,w),w),(Line(x1,z1,0,-1,d),d),(Line(x1,z0,-1,0,w),w),(Line(x0,z0,0,1,d),d)): wall(M,m,mat,0,L,y0,y1,0,6)
    M.q(mat,[(x0,y1,z1),(x1,y1,z1),(x1,y1,z0),(x0,y1,z0)],[(x0,z1),(x1,z1),(x1,z0),(x0,z0)])
    M.q(mat,[(x0,y0,z0),(x1,y0,z0),(x1,y0,z1),(x0,y0,z1)],[(x0,z0),(x1,z0),(x1,z1),(x0,z1)])
def tube(M,mat,pts,r,n=8,cap=False):
    P=[np.array(p,float) for p in pts]; V=[];UV=[];F=[]; L=0
    rr=r if hasattr(r,'__len__') else [r]*len(P)
    for i,p in enumerate(P):
        t=P[min(i+1,len(P)-1)]-P[max(i-1,0)]; t/=np.linalg.norm(t)+1e-9
        a=np.cross(t,(0,0,1) if abs(t[2])<.9 else (1,0,0)); a/=np.linalg.norm(a); b=np.cross(t,a)
        if i: L+=np.linalg.norm(p-P[i-1])
        for k in range(n+1):
            th=2*math.pi*k/n; v=p+(a*math.cos(th)-b*math.sin(th))*rr[i]*-1; V.append(tuple(v)); UV.append((k/n*2*math.pi*max(rr),L))
    w=n+1
    for i in range(len(P)-1):
        for k in range(n): F.append((i*w+k,i*w+k+1,(i+1)*w+k+1,(i+1)*w+k))
    # orientation check: outward
    f=F[0]; A,B,C=[np.array(V[j]) for j in f[:3]]; nn=np.cross(B-A,C-A)
    if np.dot(nn,A-P[0])<0: F=[tuple(reversed(f)) for f in F]
    M.smooth(mat,V,F,UV)
    if cap:
        i=len(P)-1; ring=[V[i*w+k] for k in range(n)]; t=P[-1]-P[-2]
        nn=np.cross(np.array(ring[1])-ring[0],np.array(ring[2])-ring[0]); ring=ring if np.dot(nn,t)>0 else ring[::-1]; M.q(mat,ring,[(p[0],p[2]) for p in ring])
def lathe(M,mat,cx,cz,prof,n=16,axis=None):
    V=[];UV=[];F=[]
    for j,(r,y) in enumerate(prof):
        for k in range(n+1):
            t=2*math.pi*k/n; V.append((cx+r*math.cos(t),y,cz+r*math.sin(t))); UV.append((k/n*2,y))
    w=n+1
    for j in range(len(prof)-1):
        for k in range(n): F.append((j*w+k,(j+1)*w+k,(j+1)*w+k+1,j*w+k+1))
    M.smooth(mat,V,F,UV)
def glass(M,m,s0,s1,y0,y1,d,kind=0,mat='glass',rs=None,room=None):
    """uv = metres inside the room; uv1 packs room size, a random id and the room kind."""
    a0,a1,b0,b1=room or (s0,s1,y0,y1); w=a1-a0; h=b1-b0; r=R.random() if rs is None else rs
    u1=(math.floor(w*20)+min(r,.99),math.floor(h*20)+kind*.2+.05)
    c=m.cuts(s0,s1)
    for a,b in zip(c,c[1:]): M.q(mat,[m.P(a,y0,d),m.P(b,y0,d),m.P(b,y1,d),m.P(a,y1,d)],[(a-a0,y0-b0),(b-a0,y0-b0),(b-a0,y1-b0),(a-a0,y1-b0)],u1)
def window(M,m,wm,fm,s0,s1,y0,y1,dep=.32,nx=2,ny=(.0,),sill='stone',kind=1,lod=0,fw=.06):
    # reveals
    c=m.cuts(s0,s1)
    for a,b in zip(c,c[1:]):
        M.q(wm,[m.P(a,y1,-dep),m.P(b,y1,-dep),m.P(b,y1,0),m.P(a,y1,0)],[(a,0),(b,0),(b,dep),(a,dep)])
        M.q(wm,[m.P(a,y0,0),m.P(b,y0,0),m.P(b,y0,-dep),m.P(a,y0,-dep)],[(a,0),(b,0),(b,dep),(a,dep)])
    M.q(wm,[m.P(s0,y0,0),m.P(s0,y0,-dep),m.P(s0,y1,-dep),m.P(s0,y1,0)],[(0,y0),(dep,y0),(dep,y1),(0,y1)])
    M.q(wm,[m.P(s1,y0,-dep),m.P(s1,y0,0),m.P(s1,y1,0),m.P(s1,y1,-dep)],[(0,y0),(dep,y0),(dep,y1),(0,y1)])
    glass(M,m,s0,s1,y0,y1,-dep+.02,kind)
    if lod<2:
        g=-dep; f=g+.075; F='FTB' if lod==0 else 'F'
        fbox(M,m,fm,s0,s1,y0,y0+fw,g,f,F); fbox(M,m,fm,s0,s1,y1-fw,y1,g,f,F)
        for i in range(nx+1):
            x=s0+(s1-s0)*i/nx; x=min(max(x,s0+fw/2),s1-fw/2); fbox(M,m,fm,x-fw/2,x+fw/2,y0+fw,y1-fw,g,f,'FLR' if lod==0 else 'F')
        for t in ny:
            if t: y=y0+(y1-y0)*t; fbox(M,m,fm,s0+fw,s1-fw,y-fw/2,y+fw/2,g,f+.01,F)
    if sill: fbox(M,m,sill,s0-.08,s1+.08,y0-.11,y0,-.02,.12,'FTBLR' if lod<2 else 'FT',bev=.015 if lod==0 else 0)
def ac(M,m,s,y,d=0):
    w,h,p=.78,.5,.55; fbox(M,m,'metal',s-w/2,s+w/2,y,y+h,d-.15,d+p,bev=.02)
    for i in range(7): z=y+.07+i*.055; fbox(M,m,'dark',s-w/2+.05,s+w/2-.05,z,z+.022,d+p-.01,d+p+.006,'F')
    for x in(s-w/2+.1,s+w/2-.1): fbox(M,m,'dark',x-.02,x+.02,y-.3,y,d,d+.04,'FLR')
BALC=lambda *a:None
NEAR=True
def facade(M,m,H,st,y0=0,lod=0,skip=None):
    """Generic punched-window facade: st = dict(wall,frame,bay,floor,ww,wh,sillh,nx,ny,...)"""
    global NEAR; NEAR=lod==0; bay=st['bay']; n=max(1,round(m.length/bay)); bw=m.length/n; fh=st['floor']; nf=max(1,int((H-y0-st.get('top',1.2))/fh)); wm=st['wall']
    for j in range(nf):
        yb=y0+j*fh; yt=yb+fh; a=yb+st['sillh']; b=a+st['wh']
        for i in range(n):
            s0=i*bw; s1=s0+bw; c=(s0+s1)/2; w0=c-st['ww']/2; w1=c+st['ww']/2
            if skip and skip(s0,s1,yb,yt): wall(M,m,wm,s0,s1,yb,yt,0,3); continue
            wall(M,m,wm,s0,w0,yb,yt); wall(M,m,wm,w1,s1,yb,yt); wall(M,m,wm,w0,w1,yb,a); wall(M,m,wm,w0,w1,b,yt)
            window(M,m,wm,st['frame'],w0,w1,a,b,st.get('dep',.28),st['nx'],st['ny'],st.get('sill','stone'),st.get('kind',1),lod)
            if lod<2 and st.get('balc') and R.random()<st['balc'] and yb>4: BALC(M,m,wm,s0+.12,s1-.12,yb+.1,int(i*31+j*7))
            elif lod==0 and st.get('grill'):
                for g in range(1,5): y=a+(b-a)*g/5; fbox(M,m,'dark',w0+.02,w1-.02,y-.008,y+.008,-.06,-.045,'F')
                for g in range(1,7): x=w0+(w1-w0)*g/7; fbox(M,m,'dark',x-.007,x+.007,a,b,-.05,-.04,'F')
            if st.get('lintel') and lod<2: fbox(M,m,st['lintel'],w0-.18,w1+.18,b,b+.24,0,.07,'FTBLR' if lod==0 else 'FB')
            if lod<2 and R.random()<st.get('ac',0): ac(M,m,c+R.choice((-1,1))*st['ww']*.22,a+.02,-st.get('dep',.28)+.2)
        if st.get('band') and (j+1)%st['band']==0: fbox(M,m,st.get('bandm','stone'),0,m.length,yt-.16,yt+.12,0,.12,'FTB')
    yt=y0+nf*fh; wall(M,m,wm,0,m.length,yt,H)
    cm=st.get('cornice','stone')
    if lod<2:
        fbox(M,m,cm,0,m.length,H-.75,H-.5,0,.18,bev=.02); fbox(M,m,cm,0,m.length,H-.5,H-.2,0,.38,bev=.03); fbox(M,m,cm,0,m.length,H-.2,H+.02,0,.55,bev=.03)
        if lod==0:
            k=int(m.length/.7)
            for i in range(k): s=(i+.5)*m.length/k; fbox(M,m,cm,s-.12,s+.12,H-.72,H-.5,.15,.36,'FBLR')
    else: fbox(M,m,cm,0,m.length,H-.5,H,0,.4,'FTB')
def bbox_faces(x0,x1,z0,z1):
    return {'+z':Line(x0,z1,1,0,x1-x0),'+x':Line(x1,z1,0,-1,z1-z0),'-z':Line(x1,z0,-1,0,x1-x0),'-x':Line(x0,z0,0,1,z1-z0)}
