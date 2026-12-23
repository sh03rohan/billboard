import bpy, bmesh, math, numpy as np
from mathutils import Vector
from kit import *
import json,os
PL=json.load(open('out/dk_uv.json'))['p1'] if os.path.exists('out/dk_uv.json') else (0,0,1,1)
def mat(n): return bpy.data.materials.get(n) or bpy.data.materials.new(n)
# x(front +), sill, belt, half width, roof y (0 = none), roof half width
SEDAN=dict(L=2.4,ax=(1.42,-1.38),wr=.335,st=[(-2.40,.46,.74,.66,0,0),(-2.34,.36,.88,.82,0,0),(-2.12,.30,.985,.895,0,0),(-1.84,.28,1.01,.922,0,0),(-1.36,.27,.995,.932,1.33,.60),(-1.20,.27,.99,.935,1.40,.63),(-.36,.27,.965,.94,1.455,.635),(-.24,.27,.96,.94,1.46,.637),(.48,.27,.945,.935,1.42,.635),(.64,.27,.942,.934,1.355,.61),(1.24,.27,.925,.924,0,0),(1.66,.28,.875,.91,0,0),(2.10,.29,.80,.875,0,0),(2.33,.33,.70,.80,0,0),(2.40,.42,.60,.66,0,0)])
SUV=dict(L=2.35,ax=(1.40,-1.40),wr=.37,st=[(-2.32,.50,.86,.72,0,0),(-2.28,.40,1.02,.87,0,0),(-2.18,.36,1.08,.93,0,0),(-1.90,.35,1.08,.945,1.62,.66),(-1.74,.35,1.08,.947,1.69,.69),(-1.05,.34,1.07,.95,1.72,.70),(-.36,.34,1.06,.955,1.735,.71),(-.24,.34,1.055,.955,1.735,.71),(.58,.34,1.045,.95,1.69,.70),(.74,.34,1.043,.949,1.62,.67),(1.24,.34,1.028,.938,0,0),(1.62,.35,.98,.925,0,0),(2.06,.36,.92,.895,0,0),(2.26,.40,.82,.83,0,0),(2.33,.50,.70,.70,0,0)])
def ring(st):
    x,s,b,w,ry,rw=st; 
    if ry: a=[(w*.80,s),(w*.965,s+.05),(w,s+(b-s)*.48),(w*.99,b-.07),(w*.955,b+.01),(rw,ry-.05),(rw*.82,ry),(rw*.4,ry+.018)]
    else: a=[(w*.80,s),(w*.965,s+.05),(w,s+(b-s)*.48),(w*.985,b-.09),(w*.92,b-.015),(w*.74,b+.012),(w*.5,b+.024),(w*.25,b+.03)]
    return [(x,y,z) for z,y in a]+[(x,y,-z) for z,y in reversed(a)]
