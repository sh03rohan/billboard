# Dhaka street vehicles. Every vehicle faces +x, sits on y=0, right-hand side is +z (driver sits on the right).
import sys, json, math, os, time; sys.path.insert(0,'src'); T0=time.time()
import bpy; bpy.ops.wm.read_factory_settings(use_empty=True)
from kit import *; import car, numpy as np
from mathutils import Vector
UV=json.load(open('out/dk_uv.json')); X=np.array
def rbox(M,mat,x0,x1,y0,y1,z0,z1,r=.05,n=3,seg=1):
    """box with properly rounded, smooth-shaded edges"""
    lo=X([x0,y0,z0],float)+r; hi=X([x1,y1,z1],float)-r; V=[];F=[];U=[]
    def grid(a,b): 
        t=[0]+[ (1-math.cos(k/n*math.pi/2))*r for k in range(1,n+1)]; L=b-a; return [a+v for v in t]+[b-v for v in t[::-1]]
    ax=[grid(x0,x1),grid(y0,y1),grid(z0,z1)]; w=2*n+2
    for d in range(3):
        u,v=(d+1)%3,(d+2)%3
        for sg in(0,1):
            b=len(V)
            for j in range(w):
                for i in range(w):
                    p=X([0.,0.,0.]); p[d]=(x0,y0,z0)[d] if sg==0 else (x1,y1,z1)[d]; p[u]=ax[u][i]; p[v]=ax[v][j]; c=np.clip(p,lo,hi); q=p-c; l=np.linalg.norm(q); p=c+q/l*r if l>1e-9 else p; V.append(tuple(p)); U.append((p[0]+p[2],p[1]))
            for j in range(w-1):
                for i in range(w-1): f=(b+j*w+i,b+j*w+i+1,b+(j+1)*w+i+1,b+(j+1)*w+i); F.append(f if sg else f[::-1])
    M.smooth(mat,V,F,U)
def dec(M,n,P,mat='dk'): a,b,c,d=UV[n]; M.q(mat,P,[(a,b),(c,b),(c,d),(a,d)])
def dside(M,n,x0,x1,y0,y1,z,mat='dk'):   # reads correctly from outside on either side
    dec(M,n,[(x0,y0,z),(x1,y0,z),(x1,y1,z),(x0,y1,z)] if z>0 else [(x1,y0,z),(x0,y0,z),(x0,y1,z),(x1,y1,z)],mat)
def dfront(M,n,z0,z1,y0,y1,x,mat='dk'): dec(M,n,[(x,y0,z1),(x,y0,z0),(x,y1,z0),(x,y1,z1)] if x>0 else [(x,y0,z0),(x,y0,z1),(x,y1,z1),(x,y1,z0)],mat)
def holes(M,m,mat,s0,s1,y0,y1,R,d=0,thick=.06,rim='dark'):
    S=sorted({s0,s1,*[v for r in R for v in r[:2]]}); Y=sorted({y0,y1,*[v for r in R for v in r[2:4]]})
    for a,b in zip(S,S[1:]):
        for c,e in zip(Y,Y[1:]):
            if not any(r[0]<=a+1e-6 and b<=r[1]+1e-6 and r[2]<=c+1e-6 and e<=r[3]+1e-6 for r in R): wall(M,m,mat,a,b,c,e,d,1.6)
    for a,b,c,e in [r[:4] for r in R]:
        t=thick
        for q in([m.P(a,e,d-t),m.P(b,e,d-t),m.P(b,e,d),m.P(a,e,d)],[m.P(a,c,d),m.P(b,c,d),m.P(b,c,d-t),m.P(a,c,d-t)],[m.P(a,c,d),m.P(a,c,d-t),m.P(a,e,d-t),m.P(a,e,d)],[m.P(b,c,d-t),m.P(b,c,d),m.P(b,e,d),m.P(b,e,d-t)]): M.q(rim,q,[(0,0)]*4)
def pane(M,m,a,b,c,e,d,mat='vglass'): M.q(mat,[m.P(a,c,d),m.P(b,c,d),m.P(b,e,d),m.P(a,e,d)],[(a,c),(b,c),(b,e),(a,e)])
def lampr(M,x,y,z,r,mat='headr',sg=1):
    n=14; M.q('chrome',[(x+.012*sg,y+(r+.02)*math.sin(t),z+(r+.02)*math.cos(t)*-sg) for t in np.linspace(0,2*math.pi,n,endpoint=False)],[(0,0)]*n); M.q(mat,[(x+.022*sg,y+r*math.sin(t),z+r*math.cos(t)*-sg) for t in np.linspace(0,2*math.pi,n,endpoint=False)],[(.5+.5*math.cos(t),.5+.5*math.sin(t)) for t in np.linspace(0,2*math.pi,n,endpoint=False)])
ARCH={}; CUR=[None]
def arch(M,x,y,r,z,sg,depth=.52,lip='dark'):
    A=ARCH.setdefault(CUR[0],[]); (x,y,r) in A or A.append((x,y,r)); n=18; t0=-math.asin(min(1,(y-.02)/r))*.0-.42; T=np.linspace(t0,math.pi-t0,n); P=[(x+r*math.cos(t),y+r*math.sin(t)) for t in T]; z1=z-sg*depth
    tube(M,lip,[(px,py,z+sg*.006) for px,py in P],.020,5)
    for (a,b),(c,d) in zip(P,P[1:]): q=[(a,b,z),(c,d,z),(c,d,z1),(a,b,z1)]; M.q('well',q if sg<0 else q[::-1],[(0,0)]*4); M.q('well',(q[::-1] if sg<0 else q),[(0,0)]*4)
    q=[(px,py,z1) for px,py in P]; M.q('well',q if sg>0 else q[::-1],[(0,0)]*n)
def strip(M,m,mat,s0,s1,y0,y1,d0,d1,gaps,f='FTBLR'):   # a trim strip that stops at doors and wheel arches
    c=s0
    for a,b in sorted(gaps)+[(s1,s1)]:
        a=max(a,s0); 
        if a-c>.04: fbox(M,m,mat,c,min(a,s1),y0,y1,d0,d1,f)
        c=max(c,b)
def seat(M,x,z,w,y,mat='seatc',h=.55): rbox(M,mat,x-.22,x+.22,y+.34,y+.46,z-w/2,z+w/2,.04,2); rbox(M,mat,x-.27,x-.17,y+.42,y+.46+h,z-w/2,z+w/2,.04,2)
# --- people baked into vehicles (light meshes, already posed) -----------------------------
_PC={}
def person(M,who,clip,x,y,z,frame=0,yaw=0,ratio=.16,cols=(0,0)):
    k=(who,clip,frame,ratio)
    if k not in _PC:
        d=np.load(f'hum/{who}.npz'); T=d['c_'+clip][frame]; v=np.c_[d['P'],np.ones(len(d['P']))]; q=np.zeros((len(v),3))
        for j in range(4): q+=d['bw'][:,j:j+1]*np.einsum('vij,vj->vi',T[d['bi'][:,j]],v)
        me=bpy.data.meshes.new('pp'); me.from_pydata([(a,-c,b) for a,b,c in q],[],d['F'].tolist()); 
        for i in range(11): me.materials.append(mt(f'pp{i}'))
        me.polygons.foreach_set('material_index',[int(np.bincount(d['part'][f]).argmax()) for f in d['F']]); o=bpy.data.objects.new('pp',me); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active=o; m=o.modifiers.new('d','DECIMATE'); m.ratio=ratio; bpy.ops.object.modifier_apply(modifier='d'); me=o.data
        _PC[k]=([(v.co.x,v.co.z,-v.co.y) for v in me.vertices],[(p.material_index,tuple(p.vertices)) for p in me.polygons]); bpy.data.objects.remove(o)
    V,Fs=_PC[k]; a=yaw+math.pi/2; c,s=math.cos(a),math.sin(a); W=[(x+vx*c+vz*s,y+vy,z-vx*s+vz*c) for vx,vy,vz in V]; NM={0:'pskin',1:'phair',2:(cols[0] if isinstance(cols[0],str) else f'ptop{cols[0]}'),3:f'pbot{cols[1]}',4:'phair',5:'pskin',6:'phair',7:'pskin',8:f'ptop{(cols[0]+2)%5 if not isinstance(cols[0],str) else 0}',9:'phair',10:'phair'}; by={}
    for m,f in Fs: by.setdefault(NM[m],[]).append(f)
    for m,f in by.items(): M.smooth(m,W,f,[(0,0)]*len(W))
