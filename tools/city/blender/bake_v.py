import sys,os,time; T0=time.time(); import bpy,numpy as np
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('out/veh.blend')); sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=24; sc.render.bake.margin=2; w=bpy.data.worlds.new('w'); sc.world=w; w.light_settings.distance=1.6
G={}
for o in bpy.data.objects: k=o.name.split('__')[0]; G.setdefault(k,[]).append(o); o.hide_render=True
bpy.ops.mesh.primitive_plane_add(size=30); bpy.context.object.name='gp'
for k,L in G.items():
    T=[o for o in L if not any(q in o.name for q in('glass','head','tail','amber','well'))]
    for o in L: o.hide_render='vglass' in o.name
    bpy.data.objects['gp'].hide_render=k.startswith('wh_'); bpy.ops.object.select_all(action='DESELECT')
    for o in T: o.data.color_attributes.new('ao','FLOAT_COLOR','POINT'); o.data.color_attributes.active_color_index=0; o.select_set(True)
    bpy.context.view_layer.objects.active=T[0]; bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    for o in T:
        me=o.data; n=len(me.vertices); c=np.zeros(n*4,np.float32); me.color_attributes[0].data.foreach_get('color',c); a=c.reshape(-1,4)[:,0]; li=np.zeros(len(me.loops),int); me.loops.foreach_get('vertex_index',li); u=me.uv_layers.get('UV1') or me.uv_layers.new(name='UV1'); u.data.foreach_set('uv',np.stack([a[li],a[li]*0],1).astype(np.float32).ravel()); me.color_attributes.remove(me.color_attributes[0])
    for o in L: o.hide_render=True
bpy.data.objects.remove(bpy.data.objects['gp']); bpy.ops.object.select_all(action='DESELECT'); [(setattr(o,'hide_render',False),o.select_set(True)) for L in G.values() for o in L]
bpy.ops.export_scene.gltf(filepath=os.path.abspath('out/veh_raw.glb'),use_selection=True,export_yup=True,export_animations=False); print('vehicles',round(time.time()-T0,1),os.path.getsize('out/veh_raw.glb')>>20,'MB')
