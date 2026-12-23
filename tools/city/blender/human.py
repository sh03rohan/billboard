# Crowd characters from the CC0 MakeHuman base mesh: body shape, original clothes cut from its helper shells, own gait.
import json, math, sys, os, numpy as np
MH='../hum/mh/makehuman/data/'
def load_obj():
    V=[];F=[];G=[];g=None
    for l in open(MH+'3dobjs/base.obj'):
        if l.startswith('v '): V.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('g '): g=l.split()[1]
        elif l.startswith('f '): F.append([int(p.split('/')[0])-1 for p in l.split()[1:]]); G.append(g)
    return np.array(V),F,G
V0,F0,G0=load_obj(); SK=json.load(open(MH+'rigs/default.mhskel')); W=json.load(open(MH+'rigs/default_weights.mhw'))['weights']
def target(p):
    d=np.zeros_like(V0)
    for l in open(MH+'targets/'+p):
        if l[0]!='#' and l.strip(): a=l.split(); d[int(a[0])]=[float(x) for x in a[1:4]]
    return d
B=['root','spine','chest','neck','head','uarmL','larmL','handL','uarmR','larmR','handR','thighL','shinL','footL','thighR','shinR','footR']; BI={b:i for i,b in enumerate(B)}
PAR={'root':None,'spine':'root','chest':'spine','neck':'chest','head':'neck','uarmL':'chest','larmL':'uarmL','handL':'larmL','uarmR':'chest','larmR':'uarmR','handR':'larmR','thighL':'root','shinL':'thighL','footL':'shinL','thighR':'root','shinR':'thighR','footR':'shinR'}
HEAD={'root':'spine05','spine':'spine04','chest':'spine02','neck':'neck01','head':'head','uarmL':'upperarm01.L','larmL':'lowerarm01.L','handL':'wrist.L','uarmR':'upperarm01.R','larmR':'lowerarm01.R','handR':'wrist.R','thighL':'upperleg01.L','shinL':'lowerleg01.L','footL':'foot.L','thighR':'upperleg01.R','shinR':'lowerleg01.R','footR':'foot.R'}
def bmap(n):
    m=n; 
    while m:
        s='L' if m.endswith('.L') else 'R'
        for k,v in(('upperarm','uarm'),('lowerarm','larm'),('wrist','hand'),('upperleg','thigh'),('lowerleg','shin'),('foot','foot')):
            if m.startswith(k): return v+s
        if m.startswith('pelvis') or m in('root','spine05'): return 'root'
        if m in('spine04','spine03'): return 'spine'
        if m.startswith(('spine0','clavicle','shoulder','breast')): return 'chest'
        if m.startswith('neck'): return 'neck'
        if m=='head': return 'head'
        m=SK['bones'][m]['parent']
WT=np.zeros((len(V0),len(B)))
for n,l in W.items():
    if n in SK['bones']:
        j=BI[bmap(n)]
        for i,w in l: WT[i,j]+=w
WT/=np.maximum(WT.sum(1,keepdims=True),1e-6)
LIP=np.zeros(len(V0)); JAW=np.zeros(len(V0))
for n,l in W.items():
    for i,w in l:
        if n.startswith('oris'): LIP[i]+=w
        if n.startswith('jaw'): JAW[i]+=w
GV={}
for f,g in zip(F0,G0): GV.setdefault(g,[]).append(f)
ALLN={}
def normals(V,F):
    n=np.zeros_like(V)
    for f in F:
        a,b,c=V[f[0]],V[f[1]],V[f[2]]; k=np.cross(b-a,c-a)
        for i in f: n[i]+=k
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
def shape(sex,age,muscle,weight,race,rw=1.0,hgt=0.0,prop=None):
    d=V0.copy(); d+=target(f'macrodetails/universal-{sex}-{age}-{muscle}muscle-{weight}weight.target'); d+=target(f'macrodetails/{race}-{sex}-{age}.target')*rw
    if hgt: d+=target(f"macrodetails/height/{sex}-{age}-{muscle}muscle-{weight}weight-{'max' if hgt>0 else 'min'}height.target")*abs(hgt)
    return d