def make(name,D):
    S=D['st']; bm=bmesh.new(); n=16; cr=bm.edges.layers.float.new('crease_edge'); cv_=bm.verts.layers.float.new('crease_vert')
    rows=[[bm.verts.new((p[0],-p[2],p[1])) for p in ring(s)] for s in S]
    slots=['paint','carglass','dark','trim']
    me=bpy.data.meshes.new(name)
    for m in slots: me.materials.append(mat(m))
    gl=[]
    for i in range(len(S)-1):
        for k in range(n):
            f=bm.faces.new((rows[i][k],rows[i][(k+1)%n],rows[i+1][(k+1)%n],rows[i+1][k])); f.smooth=True
            a,b=S[i][4],S[i+1][4]; side=k in(4,10); top=5<=k<=9
            pillar=abs(S[i+1][0]-S[i][0])<.2
            if (a and b and side and not pillar) or ((bool(a)!=bool(b)) and top): gl.append(f)
            if k==15: f.material_index=2
    for R_,sg_ in((rows[0],-1),(rows[-1],1)):   # rounded nose and tail panels instead of one big polygon
        c=sum((v.co for v in R_),Vector())/n; prev=R_
        for k_,dx in((.72,.030),(.36,.045)):
            cur=[bm.verts.new(c+(v.co-c)*k_+Vector((sg_*dx,0,0))) for v in R_]
            for i in range(n): q_=(prev[i],prev[(i+1)%n],cur[(i+1)%n],cur[i]); f=bm.faces.new(q_); f.smooth=True
            prev=cur
        f=bm.faces.new(prev); f.smooth=True
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    # group glass regions and inset each for a trim frame
    seen=set()
    for f in gl:
        if f in seen: continue
        reg=[f]; seen.add(f); st=[f]
        while st:
            g=st.pop()
            for e in g.edges:
                for h in e.link_faces:
                    if h in gl and h not in seen: seen.add(h); reg.append(h); st.append(h)
        r=bmesh.ops.inset_region(bm,faces=reg,thickness=.030,depth=-.006,use_even_offset=True)
        for h in r['faces']: h.material_index=3; h.smooth=True
        for h in reg: h.material_index=1
    for e in bm.edges:
        ms={f.material_index for f in e.link_faces}
        if len(ms)>1: e[cr]=1.0 if (1 in ms or 3 in ms) else .75
    for v in bm.verts:
        if sum(1 for e in v.link_edges if e[cr]>=.99)>=2 and any(f.material_index==1 for f in v.link_faces): v[cv_]=1.0
        elif any(f.material_index==3 for f in v.link_faces): v[cv_]=1.0
    for i in range(len(S)-1):
        for k,cv in((3,.55),(12,.55),(5,.35),(10,.35)):
            for e in rows[i][k].link_edges:
                if e.other_vert(rows[i][k]) is rows[i+1][k]: e[cr]=max(e[cr],cv)
    bm.to_mesh(me); bm.free(); o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    md=o.modifiers.new('s','SUBSURF'); md.levels=2; md.render_levels=2; bpy.ops.object.modifier_apply(modifier='s')
    r=D['wr']
    for ax in D['ax']:
        for sg in(1,-1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=40,radius=r+.065,depth=.62,location=(ax,sg*.92,r),rotation=(math.pi/2,0,0)); c=bpy.context.object; c.data.materials.append(mat('dark'))
            b=o.modifiers.new('b','BOOLEAN'); b.object=c; b.operation='DIFFERENCE'; b.solver='EXACT'; b.material_mode='TRANSFER'
            bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier='b'); bpy.data.objects.remove(c)
    bm=bmesh.new(); bm.from_mesh(o.data)
    for e in bm.edges:
        if len({f.material_index for f in e.link_faces})>1: e.smooth=False
    bm.to_mesh(o.data); bm.free()
    # planar uv (side view, metres) so the shader can draw door gaps
    me=o.data; ul=me.uv_layers.new(name='UVMap')
    co=np.zeros(len(me.vertices)*3); me.vertices.foreach_get('co',co); co=co.reshape(-1,3); li=np.zeros(len(me.loops),int); me.loops.foreach_get('vertex_index',li)
    ul.data.foreach_set('uv',np.stack([co[li,0],co[li,2]],1).astype(np.float32).ravel())
    me.uv_layers.new(name='UV1')
    # hull lookup for placing lamps on the surface
    def hit(p,d):
        ok,loc,nr,_=o.ray_cast(Vector((p[0],-p[2],p[1])),Vector((d[0],-d[2],d[1]))); return (loc.x,loc.z,-loc.y) if ok else p
    M=MB()
    def patch(mt,x0,dirx,z0,z1,y0,y1,nz=6,off=.006,ny=3):
        P=[[None]*(nz+1) for _ in range(ny+1)]
        for j in range(ny+1):
            for i in range(nz+1):
                z=z0+(z1-z0)*i/nz; y=y0+(y1-y0)*j/ny; h=hit((x0,y,z),(-dirx,0,0)); P[j][i]=(h[0]+dirx*off,h[1],h[2])
        for j in range(ny):
            for i in range(nz):
                q=[P[j][i],P[j][i+1],P[j+1][i+1],P[j+1][i]]; uv=[(i/nz,j/ny),((i+1)/nz,j/ny),((i+1)/nz,(j+1)/ny),(i/nz,(j+1)/ny)]
                if dirx>0: q=q[::-1]; uv=uv[::-1]
                if mt=='plate': a_,b_,c_,d_=PL; M.q('dk',q,[(a_+(c_-a_)*(1-u if dirx>0 else u),b_+(d_-b_)*v) for u,v in uv])
                else: M.q(mt,q,uv)
    fb=S[-3][2]; suv=D is SUV
    for sg in(1,-1):
        a,b=sorted((sg*.44,sg*.77)); patch('head',3,1,a,b,fb-.20,fb-.075,9)
        a,b=sorted((sg*.44,sg*.76)); patch('tail',-3,-1,a,b,S[2][2]-.28,S[2][2]-.13,9)
        a,b=sorted((sg*.58,sg*.74)); patch('dark',3,1,a,b,.42,.50,4)
    patch('grille',3,1,-.40,.40,fb-.22,fb-.09,8,.010); patch('grille',3,1,-.52,.52,.40,.50,8,.008); patch('dark',-3,-1,-.6,.6,.38,.46,8)
    patch('plate',3,1,-.22,.22,.52,.61,2,.02); patch('plate',-3,-1,-.22,.22,.60,.69,2,.02)
    for sg in(1,-1):   # mirrors, handles
        x=.98 if not suv else 1.04; y=S[8][2]+.09; z=sg*S[8][3]
        lathe(M,'dark',x,z+sg*.09,[(0,y-.07),(.075,y-.055),(.10,y),(.075,y+.055),(0,y+.07)],10); box(M,'dark',x-.03,x+.03,y-.05,y-.02,min(z,z+sg*.08)-.03,max(z,z+sg*.08)+.02)
        for hx in(-.02,-1.0):
            h=hit((hx,S[5][2]-.10,sg*3),(0,0,-sg)); box(M,'trim',hx-.10,hx+.10,h[1]-.014,h[1]+.014,h[2]-.012,h[2]+.022)
    # wheels
    w=MB(); W=.21; prof=[(r*.60,-W/2+.01),(r*.70,-W/2),(r*.93,-W/2+.012),(r,-W/2+.045),(r,W/2-.045),(r*.93,W/2-.012),(r*.70,W/2),(r*.62,W/2-.012)]
    lathe(w,'tire',0,0,prof,28); lathe(w,'rim',0,0,[(r*.62,W/2-.012),(r*.58,W/2-.03),(r*.57,-W/2+.03)][::-1],28); lathe(w,'dark',0,0,[(0.001,W/2-.10),(r*.58,W/2-.10)][::-1],28)
    lathe(w,'rim',0,0,[(r*.20,W/2-.09),(r*.18,W/2-.03),(r*.08,W/2-.02),(.001,W/2-.02)],16)
    for i in range(10):
        t=2*math.pi*i/10; c,s_=math.cos(t),math.sin(t); hw0,hw1=.022,.034; y0=W/2-.04
        def T(a,b,y): return (a*c-b*s_,y,a*s_+b*c)
        A=[T(r*.14,hw0,y0+.012),T(r*.59,hw1,y0+.02),T(r*.59,-hw1,y0+.02),T(r*.14,-hw0,y0+.012)]; w.q('rim',A,[(0,0)]*4)
        for g in(1,-1):
            q=[T(r*.14,g*hw0,y0-.04),T(r*.59,g*hw1,y0-.04),T(r*.59,g*hw1,y0+.02),T(r*.14,g*hw0,y0+.012)]; w.q('rim',q if g<0 else q[::-1],[(0,0)]*4)
    for ax in D['ax']:
        for sg in(1,-1):
            for m,g in w.m.items():
                t=M.m.setdefault(m,([],[],[],[])); b=len(t[0]); t[0].extend([(ax+x,r+(-z*sg),sg*(.80+y)) for x,y,z in g[0]]); t[1].extend([tuple(i+b for i in f) for f in g[1]])
                if m.endswith('~'): t[2].extend([(F,UV,b) for F,UV,_ in g[2]])
                else: t[2].extend(g[2]); t[3].extend(g[3])
    objs=[o]+M.build(name+'_'); [x.select_set(False) for x in bpy.context.selected_objects]
    for x in objs: x.select_set(True)
    bpy.context.view_layer.objects.active=o; bpy.ops.object.join(); o.select_set(False); o.name=name
    # wheels are placed by hand: make every normal agree with its surroundings
    return o
