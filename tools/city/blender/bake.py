import sys, os, time, json; sys.path.insert(0,'src'); T0=time.time()
import bpy, numpy as np
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('out/scene.blend')); sc=bpy.context.scene; P=json.load(open('out/place.json'))
sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=48; sc.cycles.use_denoising=False; sc.render.bake.margin=4
w=bpy.data.worlds.new('w') if not sc.world else sc.world; sc.world=w; w.light_settings.distance=14
O=bpy.data.objects; world=[o for o in O if o.name.startswith(('w_','wf_'))]; tail=lambda o:o.name.split('_',1)[1]; palm=[o for o in O if o.name.startswith('p_')]; tree=[o for o in O if o.name.startswith('t_')]; cars=[]
SKIP=('glass','signs','screen','neon','lampglow','carglass','sig','asphalt','sidewalk','whitep','yellowp','patch','manhole','kerb','leaves')
def sel(os_): bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in os_]; bpy.context.view_layer.objects.active=os_[0]
def vbake(os_):
    for o in os_:
        if not o.data.color_attributes: o.data.color_attributes.new('ao','FLOAT_COLOR','POINT')
        o.data.color_attributes.active_color_index=0
    sel(os_); bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    for o in os_:
        me=o.data; n=len(me.vertices); c=np.zeros(n*4,np.float32); me.color_attributes[0].data.foreach_get('color',c); a=c.reshape(-1,4)[:,0]
        li=np.zeros(len(me.loops),int); me.loops.foreach_get('vertex_index',li); u=me.uv_layers.get('UV1') or me.uv_layers.new(name='UV1'); u.data.foreach_set('uv',np.stack([a[li],a[li]*0],1).astype(np.float32).ravel()); me.color_attributes.remove(me.color_attributes[0])
def place():
    L=[]
    for src,k in((palm,'palms'),(tree,'trees')):
        for x,y,z,r,s in P[k]:
            for p in src: o=O.new('i',p.data); o.location=(x,-z,y); o.rotation_euler=(0,0,r); o.scale=(s,)*3; sc.collection.objects.link(o); L.append(o)
    return L
bpy.ops.mesh.primitive_plane_add(size=30); pl=bpy.context.object
for o in world: o.hide_render=True
pl.hide_render=True; vbake(palm); [setattr(o,'hide_render',True) for o in palm]; vbake([o for o in tree if 'leaves' not in o.name]); print('trees',round(time.time()-T0,1),flush=True)
# world vertices, with street furniture, trees and parked cars as occluders
for o in palm+tree: o.location.z=-500; o.hide_render=False
inst=place()
for o in world: o.hide_render=False
t=[o for o in world if not any(tail(o).startswith(s) for s in SKIP)]; sc.cycles.samples=36; vbake(t); print('world',round(time.time()-T0,1),flush=True)
# ground: 128 m square atlas; road and pavement heights are handled by two sheets
G=64; N=1536
def sheet(name,quads):
    me=bpy.data.meshes.new(name); V=[];F=[];U=[]
    for x0,x1,z0,z1,y in quads:
        b=len(V); V+=[(x0,-z1,y),(x1,-z1,y),(x1,-z0,y),(x0,-z0,y)]; F.append((b,b+1,b+2,b+3)); U+=[((x+G)/(2*G),(z+G)/(2*G)) for x,z in((x0,z1),(x1,z1),(x1,z0),(x0,z0))]
    me.from_pydata(V,[],F); me.uv_layers.new(name='UVMap').data.foreach_set('uv',np.array(U,np.float32).ravel()); o=O.new(name,me); sc.collection.objects.link(o)
    im=bpy.data.images.new(name,N,N,float_buffer=False,is_data=True); im.generated_color=(1,1,1,1); mt=bpy.data.materials.new(name); mt.use_nodes=True; nd=mt.node_tree.nodes.new('ShaderNodeTexImage'); nd.image=im; mt.node_tree.nodes.active=nd; me.materials.append(mt); return o,im
sc.cycles.samples=30; w.light_settings.distance=9
g=[o for o in world if any(tail(o).startswith(s) for s in('asphalt','sidewalk','whitep','yellowp','patch','manhole'))]
for o in g: o.hide_render=True
if 'ground' in sys.argv:
  s,im=sheet('ground',[(-G,G,9,23,.004),(9,23,-G,9,.004),(9,23,23,G,.004),(-G,9,-G,9,.166),(23,G,-G,9,.166),(-G,9,23,G,.166),(23,G,23,G,.166)])
  sel([s]); bpy.ops.object.bake(type='AO'); im.filepath_raw=os.path.abspath('tex/ground_ao.png'); im.file_format='PNG'; im.save(); O.remove(s); print('ground',round(time.time()-T0,1),flush=True)
for o in inst: O.remove(o)
for o in palm+tree: o.location.z=0
# thin out: drop placeholder plane, export
O.remove(pl)
for o in world+palm+tree: o.hide_render=False
for name,objs in(('raw',[o for o in world if o.name.startswith('w_')]+palm+tree),('raw_far',[o for o in world if o.name.startswith('wf_')])):
    sel(objs); bpy.ops.export_scene.gltf(filepath=os.path.abspath(f'out/{name}.glb'),use_selection=True,export_yup=True,export_animations=False); print('exported',name,round(time.time()-T0,1),os.path.getsize(f'out/{name}.glb')>>20,'MB')