def joints(V): return {b:V[SK['joints'][SK['bones'][HEAD[b]]['head']]].mean(0) for b in B}
SKIN,HAIR,TOP,BOT,SHOE,WHITE,IRIS,LIPS,SCARF,BROW,BEARD=range(11)
def outfit(V,J,o):
    """returns pieces: list of (faces, vertex offsets array, part id)"""
    N=normals(V,GV['body']); NT=normals(V,GV['helper-tights']); NS=normals(V,GV['helper-skirt']); NH=normals(V,GV['helper-hair']); dom=WT.argmax(1); P=[]
    hip=J['thighL'][1]; knee=J['shinL'][1]; ank=J['footL'][1]; el=J['larmL']; wr=J['handL']; wa=J['spine'][1]
    def arm(i):  # 0 shoulder .. 1 elbow .. 2 wrist
        s='L' if V[i][0]>0 else 'R'; a,b,c=J['uarm'+s],J['larm'+s],J['hand'+s]; p=V[i]; t=np.dot(p-a,b-a)/np.dot(b-a,b-a); u=np.dot(p-b,c-b)/np.dot(c-b,c-b); return t if t<1 else 1+max(0,u)
    A=np.array([arm(i) if dom[i] in(5,6,7,8,9,10) else -1 for i in range(len(V))])
    sl=o.get('sleeve',.8); hem=hip-o.get('hem',1.2); ph=ank+o.get('pant',.35)
    neckY=J['neck'][1]+.12
    X=V.copy()
    # trousers
    if o.get('legs')=='pants':
        fs=[f for f in GV['helper-tights'] if all(dom[i] in(0,11,12,13,14,15,16,1) for i in f) and min(V[i][1] for i in f)>ph and max(V[i][1] for i in f)<wa+.6]
        Y=X.copy()
        for i in {i for f in fs for i in f}:
            s='L' if V[i][0]>0 else 'R'; k=np.clip((hip-V[i][1])/(hip-ank),0,1); ax=J['thigh'+s]+(J['foot'+s]-J['thigh'+s])*k; r=V[i]-ax; r[1]=0; l=np.linalg.norm(r)+1e-6
            Y[i]=V[i]+NT[i]*.03+(r/l)*((0 if k<.45 else 1)*o.get('flare',.16)*k+.05*np.sin(k*31+V[i][0]*3)*k*(k>.45))*(k>.08)
        P.append((fs,Y,BOT))
    skT=max(V[i][1] for f in GV['helper-skirt'] for i in f); loose=o.get('loose',.12)
    def panel(low,slim,off,pid,wave=.10):
        fs=[f for f in GV['helper-skirt'] if max(V[i][1] for i in f)>low]; Y=X.copy()
        for i in {i for f in fs for i in f}:
            th=math.atan2(V[i][0],V[i][2]); y=max(V[i][1],low); k=np.clip((skT-y)/(skT-ank),0,1); n=NS[i].copy(); n[1]*=.2
            q=V[i]*np.array([1-(1-slim)*k,1,1-(1-slim)*k]); q[1]=y; r=np.clip((skT-V[i][1]-.45)/.9,0,1); Y[i]=q+n*(loose*.25+(off-loose*.25)*r+wave*k*math.sin(th*9)+wave*.4*k*math.sin(th*17+2))
        P.append((fs,Y,pid))
    if o.get('skirt')=='long': panel(ank+.18,o.get('slim',.86),.06 if not o.get('kurta') else loose,TOP if o.get('kurta') else BOT)
    if not(o.get('skirt')=='long' and o.get('kurta')): panel({'knee':knee-.2,'short':knee+1.2}.get(o.get('hemto'),hip-1.05),o.get('tslim',1.0),loose+(.13 if o.get('hemto') else .05),TOP,.07)
    # upper garment
    cut=skT-.75
    fs=[f for f in GV['helper-tights'] if all(((dom[i] in(0,1,2,3,11,14) and V[i][1]>cut) or (dom[i] in(5,6,8,9) and A[i]<sl)) and V[i][1]<neckY for i in f)]; Y=X.copy()
    for i in {i for f in fs for i in f}:
        a=A[i]; dn=np.clip((cut+1.3-V[i][1])/1.1,0,1) if a<0 else 0; Y[i]=V[i]+NT[i]*(loose*(.62 if a<0 else .8)+(loose*.38+.07)*dn+.02*math.sin(V[i][1]*6+V[i][0]*4)+(.05*min(a,1) if a>=0 else 0))
    P.append((fs,Y,TOP))
    # body that stays visible
    cover=lambda i:(dom[i] in(1,2) or (dom[i]==3 and V[i][1]<neckY-.35) or (dom[i] in(5,6,8,9) and 0<=A[i]<sl-.12) or (dom[i] in(0,11,12,14,15) and not(o.get('legs')!='pants' and V[i][1]<((ank+.3) if o.get('skirt')=='long' else knee-.2)) and V[i][1]>ph+.12))
    if o.get('veil')=='niqab': eyeY=(V[GV['helper-l-eye'][0][0]][1])
    fs=[f for f in GV['body'] if not all(cover(i) for i in f)]; sh=o.get('shoe','shoe'); foot=lambda f: all(dom[i] in(13,16) and V[i][1]<ank+.25 for i in f)
    ff=[f for f in fs if foot(f)]; fs=[f for f in fs if not foot(f)]; P.append((fs,X,SKIN))
    Y=X.copy()
    if sh=='shoe':
        for i in {i for f in ff for i in f}: Y[i]=V[i]+N[i]*.09; Y[i][1]=max(Y[i][1],V[:,1][[j for f in ff for j in f]].min()-.10)
        P.append((ff,Y,SHOE))
    else: P.append((ff,Y,SKIN))
    P.append((GV['helper-l-eye']+GV['helper-r-eye'],X,WHITE))
    eyeP=np.mean([V[i] for f in GV['helper-l-eye'] for i in f],0); hx,hy,hz=J['head']; top=max(V[i][1] for f in GV['body'] for i in f); L=o.get('hairlen','short'); HB=[f for f in GV['body'] if all(dom[i] in(3,4) for i in f)]
    def line(v,lift=0):   # signed distance above the hairline
        t=np.clip((eyeP[2]-.25-v[2])/1.1,0,1); return v[1]-(eyeP[1]+.60+lift-(1.35 if L!='short' else 1.15)*t**.8)
    if L in('short','long'):
        fs=[f for f in HB if min(line(V[i]) for i in f)>-.03]; Y=X.copy()
        for i in {i for f in fs for i in f}: h=np.clip(line(V[i])/.35,0,1); Y[i]=V[i]+N[i]*(.02+(.13 if L=='short' else .16)*h)+np.array([0,.05*h,0])+N[i]*.018*math.sin(V[i][0]*23+V[i][2]*11)*h
        P.append((fs,Y,HAIR))
        if L=='long':   # a tied-back plait of hair down the back
            fs=[f for f in GV['helper-hair'] if V[f].mean(0)[2]<hz-.15 and hy-2.4<V[f].mean(0)[1]<hy+.7]; Y=X.copy()
            for i in {i for f in fs for i in f}: k=np.clip((hy+.7-V[i][1])/3,0,1); Y[i]=np.array([V[i][0]*(1-.62*k),V[i][1],V[i][2]-.02])
            P.append((fs,Y,HAIR))
    else:
        def oval(v): return ((v[0])/.62)**2+((v[1]-eyeP[1]+.28)/.86)**2   # the opening around the face
        fs=[f for f in HB if any(oval(V[i])>1 or V[i][2]<eyeP[2]-.55 for i in f) and min(V[i][1] for i in f)>J['neck'][1]-.4]; Y=X.copy()
        for i in {i for f in fs for i in f}: Y[i]=V[i]+N[i]*(.15+.03*math.sin(V[i][1]*9+V[i][0]*3)); 
        for i in {i for f in fs for i in f}:
            if V[i][1]<hy+.1: q=Y[i]; q[0]*=1.22; q[2]=hz+(q[2]-hz)*1.18
        P.append((fs,Y,SCARF)); lo=J['chest'][1]+(.1 if o.get('hemto') else -.4)
        fs=[f for f in GV['helper-tights'] if all(dom[i] in(2,3,5,8) and V[i][1]>lo and A[i]<.42 for i in f)]; Y=X.copy()
        for i in {i for f in fs for i in f}: Y[i]=V[i]+NT[i]*(loose+.10+.05*math.sin(V[i][0]*7+V[i][1]*2)); 
        P.append((fs,Y,SCARF))
    return P
