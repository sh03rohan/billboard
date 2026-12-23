# Original Bangla signage, vehicle lettering and rickshaw-style paintings.
import math, random, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
from fontTools.ttLib import TTFont
FD='../fonts/'
def conv(p,o):
    f=TTFont(FD+p); f.flavor=None; f.save('out/'+o); return 'out/'+o
from fontTools.merge import Merger
def conv2(p,o):
    a=conv(p,'a_'+o); b=conv(p.replace('-bengali-700','-latin-700').replace('-bengali-400','-latin-400'),'b_'+o); m=Merger().merge([a,b]); m.save('out/'+o); return 'out/'+o
BAL=conv2('fontsource-baloo-da-2-5.3.1/package/files/baloo-da-2-bengali-700-normal.woff2','baloo.ttf'); SER=conv('fontsource-noto-serif-bengali-5.3.1/package/files/noto-serif-bengali-bengali-700-normal.woff2','nserif.ttf'); GAL=conv('fontsource-galada-5.3.1/package/files/galada-bengali-400-normal.woff2','galada.ttf'); HIN=conv2('fontsource-hind-siliguri-5.3.1/package/files/hind-siliguri-bengali-700-normal.woff2','hind.ttf'); LAT='out/anton.ttf'; MAN='out/manrope.ttf'
F=lambda p,s: ImageFont.truetype(p,s,layout_engine=ImageFont.Layout.RAQM)
def fit(d,box,t,font,fill,maxs,stroke=0,sf=None,frac=.92):
    x,y,w,h=box; s=maxs
    while s>8:
        f=F(font,s); b=d.textbbox((0,0),t,font=f,stroke_width=stroke)
        if b[2]-b[0]<=w*frac and b[3]-b[1]<=h*.92: break
        s-=2
    d.text((x+w/2-(b[0]+b[2])/2,y+h/2-(b[1]+b[3])/2),t,font=f,fill=fill,stroke_width=stroke,stroke_fill=sf)
A=Image.new('RGBA',(2048,2048),(0,0,0,0)); d=ImageDraw.Draw(A)
UV={}
def slot(n,x,y,w,h,bg=None): UV[n]=(x/2048,1-(y+h)/2048,(x+w)/2048,1-y/2048); (bg and d.rectangle((x,y,x+w-1,y+h-1),fill=bg)); return (x,y,w,h)
W=(255,255,255,255)
fit(d,slot('bus1',0,0,1024,150),'মেঘলা পরিবহন',GAL,(255,240,90,255),150,5,(150,20,20,255)); fit(d,slot('bus2',1024,0,1024,150),'সোনালী এক্সপ্রেস',GAL,W,150,5,(20,50,120,255))
fit(d,slot('route1',0,150,1024,90,(250,246,230,255)),'আজিমপুর - ফার্মগেট - মহাখালী - উত্তরা',HIN,(170,20,25,255),70); fit(d,slot('route2',1024,150,1024,90,(20,60,130,255)),'সদরঘাট - গুলিস্তান - মিরপুর - ১০',HIN,W,70)
fit(d,slot('dd',0,240,1024,150),'ঢাকা নগর সার্ভিস',BAL,W,140); fit(d,slot('gate',1024,240,512,100,(255,214,40,255)),'গেটলক সার্ভিস',BAL,(30,30,30,255),90); fit(d,slot('biroti',1536,240,512,100),'বিরতিহীন',GAL,(255,255,255,255),96,4,(200,30,30,255))
fit(d,slot('ton',0,390,1024,110),'সমগ্র বাংলাদেশ ৫ টন',BAL,(255,235,80,255),100,3,(120,20,20,255)); fit(d,slot('doa',1024,350,512,150),'মায়ের দোয়া',GAL,(255,240,120,255),130,4,(150,20,40,255)); fit(d,slot('dur',1536,350,512,150,(250,205,30,255)),'১০০ হাত দূরে থাকুন',BAL,(160,20,20,255),80)
for i,(n,t,bg,fg) in enumerate((('p1','ঢাকা মেট্রো-গ\n১৭-৪৫৬৭',(245,245,240,255),(15,15,15,255)),('p2','ঢাকা মেট্রো-ব\n১১-৮৩২৬',(20,120,70,255),W),('p3','ঢাকা মেট্রো-থ\n১২-০৯৪১',(20,120,70,255),W),('p4','ঢাকা মেট্রো-ল\n৩৪-৭৭১০',(245,245,240,255),(15,15,15,255)))):
    x,y,w,h=slot(n,i*256,500,256,128,bg); a,b=t.split('\n'); fit(d,(x,y+4,w,56),a,HIN,fg,50); fit(d,(x,y+58,w,66),b,HIN,fg,64); d.rectangle((x+3,y+3,x+w-4,y+h-4),outline=fg,width=3)