def mt(n): return bpy.data.materials.get(n) or bpy.data.materials.new(n)
WH={}
def wheels(name,L): WH[name]=L
OUT={}
# ============================================================= bus
def bus(name,L,Wd,H,decks,liv,pax,worn):
    M=MB(); h=L/2; w=Wd/2; fl=.95; belt=fl+.55; f_ax,r_ax=h-2.78,-h+1.95; r=.48; CUR[0]=name; AR=r+.10
    def side(sg):
        m=Line(-h,w,1,0,L) if sg>0 else Line(h,-w,-1,0,L); X0=(lambda s:-h+s) if sg>0 else (lambda s:h-s); R=[]
        doors=[] if sg>0 else [(1.0,1.95),(L-4.1,L-3.1) if decks==1 else (L-5.4,L-4.2)]   # kerb side = left = -z
        for k in range(decks):
            b=belt+k*1.8; t=b+.86; n=int((L-.8)/1.22); ww=(L-.8)/n
            for i in range(n):
                a=.40+i*ww; c=(a+.05,a+ww-.05,b,t)
                if k==0 and any(c[0]<d[1] and c[1]>d[0] for d in doors): continue
                R.append(c)
        for d in doors: R.append((d[0],d[1],.42,belt+.86))
        top=H-.30; holes(M,m,'paint',0,L,.42,top,R)
        for q in R:
            if q[2]>.5:
                half=(q[0]+q[1])/2; op=(R.index(q)*7+sg)%3
                pane(M,m,q[0],half+.02 if op else q[1],q[2],q[3],-.03)
                for y in((.3,.55) if decks==1 else ()): fbox(M,m,'chrome',q[0],q[1],q[2]+y*(q[3]-q[2])-.01,q[2]+y*(q[3]-q[2])+.01,-.02,.01,'F')
            else:   # folding door leaves standing open
                for e in(q[0]+.03,q[1]-.03): M.q('vglass',[m.P(e,.55,-.02),m.P(e,.55,-.36),m.P(e,q[3]-.05,-.36),m.P(e,q[3]-.05,-.02)],[(0,0)]*4); fbox(M,m,'dark',e-.02,e+.02,.5,q[3],-.38,-.33,'FTBLR')
                for y in(.42,.68): fbox(M,m,'metalp',q[0],q[1],y,y+.03,-.5 if y>.5 else -.25,0,'FT')
        z=w*sg; ax_s=[(X0(ax)*0+(ax+h if sg>0 else h-ax)) for ax in(f_ax,r_ax)]; G=lambda y:[(d[0]-.02,d[1]+.02) for d in doors]+[(q-math.sqrt(max(0,AR**2-(y-r)**2))-.02,q+math.sqrt(max(0,AR**2-(y-r)**2))+.02) for q in ax_s if y<r+AR]
        for ax in(f_ax,r_ax): arch(M,ax,r,AR,z,sg)
        # contrast skirt, belt stripe and rub rails, all stopping at doors and wheels
        N_=9
        strip(M,m,'cream',0,L,belt-.17,belt-.06,0,.012,G(belt)); strip(M,m,'chrome',0,L,belt-.055,belt-.02,0,.028,G(belt))
        for k_ in range(5): y0_=.42+k_*.045; strip(M,m,'cream',0,L,y0_,y0_+.045,0,.010,G(y0_+.0225),'FTB')
        strip(M,m,'dark',0,L,.645,.675,0,.026,G(.66)); strip(M,m,'dark',.4,L-.4,.30,.42,-.1,-.02,G(.40),'FB')
        for d in doors:   # rubber-lipped door frame
            for e in(d[0]-.02,d[1]+.02): fbox(M,m,'dark',e-.022,e+.022,.42,belt+.88,0,.022,'FTLR')
            fbox(M,m,'dark',d[0]-.04,d[1]+.04,belt+.86,belt+.90,0,.022,'FTBLR')
        x0,x1=(r_ax+AR+.12,f_ax-AR-.12); x0=x0 if sg>0 else max(x0,h-doors[-1][0]+.10)
        if decks==1: c_=(x0+x1)/2; wd=min(x1-x0,2.9); dside(M,liv[0],c_-wd/2,c_+wd/2,.72,.72+min(.56,wd*.19),z+.014*sg); dside(M,liv[1],-2.5,2.3,belt+.885,H-.315,z+.012*sg)
        else: dside(M,'dd',-2.8,2.8,belt+.90,belt+1.74,z+.012*sg); (x1-x0>2.4 and dside(M,'route1',max(x0,-1.9),min(x1,1.9),.74,1.16,z+.014*sg))
        for i in range(n+1): q=.40+i*ww-.0; (any(d[0]-.1<q<d[1]+.1 for d in doors) or any(abs(q-c_)<AR+.05 for c_ in ax_s)) or fbox(M,m,'seam',q-.004,q+.004,.68,belt-.18,0,.003,'F')
    side(1); side(-1)
    # roof with rounded shoulders
    n=5; prof=[(w,H-.30)]+[(w-.26*(1-math.cos(a)),H-.30+.26*math.sin(a)) for a in np.linspace(0,math.pi/2,n)][1:]; prof=prof+[(0,H)]; ring=[(z,y) for z,y in prof]+[(-z,y) for z,y in prof[-2::-1]]; xs=[-h,-h+.12,-h/2,0,h/2,h-.12,h]; V=[];F=[]
    for i,x in enumerate(xs):
        dr=.10 if i in(0,len(xs)-1) else 0
        for z,y in ring: V.append((x,y-dr*max(0,(y-(H-.30))/.3),z))
    k=len(ring)
    for i in range(len(xs)-1):
        for j in range(k-1): F.append((i*k+j,i*k+j+1,(i+1)*k+j+1,(i+1)*k+j))
    a,b,c=[X(V[q]) for q in F[0][:3]]; F=F if np.dot(np.cross(b-a,c-a),X([0,1,.4]))>0 else [f[::-1] for f in F]; M.smooth('cream',V,F,[(v[0],v[1]) for v in V])
    for x0,sg in((h,1),(-h,-1)): M.q('cream',[(x0,y-.10*max(0,(y-(H-.30))/.3),z) for z,y in (ring if sg<0 else ring[::-1])],[(z,y) for z,y in ring])
    # front
    m=Line(h,w,0,-1,Wd); W1=[(.12,Wd/2-.03,belt-.02,belt+1.0),(Wd/2+.03,Wd-.12,belt-.02,belt+1.0)]+([(.12,Wd-.12,belt+1.8,belt+2.64)] if decks==2 else []); holes(M,m,'paint',0,Wd,.42,H-.30,W1)
    for q in W1: pane(M,m,q[0],q[1],q[2],q[3],-.03)
    rbox(M,'dark' if worn else 'paint',h-.05,h+.16,.34,.62,-w+.03,w-.03,.06); fbox(M,m,'grille',.62,Wd-.62,.80,1.22,0,.03,'FTBLR')
    for i in range(5): fbox(M,m,'chrome',.62,Wd-.62,.84+i*.08,.86+i*.08,.03,.045,'FTB')
    for z in(-.88,.88): lampr(M,h,.98,z,.115); lampr(M,h,.98,z*.72 if abs(z)>.8 else z,.085); rbox(M,'amber',h-.01,h+.04,.74,.82,z-.09,z+.09,.02,2)
    dfront(M,'biroti' if liv[0]=='bus1' else 'gate',-.72,.72,belt+1.03,belt+1.03+.24,h+.012) if decks==1 else dfront(M,'route1',-1.05,1.05,belt+1.12,belt+1.50,h+.012)
    dfront(M,'p2',-.26,.26,.42,.58,h+.166)
    for sg in(1,-1): tube(M,'dark',[(h,belt+.75,sg*(w-.05)),(h+.28,belt+.85,sg*(w+.12)),(h+.30,belt+.55,sg*(w+.16))],.016,6); rbox(M,'dark',h+.25,h+.31,belt+.12,belt+.58,sg*(w+.16)-.10,sg*(w+.16)+.10,.025,2)
    for z in(-.45,.35): tube(M,'dark',[(h+.03,belt+.02,z),(h+.03,belt+.55,z+.28)],.010,4)
    # rear
    m=Line(-h,-w,0,1,Wd); q=(.35,Wd-.35,belt+.05,belt+.75); R=[q]+([(.3,Wd-.3,belt+1.85,belt+2.5)] if decks==2 else []); holes(M,m,'paint',0,Wd,.42,H-.30,R); [pane(M,m,*r_,-.03) for r_ in R]
    dfront(M,'dur',-.8,.8,.98,1.34,-h-.012); dfront(M,'p2',-.26,.26,.70,.86,-h-.012); rbox(M,'dark',-h-.12,-h+.02,.36,.56,-w+.05,w-.05,.05)
    for z in(-1,1): rbox(M,'tail',-h-.03,-h+.02,.72,.94,z*(w-.24)-.09,z*(w-.24)+.09,.02,2); rbox(M,'amber',-h-.03,-h+.02,.96,1.06,z*(w-.24)-.09,z*(w-.24)+.09,.02,2)
    if decks==1:   # roof carrier and ladder
        for z in(-.8,0,.8): tube(M,'dark',[(-h+.8,H+.13,z),(h-2.2,H+.13,z)],.018,5)
        for x in np.arange(-h+.8,h-2.1,1.1): tube(M,'dark',[(x,H-.02,-.8),(x,H+.13,-.8),(x,H+.13,.8),(x,H-.02,.8)],.018,5)
        for z in(.55,.9): tube(M,'dark',[(-h-.03,.7,z),(-h-.06,H,z),(-h+.4,H+.13,z)],.016,5)
        for y in np.arange(.9,H,.3): tube(M,'dark',[(-h-.05,y,.55),(-h-.05,y,.9)],.012,4)
        rbox(M,'tarp',-h+1.0,-h+2.2,H+.12,H+.5,-.7,.5,.14); rbox(M,'sack',-h+2.4,-h+3.1,H+.12,H+.42,-.5,.3,.12)
    # inside: floor, seats, passengers
    M.q('dark',[(-h+.05,fl,w-.05),(h-.05,fl,w-.05),(h-.05,fl,-w+.05),(-h+.05,fl,-w+.05)],[(0,0)]*4); cast=['shirt','salwar','tee','polo','hijab','lungi','panjabi']; k=0
    for dk in range(decks):
        y=fl+dk*1.8-.28
        if dk: M.q('dark',[(-h+.05,fl+1.56,-w+.05),(h-.05,fl+1.56,-w+.05),(h-.05,fl+1.56,w-.05),(-h+.05,fl+1.56,w-.05)],[(0,0)]*4); M.q('dark',[(-h+.05,fl+1.58,w-.05),(h-.05,fl+1.58,w-.05),(h-.05,fl+1.58,-w+.05),(-h+.05,fl+1.58,-w+.05)],[(0,0)]*4)
        for i,x in enumerate(np.arange(-h+1.0,h-2.4 if dk==0 else h-.9,.92)):
            for z in(-.70,.70):
                seat(M,x,z,.86,y); 
                if (i*5+(z>0)*3+dk*2)%7<pax: person(M,cast[k%7],'sit',x-.02,y+.04,z+(.18 if k%2 else -.18),ratio=.10,cols=(k%5,k%3)); k+=1
    person(M,'polo','drive',h-1.15,fl-.25,.62,ratio=.14,cols=(1,0)); seat(M,h-1.2,.62,.5,fl-.27); lathe(M,'dark',0,0,[(0,0)],3) if False else None
    tube(M,'dark',[(h-.72+.20*math.cos(t)*.5,fl+.62+.20*math.cos(t)*.6,.62+.21*math.sin(t)) for t in np.linspace(0,2*math.pi,15)],.016,5)
    if decks==1: person(M,'tee','idle',h-1.42,.44,-w+.12,frame=2,yaw=-math.pi/2,ratio=.2,cols=(3,1))   # helper hanging at the front door
    OUT[name]=M; wheels(name,[(f_ax,r,s*(w-.17),r,.27,'t') for s in(1,-1)]+[(r_ax,r,s*(w-.24),r,.42,'t') for s in(1,-1)])