def assemble(V,J,o):
    P=outfit(V,J,o); pos=[];wt=[];part=[];faces=[]; base=0
    eyeL=np.mean([V[i] for f in GV['helper-l-eye'] for i in f],0); eyeR=np.mean([V[i] for f in GV['helper-r-eye'] for i in f],0); er=np.ptp([V[i][0] for f in GV['helper-l-eye'] for i in f])/2
    for fs,Y,pid in P:
        ids=sorted({i for f in fs for i in f}); m={i:k for k,i in enumerate(ids)}
        for i in ids:
            p=pid; v=V[i]
            if pid==WHITE:
                e=eyeL if v[0]>0 else eyeR; r=math.hypot(v[0]-e[0],v[1]-e[1])/er
                if v[2]>e[2] and r<.52: p=IRIS
            if pid==SKIN:
                if LIP[i]>.55 and v[2]>eyeL[2]-.1: p=LIPS
                for e in(eyeL,eyeR):
                    if .21<v[1]-e[1]+abs(v[0]-e[0])*.12<.30 and abs(v[0]-e[0])<.30 and v[2]>e[2]-.3: p=BROW
                if o.get('beard') and WT[i,4]>.4 and v[1]<eyeL[1]-1.05 and v[1]>J['head'][1]-.55 and v[2]>J['head'][2]-.0 and p!=LIPS: p=BEARD
                if o.get('beard')=='mous' : 
                    if p==BEARD: p=SKIN
                    if eyeL[1]-.80<v[1]<eyeL[1]-.62 and abs(v[0])<.30 and v[2]>eyeL[2]+.1: p=BEARD
            pos.append(Y[i]); wt.append(WT[i]); part.append(p)
        faces+= [[m[i]+base for i in f] for f in fs]; base+=len(ids)
    pos=np.array(pos)*.1; g=min(p[1] for p in pos); JJ={k:v*.1-np.array([0,g,0]) for k,v in J.items()}; pos[:,1]-=g
    return pos,np.array(wt),np.array(part),faces,JJ
