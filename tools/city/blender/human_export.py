# usage: human_export.py name[,name...]  -> hum/<name>.npz  (light mesh, 17 bones, clips as 3x4 matrices)
import sys; sys.path.insert(0,'src')
import bpy, numpy as np, os; from human import *
from collections import Counter
KEEP={SKIN:.30,HAIR:.26,TOP:.13,BOT:.13,SHOE:.16,WHITE:.5,SCARF:.2}
HOLD={'shirt':{'hold':'L'},'salwar':{'hold':'L'},'polo':{},'tee':{}}
def lighten(pos,wt,part,faces):
    comp={}
    for f in faces:
        p=Counter(part[f]).most_common(1)[0][0]; p={IRIS:WHITE,LIPS:SKIN,BROW:SKIN,BEARD:SKIN}.get(int(p),int(p)); d=int(wt[f].sum(0).argmax()); k=(p,'h' if p==SKIN and d==4 else ('x' if p==SKIN else '')); comp.setdefault(k,[]).append(f)
    P=[];Wg=[];Pt=[];Fc=[];Nr=[];b=0
    for (p,t),fs in comp.items():
        ids=sorted({i for f in fs for i in f}); m={i:k for k,i in enumerate(ids)}; me=bpy.data.meshes.new('t'); me.from_pydata([(pos[i][0],-pos[i][2],pos[i][1]) for i in ids],[],[[m[i] for i in f] for f in fs]); o=bpy.data.objects.new('t',me); bpy.context.scene.collection.objects.link(o)
        gs=[o.vertex_groups.new(name=str(k)) for k in range(17+11)]
        for k,i in enumerate(ids):
            for j in np.nonzero(wt[i]>.004)[0]: gs[j].add([k],float(wt[i][j]),'REPLACE')
            gs[17+part[i]].add([k],1.0,'REPLACE')
        r={'h':.42,'x':.15}.get(t,KEEP[p]); bpy.context.view_layer.objects.active=o; md=o.modifiers.new('d','DECIMATE'); md.ratio=r; md.use_collapse_triangulate=True; bpy.ops.object.modifier_apply(modifier='d'); me=o.data
        for f in me.polygons: f.use_smooth=True
        V=[];w=np.zeros((len(me.vertices),17));q=np.zeros((len(me.vertices),11))
        for v in me.vertices:
            V.append((v.co.x,v.co.z,-v.co.y)); Nr.append((v.normal.x,v.normal.z,-v.normal.y))
            for g in v.groups: (w if g.group<17 else q)[v.index,g.group-(0 if g.group<17 else 17)]=g.weight
        P+=V; Wg.append(w); Pt.append(q.argmax(1)); Fc+=[[i+b for i in f.vertices] for f in me.polygons]; b+=len(V); bpy.data.objects.remove(o)
    w=np.concatenate(Wg); ix=np.argsort(-w,1)[:,:4]; ww=np.take_along_axis(w,ix,1); ww/=np.maximum(ww.sum(1,keepdims=True),1e-6); return np.array(P),np.array(Nr),np.concatenate(Pt),np.array(Fc),ix,ww
for n in sys.argv[1].split(','):
    bpy.ops.wm.read_factory_settings(use_empty=True); s,o=CAST[n]; V=shape(**s); J=joints(V); pos,wt,part,faces,JJ=assemble(V,J,o); P,N,Pt,F,ix,ww=lighten(pos,wt,part,faces)
    fem=s['sex']=='female'; h=HOLD.get(n,{}); clips={'walk':clip_walk(JJ,24,.82 if fem else .95,h),'idle':clip_idle(JJ,8,{'phone':'R'} if n in('shirt','tee') else {'talk':1} if n in('polo','panjabi','hijab') else h)}
    if n in('lungi','tee','polo'):
        clips['pedal']=seated(JJ,24,seat=.93,lean=20,hands=((.27,1.02,.60),(-.27,1.02,.60)),pedal=(.40,.22,.165),sit_z=-.18,head=6,sway=1.6)   # rickshaw saddle, origin under the crank
        clips['bike']=seated(JJ,1,seat=.80,lean=10,hands=((.34,1.0,.52),(-.34,1.0,.52)),feet=((.17,.34,.10),(-.17,.34,.10)),sit_z=-.12,head=2)
        clips['drive']=seated(JJ,1,seat=.42,lean=0,hands=((.17,.80,.42),(-.17,.80,.42)),feet=((.12,.08,.62),(-.12,.08,.62)))
    clips['sit']=seated(JJ,1,seat=.42,lean=-4,hands=((.12,.60,.27),(-.12,.60,.27)),feet=((.11,.08,.46),(-.11,.08,.46)))
    np.savez_compressed(f'hum/{n}.npz',P=P,N=N,part=Pt,F=F,bi=ix,bw=ww,names=np.array(list(clips)),**{'c_'+k:v[:,:,:3,:] for k,v in clips.items()}); print(n,len(P),len(F),{k:len(v) for k,v in clips.items()},round(P[:,1].max(),2),flush=True)
