import sys,os,time; T0=time.time()
import bpy, numpy as np
from PIL import Image
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=1; sc.render.film_transparent=False
wd=bpy.data.worlds.new('s'); sc.world=wd; wd.use_nodes=True; nt=wd.node_tree; tx=nt.nodes.new('ShaderNodeTexSky'); print([e.identifier for e in tx.bl_rna.properties['sky_type'].enum_items]); print([p for p in tx.bl_rna.properties.keys() if p not in('name','label')][-14:])
bg=next(n for n in nt.nodes if n.type=='BACKGROUND'); nt.links.new(tx.outputs[0],bg.inputs[0]); tx.sun_disc=False
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co; cam.type='PANO'
try: cam.panorama_type='EQUIRECTANGULAR'
except Exception: cam.cycles.panorama_type='EQUIRECTANGULAR'
co.rotation_euler=(np.pi/2,0,-np.pi/2); W,H=1024,512; sc.render.resolution_x=W; sc.render.resolution_y=H; sc.render.image_settings.file_format='OPEN_EXR'; sc.view_settings.view_transform='Raw'
for n,el in(('gold',9.0),('noon',52.0)):
    tx.sun_elevation=np.radians(el); tx.sun_rotation=0; bg.inputs[1].default_value=1.0
    for a,v in(('aerosol_density',1.7 if n=='gold' else 1.0),('dust_density',1.7 if n=='gold' else 1.0)):
        if hasattr(tx,a): setattr(tx,a,v)
    sc.render.filepath=os.path.abspath(f'out/sky_{n}.exr'); bpy.ops.render.render(write_still=True)
    im=bpy.data.images.load(sc.render.filepath); a=np.array(im.pixels[:],np.float32).reshape(im.size[1],im.size[0],4)[::-1,:,:3]; np.save(f'out/sky_{n}.npy',a); print(n,a.shape,a[:200].mean((0,1)),a.max(),np.unravel_index(a.sum(-1).argmax(),a.shape[:2]))
print(round(time.time()-T0,1))