# ---------------------------------------------------------------- posing
def rot(ax,deg):
    a=math.radians(deg); c,s=math.cos(a),math.sin(a); return {'x':np.array([[1,0,0],[0,c,-s],[0,s,c]]),'y':np.array([[c,0,s],[0,1,0],[-s,0,c]]),'z':np.array([[c,-s,0],[s,c,0],[0,0,1]])}[ax]
def fk(J,R,rp=(0,0,0)):
    M={}
    for b in B:
        r=R.get(b,np.eye(3)); j=J[b]; T=np.eye(4); T[:3,:3]=r; T[:3,3]=j-r@j
        if b=='root': T[:3,3]+=np.array(rp); M[b]=T
        else: M[b]=M[PAR[b]]@T
    return np.stack([M[b] for b in B])
def lerpc(x,pts):  # periodic smooth curve through (phase, value)
    p=[(a-1,v) for a,v in pts[-3:]]+pts+[(a+1,v) for a,v in pts[:3]]; xs=[a for a,_ in p]; ys=[v for _,v in p]
    from numpy import interp
    from scipy.interpolate import PchipInterpolator
    return float(PchipInterpolator(xs,ys)(x%1))
HIP=[(0,27),(.12,22),(.30,4),(.50,-11),(.60,-6),(.75,18),(.87,29)]; KNEE=[(0,5),(.14,17),(.36,5),(.50,12),(.62,38),(.73,60),(.86,30),(.96,4)]; ANK=[(0,0),(.08,-6),(.35,9),(.48,12),(.62,-17),(.78,1),(.92,1)]
def armdown(J,s): # rest pose holds the arms out: bring them beside the body
    a=J['larm'+s]-J['uarm'+s]; return math.degrees(math.atan2(abs(a[0]),-a[1]))
def walk(J,f,amp=1.0,o={}):
    R={}; hL=lerpc(f,HIP)*amp; hR=lerpc(f+.5,HIP)*amp
    R['root']=rot('y',(hR-hL)*.09)@rot('z',2.2*math.sin(2*math.pi*(f+.02))); R['spine']=rot('y',(hL-hR)*.07)@rot('x',2); R['chest']=rot('y',(hL-hR)*.12)@rot('z',-1.6*math.sin(2*math.pi*(f+.02))); R['head']=rot('y',-(hL-hR)*.08)@rot('x',-1)
    for s,p,sg in(('L',f,1),('R',f+.5,-1)):
        R['thigh'+s]=rot('x',-lerpc(p,HIP)*amp)@rot('z',sg*-1.5); R['shin'+s]=rot('x',lerpc(p,KNEE)*(.35+.65*amp)); R['foot'+s]=rot('x',-lerpc(p,ANK)*amp)
        sw=-lerpc(p+.5,HIP)*.75*amp+4; el=14+max(0,-sw)*.55; ad=armdown(J,s)-5
        if o.get('hold')==s: sw=-22; el=78
        if o.get('phone')==s: sw=-38; el=118
        R['uarm'+s]=rot('x',sw)@rot('z',-sg*ad); R['larm'+s]=arm_bend(J,s,el,ad); R['hand'+s]=np.eye(3)
    return R