fit(d,slot('cng',1024,500,512,64),'ভাড়ায় চালিত',HIN,(255,255,255,255),56); fit(d,slot('cngno',1024,564,512,64),'মিটারে চলে',HIN,(255,230,60,255),56); fit(d,slot('khali',1536,500,256,128,(200,20,20,255)),'খালি নাই',BAL,W,80); fit(d,slot('tolet',1792,500,256,128,(255,255,255,255)),'TO-LET',LAT,(200,20,20,255),100)
# ---- rickshaw back plates: bright, naive landscapes -------------------------------------
def flower(q,x,y,r,c1,c2,n=8):
    for k in range(n): a=2*math.pi*k/n; px,py=x+r*.62*math.cos(a),y+r*.62*math.sin(a); q.ellipse((px-r*.42,py-r*.42,px+r*.42,py+r*.42),fill=c1)
    q.ellipse((x-r*.34,y-r*.34,x+r*.34,y+r*.34),fill=c2)
def plate(kind):
    w,h=512,320; im=Image.new('RGB',(w,h)); q=ImageDraw.Draw(im)
    top,bot={0:((255,110,40),(255,220,90)),1:((40,120,220),(170,230,250)),2:((120,20,110),(255,120,120)),3:((10,60,120),(60,190,190))}[kind]
    for y in range(h): t=y/h; q.line((0,y,w,y),fill=tuple(int(a+(b-a)*t) for a,b in zip(top,bot)))
    q.ellipse((330,50,410,130),fill=(255,245,150))
    q.polygon([(0,190),(90,130),(170,180),(260,120),(360,185),(440,140),(512,185),(512,220),(0,220)],fill=(70,60,130) if kind!=1 else (40,130,90)); q.rectangle((0,205,w,h),fill=(30,130,170) if kind in(0,3) else (50,150,70))
    for k in range(9): y=215+k*11; q.line((20+k*13,y,200+k*20,y),fill=(150,220,240) if kind in(0,3) else (90,190,90),width=2)
    if kind in(0,3): q.polygon([(190,250),(330,250),(305,280),(215,280)],fill=(110,40,20)); q.polygon([(255,250),(255,150),(320,235)],fill=(230,50,50)); q.line((254,140,254,252),fill=(60,30,10),width=4)
    else: q.polygon([(80,215),(150,160),(220,215)],fill=(190,90,40)); q.rectangle((95,215,205,262),fill=(230,190,120)); q.rectangle((135,225,165,262),fill=(90,40,20))
    for x in((40,) if kind in(1,2) else (440,)):
        q.line((x,280,x+12,120),fill=(90,55,30),width=9)
        for a in range(0,360,40): q.line((x+12,120,x+12+55*math.cos(math.radians(a)),120+34*math.sin(math.radians(a))+14),fill=(20,110,40),width=9)
    if kind==2:   # peacock
        for a in range(-80,81,16): e=math.radians(a-90); X,Y=340+100*math.cos(e),250+110*math.sin(e); q.line((340,250,X,Y),fill=(20,120,110),width=6); q.ellipse((X-12,Y-12,X+12,Y+12),fill=(20,160,120)); q.ellipse((X-6,Y-6,X+6,Y+6),fill=(30,40,160))
        q.ellipse((322,205,358,285),fill=(20,60,170)); q.ellipse((330,180,352,208),fill=(20,60,170))
    for x in range(20,w,38):
        for y in(14,h-14): flower(q,x,y,15,(240,40,90) if (x//38)%2 else (255,200,40),(255,255,230))
    for y in range(40,h-20,38):
        for x in(14,w-14): flower(q,x,y,14,(60,200,90) if (y//38)%2 else (250,90,40),(255,255,200))
    q.rectangle((2,2,w-3,h-3),outline=(200,20,40),width=5); return im
for k in range(4): x,y,w,h=slot(f'art{k}',k*512,628,512,320); A.paste(plate(k),(x,y))
# hood applique and side panels
def hood(c0,seed):
    im=Image.new('RGB',(512,256),c0); q=ImageDraw.Draw(im); r=random.Random(seed)
    for i in range(4):
        x=64+i*128; flower(q,x,128,44,[(255,60,90),(255,205,40),(60,190,230),(250,120,30)][(i+seed)%4],(255,255,235),10)
        for s in(-1,1): q.arc((x-60,128-s*70-40,x+60,128-s*70+40),0,360,fill=(250,240,120),width=5); flower(q,x+64,128+s*82,16,(255,255,255),(230,40,70),6)
    for y in(8,247): 
        for x in range(0,512,24): q.polygon([(x,y-8),(x+12,y+8),(x+24,y-8)],fill=(250,210,50))
    return im
for k,c in enumerate(((20,70,150),(150,20,60),(20,110,80),(90,30,120))): x,y,w,h=slot(f'hood{k}',k*512,948,512,256); A.paste(hood(c,k),(x,y))
# truck side boards
def board(c0,c1):
    im=Image.new('RGB',(1024,128),c0); q=ImageDraw.Draw(im)
    for i in range(8): x=i*128; q.rectangle((x+8,10,x+120,118),fill=c1 if i%2 else c0,outline=(255,240,150),width=5); q.polygon([(x+64,20),(x+108,64),(x+64,108),(x+20,64)],outline=(255,255,255),fill=(230,50,60) if i%2 else (40,160,90)); flower(q,x+64,64,17,(255,240,120),(200,30,60),8)
    return im
x,y,w,h=slot('board0',0,1204,1024,128); A.paste(board((25,80,170),(240,180,30)),(x,y)); x,y,w,h=slot('board1',1024,1204,1024,128); A.paste(board((190,40,40),(30,120,90)),(x,y))
# wall posters, banners, tea stall boards
P=[('পাঠশালা কোচিং','ভর্তি চলছে',(20,60,140),(255,230,60)),('মেগা কনসার্ট','শুক্রবার সন্ধ্যা ৭টা',(130,20,90),(255,255,255)),('বাসা ভাড়া','২ রুম, ১ বাথ',(250,250,240),(190,20,20)),('ওয়াজ মাহফিল','সবাই আমন্ত্রিত',(20,110,60),(255,255,210)),('কম্পিউটার শিখুন','৩ মাসে',(235,120,20),(255,255,255)),('নতুন সিনেমা','শুভমুক্তি ঈদে',(30,20,30),(255,70,60)),('রক্ত দিন','জীবন বাঁচান',(200,20,30),(255,255,255)),('মোবাইল সার্ভিসিং','১০ মিনিটে',(20,130,160),(255,255,120))]
for i,(a,b,bg,fg) in enumerate(P): x,y,w,h=slot(f'poster{i}',i*256,1332,256,340,bg+(255,)); d.rectangle((x+8,y+8,x+w-9,y+h-9),outline=fg+(255,),width=4); fit(d,(x+8,y+30,w-16,100),a,BAL,fg+(255,),80); d.ellipse((x+78,y+140,x+178,y+240),fill=fg+(255,)); fit(d,(x+8,y+250,w-16,70),b,HIN,fg+(255,),50)
fit(d,slot('tea',0,1672,512,110,(30,110,60,255)),'রফিক টি স্টল',GAL,(255,250,200,255),96); fit(d,slot('fruit',512,1672,512,110,(230,90,30,255)),'তাজা ফল',GAL,W,96); fit(d,slot('pol',1024,1672,512,110,(30,60,140,255)),'ধীরে চলুন',BAL,W,90); fit(d,slot('busstop',1536,1672,512,110,(20,80,150,255)),'বাস থামবে',BAL,W,90)
# big hoardings
x,y,w,h=slot('hoard0',0,1782,1024,266,(226,20,60,255)); fit(d,(x,y+20,w*.7,150),'এক কাপ চা',GAL,W,150); fit(d,(x,y+165,w*.7,80),'সারাদিন চাঙ্গা',BAL,(255,230,120,255),70); d.ellipse((x+740,y+70,x+960,y+230),fill=(255,250,240,255)); d.ellipse((x+765,y+80,x+935,y+150),fill=(150,70,30,255))
x,y,w,h=slot('hoard1',1024,1782,1024,266,(20,150,170,255)); fit(d,(x,y+20,w,150),'স্বপ্নের ফ্ল্যাট, ঢাকাতেই',BAL,W,130); fit(d,(x,y+165,w,80),'কিস্তিতে বুকিং চলছে',HIN,(255,240,120,255),66)
A.save('web/dhaka.webp',quality=90,method=5)
import json; json.dump(UV,open('out/dk_uv.json','w'))
# --------------------------------------------- shop fascias (lit at night) replace the English set
S=Image.open('tex/signs.jpg').convert('RGB'); q=ImageDraw.Draw(S)
L=[((24,58,48),(246,226,170),'কিসু মিসু চা ঘর',GAL),((178,34,34),(255,240,225),'কিসু মার্ট',BAL),((240,240,236),(20,110,60),'সেবা ফার্মেসী',BAL),((20,22,30),(255,196,80),'রাজ টেইলার্স',GAL),((230,170,40),(120,20,20),'হাজী বিরিয়ানি হাউস',BAL),((22,46,96),(235,240,255),'বই বিচিত্রা',SER),((110,20,70),(255,230,240),'রূপসী শাড়ি ঘর',GAL),((250,250,240),(190,30,40),'মিষ্টি মুখ',GAL)]
for i,(bg,fg,t,f) in enumerate(L):
    x,y=(i%2)*1024,(i//2)*128; q.rectangle((x,y,x+1024,y+128),fill=bg); q.rectangle((x+6,y+6,x+1017,y+121),outline=fg,width=3); fit(q,(x+20,y+4,984,120),t,f,fg,120)
q.rectangle((0,512,256,1536),fill=(120,16,24))
for i,c in enumerate(('হো','টে','ল')): fit(q,(20,560+i*310,216,280),c,BAL,(255,236,200),210)
S.save('web/signs.webp',quality=90,method=5); T=Image.new('RGB',(1500,1500),(90,90,90)); T.paste(A.resize((1000,1000)),(0,0),A.resize((1000,1000))); T.paste(S.resize((500,500)),(1000,0)); T.save('out/art.jpg',quality=88)