# ============================================================= CNG auto-rickshaw 2.64 x 1.30 x 1.70
def loft(M,mat,S,close=True):
    V=[];F=[];n=len(S[0])
    for r in S: V+=r
    for i in range(len(S)-1):
        for j in range(n-1): F.append((i*n+j,i*n+j+1,(i+1)*n+j+1,(i+1)*n+j))
    c=np.mean(V,0); a,b,d=[X(V[q]) for q in F[len(F)//2][:3]]; F=F if np.dot(np.cross(b-a,d-a),a-c)>0 else [f[::-1] for f in F]; M.smooth(mat,V,F,[(v[0]+v[2],v[1]) for v in V])
def arcring(x,w,y0,y1,rt,n=6):   # inverted-U section from left sill over the top to right sill
    R=[(x,y0,-w)]+[(x,y1-rt+rt*math.sin(a),-w+rt-rt*math.cos(a)) for a in np.linspace(0,math.pi/2,n)]; return R+[(p[0],p[1],-p[2]) for p in R[::-1]]
def cng():
    CUR[0]='cng'; M=MB(); G='paint'
    # lower tub and nose
    loft(M,G,[arcring(1.30,.16,.42,.86,.12),arcring(1.24,.27,.36,1.0,.16),arcring(1.08,.40,.34,1.06,.2),arcring(.86,.53,.33,1.05,.2)]); [M.q(G,arcring(1.30,.16,.42,.86,.12)[::q_],[(0,0)]*14) for q_ in(1,-1)]
    for sg in(1,-1):
        m=Line(-1.25,.64,1,0,2.2) if sg>0 else Line(.95,-.64,-1,0,2.2); e=(lambda s:s) if sg>0 else (lambda s:2.2-s)
        a,b=sorted((e(0),e(.92))); wall(M,m,G,a,b,.36,.98); a2,b2=sorted((e(.92),e(1.62))); wall(M,m,G,a2,b2,.36,.52); a3,b3=sorted((e(1.62),e(2.2))); wall(M,m,G,a3,b3,.36,.92)
        wall(M,m,'canvas',a,a+(b-a)*1,.98,1.02)
        arch(M,-.78,.21,.275,.642*sg,sg,.22); strip(M,m,'dark',0,2.2,.32,.37,0,.02,[(e(.47)-.28,e(.47)+.28)],'FTB')
        for s in(.0,.92,1.62): x=-1.25+s; tube(M,G,[(x+.02,.95,sg*.62),(x+.05,1.56,sg*.60)],.022,6)
        for y in(1.10,1.22,1.34,1.46): tube(M,'dark',[(-1.2,y,sg*.62),(-.33,y,sg*.62)],.009,4)      # the steel cage
        for s in np.linspace(.1,.85,5): tube(M,'dark',[(-1.25+s,.98,sg*.62),(-1.25+s,1.56,sg*.61)],.009,4)
        for y in(.70,.88,1.06,1.24,1.42): tube(M,'dark',[(-.33,y,sg*.63),(.37,y,sg*.63)],.009,4)
        for s in np.linspace(.96,1.58,4): tube(M,'dark',[(-1.25+s,.52,sg*.63),(-1.25+s,1.54,sg*.62)],.009,4)
        dside(M,'cng',-1.18,-.42,.60,.76,.652*sg); tube(M,'dark',[(.80,1.12,sg*.58),(.88,1.18,sg*.72)],.01,5); rbox(M,'dark',.86,.90,1.10,1.26,sg*.76-.05,sg*.76+.05,.015,2)
    loft(M,'canvas',[arcring(-1.27,.60,1.0,1.62,.22),arcring(-1.20,.63,1.50,1.69,.2),arcring(-.3,.64,1.52,1.71,.2),arcring(.55,.62,1.50,1.68,.2),arcring(.78,.56,1.46,1.60,.16)])
    M.q('canvas',[(-1.27,1.0,-.60),(-1.27,1.0,.60),(-1.27,1.50,.60),(-1.27,1.60,.45),(-1.27,1.62,0),(-1.27,1.60,-.45),(-1.27,1.50,-.60)],[(0,0)]*7)
    for sg in(1,-1): tube(M,G,[(.92,1.0,sg*.50),(.76,1.52,sg*.54)],.022,6)
    M.q('vglass',[(.93,1.03,.50),(.93,1.03,-.50),(.77,1.50,-.52),(.77,1.50,.52)],[(0,0)]*4); tube(M,'dark',[(.95,1.04,.0),(.88,1.30,.26)],.008,4)
    m=Line(-1.26,-.62,0,1,1.24); wall(M,m,G,0,1.24,.36,1.0); dfront(M,'art1',-.40,.40,.52,.95,-1.268); dfront(M,'p3',-.18,.18,.38,.50,-1.268)
    for z in(-.5,.5): rbox(M,'tail',-1.29,-1.25,.62,.76,z-.05,z+.05,.015,2)
    rbox(M,'dark',-1.34,-1.26,.30,.37,-.6,.6,.03,2); lampr(M,1.30,.76,0,.095); tube(M,'dark',[(1.27,.40,-.3),(1.36,.42,0),(1.27,.40,.3)],.02,6); dfront(M,'khali',-.17,.17,1.52,1.62,.80)
    for z in(-.24,.24): rbox(M,'amber',1.17,1.24,.86,.93,z-.035,z+.035,.02,2)
    rbox(M,G,.78,1.18,.38,.46,-.13,.13,.03,2); M.q('dark',[(-1.2,.34,.6),(.9,.34,.6),(.9,.34,-.6),(-1.2,.34,-.6)],[(0,0)]*4)
    rbox(M,'seatc',-.92,-.42,.62,.76,-.56,.56,.05,2); rbox(M,'seatc',-1.02,-.90,.70,1.24,-.56,.56,.05,2); rbox(M,'seatc',-.12,.24,.60,.72,-.26,.26,.05,2); tube(M,'dark',[(.62,.96,-.30),(.56,.98,0),(.62,.96,.30)],.014,5); tube(M,'dark',[(.57,.97,0),(.88,.46,0)],.02,5)
    person(M,'polo','drive',.02,.30,0,ratio=.18,cols=(2,1)); person(M,'shirt','sit',-.66,.32,-.26,ratio=.16,cols=(0,0)); person(M,'salwar','sit',-.66,.32,.26,ratio=.16,cols=(3,2))
    OUT['cng']=M; wheels('cng',[(1.02,.21,0,.21,.10,'s'),(-.78,.21,.55,.21,.11,'s'),(-.78,.21,-.55,.21,.11,'s')])
# ============================================================= cycle rickshaw (and the motorised one)
def rick(k,motor):
    M=MB(); R=.355 if not motor else .30; fx,rx=1.12,-.62; C='chrome'; P='paint'
    tube(M,P,[(fx-.20,1.0,0),(fx-.14,.80,0)],.022,8); tube(M,P,[(fx-.15,.86,0),(.52,.31,0)],.020,8); tube(M,P,[(fx-.16,.92,0),(.18,.80,0)],.018,8); tube(M,P,[(.13,.90,0),(.45,.30,0)],.018,8)
    for sg in(1,-1):
        tube(M,C,[(fx-.13,.78,sg*.055),(fx-.02,.58,sg*.06),(fx,R,sg*.06)],.014,6); tube(M,P,[(.45,.30,sg*.05),(-.10,.36,sg*.30),(rx,.38,sg*.40)],.018,6); tube(M,P,[(.16,.78,sg*.03),(-.12,.52,sg*.36)],.014,6)
        tube(M,C,[(fx-.22,1.02,sg*.02),(fx-.24,1.05,sg*.16),(fx-.28,1.03,sg*.27)],.012,6); tube(M,'dark',[(fx-.26,1.035,sg*.20),(fx-.29,1.03,sg*.29)],.017,6)
        tube(M,'dark',[(fx-.27,1.02,sg*.17),(fx-.17,.98,sg*.10)],.006,4)
    n=22; tube(M,C,[(fx+(R+.05)*math.cos(t),R+(R+.05)*math.sin(t),0) for t in np.linspace(.5,2.7,12)],.016,5); rbox(M,'seatd',.0,.27,.88,.94,-.085,.085,.028,2)
    for sg in(1,-1):
        dside(M,f'hood{k}',-1.0,-.08,.44,.66,.505*sg); rbox(M,P,-1.02,-.06,.42,.68,sg*.47-.03,sg*.47+.03,.02,2)
        tube(M,C,[(rx+(R+.05)*math.cos(t),R+(R+.05)*math.sin(t),sg*.56) for t in np.linspace(.35,2.8,12)],.020,5); rbox(M,'dk0',-1.0,-.1,.66,.69,sg*.52-.05,sg*.52+.05,.012,2)
        tube(M,C,[(-.18,.68,sg*.49),(-.20,.98,sg*.49),(-.62,1.0,sg*.49)],.014,6)
    rbox(M,'dk0',-.62,.0,.40,.44,-.46,.46,.015,2); rbox(M,'seatr',-.86,-.38,.80,.93,-.44,.44,.05,2); rbox(M,'seatr',-.94,-.84,.90,1.32,-.45,.45,.05,2); rbox(M,P,-.84,-.42,.44,.80,-.42,.42,.02,2)
    for i in range(7): z=-.36+i*.12; tube(M,C,[(-.37,.79,z),(-.37,.68,z)],.008,4)
    dfront(M,f'art{k}',-.50,.50,.42,1.0,-1.032); rbox(M,'chrome',-1.028,-1.0,.40,1.02,-.52,.52,.01,2); dfront(M,'doa',-.42,.42,1.02,1.26,-1.02); 
    # hood: bent bamboo ribs with painted cloth between them
    ribs=[]; piv=(-.84,1.02)
    for q,a in enumerate((172,140,108,78,52)):
        t=math.radians(a); ln=.80 if q<4 else .84; top=(piv[0]+ln*math.cos(t)*.98+.0,piv[1]+ln*math.sin(t)); ribs.append([(piv[0]+(top[0]-piv[0])*s,piv[1]+(top[1]-piv[1])*s,z) for s,z in((0.,-.47),(.40,-.50),(.74,-.47),(.92,-.38),(1.0,-.2),(1.02,0),(1.0,.2),(.92,.38),(.74,.47),(.40,.50),(0.,.47))])
    a,b,c,d=UV[f'hood{k}']
    for i in range(4):
        for j in range(10):
            q=[ribs[i][j],ribs[i][j+1],ribs[i+1][j+1],ribs[i+1][j]]; f=lambda I,J:(a+(c-a)*J/10,b+(d-b)*I/4); uv=[f(i,j),f(i,j+1),f(i+1,j+1),f(i+1,j)]; nn=np.cross(X(q[1])-q[0],X(q[2])-q[0]); ctr=np.mean(q,0)-X([-.6,1.15,0]); 
            if np.linalg.norm(nn)<1e-9: nn=np.cross(X(q[2])-q[0],X(q[3])-q[0])
            if np.dot(nn,ctr)<0: q,uv=q[::-1],uv[::-1]
            M.q('dk',q,uv); M.q('canvas',[tuple(X(p)*1-ctr/np.linalg.norm(ctr)*.012) for p in q[::-1]],[(0,0)]*4)
    for r_ in ribs: tube(M,'wood',r_,.012,5)
    for z in np.arange(-.40,.41,.1): tube(M,['ptop0','amber','ptop3'][int(abs(z*10))%3],[(ribs[4][5][0]+.0,ribs[4][5][1]-.02-.10*abs(z),z),(ribs[4][5][0]+.02,ribs[4][5][1]-.12-.10*abs(z),z)],.008,4)   # fringe
    if motor: rbox(M,'dark',-.80,-.45,.20,.38,-.35,.35,.03,2); lampr(M,fx-.10,.92,0,.07); rbox(M,'dark',fx-.24,fx-.17,1.02,1.16,-.10,.10,.02,2)
    else:
        lathe(M,'chrome',fx-.27,-.13,[(.0,1.085),(.028,1.075),(.03,1.055),(.0,1.05)][::-1],10); lathe(M,'chrome',fx-.27,.13,[(.0,1.085),(.028,1.075),(.03,1.055),(.0,1.05)][::-1],10)   # two bells
        tube(M,'dark',[(.45,.36,.055),(rx,R+.06,.055)],.005,4); tube(M,'dark',[(.45,.23,.055),(rx,R-.06,.055)],.005,4)
    if k%2==0: person(M,'salwar','sit',-.60,.46,-.21,ratio=.2,cols=(k,2)); person(M,'shirt','sit',-.60,.46,.21,ratio=.2,cols=(4,1))
    else: person(M,'hijab' if k==1 else 'panjabi','sit',-.60,.46,0,ratio=.2,cols=(k,0))
    n='erick' if motor else f'rick{k}'; OUT[n]=M; wheels(n,[(fx,R,0,R,.045,'b')]+[(rx,R,s*.56,R,.045,'b') for s in(1,-1)])
# ============================================================= easy bike (battery auto)
def easy():
    CUR[0]='easy'; M=MB(); P='paint'; w=.54
    loft(M,P,[arcring(1.36,.12,.44,.80,.1),arcring(1.28,.26,.36,.98,.16),arcring(1.06,.42,.33,1.02,.18),arcring(.80,.52,.32,1.0,.14)]); [M.q(P,arcring(1.36,.12,.44,.80,.1)[::q_],[(0,0)]*14) for q_ in(1,-1)]
    rbox(M,P,-1.34,.84,.30,.44,-w,w,.04,2); rbox(M,'dark',-.54,.6,.24,.31,-w+.03,w-.03,.02,2)
    for sg in(1,-1):
        for x in(.74,-.18,-1.28): tube(M,'chrome',[(x,.44,sg*(w-.03)),(x-.03 if x<.5 else x-.16,1.62,sg*(w-.02))],.018,6)
        rbox(M,P,-1.32,-.86,.44,.82,sg*(w-.02)-.02,sg*(w-.02)+.02,.015,2); rbox(M,P,-.42,.06,.44,.80,sg*(w-.02)-.02,sg*(w-.02)+.02,.015,2); tube(M,'chrome',[(-1.28,1.0,sg*w),(-.16,1.0,sg*w)],.012,5); arch(M,-.86,.23,.29,sg*(w+.002),sg,.2); dside(M,'cngno',-.44,.08,.52,.66,sg*(w+.012))
        tube(M,'chrome',[(1.0,.72,sg*.36),(.94,1.02,sg*.46),(.62,1.58,sg*.50)],.016,6)
    rbox(M,P,-1.42,.72,1.62,1.74,-w-.04,w+.04,.055,3); dfront(M,'tolet' if False else 'gate',-.42,.42,1.64,1.73,.726); M.q('vglass',[(.92,1.04,.47),(.92,1.04,-.47),(.66,1.60,-.48),(.66,1.60,.48)],[(0,0)]*4)
    for x,y in((-1.12,0),(-.12,0)): rbox(M,'seatr',x-.18,x+.20,.72,.84,-.48,.48,.05,2); rbox(M,'seatr',x-.26,x-.16,.80,1.22,-.48,.48,.045,2)
    rbox(M,'seatr',.12,.46,.72,.82,-.40,.40,.05,2); lampr(M,1.36,.68,0,.08); [lampr(M,1.30,.80,z,.045) for z in(-.17,.17)]; tube(M,'dark',[(.70,1.0,-.28),(.76,1.02,0),(.70,1.0,.28)],.014,5); tube(M,'dark',[(.76,1.01,0),(1.02,.5,0)],.018,5)
    dfront(M,'art3',-.44,.44,.46,.90,-1.36); m=Line(-1.35,-w,0,1,2*w); wall(M,m,P,0,2*w,.40,.98); [rbox(M,'tail',-1.39,-1.34,.46,.58,z-.05,z+.05,.015,2) for z in(-.49,.49)]
    person(M,'lungi','drive',.30,.42,0,ratio=.18,cols=(1,0)); [person(M,q,'sit',x,.42,z,ratio=.14,cols=(i,i%3)) for i,(q,x,z) in enumerate((('shirt',-.06,-.24),('panjabi',-.06,.24),('hijab',-1.06,-.24),('tee',-1.06,.24)))]
    OUT['easy']=M; wheels('easy',[(1.08,.23,0,.23,.09,'s'),(-.86,.23,.47,.23,.10,'s'),(-.86,.23,-.47,.23,.10,'s')])
# ============================================================= motorbike
def bike():
    M=MB(); r=.30; fx,rx=.66,-.62; P='paint'
    loft(M,P,[arcring(.34,.05,.78,.88,.04),arcring(.26,.12,.72,.98,.09),arcring(.06,.15,.70,1.0,.1),arcring(-.14,.10,.72,.90,.07)]); [M.q(P,arcring(.34,.05,.78,.88,.04)[::q_],[(0,0)]*14) for q_ in(1,-1)]
    rbox(M,'seatd',-.72,-.08,.78,.88,-.12,.12,.045,3); loft(M,P,[arcring(-.30,.12,.60,.80,.05),arcring(-.62,.11,.66,.84,.05),arcring(-.84,.05,.76,.88,.03)]); rbox(M,'dark',-.22,.26,.32,.62,-.13,.13,.06,3); rbox(M,'metalp',-.06,.20,.40,.70,-.09,.09,.04,3)
    for i in range(6): rbox(M,'dark',-.05,.19,.56+i*.028,.568+i*.028,-.115,.115,.004,1)
    for sg in(1,-1): tube(M,'chrome',[(.48,.92,sg*.09),(.56,.66,sg*.09),(fx,r,sg*.09)],.020,7); tube(M,'dark',[(.42,1.0,sg*.04),(.38,1.06,sg*.18),(.28,1.05,sg*.34)],.012,6); tube(M,'dark',[(.31,1.05,sg*.25),(.27,1.05,sg*.36)],.018,6); tube(M,'dark',[(-.18,.62,sg*.12),(rx,r,sg*.12)],.018,6); tube(M,'chrome',[(-.52,.80,sg*.15),(-.58,.36,sg*.14)],.022,8); tube(M,'dark',[(.36,1.06,sg*.22),(.34,1.20,sg*.30)],.007,4); rbox(M,'dark',.32,.35,1.17,1.26,sg*.33-.05,sg*.33+.05,.012,2); rbox(M,'amber',.46,.52,.86,.91,sg*.17-.03,sg*.17+.03,.015,2)
    tube(M,'chrome',[(.20,.46,.12),(.14,.27,.15),(-.30,.27,.16),(-.80,.36,.17)],[.018,.022,.036,.040],8,True); tube(M,P,[(fx+(r+.035)*math.cos(t),r+(r+.035)*math.sin(t),0) for t in np.linspace(.4,2.4,10)],.045,6)
    rbox(M,'dark',.44,.56,.84,1.04,-.10,.10,.04,3); lampr(M,.565,.93,0,.075); rbox(M,'tail',-.90,-.85,.80,.86,-.05,.05,.012,2); dfront(M,'p4',-.10,.10,.62,.74,-.88); tube(M,'dark',[(.05,.34,.24),(.05,.34,-.24)],.012,5)
    person(M,'tee','bike',-.24,0,0,ratio=.30,cols=('ride',1)); V=np.array([v for m,g in M.m.items() if m=='phair~' for v in g[0]]); hc=V[V[:,1]>1.25]; c=(hc.min(0)+hc.max(0))/2; r_=.155
    lathe(M,'helmet',c[0]+.01,c[2],[(r_*math.cos(a)*(1.0),c[1]-.02+r_*1.12*math.sin(a)) for a in np.linspace(-.75,math.pi/2,9)],18); lathe(M,'visor',c[0]+.022,c[2],[(r_*1.0*math.cos(a),c[1]-.02+r_*1.05*math.sin(a)) for a in np.linspace(-.30,.35,4)],18)
    OUT['bike']=M; wheels('bike',[(fx,r,0,r,.085,'m'),(rx,r,0,r,.10,'m')])
# ============================================================= truck, human hauler (leguna)
def truck():
    CUR[0]='truck'; M=MB(); w=1.12; h=3.5; P='paint'; r=.48
    rbox(M,P,1.95,h,.72,1.62,-w,w,.10,4); m=Line(1.95,w,1,0,h-1.95-.12)
    for sg in(1,-1):
        m=Line(1.98,w,1,0,1.42) if sg>0 else Line(3.40,-w,-1,0,1.42); holes(M,m,P,0,1.42,1.55,2.46,[(.30,1.22,1.62,2.20)] if sg>0 else [(.20,1.12,1.62,2.20)]); pane(M,m,.3 if sg>0 else .2,1.22 if sg>0 else 1.12,1.62,2.02,-.03); arch(M,2.62,r,r+.10,sg*(w-.004),sg)
    m=Line(3.42,w,0,-1,2*w); holes(M,m,P,0,2*w,1.55,2.46,[(.12,2*w-.12,1.66,2.28)]); pane(M,m,.12,2*w-.12,1.66,2.28,-.03); tube(M,'chrome',[(3.44,1.66,0),(3.44,2.28,0)],.02,5); m=Line(1.97,-w,0,1,2*w); wall(M,m,P,0,2*w,1.55,2.46); rbox(M,P,1.93,3.46,2.42,2.56,-w-.02,w+.02,.06,3)
    rbox(M,'amber',2.0,3.4,2.56,2.62,-w,w,.02,2); dfront(M,'ton',-.95,.95,2.30,2.46,3.47); dfront(M,'board0',-1.05,1.05,2.57,2.83,3.40); rbox(M,'dk0',3.32,3.39,2.55,2.86,-1.08,1.08,.02,2)
    rbox(M,'dark',h-.02,h+.02,.92,1.40,-.62,.62,.015,2); [rbox(M,'chrome',h+.02,h+.045,.96+i*.085,.99+i*.085,-.60,.60,.01,1) for i in range(5)]; rbox(M,'dkbump',h-.03,h+.12,.44,.64,-w-.01,w+.01,.045,3); [rbox(M,'dark',h-.06,h+.0,.62,.80,z-.06,z+.06,.02,1) for z in(-.7,.7)]; dfront(M,'p2',-.24,.24,.47,.61,h+.126)
    for z in(-.84,.84): lampr(M,h+.005,1.12,z,.13); rbox(M,'amber',h-.01,h+.03,1.30,1.38,z-.10,z+.10,.02,2); tube(M,'dark',[(h-.15,1.7,math.copysign(w,z)),(h+.15,1.9,math.copysign(w+.2,z)),(h+.15,1.6,math.copysign(w+.22,z))],.015,5); rbox(M,'dark',h+.12,h+.17,1.6,2.0,math.copysign(w+.22,z)-.09,math.copysign(w+.22,z)+.09,.02,2)
    rbox(M,'dark',-h,1.9,.72,.90,-.45,.45,.02,1); rbox(M,'wood',-h,1.80,.98,1.08,-1.18,1.18,.02,1)
    for sg in(1,-1):
        for i in range(3): rbox(M,'dk0',-h,1.80,1.12+i*.34,1.42+i*.34,sg*1.16-.03,sg*1.16+.03,.012,1)
        for j in range(4): dside(M,f'board{j%2}',-h+.05+j*1.31,-h+1.33+j*1.31,1.80,2.10,sg*1.196); dside(M,f'board{1-j%2}',-h+.05+j*1.31,-h+1.33+j*1.31,1.12,1.42,sg*1.196)
        dside(M,'doa',-1.4,0.1,1.45,1.77,sg*1.198)
        for x in np.linspace(-h+.04,1.76,6): rbox(M,'metalp',x-.035,x+.035,1.05,2.16,sg*1.20-.025,sg*1.20+.025,.01,1)
        rbox(M,'dark',-1.0,1.2,.52,.66,sg*1.05-.02,sg*1.05+.02,.01,1)
    for i in range(3): rbox(M,'dk0',1.74,1.80,1.12+i*.34,1.42+i*.34,-1.16,1.16,.012,1); rbox(M,'dk0',-h-.03,-h+.03,1.12+i*.34,1.42+i*.34,-1.16,1.16,.012,1)
    dfront(M,'dur',-.95,.95,1.14,1.40,-h-.036); dfront(M,'board1',-1.1,1.1,1.80,2.08,-h-.036); dfront(M,'p2',-.26,.26,.78,.94,-h-.01); [rbox(M,'tail',-h-.05,-h,.80,.94,z-.10,z+.10,.02,2) for z in(-.8,.8)]
    q=random.Random(3)
    for lay in range(4):
        for i in range(7-lay):
            for j in range(3): x=-h+.45+i*.72+lay*.36; z=-.74+j*.74+q.uniform(-.05,.05); y=1.08+lay*.33; rbox(M,['sack','sack2','sack'][(i+j+lay)%3],x-.36,x+.36,y,y+.37,z-.37,z+.37,.15,2)
    person(M,'lungi','sit',-.8,2.02,.1,ratio=.2,cols=(4,1)); person(M,'polo','drive',2.55,.88,.55,ratio=.14,cols=(0,0)); person(M,'tee','sit',2.5,1.0,-.5,ratio=.14,cols=(3,1))
    OUT['truck']=M; wheels('truck',[(2.62,r,s*.98,r,.26,'t') for s in(1,-1)]+[(-1.75,r,s*.92,r,.44,'t') for s in(1,-1)])
def leguna():
    CUR[0]='leguna'; M=MB(); P='paint'; w=.80; h=2.1
    loft(M,P,[arcring(2.08,.62,.42,.74,.08),arcring(2.0,.76,.36,.86,.12),arcring(1.55,.80,.34,.98,.12),arcring(1.18,.80,.34,1.02,.1),arcring(.30,.80,.34,1.02,.05)]); [M.q(P,arcring(2.08,.62,.42,.74,.08)[::q_],[(0,0)]*14) for q_ in(1,-1)]; loft(M,P,[arcring(.95,.70,1.60,1.76,.12),arcring(.70,.73,1.62,1.80,.12),arcring(.28,.74,1.62,1.80,.12)])
    for sg in(1,-1):
        tube(M,P,[(1.24,1.0,sg*.74),(.92,1.66,sg*.68)],.028,6); tube(M,P,[(.30,1.0,sg*.77),(.30,1.66,sg*.72)],.03,6); M.q('vglass',[(.33,1.02,sg*.77),(1.16,1.02,sg*.77),(.90,1.64,sg*.71),(.33,1.64,sg*.73)][::sg],[(0,0)]*4); arch(M,1.45,.29,.36,sg*.802,sg,.3); arch(M,-1.28,.29,.36,sg*.802,sg,.3); rbox(M,'dark',-.9,1.05,.34,.44,sg*.74-.05,sg*.74+.05,.02,2)
        rbox(M,P,-h,.28,.55,1.04,sg*(w-.03)-.03,sg*(w-.03)+.03,.02,2); dside(M,'gate' if sg>0 else 'biroti',-.86,.22,.70,.97,sg*(w+.006)); dside(M,'hood1',-2.05,.22,1.60,1.80,sg*(w+.006))
        for x in(-h+.04,-1.35,-.55,.22): tube(M,'chrome',[(x,1.0,sg*(w-.03)),(x,1.84,sg*(w-.05))],.018,6)
        rbox(M,'seatr',-h+.05,.2,.92,1.0,sg*.56-.18,sg*.56+.18,.035,2); rbox(M,'dark',1.02,1.08,1.05,1.22,sg*.90-.07,sg*.90+.07,.015,2); lampr(M,2.045,.62,sg*.54,.085); rbox(M,'amber',1.98,2.05,.62,.70,sg*.70-.04,sg*.70+.04,.015,2)
        [person(M,c,'sit',-1.75+i*.52,.58,sg*.52,yaw=(math.pi/2)*sg,ratio=.12,cols=((i+2*(sg>0))%5,i%3)) for i,c in enumerate((('shirt','lungi','tee') if sg>0 else ('panjabi','polo','shirt')))]
    M.q('vglass',[(1.24,1.02,.70),(1.24,1.02,-.70),(.93,1.62,-.64),(.93,1.62,.64)],[(0,0)]*4); rbox(M,'dark',2.03,2.075,.62,.76,-.42,.42,.01,1); rbox(M,'dark',2.0,2.14,.32,.46,-.76,.76,.04,2); dfront(M,'p2',-.20,.20,.36,.46,2.146)
    rbox(M,'dark',-h,.3,.42,.56,-w+.05,w-.05,.02,1); rbox(M,'canvas',-h-.02,.30,1.80,1.90,-w,w,.05,3); rbox(M,'dark',-h-.32,-h,.36,.42,-.5,.5,.02,2); [rbox(M,'tail',-h-.03,-h+.01,.60,.74,z-.05,z+.05,.015,2) for z in(-.72,.72)]; dfront(M,'hood2',-.76,.76,1.62,1.80,-h-.012)
    person(M,'tee','idle',-h-.16,.42,.32,frame=3,yaw=math.pi,ratio=.2,cols=(2,1)); person(M,'polo','drive',.62,.34,.36,ratio=.14,cols=(1,0))
    OUT['leguna']=M; wheels('leguna',[(x,.29,s*.70,.29,.19,'c') for x in(1.45,-1.28) for s in(1,-1)])
bus('bus',9.4,2.36,2.96,1,('bus1','route1'),5,True); bus('dd',9.9,2.46,4.50,2,('dd','route1'),4,False); cng(); [rick(k,False) for k in range(4)]; rick(1,True) if False else None; easy(); bike(); truck(); leguna(); print('modelled',round(time.time()-T0,1),flush=True)
# ============================================================= cars from the lofted body, now with interiors
MICRO=dict(L=2.3,ax=(1.50,-1.32),wr=.32,st=[(-2.26,.46,.92,.74,0,0),(-2.22,.36,1.04,.84,0,0),(-2.14,.32,1.10,.875,0,0),(-2.02,.31,1.10,.885,1.72,.70),(-1.90,.31,1.10,.888,1.86,.745),(-.75,.30,1.09,.89,1.92,.76),(-.63,.30,1.09,.89,1.92,.76),(.55,.30,1.07,.888,1.90,.755),(.66,.30,1.07,.888,1.89,.75),(1.28,.30,1.05,.88,1.80,.73),(1.42,.30,1.045,.878,1.70,.70),(1.98,.31,1.0,.86,0,0),(2.14,.33,.90,.84,0,0),(2.24,.38,.74,.78,0,0),(2.28,.46,.62,.66,0,0)])
def dress(n,D,ins):
    S=D['st']; o=car.make(n,D); M=MB(); fl=.30; suv=n!='sedan'; y=fl+(.10 if suv else 0); x1=max(s[0] for s in S if s[4]); x0=min(s[0] for s in S if s[4]); w=.80
    M.q('dark',[(x0-.2,y,w),(x1+.5,y,w),(x1+.5,y,-w),(x0-.2,y,-w)],[(0,0)]*4); rbox(M,'dark',x1+.12,x1+.42,y+.30,y+.56,-.76,.76,.08,3)
    rows=[x1-.52]+([x1-1.42,x0+.25] if n=='micro' else [x1-1.42]); 
    for i,x in enumerate(rows):
        for z in((-.38,.38) if i==0 else (0,)): sw=.50 if i==0 else 1.24; rbox(M,'seatc',x-.24,x+.24,y+.22,y+.38,z-sw/2,z+sw/2,.06,3); rbox(M,'seatc',x-.34,x-.20,y+.32,y+.88,z-sw/2,z+sw/2,.05,3); [rbox(M,'seatc',x-.35,x-.25,y+.90,y+1.04,z+q-.12,z+q+.12,.04,2) for q in((0,) if i==0 else (-.38,.38))]
    tube(M,'dark',[(x1-.05+.06*math.cos(t),y+.62+.15*math.cos(t),.38+.17*math.sin(t)) for t in np.linspace(0,2*math.pi,15)],.014,5); person(M,'polo','drive',rows[0],y-.10,.38,ratio=.16,cols=(0,0)); ins(M,rows,y)
    def hit(p,d_): ok,l,nr,_=o.ray_cast(Vector((p[0],-p[2],p[1])),Vector((d_[0],-d_[2],d_[1]))); return (l.x,l.z,-l.y) if ok else p
    cw=min(q_[0] for q_ in S if not q_[4] and q_[0]>x1)
    for z0 in(-.52,.10): A_=hit((cw-.02,3,z0),(0,-1,0)); B_=hit((cw-.30,3,z0+.40),(0,-1,0)); tube(M,'dark',[(A_[0],A_[1]+.012,z0),(B_[0],B_[1]+.014,z0+.40)],.009,4)
    for sg in(1,-1):
        pts=[hit((x_,S[5][1]+.085,sg*3),(0,0,-sg)) for x_ in np.linspace(D['ax'][1]+D['wr']+.13,D['ax'][0]-D['wr']-.13,9)]; tube(M,'dark',[(a_,b_,c_+sg*.004) for a_,b_,c_ in pts],.020,5)
        pts=[hit((x_,S[5][2]-.215,sg*3),(0,0,-sg)) for x_ in np.linspace(D['ax'][1]+.62,D['ax'][0]-.42,9)]; tube(M,'chrome',[(a_,b_,c_+sg*.002) for a_,b_,c_ in pts],.008,4)
    tube(M,'chrome',[(S[1][0]+.10,.27,-.45),(S[0][0]-.03,.27,-.45)],.028,8,True); r_=hit((x0+.35,3,0),(0,-1,0)); tube(M,'dark',[r_,(r_[0]-.20,r_[1]+.22,0)],.006,4)
    ow=M.build(n+'x_'); [q.select_set(False) for q in bpy.context.selected_objects]; [q.select_set(True) for q in ow+[o]]; bpy.context.view_layer.objects.active=o; bpy.ops.object.join(); o.select_set(False); return o
car.SEDAN,car.SUV; CO=[dress('sedan',car.SEDAN,lambda M,r,y:person(M,'shirt','sit',r[1],y-.06,-.36,ratio=.14,cols=(2,1))),dress('suv',car.SUV,lambda M,r,y:person(M,'hijab','sit',r[1],y-.06,-.36,ratio=.14,cols=(3,0))),dress('micro',MICRO,lambda M,r,y:[person(M,c,'sit',r[1],y-.04,z,ratio=.12,cols=(i,0)) for i,(c,z) in enumerate((('shirt',-.4),('salwar',.38)))])]
# standalone wheels (unit: built at real size, spun in the viewer)
def tyre(M,r,W,rim): lathe(M,'tire',0,0,[(r*rim,-W/2+.01),(r*(rim+.1),-W/2),(r*.94,-W/2+.01),(r,-W/2+.035),(r,W/2-.035),(r*.94,W/2-.01),(r*(rim+.1),W/2),(r*rim,W/2-.01)],26)
def wh_t(r,W):
    M=MB(); tyre(M,r,W,.56)
    for s in(1,-1): lathe(M,'metalp',0,0,[(.001,s*(W/2-.10)),(r*.2,s*(W/2-.06)),(r*.34,s*(W/2-.11)),(r*.5,s*(W/2-.10)),(r*.57,s*(W/2-.01))][::-s],20)
    for i in range(8): t=i*math.pi/4; [lathe(M,'dark',r*.40*math.cos(t),r*.40*math.sin(t),[(.028,s*(W/2-.13)),(.028,s*(W/2-.07)),(.001,s*(W/2-.065))][::s],6) for s in(1,-1)]
    return M
def wh_s(r,W): M=MB(); tyre(M,r,W,.55); [lathe(M,'metalp',0,0,[(.001,s*(W/2-.02)),(r*.3,s*(W/2-.015)),(r*.55,s*(W/2-.03))][::-s],16) for s in(1,-1)]; return M
def wh_b(r,W):
    M=MB(); tube(M,'tire',[(r*.965*math.cos(t),0,r*.965*math.sin(t)) for t in np.linspace(0,2*math.pi,33)],.019,6); tube(M,'chrome',[(r*.90*math.cos(t),0,r*.90*math.sin(t)) for t in np.linspace(0,2*math.pi,33)],.013,5); lathe(M,'chrome',0,0,[(.001,-.05),(.022,-.05),(.022,.05),(.001,.05)],10)
    for i in range(18): t=i*2*math.pi/18; s=1 if i%2 else -1; tube(M,'chrome',[(.02*math.cos(t),s*.035,.02*math.sin(t)),(r*.9*math.cos(t+.12*s),0,r*.9*math.sin(t+.12*s))],.0035,3)
    return M
def wh_m(r,W):
    M=MB(); tyre(M,r,W,.72); lathe(M,'chrome',0,0,[(r*.72,W/2-.01),(r*.66,W/2-.03),(r*.66,-W/2+.03),(r*.72,-W/2+.01)],24); lathe(M,'dark',0,0,[(.001,-.05),(.055,-.05),(.055,.05),(.001,.05)],12)
    for i in range(5): t=i*2*math.pi/5; tube(M,'dark',[(.04*math.cos(t),0,.04*math.sin(t)),(r*.68*math.cos(t),0,r*.68*math.sin(t))],.016,5)
    return M
KW={'bus':wh_t(.48,.27),'busr':wh_t(.48,.42),'cng':wh_s(.21,.11),'easy':wh_s(.23,.10),'rick':wh_b(.355,.045),'bike':wh_m(.30,.09),'leg':wh_t(.29,.19)}
KEY={'bus':('bus','busr'),'dd':('bus','busr'),'truck':('bus','busr'),'cng':('cng','cng'),'easy':('easy','easy'),'bike':('bike','bike'),'leguna':('leg','leg')}
for n,M in KW.items():
    for g in M.m.values(): g[0][:]=[(x,-z,y) for x,y,z in g[0]]
for n,M in KW.items(): M.build('wh_'+n+'__')
for n,M in OUT.items(): M.build('v_'+n+'__')
W2={n:[(x,y,z,KEY.get(n,('rick','rick'))[0 if abs(x-L[0][0])<.01 else 1]) for x,y,z,*_ in L] for n,L in WH.items()}; json.dump(W2,open('out/wheels.json','w')); json.dump(ARCH,open('out/arch.json','w'))
tris=lambda o: sum(len(p.vertices)-2 for p in o.data.polygons)
for n in list(OUT): print(n,sum(tris(o) for o in bpy.data.objects if o.name.startswith('v_'+n+'__')),end='  ')
print(*[(o.name,tris(o)) for o in CO]); bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('out/veh.blend')); print('done',round(time.time()-T0,1))