def arm_bend(J,s,el,ad):
    sg=1 if s=='L' else -1; a=J['hand'+s]-J['larm'+s]; a/=np.linalg.norm(a); ax=np.cross(a,np.array([0,0,1.])); ax/=np.linalg.norm(ax); return axang(ax,el)
def axang(ax,deg):
    a=math.radians(deg); x,y,z=ax; c,s=math.cos(a),math.sin(a); K=np.array([[0,-z,y],[z,0,-x],[-y,x,0]]); return np.eye(3)+s*K+(1-c)*K@K
def ground(J,M):  # keep the lower foot on the floor
    lo=9
    for s in 'LR':
        for d in((0,-1,-.055),(0,-1,.16)):
            p=np.append(J['foot'+s]*np.array([1,0,1])+np.array([0,.0,d[2]]),1); lo=min(lo,(M[BI['foot'+s]]@p)[1])
    return lo
def clip_walk(J,n=32,amp=1.0,o={}):
    out=[]
    for k in range(n):
        R=walk(J,k/n,amp,o); M=fk(J,R); dy=ground(J,M); out.append(fk(J,R,(0,-dy,0)))
    return np.array(out)
def clip_idle(J,n=8,o={}):
    out=[]
    for k in range(n):
        w=math.sin(2*math.pi*k/n); R={'root':rot('z',2+.8*w),'spine':rot('x',1+w*.6),'chest':rot('z',-2-.6*w),'head':rot('y',10*w)@rot('x',4 if o.get('phone') else 0),'thighL':rot('z',-3),'thighR':rot('z',3)}
        for s,sg in(('L',1),('R',-1)):
            ad=armdown(J,s)-10; sw,el=(0,12)
            if o.get('hold')==s: sw,el=-18,82
            if o.get('phone')==s: sw,el=-34,112
            if o.get('talk') and s=='R': sw,el=-20+8*w,60+25*w
            R['uarm'+s]=rot('x',sw)@rot('z',-sg*ad); R['larm'+s]=arm_bend(J,s,el,ad)
        M=fk(J,R); out.append(fk(J,R,(0,-ground(J,M),0)))
    return np.array(out)
def solve_leg(J,root,s,tgt,knee_out=0):
    """two-bone IK in the sagittal plane; tgt = ankle position in model space"""
    h=(root@np.append(J['thigh'+s],1))[:3]; a=np.linalg.norm(J['shin'+s]-J['thigh'+s]); b=np.linalg.norm(J['foot'+s]-J['shin'+s]); d=np.array(tgt)-h; L=min(np.linalg.norm(d),a+b-.002)
    kn=180-math.degrees(math.acos(np.clip((a*a+b*b-L*L)/(2*a*b),-1,1))); al=math.degrees(math.acos(np.clip((a*a+L*L-b*b)/(2*a*L),-1,1))); pitch=math.degrees(math.atan2(d[2],-d[1])); sg=1 if s=='L' else -1
    side=math.degrees(math.atan2(d[0]-(J['foot'+s][0]-J['thigh'+s][0]),abs(d[1])+abs(d[2]))); return rot('z',side)@rot('y',0)@rot('x',-(pitch+al)),rot('x',kn)
def solve_arm(J,M,s,tgt,pole=(0,-1,-.3)):
    """aim upper/lower arm so the wrist reaches tgt (model space)"""
    C=M[BI['chest']]; Ci=np.linalg.inv(C); t=(Ci@np.append(np.array(tgt),1))[:3]; a=J['uarm'+s]; e=J['larm'+s]; w=J['hand'+s]; l1=np.linalg.norm(e-a); l2=np.linalg.norm(w-e); d=t-a; L=min(np.linalg.norm(d),l1+l2-.004); d/=np.linalg.norm(d)
    p=np.array(pole,float); p-=d*np.dot(p,d); p/=np.linalg.norm(p); c=(l1*l1+L*L-l2*l2)/(2*l1*L); E=a+d*(l1*c)+p*(l1*math.sqrt(max(0,1-c*c))); Wp=a+d*L
    def align(u,v):
        u=u/np.linalg.norm(u); v=v/np.linalg.norm(v); x=np.cross(u,v); n=np.linalg.norm(x); 
        return np.eye(3) if n<1e-6 else axang(x/n,math.degrees(math.atan2(n,np.dot(u,v))))
    R1=align(e-a,E-a); R2=align(R1@(w-e),Wp-E); return R1,R1.T@R2@R1
