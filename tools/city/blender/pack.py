import numpy as np, json
from PIL import Image, ImageDraw, ImageFilter
import random, math
N=['shirt','tee','polo','panjabi','lungi','salwar','hijab','borka']; B=bytearray(); J={}
def put(a): 
    while len(B)%4: B.append(0)
    o=len(B); B.extend(a.tobytes()); return [o,int(a.size)]
row=0; T=[]
for n in N:
    d=np.load(f'hum/{n}.npz'); e={'v':len(d['P']),'pos':put(np.round(d['P']*8000).astype(np.int16)),'nor':put(np.round(d['N']*127).astype(np.int8)),'part':put(d['part'].astype(np.uint8)),'bi':put(d['bi'].astype(np.uint8)),'bw':put(np.round(d['bw']*255).astype(np.uint8)),'idx':put(d['F'].astype(np.uint16).ravel()),'clips':{}}
    for c in ('walk','idle','pedal','drive'):
        if 'c_'+c in d: m=d['c_'+c].reshape(len(d['c_'+c]),17*12).astype(np.float32); e['clips'][c]=[row,len(m)]; row+=len(m); T.append(m)
    f=d['c_walk']; e['stride']=1.32 if n in('salwar','hijab','borka') else 1.46; J[n]=e
M=np.concatenate(T); J['_m']=put(M.astype(np.float16)); J['_rows']=row; open('web/people.bin','wb').write(B); json.dump(J,open('web/people.json','w')); print('people',len(B)>>10,'KB rows',row)
r=random.Random(2); im=Image.new('RGBA',(1024,1024),(52,82,30,0)); q=ImageDraw.Draw(im)
def leaf(x,y,a,l,c):
    p=[(x,y)]+[(x+l*t*math.cos(a)+l*.21*math.sin(math.pi*t)*math.sin(a)*s,y+l*t*math.sin(a)-l*.21*math.sin(math.pi*t)*math.cos(a)*s) for s,ts in((1,(.2,.4,.6,.8,1)),(-1,(.8,.6,.4,.2))) for t in ts]; q.polygon(p,fill=c); q.line((x,y,x+l*math.cos(a),y+l*math.sin(a)),fill=tuple(int(v*1.25) for v in c[:3])+(255,),width=2)
for b in range(17):
    a=r.uniform(0,6.28); x,y=512+r.gauss(0,130),512+r.gauss(0,130); L=r.uniform(210,400); q.line((x,y,x+L*math.cos(a),y+L*math.sin(a)),fill=(70,56,36,255),width=5)
    for k in range(12): t=(k+1)/12; g=r.uniform(.75,1.2); c=(int(66*g),int(104*g),int(36*g),255); [leaf(x+L*t*math.cos(a),y+L*t*math.sin(a),a+s*r.uniform(.6,1.1),r.uniform(58,96),c) for s in(1,-1)]
im.resize((512,512),Image.LANCZOS).save('web/leaves.webp',quality=88)
