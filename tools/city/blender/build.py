import sys, os, time, json; sys.path.insert(0,'src'); T0=time.time()
import bpy; bpy.ops.wm.read_factory_settings(use_empty=True)
from kit import *; import car
UVD=json.load(open('out/dk_uv.json')); M=MB(); D=22; Tn=Corner(5,D); H=58
# ================= hero tower =================
ribs=[]
def tower():
    n0=7; sA=[i*D/n0 for i in range(n0+1)]; na=3; arc=Tn.arc; sC=[D+arc*i/na for i in range(1,na+1)]; sB=[D+arc+D*i/n0 for i in range(1,n0+1)]; S=sA+sC+sB
    F0,FH=6.6,4.0; nf=12
    for j in range(nf):
        yb=F0+j*FH; yt=yb+FH
        for a,b in zip(S,S[1:]):
            hid=a>12.5 and b<39.3 and yb>13 and yt<23.2
            if hid: wall(M,Tn,'panel',a,b,yb,yt,-.3); continue
            p=.42; w0,w1=a+p,b-p; y0,y1=yb+.95,yt-.35
            wall(M,Tn,'panel',w0,w1,yb,y0,-.12); wall(M,Tn,'panel',w0,w1,y1,yt,-.12)
            fbox(M,Tn,'panel',w0+.12,w1-.12,yb+.16,y0-.2,-.12,-.06,'FTBLR')
            window(M,Tn,'stone','bronze',w0,w1,y0,y1,.42,3 if w1-w0>2 else 2,(.3,),'stone',0,0,.07)
            wall(M,Tn,'stone',a,w0,yb,yt,0,2); wall(M,Tn,'stone',w1,b,yb,yt,0,2)
            for x,sg in((w0,1),(w1,-1)):
                q=[Tn.P(x,yb,0),Tn.P(x,yb,-.12),Tn.P(x,yt,-.12),Tn.P(x,yt,0)]; M.q('stone',q if sg>0 else q[::-1],[(0,yb),(.1,yb),(.1,yt),(0,yt)])
            if R.random()<.10 and j not in(1,2,3,4): ac(M,Tn,(w0+w1)/2+R.choice((-.6,.6)),y0+.02,-.1)
    for s in S:      # full-height piers
        a,b=max(0,s-.27),min(Tn.length,s+.27); fbox(M,Tn,'stone',a,b,F0,13.2 if 12.5<s<39.4 else H-2.2,0,.24,'FLR',2,.03)
        if 12.5<s<39.4: fbox(M,Tn,'stone',a,b,23.4,H-2.2,0,.24,'FLR',2,.03)
    L=Tn.length
    for y,h,d in((F0-.2,.35,.42),(26.45,.3,.36),(38.45,.3,.36),(50.45,.3,.36)): fbox(M,Tn,'stone',0,L,y,y+h,0,d,'FTB',2,.04)
    wall(M,Tn,'stone',0,L,F0+nf*FH,H); fbox(M,Tn,'stone',0,L,H-2.4,H-1.8,0,.4,'FTB',2,.05); fbox(M,Tn,'stone',0,L,H-1.8,H-1.0,0,.75,'FTB',2,.06); fbox(M,Tn,'stone',0,L,H-1,H-.1,0,1.0,'FTB',2,.06)
    k=int(L/.9)
    for i in range(k): s=(i+.5)*L/k; fbox(M,Tn,'stone',s-.16,s+.16,H-1.8,H-1.05,.4,.72,'FBLR')
    # ---- shops ----
    fbox(M,Tn,'stone',0,L,5.3,6.4,-.1,.10,'FTB',2,.03)
    sh=S[::2]+([S[-1]] if len(S)%2==0 else [])
    for i,(a,b) in enumerate(zip(sh,sh[1:])):
        fbox(M,Tn,'stone',a-.35 if a else 0,a+.35,0,5.3,-.6,.18,'FLR',1.2,.03); fbox(M,Tn,'dark',max(0,a-.42),a+.42,0,.45,0,.24,'FTLR')
        w0,w1=a+.35,b-.35; dep=-.75
        fbox(M,Tn,'darkstone',w0,w1,0,.55,-1.2,dep+.12,'FT',2,.02); room=(w0,w1,0,4.35)
        door=(w0+w1)/2+R.choice((-1,1))*(w1-w0)*.28
        glass(M,Tn,w0,w1,.55,4.35,dep,2,rs=((i*37)%100)/100,room=room)
        N=max(3,round((w1-w0)/1.5))
        for x in[w0+(w1-w0)*q/N for q in range(N+1)]: x=min(max(x,w0+.05),w1-.05); fbox(M,Tn,'bronze',x-.045,x+.045,.55,4.35,dep,dep+.12,'FLR')
        fbox(M,Tn,'bronze',w0,w1,3.25,3.35,dep,dep+.13,'FTB'); fbox(M,Tn,'bronze',w0,w1,.5,.6,dep,dep+.14,'FTB')
        # door
        fbox(M,Tn,'bronze',door-.55,door+.55,.05,3.2,dep+.06,dep+.2,'LR'); 
        for x in(-.55,.47): fbox(M,Tn,'bronze',door+x,door+x+.08,.05,3.2,dep+.1,dep+.22,'FLR')
        fbox(M,Tn,'bronze',door-.55,door+.55,3.12,3.22,dep+.1,dep+.22,'FTB'); glass(M,Tn,door-.47,door+.47,.12,3.12,dep+.13,2,rs=((i*37)%100)/100,room=room); fbox(M,Tn,'chrome',door+.3,door+.34,1.0,1.7,dep+.2,dep+.27,'FTBLR')
        # fascia sign + awning
        k=i%8; u0=(k%2)*.5+.004; v1=1-(k//2)*.0625-.002; v0=v1-.0585; cu=Tn.cuts(w0+.1,w1-.1)
        fbox(M,Tn,'dark',w0+.05,w1-.05,4.35,5.3,-.7,.02,'FTBLR')
        for p,q in zip(cu,cu[1:]):
            f=lambda z:u0+.492*(z-w0-.1)/(w1-w0-.2); M.q('signs',[Tn.P(p,4.45,.05),Tn.P(q,4.45,.05),Tn.P(q,5.2,.05),Tn.P(p,5.2,.05)],[(f(p),v0),(f(q),v0),(f(q),v1),(f(p),v1)])
        if i%2==0 or i in(3,):
            aw='awn%d'%(i%3); cu=Tn.cuts(w0+.05,w1-.05,.9); y1,y0,dd=4.35,3.35,1.55
            for p,q in zip(cu,cu[1:]):
                M.q(aw,[Tn.P(p,y0,dd),Tn.P(q,y0,dd),Tn.P(q,y1,.05),Tn.P(p,y1,.05)],[(p,0),(q,0),(q,1.8),(p,1.8)]); M.q(aw,[Tn.P(p,y0-.28,dd),Tn.P(q,y0-.28,dd),Tn.P(q,y0,dd),Tn.P(p,y0,dd)],[(p,-.3),(q,-.3),(q,0),(p,0)])
                M.q('awnin',[Tn.P(q,y0,dd-.02),Tn.P(p,y0,dd-.02),Tn.P(p,y1-.02,.05),Tn.P(q,y1-.02,.05)],[(p,0),(q,0),(q,1),(p,1)])
            for x,o in((w0+.05,1),(w1-.05,-1)):
                t=[Tn.P(x,y0,dd),Tn.P(x,y1,.05),Tn.P(x,y0,.05)]; M.q(aw,t if o<0 else t[::-1],[(0,0),(1,1),(1,0)])
        else:
            for x in np.linspace(w0+.8,w1-.8,4): tube(M,'dark',[Tn.P(x,5.3,.05),Tn.P(x,5.55,.4),Tn.P(x,5.5,.75)],.02,6); p=Tn.P(x,5.42,.8); lathe(M,'dark',p[0],p[2],[(.02,5.55),(.05,5.5),(.13,5.38)],10); lathe(M,'lampglow',p[0],p[2],[(.001,5.385),(.11,5.385)][::-1],10)
    # ---- billboard ----
    a,b=13.0,38.85; y0,y1=14,22
    cu=Tn.cuts(a,b,1.2)
    for p,q in zip(cu,cu[1:]):
        f=lambda z:(z-a)/(b-a); M.q('screen',[Tn.P(p,y0,.62),Tn.P(q,y0,.62),Tn.P(q,y1,.62),Tn.P(p,y1,.62)],[(f(p),0),(f(q),0),(f(q),1),(f(p),1)])
    fbox(M,Tn,'dark',a-.3,b+.3,y1,y1+.38,-.3,.86,'FTBLR',1.2,.03); fbox(M,Tn,'dark',a-.3,b+.3,y0-.38,y0,-.3,.86,'FTBLR',1.2,.03)
    fbox(M,Tn,'dark',a-.38,a,y0-.38,y1+.38,-.3,.86,'FLR',2,.03); fbox(M,Tn,'dark',b,b+.38,y0-.38,y1+.38,-.3,.86,'FLR',2,.03)
    # catwalk with railing, brackets and flood lights
    fbox(M,Tn,'metal',a,b,y0-.62,y0-.54,.86,1.75,'FTBLR',1)
    k=17
    for i in range(k+1):
        s=a+.1+(b-a-.2)*i/k; tube(M,'metal',[Tn.P(s,y0-.55,1.7),Tn.P(s,y0+.42,1.7)],.018,6); tube(M,'dark',[Tn.P(s,y0-1.5,.0),Tn.P(s,y0-.6,1.6)],.035,6)
        if i%2==0: tube(M,'dark',[Tn.P(s,y1+.3,.6),Tn.P(s,y1+.75,1.5),Tn.P(s,y1+.7,2.0)],.028,6); fbox(M,Tn,'dark',s-.22,s+.22,y1+.56,y1+.74,1.9,2.25,'FTBLR'); fbox(M,Tn,'lampglow',s-.17,s+.17,y1+.545,y1+.56,1.95,2.2,'B')
    for h in(.0,.42): tube(M,'metal',[Tn.P(s,y0+h,1.7) for s in Tn.cuts(a+.1,b-.1,1.5)],.016,6)
    # timer
    m=(a+b)/2; a2,b2=m-6.4,m+6.4; fbox(M,Tn,'dark',a2-.15,b2+.15,10.9,13.1,-.2,.7,'FTBLR',1.2,.03); cu=Tn.cuts(a2,b2)
    for p,q in zip(cu,cu[1:]):
        f=lambda z:.125+.75*(z-a2)/(b2-a2); M.q('signs',[Tn.P(p,11.02,.72),Tn.P(q,11.02,.72),Tn.P(q,12.98,.72),Tn.P(p,12.98,.72)],[(f(p),1-1398/2048),(f(q),1-1398/2048),(f(q),1-1162/2048),(f(p),1-1162/2048)])
    # wordmark
    a3,b3=m-3.6,m+3.6; fbox(M,Tn,'dark',a3-.1,b3+.1,22.95,24.75,.3,.8,'FTBLR',1,.03); cu=Tn.cuts(a3,b3)
    for p,q in zip(cu,cu[1:]):
        f=lambda z:.125+.5*(z-a3)/(b3-a3); M.q('neon',[Tn.P(p,23,.83),Tn.P(q,23,.83),Tn.P(q,24.7,.83),Tn.P(p,24.7,.83)],[(f(p),1-1154/2048),(f(q),1-1154/2048),(f(q),1-902/2048),(f(p),1-902/2048)])
    box(M,'roof',-D,0,H-.2,H,-D,5); box(M,'roof',0,5,H-.2,H,-D,0); box(M,'stucco',-16,-5,H,H+4,-16,-6)
    wall(M,Line(-D,-D,0,1,D+5),'stucco',0,D+5,0,H,0,6); wall(M,Line(5,-D,-1,0,D+5),'stucco',0,D+5,0,H,0,6)
tower()
# ================= neighbours =================
ST=dict(
 brick=dict(wall='brick',frame='white',bay=3.1,floor=3.5,ww=1.35,wh=1.95,sillh=.85,nx=2,ny=(.52,),lintel='stone',ac=.22,band=3,kind=1,dep=.26,balc=.34,grill=1),
 tan=dict(wall='brick2',frame='dark',bay=2.8,floor=3.4,ww=1.5,wh=1.8,sillh=.9,nx=2,ny=(.5,),lintel='stone',ac=.2,band=4,kind=1,dep=.24),
 cream=dict(wall='stuccoY',frame='dark',bay=3.3,floor=3.25,ww=1.9,wh=1.55,sillh=.9,nx=3,ny=(),ac=.22,band=1,bandm='stuccoY',cornice='stuccoY',kind=1,dep=.2,balc=.42,grill=1),
 mint=dict(wall='stuccoG',frame='white',bay=3.0,floor=3.2,ww=1.6,wh=1.5,sillh=.9,nx=2,ny=(),ac=.2,band=1,bandm='stuccoG',cornice='stuccoG',kind=1,dep=.2,balc=.5,grill=1),
 pink=dict(wall='stuccoP',frame='dark',bay=3.2,floor=3.2,ww=1.7,wh=1.5,sillh=.9,nx=2,ny=(),ac=.2,band=2,bandm='stuccoP',cornice='stuccoP',kind=1,dep=.2,balc=.45,grill=1),
 stucco=dict(wall='stucco',frame='dark',bay=3.4,floor=3.3,ww=2.2,wh=1.6,sillh=.9,nx=3,ny=(),ac=.25,band=2,bandm='stucco',cornice='stucco',kind=1,dep=.2),
 office=dict(wall='concrete',frame='bronze',bay=3.6,floor=3.8,ww=2.9,wh=2.2,sillh=.9,nx=3,ny=(.3,),ac=.05,band=1,bandm='concrete',cornice='concrete',kind=0,dep=.4),
 stone=dict(wall='stone',frame='bronze',bay=3.2,floor=3.9,ww=1.7,wh=2.5,sillh=.75,nx=2,ny=(.68,),lintel='stone',ac=.06,band=5,kind=0,dep=.36))
import kit
def shops(m,seed):
    n=max(2,round(m.length/5.2)); w=m.length/n
    for i in range(n):
        a,b=i*w,(i+1)*w; fbox(M,m,'darkstone',a,a+.3,0,4.2,-.5,.08,'FLR'); fbox(M,m,'darkstone',b-.3,b,0,4.2,-.5,.08,'FLR'); room=(a+.3,b-.3,0,3.3); r=((i*29+seed*13)%100)/100
        fbox(M,m,'darkstone',a+.3,b-.3,0,.5,-.6,-.3,'FT'); glass(M,m,a+.3,b-.3,.5,3.3,-.42,2,rs=r,room=room)
        for q in range(4): x=a+.35+(b-a-.7)*q/3; fbox(M,m,'bronze',x-.04,x+.04,.5,3.3,-.42,-.32,'FLR')
        fbox(M,m,'dark',a+.3,b-.3,3.3,4.2,-.5,0,'FTB'); k=(i*3+seed)%8; u0=(k%2)*.5+.004; v1=1-(k//2)*.0625-.002; v0=v1-.0585
        M.q('signs',[m.P(a+.4,3.42,.03),m.P(b-.4,3.42,.03),m.P(b-.4,4.1,.03),m.P(a+.4,4.1,.03)],[(u0,v0),(u0+.492,v0),(u0+.492,v1),(u0,v1)])
        if (i+seed)%2==0:
            aw='awn%d'%((i+seed)%3); M.q(aw,[m.P(a+.35,2.6,1.2),m.P(b-.35,2.6,1.2),m.P(b-.35,3.35,.03),m.P(a+.35,3.35,.03)],[(a,0),(b,0),(b,1.4),(a,1.4)]); M.q(aw,[m.P(a+.35,2.36,1.2),m.P(b-.35,2.36,1.2),m.P(b-.35,2.6,1.2),m.P(a+.35,2.6,1.2)],[(a,0),(b,0),(b,.3),(a,.3)]); M.q('awnin',[m.P(b-.35,2.6,1.18),m.P(a+.35,2.6,1.18),m.P(a+.35,3.33,.03),m.P(b-.35,3.33,.03)],[(0,0)]*4)
    fbox(M,m,'stone',0,m.length,4.2,4.6,0,.2,'FTB',3,.03)
def rooftop(x0,x1,z0,z1,h,near):
    box(M,'roof',x0+.1,x1-.1,h-1.0,h-.75,z0+.1,z1-.1)
    for m in bbox_faces(x0,x1,z0,z1).values(): pass
    t=.25
    for (a,b,c,d) in((x0,x1,z1-t,z1),(x0,x1,z0,z0+t),(x0,x0+t,z0,z1),(x1-t,x1,z0,z1)): box(M,'stucco',a,b,h-1,h+.05,c,d)
    y=h-.75; cx,cz=(x0+x1)/2,(z0+z1)/2; w,d=x1-x0,z1-z0; bx,bz=cx-w*.2,cz-d*.15; box(M,'brick2',bx-2,bx+2,y,y+2.8,bz-1.8,bz+1.8); box(M,'dark',bx-2.1,bx+2.1,y+2.8,y+2.95,bz-1.9,bz+1.9)
    for i in range(5 if near else 2):
        px,pz=R.uniform(x0+2,x1-2),R.uniform(z0+2,z1-2)
        if abs(px-bx)<3.4 and abs(pz-bz)<3.2: continue
        box(M,'metal',px-.7,px+.7,y+.25,y+1.45,pz-.6,pz+.6,.02); lathe(M,'dark',px,pz,[(.48,y+1.45),(.48,y+1.56),(.38,y+1.57),(.001,y+1.52)],14)
        for q in(-.5,.5): box(M,'dark',px+q-.05,px+q+.05,y,y+.25,pz-.5,pz+.5)
    if near:
        for i in range(6): px,pz=R.uniform(x0+1,x1-1),R.uniform(z0+1,z1-1); tube(M,'metal',[(px,y,pz),(px,y+.7,pz),(px+.12,y+.85,pz),(px+.3,y+.85,pz)],.07,8)
    # black plastic water tanks, columns left with bare rebar, washing lines, a dish
    for q in range(2 if near else 1):
        tx,tz=cx+w*.22+q*2.4,cz+d*.18-q*.6; r=.95; box(M,'brick',tx-1.1,tx+1.1,y,y+1.1,tz-1.1,tz+1.1); lathe(M,'tankp',tx,tz,[(r*.98,y+1.1)]+[(r*(1.0 if i%2 else .965),y+1.18+i*.16) for i in range(11)]+[(r*.93,y+3.02),(r*.55,y+3.32),(r*.30,y+3.36),(r*.30,y+3.46),(.001,y+3.48)],20)
    for i in range(4 if near else 2):
        px=x0+.5+(x1-x0-1)*(i%2); pz=z0+.5+(z1-z0-1)*(i//2); box(M,'concrete',px-.18,px+.18,y,y+1.5,pz-.18,pz+.18); [tube(M,'rust',[(px+a*.1,y+1.5,pz+c*.1),(px+a*.12,y+2.3+.2*a,pz+c*.13)],.012,4) for a in(-1,1) for c in(-1,1)]
    if near:
        tube(M,'dark',[(x0+2,y+1.6,z1-1.2),((x0+x1)/2,y+1.35,z1-1.2),(x1-2,y+1.6,z1-1.2)],.01,3)
        for i in range(int((x1-x0-5)/.8)):
            px=x0+2.6+i*.8
            if R.random()<.7: h_=R.uniform(.7,1.1); c=R.choice(('awn0','cloth1','cloth2','cloth3','white')); M.q(c,[(px,y+1.42-h_,z1-1.18),(px+.62,y+1.42-h_,z1-1.18),(px+.62,y+1.42,z1-1.2),(px,y+1.42,z1-1.2)],[(0,0)]*4)
def balcony(M,m,wm,s0,s1,y,seed,dep=1.0):
    q=random.Random(seed); fbox(M,m,wm,s0,s1,y-.14,y+.02,0,dep,'FTBLR'); fbox(M,m,wm,s0,s1,y+.02,y+.34,dep-.08,dep,'FTLR'); full=q.random()<.45; top=y+(2.35 if full else .98)
    n=int((s1-s0)/(.16 if kit.NEAR else .34))
    for i in range(n+1): x=s0+.03+(s1-s0-.06)*i/n; tube(M,'dark',[m.P(x,y+.34,dep-.04),m.P(x,top,dep-.04)],.009,3)
    for h in([.62,.98,1.4,1.85,2.35] if full else [.66,.98]): tube(M,'dark',[m.P(s0+.03,y+h,0),m.P(s0+.03,y+h,dep-.04),m.P(s1-.03,y+h,dep-.04),m.P(s1-.03,y+h,0)],.012,3)
    x=s0+.15
    while x<s1-.6:
        w=q.uniform(.35,.6)
        if q.random()<.42: h=q.uniform(.6,1.0); c=q.choice(('cloth1','cloth2','cloth3','awn0','white')); M.q(c,[m.P(x,y+1.0-h+.1,dep+.03),m.P(x+w,y+1.0-h+.1,dep+.03),m.P(x+w,y+1.0,dep-.02),m.P(x,y+1.0,dep-.02)],[(0,0)]*4)
        x+=w+.08
    for i in range(q.randint(0,3)): x=q.uniform(s0+.2,s1-.2); p=m.P(x,0,dep-.22); lathe(M,'pot',p[0],p[2],[(.09,y+.02),(.13,y+.26)],8); [M.q('leaf',[(p[0],y+.24,p[2]),(p[0]+.06*math.cos(k)+.03,y+.42,p[2]+.06*math.sin(k)),(p[0]+.24*math.cos(k),y+.58,p[2]+.24*math.sin(k)),(p[0]+.06*math.cos(k)-.03,y+.42,p[2]+.06*math.sin(k)+.03)],[(0,0)]*4) for k in range(7)]
def escape(m,s,ys,w=3.4):
    for i,y in enumerate(ys):
        fbox(M,m,'dark',s-w/2,s+w/2,y,y+.05,.02,1.25,'FTBLR')
        for h in(.35,.7,1.02): tube(M,'dark',[m.P(s-w/2,y+h,.03),m.P(s-w/2,y+h,1.23),m.P(s+w/2,y+h,1.23),m.P(s+w/2,y+h,.03)],.014,4)
        for q in range(13): x=s-w/2+w*q/12; tube(M,'dark',[m.P(x,y,1.23),m.P(x,y+1.02,1.23)],.010,4)
        if i+1<len(ys):
            a,b=(s-w/2+.35,s+w/2-.5) if i%2 else (s+w/2-.35,s-w/2+.5); Y=ys[i+1]
            for d in(.45,.95): tube(M,'dark',[m.P(a,y+.05,d),m.P(b,Y+.05,d)],.028,4)
            for q in range(11): t=(q+.5)/11; x=a+(b-a)*t; yy=y+(Y-y)*t; fbox(M,m,'dark',x-.09,x+.09,yy,yy+.025,.45,.95,'FTB')
FAR=MB(); NEARM=M
def building(x0,x1,z0,z1,h,st,faces,lod=1,seed=1,fe=None,top=True):
    global M; M=NEARM if math.hypot(min(max(8,x0),x1)-8,min(max(8,z0),z1)-8)<47 and lod<2 else FAR
    try: building_(x0,x1,z0,z1,h,st,faces,lod,seed,fe,top)
    finally: M=NEARM
def building_(x0,x1,z0,z1,h,st,faces,lod=1,seed=1,fe=None,top=True):
    fs=bbox_faces(x0,x1,z0,z1)
    for k,m in fs.items():
        if k in faces:
            l=0 if faces[k]==0 else lod
            if l<2: shops(m,seed+len(k)); facade(M,m,h,ST[st],4.6,l)
            else: facade(M,m,h,ST[st],1.0,2)
        else: wall(M,m,ST[st]['wall'],0,m.length,0,h,0,8)
    if fe:
        k,s=fe; escape(fs[k],s,[4.6+ST[st]['floor']*i+.55 for i in range(int((h-6)/ST[st]['floor']))])
    if top: rooftop(x0,x1,z0,z1,h,lod<2)
kit.BALC=balcony
# seen from the plaza corner: across avenue A (left), across avenue B (right), both avenues
building(-19,5,27,46,24.5,'brick',{'+x':0,'-z':1},0,1)
building(27,47,-19,5,19.5,'cream',{'+z':0,'-x':1},0,2,None)
building(-39,-22.3,-14,5,29,'mint',{'+z':0,'+x':1},1,3); building(-60,-39.3,-14,5,44,'stone',{'+z':1,'+x':2},1,4); building(-84,-60.3,-14,5,27,'pink',{'+z':1,'+x':2},1,5); building(-118,-84.3,-16,5,61,'office',{'+z':2,'+x':2},2,6)
building(-45,-19.3,27,46,39,'office',{'-z':1,'+x':2},1,7); building(-72,-45.3,27,46,26,'cream',{'-z':1,'+x':2},1,1); building(-110,-72.3,27,48,52,'stone',{'-z':2,'+x':2},2,2)
building(-14,5,-38,-22.3,25,'pink',{'+x':0,'+z':1},1,6); building(-14,5,-60,-38.3,47,'office',{'+x':1,'+z':2},1,7); building(-14,5,-84,-60.3,30,'mint',{'+x':1,'+z':2},1,8); building(-16,5,-120,-84.3,66,'stone',{'+x':2,'+z':2},2,9)
building(27,48,-42,-19.3,33,'stone',{'-x':1,'+z':2},1,3); building(27,48,-70,-42.3,24,'mint',{'-x':1,'+z':2},1,4); building(27,48,-112,-70.3,56,'office',{'-x':2,'+z':2},2,5)
for x,z,w,d,h,s in((-52,-46,26,22,78,'office'),(-24,-74,20,20,92,'stone'),(-88,-52,24,24,66,'tan'),(66,-40,22,26,60,'office'),(70,-92,26,26,84,'stone'),(-150,16,30,60,48,'office'),(16,-150,60,30,52,'stone'),(-58,72,28,22,70,'stone')): building(x-w/2,x+w/2,z-d/2,z+d/2,h,s,{'+z':2,'+x':2} if x<40 else {'+z':2,'-x':2},2,3)
# the far ends of both avenues (seen from inside the rickshaw and at street level)
building(47.3,68,-16,5,23,'pink',{'+z':2,'+x':2},2,2); building(68.3,96,-16,5,31,'brick',{'+z':2,'+x':2},2,3); building(96.3,130,-16,5,27,'office',{'+z':2,'+x':2},2,4)
building(62,84,27,44,12.5,'mint',{'-z':2,'-x':2},2,5); building(84.3,112,27,44,15.5,'cream',{'-z':2,'-x':2},2,6); building(112.3,140,27,44,18,'stone',{'-z':2,'-x':2},2,1)
building(-16,5,46.3,70,30,'cream',{'+x':2,'+z':2},2,2); building(-16,5,70.3,100,24,'mint',{'+x':2,'+z':2},2,4); building(27,46,62,86,17,'pink',{'-x':2,'-z':2},2,3); building(27,46,86.3,112,26,'brick',{'-x':2,'-z':2},2,7)
for x,z,w,d,h,s in((150,16,20,60,30,'office'),(16,128,60,20,34,'tan')): building(x-w/2,x+w/2,z-d/2,z+d/2,h,s,{'-x':2} if x>100 else {'-z':2},2,3)
# ================= street =================
def arcpts(cx,cz,r,a0,a1,n=12): return [(cx+r*math.cos(a0+(a1-a0)*i/n),cz+r*math.sin(a0+(a1-a0)*i/n)) for i in range(n+1)]
C=.16; W=150
def block(poly,edge):   # sidewalk slab polygon (clockwise from above) with kerb along `edge`
    M.q('sidewalk',[(x,C,z) for x,z in poly],[(x,z) for x,z in poly])
    for (a,b),(c,d) in zip(edge,edge[1:]):
        l=math.hypot(c-a,d-b); n=max(1,int(l/3)); dx,dz=(c-a)/l,(d-b)/l; nx,nz=-dz,dx
        for i in range(n):
            p,q=(a+(c-a)*i/n,b+(d-b)*i/n),(a+(c-a)*(i+1)/n,b+(d-b)*(i+1)/n); L0,L1=l*i/n,l*(i+1)/n
            f=lambda P,o,y:(P[0]+nx*o,y,P[1]+nz*o)
            for A,B in(((.0,0),(.0,C-.03)),((.0,C-.03),(-.03,C+.004)),((-.03,C+.004),(-.30,C+.004))): M.q('kerb',[f(p,*A),f(q,*A),f(q,*B),f(p,*B)],[(L0,0),(L1,0),(L1,.3),(L0,.3)])
r=3.5
e=[(-W,9)]+arcpts(9-r,9-r,r,math.pi/2,0)+[(9,-W)]; block(e+[(-W,-W)],e)
e=[(9-r+r,W)] and [(9,W)]+arcpts(9-r,23+r,r,0,-math.pi/2)+[(-W,23)]; block(e+[(-W,W)],e)
e=[(23,-W)]+arcpts(23+r,9-r,r,math.pi,math.pi/2)+[(W,9)]; block(e+[(W,-W)],e)
e=[(W,23)]+arcpts(23+r,23+r,r,-math.pi/2,-math.pi)+[(23,W)]; block(e+[(W,W)],e)
M.q('asphalt',[(-W,0,W),(W,0,W),(W,0,-W),(-W,0,-W)],[(-W,W),(W,W),(W,-W),(-W,-W)])
def rect(mat,x0,x1,z0,z1,y=.012): M.q(mat,[(x0,y,z1),(x1,y,z1),(x1,y,z0),(x0,y,z0)],[(x0,z1),(x1,z1),(x1,z0),(x0,z0)])
for sgn,(a,b) in((0,(-W,2.6)),(1,(29.4,W))):
    for o in(-.14,.06): rect('yellowp',a,b,16+o-.0,16+o+.1); rect('yellowp',16+o,16+o+.1,a,b)
    for l in(12.5,19.5):
        x=a
        while x<b-3: rect('whitep',x,x+3,l-.06,l+.06); rect('whitep',l-.06,l+.06,x,x+3); x+=9
for i in range(14):
    p=9.6+i*.98
    for q in((4.6,7.6),(24.4,27.4)): rect('whitep',q[0],q[1],p,p+.5); rect('whitep',p,p+.5,q[0],q[1])
rect('whitep',3.6,4.0,9,15.8); rect('whitep',28,28.4,16.3,23); rect('whitep',16.3,23,3.6,4.0); rect('whitep',9,15.8,28,28.4)
def disc(mat,x,z,r,y,n=22): M.q(mat,[(x+r*math.cos(-2*math.pi*i/n),y,z+r*math.sin(-2*math.pi*i/n)) for i in range(n)],[(r*math.cos(2*math.pi*i/n),r*math.sin(2*math.pi*i/n)) for i in range(n)])
for x,z in((13.6,14.2),(19.2,18.6),(-6,12.6),(-22,19),(12.4,-9),(19.6,-20),(21,20),(33,14)): disc('dark',x,z,.44,.010); disc('manhole',x,z,.38,.014)
for x,z in((0,9.35),(9.35,-2),(22.65,30),(30,22.65),(-18,22.65)):
    v=abs(x-9.35)<.1 or abs(x-22.65)<.1; a,b=(.28,.6) if v else (.6,.28); rect('dark',x-a,x+a,z-b,z+b,.013)
    for i in range(7): t=-.5+i*.166; (rect('metal',x-a,x+a,z+t-.03,z+t+.03,.02) if v else rect('metal',x+t-.03,x+t+.03,z-b,z+b,.02))
# patched asphalt
for x0,x1,z0,z1 in((11,13.8,17,20.5),(-9,-3,10.2,12),(18,20.6,-8,-1),(24,27,10,12.6),(14.2,15.4,24,38)): rect('patch',x0,x1,z0,z1,.006)
def lamp(x,z,dx,dz):
    lathe(M,'castiron',x,z,[(.26,C),(.26,C+.1),(.2,C+.14),(.17,C+.5),(.12,C+.62),(.095,C+1.2)],14); tube(M,'castiron',[(x,C+1.1,z),(x,7.4,z)],[.085,.06],12)
    tube(M,'castiron',[(x,6.7,z),(x+dx*.3,7.5,z+dz*.3),(x+dx*1.0,7.95,z+dz*1.0),(x+dx*2.1,8.05,z+dz*2.1)],[.05,.045,.04,.035],8)
    px,pz=x+dx*2.35,z+dz*2.35; box(M,'castiron',px-.34*abs(dx)-.15*abs(dz),px+.34*abs(dx)+.15*abs(dz),7.96,8.1,pz-.34*abs(dz)-.15*abs(dx),pz+.34*abs(dz)+.15*abs(dx)); q=.27; M.q('lampglow',[(px-q*abs(dx)-.1*abs(dz),7.955,pz-q*abs(dz)-.1*abs(dx)),(px+q*abs(dx)+.1*abs(dz),7.955,pz-q*abs(dz)-.1*abs(dx)),(px+q*abs(dx)+.1*abs(dz),7.955,pz+q*abs(dz)+.1*abs(dx)),(px-q*abs(dx)-.1*abs(dz),7.955,pz+q*abs(dz)+.1*abs(dx))],[(0,0)]*4)
LAMPS=[(x,8.2,0,1) for x in(-4,-24,-44,-64,-84)]+[(x,23.8,0,-1) for x in(-14,-34,-54,-74,34)]+[(8.2,z,1,0) for z in(-8,-28,-48,-68)]+[(23.8,z,-1,0) for z in(-2,-18,-38,-58,38)]
for l in LAMPS: lamp(*l)
def signal(x,z,dx,dz,arm=6.2):
    lathe(M,'castiron',x,z,[(.22,C),(.22,C+.25),(.14,C+.35),(.11,C+1)],12); tube(M,'castiron',[(x,C+.9,z),(x,6.6,z)],[.11,.085],12); tube(M,'castiron',[(x,6.0,z),(x+dx*arm*.5,6.35,z+dz*arm*.5),(x+dx*arm,6.45,z+dz*arm)],[.075,.06,.045],8)
    for t in(.55,.97,-.02):
        px,pz=x+dx*arm*t,z+dz*arm*t; y=5.15 if t>0 else 3.0; fx,fz=(-dz,dx)
        # housing faces along +/- the approach direction
        for sg in(1,):
            nx,nz=(0,1) if dx else (1,0); nx,nz=(nx*SG[0],nz*SG[1]); ox,oz=px+nx*.12,pz+nz*.12
            box(M,'signalbody',ox-.17,ox+.17,y,y+1.05,oz-.17,oz+.17)
            for i,c in enumerate(('sigG'+('B' if dx else 'A'),'sigY'+('B' if dx else 'A'),'sigR'+('B' if dx else 'A'))):
                yy=y+.18+i*.33; rx,rz=nz,-nx; P=[(ox+nx*.175+rx*.11*math.cos(2*math.pi*k/14),yy+.11*math.sin(2*math.pi*k/14),oz+nz*.175+rz*.11*math.cos(2*math.pi*k/14)) for k in range(14)]; M.q(c,P,[(0,0)]*14)
                vis=[(ox+nx*(.17+o)+rx*.13*math.cos(a),yy+.13*math.sin(a),oz+nz*(.17+o)+rz*.13*math.cos(a)) for o in(0,.2) for a in np.linspace(0,math.pi,7)]
                for k in range(6): M.q('signalbody',[vis[k],vis[k+7],vis[k+8],vis[k+1]],[(0,0)]*4); M.q('signalbody',[vis[k+1],vis[k+8],vis[k+7],vis[k]],[(0,0)]*4)
SG=(1,1); signal(7.6,7.6,1,0); signal(24.4,7.4,0,1); SG=(1,1); signal(7.4,24.4,0,-1); signal(24.6,24.6,-1,0)
def hydrant(x,z): lathe(M,'redp',x,z,[(.17,C),(.17,C+.05),(.12,C+.07),(.115,C+.5),(.15,C+.52),(.15,C+.57),(.12,C+.60),(.07,C+.72),(.03,C+.74),(.03,C+.8),(.001,C+.8)],14); tube(M,'redp',[(x-.2,C+.4,z),(x+.2,C+.4,z)],.055,10,True)
def bin_(x,z): 
    lathe(M,'greenp',x,z,[(.24,C+.02),(.27,C+.1),(.30,C+.88),(.33,C+.9),(.33,C+.95),(.26,C+.97),(.25,C+.75),(.001,C+.7)],16)
def bollard(x,z): lathe(M,'castiron',x,z,[(.1,C),(.1,C+.08),(.065,C+.12),(.065,C+.85),(.085,C+.88),(.07,C+.97),(.001,C+1.0)],12)
def newsbox(x,z,c): box(M,c,x-.25,x+.25,C+.25,C+1.2,z-.22,z+.22); box(M,'dark',x-.2,x-.16,C,C+.25,z-.18,z+.18); box(M,'dark',x+.16,x+.2,C,C+.25,z-.18,z+.18); M.q('carglass',[(x-.19,C+.68,z+.224),(x+.19,C+.68,z+.224),(x+.19,C+1.1,z+.224),(x-.19,C+1.1,z+.224)],[(0,0)]*4)
def bench(x,z,v):
    for i in range(4): o=-.22+i*.14; box(M,'wood',*( (x+o,x+o+.11,C+.44,C+.48,z-.9,z+.9) if v else (x-.9,x+.9,C+.44,C+.48,z+o,z+o+.11)))
    for t in(-.7,.7): box(M,'castiron',*( (x-.22,x+.3,C,C+.44,z+t-.03,z+t+.03) if v else (x+t-.03,x+t+.03,C,C+.44,z-.22,z+.3)))
bin_(4.6,8.1); bin_(25.6,7.6); bench(8.0,-6.6,True)
for a in(25,45,65): t=math.radians(a); bollard(5.5+3.0*math.cos(t),5.5+3.0*math.sin(t))
def dk(n,P): a,b,c,d=UVD[n]; M.q('dk',P,[(a,b),(c,b),(c,d),(a,d)])
def stall(x,z,name,fruit):   # faces the pavement (-z)
    w=1.15
    for a in(-w,w):
        for c in(-.55,.55): tube(M,'wood',[(x+a,C,z+c),(x+a,C+(2.15 if c>0 else 2.35),z+c)],.035,5)
    box(M,'cloth3' if fruit else 'bluep',x-w,x+w,C+.35,C+.86,z-.5,z+.5); box(M,'wood',x-w-.05,x+w+.05,C+.86,C+.92,z-.58,z+.55)
    M.q('tin',[(x-w-.35,C+2.12,z+.85),(x+w+.35,C+2.12,z+.85),(x+w+.35,C+2.42,z-1.05),(x-w-.35,C+2.42,z-1.05)],[(0,0),(3,0),(3,2),(0,2)]); M.q('tin',[(x+w+.35,C+2.10,z+.85),(x-w-.35,C+2.10,z+.85),(x-w-.35,C+2.40,z-1.05),(x+w+.35,C+2.40,z-1.05)],[(0,0),(3,0),(3,2),(0,2)])
    for zz,sg in((z+.62,1),(z-1.0,-1)): y=C+(1.76 if sg>0 else 2.0); dk(name,[(x-w*sg,y,zz),(x+w*sg,y,zz),(x+w*sg,y+.42,zz),(x-w*sg,y+.42,zz)])
    q=random.Random(int(x*10))
    if fruit:
        for i in range(9):
            for j in range(4): c=('fr1','fr2','fr3')[i//3]; px,pz=x-w+.14+i*.255,z-.42+j*.25; [lathe(M,c,px+a*.10,pz+b*.10,[(.001,C+.92+h),(.062,C+.98+h),(.001,C+1.05+h)],7) for a,b,h in((0,0,.05),(.6,.4,0),(-.6,-.4,0))]
    else:
        lathe(M,'chrome',x-.6,z,[(.17,C+.92),(.19,C+1.0),(.17,C+1.16),(.07,C+1.24),(.03,C+1.28)],14); tube(M,'chrome',[(x-.44,C+1.02,z),(x-.30,C+1.12,z),(x-.26,C+1.2,z)],.02,6)
        for i in range(8): lathe(M,'glassc',x-.1+i*.085,z-.38,[(.028,C+.92),(.034,C+1.0)],8)
        for i in range(5): lathe(M,('fr1','fr2','white')[i%3],x+.25+i*.17,z+.2,[(.065,C+.92),(.065,C+1.12),(.05,C+1.16),(.001,C+1.17)],9)
        for i in range(10): px=x-w+.2+i*.23; M.q(('fr1','yellowbox','bluep','greenp')[i%4],[(px+.09,C+1.42,z-.5),(px-.07,C+1.42,z-.5),(px-.07,C+1.72,z-.5),(px+.09,C+1.72,z-.5)],[(0,0)]*4)
        bench(x,z-1.35,False)
stall(-12.6,7.95,'tea',False); stall(8.05,-14.2,'fruit',True) if False else None; stall(-27,7.95,'fruit',True); stall(29.8,24.6,'tea',False) if False else None
# flat-bed cart loaded with fruit near the corner
box(M,'wood',30.2,32.2,C+.62,C+.70,7.1,8.1); [lathe(M,('fr1','fr2','fr3')[(i+j)%3],30.35+i*.21,7.25+j*.22,[(.001,C+.70),(.085,C+.79),(.001,C+.87)],8) for i in range(9) for j in range(4)]; [tube(M,'dark',[(x,C+.62,z),(x,C,z)],.03,5) for x in(30.4,32.0) for z in(7.2,8.0)]
# concrete power poles with transformers and the famous cable tangle
POLES=[(x,8.45) for x in(-8,-23.5,-39,-54.5,-70)]+[(x,23.55) for x in(4,-11.5,-27,-42.5,-58)]+[(8.45,z) for z in(-5.2,-20.7,-36.2,-51.7)]+[(23.55,z) for z in(4.4,-11,-26.5,-42)]
def pole(x,z,k):
    tube(M,'concrete',[(x,C,z),(x,9.6,z)],[.17,.10],8); al=abs(z-8.45)<.1 or abs(z-23.55)<.1
    for y in(8.3,8.9,9.4): box(M,'rust',*((x-.04,x+.04,y,y+.07,z-.75,z+.75) if al else (x-.75,x+.75,y,y+.07,z-.04,z+.04)))
    if k%3==1: box(M,'metal',x-.42,x+.42,6.6,7.6,z-.3,z+.3); [lathe(M,'dark',x+i*.25,z,[(.05,7.6),(.07,7.7),(.05,7.8),(.07,7.9),(.02,7.98)],8) for i in(-1,0,1)]
    q=random.Random(k)
    for i in range(7): a=q.uniform(0,6.28); rr=q.uniform(.16,.34); y=q.uniform(5.4,6.9); tube(M,'dark',[(x+rr*math.cos(a+t)*1.0,y+.10*math.sin(3*t+i),z+rr*math.sin(a+t)) for t in np.linspace(0,6.28,11)],.013,3)   # coils
    n='poster%d'%(k%8); y=C+1.3; 
    for sg in(1,-1): dk(n,[(x-.2*sg,y,z+.175*sg),(x+.2*sg,y,z+.175*sg),(x+.2*sg,y+.52,z+.175*sg),(x-.2*sg,y+.52,z+.175*sg)])
[pole(x,z,i) for i,(x,z) in enumerate(POLES)]
def cable(a,b,sag,r,n=9): tube(M,'dark',[tuple(a[k]+(b[k]-a[k])*t-(4*sag*t*(1-t) if k==1 else 0) for k in range(3)) for t in np.linspace(0,1,n)],r,3)
for G in(POLES[:5],POLES[5:10],POLES[10:14],POLES[14:]):
    for (x0,z0),(x1,z1) in zip(G,G[1:]):
        q=random.Random(int(x0*7+z0)); al=abs(z1-z0)<.1
        for y in(8.4,9.0,9.5):
            for o in(-.6,.6): cable((x0+(0 if al else o),y,z0+(o if al else 0)),(x1+(0 if al else o),y,z1+(o if al else 0)),.35,.011)
        for i in range(9): o=q.uniform(-.14,.14); y=q.uniform(5.5,6.9); cable((x0+o,y,z0+o),(x1+o,y+q.uniform(-.4,.4),z1-o),q.uniform(.35,1.3),q.choice((.010,.013,.02)))
for a,b in((POLES[0],POLES[10]),(POLES[5],POLES[0]),(POLES[10],POLES[14]),(POLES[5],POLES[14])):
    for i in range(6): q=random.Random(i+int(a[0])); cable((a[0],6+i*.45,a[1]),(b[0],6.2+i*.42,b[1]),q.uniform(.5,1.2),.013,13)
# overhead wires
def wire(a,b,sag,r=.016): tube(M,'dark',[tuple(a[k]+(b[k]-a[k])*t-(4*sag*t*(1-t) if k==1 else 0) for k in range(3)) for t in np.linspace(0,1,14)],r,4)
for y in(9.2,9.45,9.8): wire((5,y+3.4,30),(5.6,y+2.0,4),.9); wire((27,y+1.0,2),(5.4,y+1.8,-1),.8)
wire((-19,15,27.2),(-23,14,5.2),1.0); wire((27,16,-14),(5.2,15.5,-23),.9)
# vertical hotel sign on the tan building
m=Line(-22.2,5,0,1,1.6); box(M,'dark',-24.0,-23.6,12.0,22.6,5.1,7.0)
for x,n in((-23.58,1),(-24.02,-1)):
    q=[(x,12.2,6.9),(x,12.2,5.2),(x,22.4,5.2),(x,22.4,6.9)]; M.q('signs',q if n>0 else q[::-1],[(0.003,.252),(.122,.252),(.122,.748),(.003,.748)] if n>0 else [(.003,.748),(.122,.748),(.122,.252),(.003,.252)])
# posters on the brick side
for i in range(6): x=5.02; z=45.4-i*1.05; 
def hoard(n,x0,z0,x1,z1,y,h):
    dk(n,[(x0,y,z0),(x1,y,z1),(x1,y+h,z1),(x0,y+h,z0)]); L=math.hypot(x1-x0,z1-z0); ux,uz=(x1-x0)/L,(z1-z0)/L; nx,nz=-uz,ux
    m=Line(x0,z0,ux,uz,L); fbox(M,m,'dark',-.1,L+.1,y-.12,y,-.12,.05,'FTBLR'); fbox(M,m,'dark',-.1,L+.1,y+h,y+h+.12,-.12,.05,'FTBLR'); wall(M,Line(x1,z1,-ux,-uz,L),'tin',0,L,y,y+h,.06,4)
    for i in range(5): s_=.2+(L-.4)*i/4; tube(M,'rust',[m.P(s_,y-1.6,-.1),m.P(s_,y+h,-.1)],.05,5); tube(M,'rust',[m.P(s_,y-1.6,-1.9),m.P(s_,y+h*.8,-.1)],.04,5)
hoard('hoard0',4.6,45,4.6,33,26.2,3.1); hoard('hoard1',29,4.4,42,4.4,21.4,3.3); hoard('hoard0',-37,4.4,-25,4.4,30.8,3.1); hoard('hoard1',4.4,-24,4.4,-36.5,26.8,3.2)
q=random.Random(5)
for i in range(64):
    k=q.choice(('L','R','A','B')); y=C+q.uniform(.9,2.2); n='poster%d'%q.randint(0,7); w=.42; h=.56
    if k=='L': z=q.uniform(28,45); dk(n,[(5.09,y,z+w/2),(5.09,y,z-w/2),(5.09,y+h,z-w/2),(5.09,y+h,z+w/2)])
    elif k=='R': x=q.uniform(28,46); dk(n,[(x-w/2,y,5.09),(x+w/2,y,5.09),(x+w/2,y+h,5.09),(x-w/2,y+h,5.09)])
    elif k=='A': s_=round(q.uniform(0,21)/6.28)*6.28+q.uniform(-.1,.1); dk(n,[(-22+s_-w/2,y,5.20),(-22+s_+w/2,y,5.20),(-22+s_+w/2,y+h,5.20),(-22+s_-w/2,y+h,5.20)]) if 0<s_<21 else None
q=random.Random(11)
for i in range(240):   # litter and leaves
    x,z=q.uniform(-60,45),q.choice((9.25,22.75,q.uniform(5.4,8.8),q.uniform(23.2,26.8),q.uniform(9,23)))+q.uniform(-.2,.2)
    if q.random()<.45: x,z=z,q.uniform(-55,45)
    y=(C if (x<9 and z<9) or (x>23 and z<9) or (x<9 and z>23) or (x>23 and z>23) else 0)+.012; a=q.uniform(0,6.28); r=q.uniform(.03,.10); M.q(q.choice(('white','leafdry','cloth2','leafdry','fr2')),[(x+r*math.cos(a-k*math.pi/2),y+.012*(k%2),z+r*.7*math.sin(a-k*math.pi/2)) for k in range(4)],[(0,0)]*4)
# ================= palm (one mesh, placed many times) =================
P=MB(); n=26
tr=[(.32*math.sin(i/12*1.5)*1.0,i*.62,.0) for i in range(13)]; tube(P,'bark',tr,[.21,.18]+[.155-.004*i for i in range(11)],12); top=tr[-1]
for i in range(n):
    az=i*2.39996; el=math.radians(66-100*(i/n)**1.05+R.uniform(-6,6)); L=R.uniform(2.6,3.2); S=16; pts=[]; p=np.array(top)+(0,.05,0); a=el
    for k in range(S+1): pts.append(p.copy()); p=p+np.array((math.cos(az)*math.cos(a),math.sin(a),math.sin(az)*math.cos(a)))*L/S; a-=math.radians(3.0+k*.62)
    tube(P,'stem',pts,[.03*(1-k/(S+3)) for k in range(S+1)],4)
    side=np.array((-math.sin(az),0,math.cos(az))); mt='leaf' if i<n-5 else 'leafdry'
    for k in range(2,S):
        for sub in(0,.5):
            t0=pts[k]+(pts[k+1]-pts[k])*sub; d=pts[min(k+1,S)]-pts[k-1]; d/=np.linalg.norm(d); f=(k+sub)/S; ln=(.78*math.sin(math.pi*min(1,.18+f*.86))+.1)
            for sg in(1,-1):
                v=side*sg*.80+d*.55-np.array((0,.32+.3*f+R.uniform(-.08,.08),0)); v/=np.linalg.norm(v); w=d*.032; mid=t0+v*ln*.55+w*.9; tip=t0+v*ln-np.array((0,.10*ln,0)); 
                P.q(mt,[tuple(t0-w*.4),tuple(mid-w*1.1),tuple(tip),tuple(mid+w*1.1),tuple(t0+w*.4)][:5],[(f,0),(f,.5),(f,1),(f,.5),(f,0)])
T=MB(); q=random.Random(21)
def grow(p,d,L,r,lv):
    p=np.array(p,float); d=np.array(d,float); pts=[p]; 
    for i in range(4): d=d+np.array([q.uniform(-.16,.16),.05,q.uniform(-.16,.16)]); d/=np.linalg.norm(d); p=p+d*L/4; pts.append(p)
    tube(T,'bark2',pts,[r*(1-.10*i) for i in range(5)],8 if lv<2 else 4)
    if lv>=2:
        for i in range(17 if lv==3 else 11):
            c=pts[q.randint(1,4)]+np.array([q.gauss(0,.42),q.gauss(.05,.30),q.gauss(0,.42)]); s_=q.uniform(.42,.75); u=np.array([q.gauss(0,1),q.gauss(0,.5),q.gauss(0,1)]); u/=np.linalg.norm(u); v=np.cross(u,np.array([q.gauss(0,.5),1,q.gauss(0,.5)])); v/=np.linalg.norm(v); T.q('leaves',[tuple(c-u*s_-v*s_),tuple(c+u*s_-v*s_),tuple(c+u*s_+v*s_),tuple(c-u*s_+v*s_)],[(0,0),(1,0),(1,1),(0,1)])
    if lv<3:
        n=5 if lv==0 else 4; a0=q.uniform(0,6.28)
        for i in range(n): a=a0+i*6.28/n+q.uniform(-.3,.3); t=q.uniform(.45,.95) if lv==0 else 0; e=np.array([math.cos(a)*(t+.5),q.uniform(.45,1.0),math.sin(a)*(t+.5)]); grow(pts[-1 if i<3 else 3],e/np.linalg.norm(e),L*(.62 if lv==0 else .66),r*.55,lv+1)
grow((0,0,0),(.03,1,.02),3.0,.17,0)
print('modelled',round(time.time()-T0,1))
objs=M.build('w_')+FAR.build('wf_'); palm=P.build('p_'); tree=T.build('t_')
PALMS=[(-17.5,7.7,1.05),(-47,7.7,1.1),(-19,24.3,1),(-50,24.3,1.05),(7.7,-28,1.02),(24.4,-19,1)]
TREES=[(x,7.75,s) for x,s in((-5.2,.92),(-32.5,1.1),(-61,1.05),(-77,1.1))]+[(x,24.4,s) for x,s in((-5,1.0),(-35,1.12),(-66,1.1),(34,1.05))]+[(7.75,z,s) for z,s in((-10.6,.95),(-42,1.1),(-58,1.05))]+[(24.35,z,s) for z,s in((-4,.9),(-32,1.1),(-50,1.05),(33.5,1.1))]
def inst(src,x,y,z,ry,s=1):
    o=bpy.data.objects.new('i',src.data); o.location=(x,-z,y); o.rotation_euler=(0,0,ry); o.scale=(s,)*3; bpy.context.scene.collection.objects.link(o); return o
json.dump(dict(palms=[(x,C,z,(i*1.7)%6.28,s) for i,(x,z,s) in enumerate(PALMS)],trees=[(x,C,z,(i*2.1)%6.28,s) for i,(x,z,s) in enumerate(TREES)],lamps=LAMPS),open('out/place.json','w'))
tr_=lambda o: sum(len(p.vertices)-2 for p in o.data.polygons)
print('tris world',sum(map(tr_,objs)),'palm',sum(map(tr_,palm)),'tree',sum(map(tr_,tree)))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('out/scene.blend')); print('done',round(time.time()-T0,1))