def seated(J,n=1,seat=.45,lean=6,feet=((.12,.05,.35),(-.12,.05,.35)),hands=None,pedal=None,sit_z=0,head=0,knees=0,sway=0):
    """hip placed at height `seat`, z=sit_z. feet: ankle targets. hands: wrist targets. pedal=(y,z,r) circular ankles."""
    out=[]
    for k in range(n):
        f=k/n; r0=rot('x',lean)@rot('z',sway*math.sin(2*math.pi*f)); hy=(J['thighL'][1]); rp=(0,seat-hy,sit_z-J['thighL'][2]); R={'root':r0,'spine':rot('x',lean*.5),'chest':rot('x',lean*.4),'head':rot('x',-lean*1.2+head)}
        M=fk(J,R,rp)
        for s,i in(('L',0),('R',1)):
            t=np.array(feet[i],float)
            if pedal: th=2*math.pi*(f+.5*i); t[1]=pedal[0]+pedal[2]*math.sin(-th); t[2]=pedal[1]+pedal[2]*math.cos(-th)
            a,b=solve_leg(J,M[0],s,t); q=r0.T@a; R['thigh'+s]=q; R['shin'+s]=b; R['foot'+s]=(b.T@q.T@r0.T)@rot('x',(8*math.sin(2*math.pi*(f+.5*i)) if pedal else 0))
            if hands: R['uarm'+s],R['larm'+s]=solve_arm(J,M,s,hands[i],(.5 if s=='L' else -.5,-1,-.4))
            else:
                ad=armdown(J,s)-12; sg=1 if s=='L' else -1; R['uarm'+s]=rot('x',-28)@rot('z',-sg*ad); R['larm'+s]=arm_bend(J,s,62,ad)
        out.append(fk(J,R,rp))
    return np.array(out)
def skin(pos,wt,M): return np.einsum('vb,bij,vj->vi',wt,M[:,:3,:],np.concatenate([pos,np.ones((len(pos),1))],1))
CAST={
 'shirt':(dict(sex='male',age='young',muscle='average',weight='average',race='asian',rw=.55),dict(legs='pants',sleeve=1.9,hem=1.3,loose=.13)),
 'tee':(dict(sex='male',age='young',muscle='average',weight='min',race='african',rw=.25),dict(legs='pants',sleeve=.72,hem=1.15,loose=.11,flare=.08)),
 'polo':(dict(sex='male',age='old',muscle='average',weight='max',race='asian',rw=.45),dict(legs='pants',sleeve=.8,hem=1.35,loose=.10,beard='mous',flare=.2)),
 'panjabi':(dict(sex='male',age='old',muscle='average',weight='average',race='caucasian',rw=.4),dict(legs='pants',sleeve=1.93,hem=.6,loose=.15,hemto='knee',flare=.12,beard='full',shoe='sandal')),
 'lungi':(dict(sex='male',age='young',muscle='max',weight='min',race='african',rw=.3),dict(skirt='long',slim=.70,sleeve=.78,hem=.9,loose=.10,shoe='sandal')),
 'salwar':(dict(sex='female',age='young',muscle='average',weight='average',race='asian',rw=.5),dict(legs='pants',sleeve=1.2,hem=.6,loose=.11,hemto='knee',flare=.22,hairlen='long',shoe='sandal')),
 'hijab':(dict(sex='female',age='young',muscle='average',weight='average',race='caucasian',rw=.35),dict(legs='pants',sleeve=1.93,hem=.6,loose=.14,hemto='knee',flare=.2,hairlen='veil')),
 'borka':(dict(sex='female',age='old',muscle='average',weight='average',race='asian',rw=.4),dict(skirt='long',slim=.84,sleeve=1.95,hem=.6,loose=.2,hairlen='veil',kurta=1)),
}
