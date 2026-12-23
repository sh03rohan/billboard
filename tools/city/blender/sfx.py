# All sounds are synthesised here; nothing is sampled from recordings.
import sys; sys.path.insert(0,'src')
import numpy as np, json, subprocess, math
from scipy.signal import butter, sosfilt, sosfiltfilt, resample_poly, fftconvolve
from scipy.io import wavfile
SR=44100; R=np.random.default_rng(4); t_=lambda d: np.arange(int(d*SR))/SR
def bp(x,a,b,o=2): return sosfilt(butter(o,[a,b],'band',fs=SR,output='sos'),x)
def lp(x,f,o=2): return sosfilt(butter(o,f,'low',fs=SR,output='sos'),x)
def hp(x,f,o=2): return sosfilt(butter(o,f,'high',fs=SR,output='sos'),x)
def nz(n): return R.standard_normal(n)
def norm(x,p=.9): return x/np.max(np.abs(x))*p
def cyc(fn,x):   # filter a loop without a seam
    return fn(np.tile(x,3))[len(x):2*len(x)]
def reverb(x,d=.5,mix=.25,b=3200): n=int(d*SR); ir=nz(n)*np.exp(-np.arange(n)/SR/(d/5)); ir=lp(ir,b); ir/=np.sqrt((ir**2).sum()); y=fftconvolve(x,ir); return np.concatenate([x,np.zeros(len(y)-len(x))])*(1-mix)+y*mix
def pulses(rate,dur,shape,jit=.02,amp=.12,cyl=1,skew=None):
    n=int(round(rate*dur)); N=int(round(n*SR/rate)); x=np.zeros(N+len(shape)); 
    for k in range(n):
        a=1+R.normal(0,amp); a*=(skew[k%len(skew)] if skew else 1); i=int((k+R.normal(0,jit))*SR/rate)%N; s=shape(k) if callable(shape) else shape; x[i:i+len(s)]+=s[:len(x)-i]*a
    y=x[:N].copy(); y[:len(x)-N]+=x[N:]; return y
def pop(f,d,noise=.2,f2=None,q=1): t=t_(d*7); return (np.sin(2*np.pi*f*t)*np.exp(-t/d)+(.5*np.sin(2*np.pi*(f2 or f*2.3)*t+1)*np.exp(-t/(d*.6)))+noise*nz(len(t))*np.exp(-t/(d*.35)))*np.minimum(1,t/.0008)
S={}
# ---------------- engines (loops)
def bus():
    x=pulses(29,2.2,pop(52,.030,.5,118),.02,.15,skew=[1.1,.9,1,.85,1.05,.95]); k=pulses(29,2.2,bp(nz(1800),900,3600)*np.exp(-np.arange(1800)/SR/.006),.04,.4); m=min(len(x),len(k)); x=x[:m]+k[:m]*.55; r=cyc(lambda q:lp(q,190),nz(m)); y=cyc(lambda q:lp(q,1500,1),x+r*1.0); return norm(np.tanh(1.4*y/np.max(np.abs(y))))
def car(): x=pulses(27,2.0,pop(74,.022,.12,150),.012,.07,skew=[1,.92,1.04,.97]); r=cyc(lambda q:bp(q,250,900),nz(len(x))); return norm(cyc(lambda q:lp(q,1100),x)+r*.10,.8)
def cngS(): x=pulses(17,2.0,pop(148,.020,.55,395),.018,.12,skew=[1,.86]); y=cyc(lambda q:bp(q,110,1900),x); rt=pulses(34,2.0,bp(nz(900),2300,5200)*np.exp(-np.arange(900)/SR/.0035),.08,.5); m=min(len(y),len(rt)); return norm(np.tanh(y[:m]*1.3/np.max(np.abs(y)))+rt[:m]*.09)
def bikeS(): x=pulses(21,2.0,pop(112,.016,.45,310),.014,.10); y=cyc(lambda q:bp(q,80,2600),x); return norm(np.tanh(1.6*y/np.max(np.abs(y))))
def motor():
    n=int(2*SR); t=np.arange(n)/SR; x=sum(a*np.sin(2*np.pi*f*t+p) for f,a,p in((180,.5,0),(360,.35,1),(540,.3,2),(1080,.22,.4),(1620,.12,2.2),(2160,.05,.7))); x*=1+.12*np.sin(2*np.pi*9*t); r=pulses(12,2.0,bp(nz(700),1500,4200)*np.exp(-np.arange(700)/SR/.004),.15,.5); m=min(n,len(r)); return norm(x[:m]*.6+r[:m]*.25+cyc(lambda q:bp(q,300,1200),nz(m))*.06)
def chain():   # freewheel ticks, a dry creak and the rumble of narrow tyres
    x=pulses(13,2.0,bp(nz(420),2600,7800)*np.exp(-np.arange(420)/SR/.0016),.06,.35); t=np.arange(len(x))/SR; cr=np.zeros(len(x))
    for c in(.35,1.35): m=np.abs(t-c)<.13; u=(t[m]-c+.13)/.26; cr[m]+=np.sign(np.sin(2*np.pi*np.cumsum(620+260*u)/SR))*np.sin(np.pi*u)*.05
    return norm(x+cyc(lambda q:bp(q,500,2600),cr)*1.6+cyc(lambda q:lp(q,420),nz(len(x)))*.05,.7)
def tyre(): n=int(2.5*SR); return norm(cyc(lambda q:bp(q,300,1700),nz(n))*(1+.1*np.sin(2*np.pi*2/2.5*np.arange(n)/SR)),.7)
for n,f in(('bus',bus),('car',car),('cng',cngS),('bike',bikeS),('motor',motor),('chain',chain),('tyre',tyre)): S['L_'+n]=f()
# ---------------- horns
def horn(fs,d,bright=6,vib=0,rasp=.0,att=.012,glide=0,rel=.05):
    t=t_(d); f0=1+glide*np.exp(-t/.05)+vib*np.sin(2*np.pi*6*t); x=0
    for f in fs: ph=2*np.pi*np.cumsum(f*f0)/SR; x=x+sum(np.sin(ph*k+k)/k**(1.05) for k in range(1,bright+6))
    x=np.tanh(x/len(fs)*1.4); x+=rasp*bp(nz(len(t)),700,4500)*np.abs(np.sin(2*np.pi*np.cumsum(fs[0]*f0)/SR)); e=np.minimum(1,t/att)*np.minimum(1,(d-t)/rel); return x*e
def seq(*p): n=max(int(a*SR)+len(x) for a,x in p); y=np.zeros(n); [y.__setitem__(slice(int(a*SR),int(a*SR)+len(x)),y[int(a*SR):int(a*SR)+len(x)]+x) for a,x in p]; return y
fin=lambda x,lo,hi,rv=.16: norm(reverb(bp(x,lo,hi),.45,rv))
A=[311,392,466]; S['H_bus1']=fin(horn(A,1.15,9,.004,.12,glide=-.06),180,5200); S['H_bus2']=fin(seq((0,horn(A,.22,9,0,.12)),(.30,horn(A,.22,9,0,.12)),(.60,horn(A,.85,9,.005,.12))),180,5200)
S['H_bus3']=fin(seq(*[(i*.17,horn([[392,494],[466,587],[523,659],[466,587]][i%4],.15,8,0,.08)) for i in range(8)]),220,5200)   # the musical bus horn
S['H_truck1']=fin(horn([196,247,294],1.3,10,.003,.16,glide=-.08),130,3800); S['H_truck2']=fin(seq((0,horn([196,247,294],.35,10,0,.16)),(.5,horn([196,247,294],.9,10,.004,.16))),130,3800)
S['H_car1']=fin(horn([415,523],.42,7),260,5500); S['H_car2']=fin(seq((0,horn([440,554],.13,7)),(.2,horn([440,554],.34,7))),260,5500); S['H_car3']=fin(horn([349,440],.75,7),240,5000)
S['H_cng1']=fin(seq((0,horn([587],.09,9,0,.3)),(.15,horn([587],.09,9,0,.3)),(.30,horn([587],.22,9,0,.3,glide=.04))),420,4200); S['H_cng2']=fin(horn([554],.45,9,.012,.3,glide=.05),420,4200)
S['H_bike1']=fin(seq((0,horn([494],.11,6,0,.1)),(.17,horn([494],.20,6,0,.1))),350,5200); S['H_bike2']=fin(horn([523],.5,6,0,.1),350,5200)
S['H_easy']=fin(seq(*[(i*.21,horn([880,1108],.13,3)) for i in range(3)]),500,6000)
def strike(a=1,s=0): t=t_(1.3); return a*sum(g*np.sin(2*np.pi*f*(1+s)*t+p)*np.exp(-t/d) for f,g,d,p in((2093,.55,.38,0),(2790,.35,.30,1),(4186,.5,.22,2),(5610,.42,.14,.5),(7480,.25,.08,1.7),(9300,.14,.05,.3)))*np.minimum(1,t/.0004)
def bell(n,gap,s=0): return seq(*[(i*gap*(1+R.normal(0,.05)),strike(.7+.3*R.random(),s+R.normal(0,.0015))) for i in range(n)])
S['B_1']=fin(seq((0,bell(7,.052)),(.52,bell(9,.050))),900,12000,.10); S['B_2']=fin(seq((0,strike()),(.19,strike(.85))),900,12000,.10); S['B_3']=fin(seq((0,bell(6,.055,-.09)),(.45,strike(.9,-.09)),(.62,strike(.8,-.09))),900,12000,.10)
# ---------------- people
def step(k): t=t_(.22); f=(78,92,85,70)[k]; x=np.sin(2*np.pi*f*t)*np.exp(-t/.022)*.9+bp(nz(len(t)),300,1400)*np.exp(-t/.018)*.6; m=int(.055*SR); sc=bp(nz(len(t)),1800,6500)*np.exp(-np.abs(t-.075)/.022)*.28; return norm(x+sc,.8)
for k in range(4): S[f'F_{k}']=step(k)
from voice import say
def talk(txt,v,rate,pitch,dist): x,r=say(txt,v,rate,pitch); x=resample_poly(x,SR//50,r//50); x=np.concatenate([x,np.zeros(int(.1*SR))]); x=bp(x,170,4200-dist*2600); x=x/(np.sqrt((x**2).mean())+1e-9); return reverb(x,.35+.4*dist,.18+.35*dist,2600)
T=[('ভাই, আজকে অনেক জ্যাম। কখন পৌঁছাবো বলেন তো?','bn+m3',170,38),('হ্যাঁ হ্যাঁ, আমি রাস্তায় আছি, দশ মিনিট লাগবে।','bn+m7',178,46),('চলেন, চা খাই। তারপর কাজের কথা বলি।','bn+m2',160,34),('আপনার বাসা কোথায়? মিরপুর নাকি?','bn+f2',172,62),('না না, এত দাম হবে না। একশো টাকা দিবো।','bn+f4',182,66),('কালকে খেলা দেখছেন? দারুণ হইছে!','bn+m5',184,42)]
V=[talk(a,v,r,p,.35) for a,v,r,p in T]
for i,x in enumerate(V): S[f'T_{i}']=norm(x,.8)
S['C_0']=norm(talk('মহাখালী! উত্তরা! আসেন আসেন, সিট খালি!','bn+m4',205,60,.15),.9); S['C_1']=norm(talk('চা গরম! গরম চা!','bn+m1',150,40,.2),.9); S['C_2']=norm(talk('এই রিকশা, যাবেন?','bn+f3',170,64,.2),.9); S['C_3']=norm(talk('আম আছে, লিচু আছে, তাজা ফল!','bn+m6',175,48,.2),.9)
def loopify(x,n,f=int(.6*SR)): x=x[:n+f]; y=x[:n].copy(); r=np.linspace(0,1,f); y[:f]=y[:f]*np.sqrt(r)+x[n:n+f]*np.sqrt(1-r); return y
n=int(9*SR); bb=np.zeros(n+SR)
for k in range(34): x=lp(V[k%6][::1],1500); x=resample_poly(x,100,int(100*R.uniform(.86,1.16))); i=R.integers(0,len(bb)); idx=(i+np.arange(len(x)))%len(bb); np.add.at(bb,idx,x*R.uniform(.25,1))
S['L_crowd']=norm(loopify(bb,n),.75)
def caw(): t=t_(.34); u=t/.34; f=820+420*np.sin(np.pi*u)**.6-180*u; ph=2*np.pi*np.cumsum(f)/SR; x=sum(np.sin(ph*k)/k**.6 for k in range(1,8))*(1+.6*np.sign(np.sin(2*np.pi*78*t))); return bp(x+nz(len(t))*.6,700,5200)*np.sin(np.pi*u)**.5
S['K_0']=norm(reverb(seq((0,caw()),(.45,caw()),(.95,caw()*.8)),.8,.4)); S['K_1']=norm(reverb(seq((0,caw()),(.5,caw()*.7)),.8,.45))
n=int(12*SR); amb=np.zeros(n+SR); amb+=lp(nz(len(amb)),130)*1.0+bp(nz(len(amb)),200,700)*.12
for k in range(26): h=S[['H_car1','H_bus1','H_cng1','H_bike1','H_car2','H_truck1','B_1'][k%7]]; h=reverb(lp(h,1100),1.6,.85,1200); i=R.integers(0,len(amb)); idx=(i+np.arange(len(h)))%len(amb); np.add.at(amb,idx,h*R.uniform(.03,.10)*np.std(amb[:SR])*4)
S['L_city']=norm(loopify(amb,n),.8)
n=int(5*SR); rn=hp(nz(n+SR),900)*.5+bp(nz(n+SR),2500,7000)*.5
for k in range(900): i=R.integers(0,n+SR-900); rn[i:i+500]+=bp(nz(500),1200,6000)*np.exp(-np.arange(500)/70)*R.uniform(.5,2.2)
S['L_rain']=norm(loopify(rn,n),.6)
for j in range(2):
    t=t_(5.5); th=lp(nz(len(t)),170-40*j,3)*4*np.exp(-t/1.5)*(1+.8*np.sin(2*np.pi*(1.7+j)*t+j))+bp(nz(len(t)),150,1400)*np.exp(-np.maximum(t-.05,0)/.16)*(t>.05)*1.3; S[f'X_thunder{j}']=norm(reverb(th*np.minimum(1,t/.02),1.6,.4,900))
t=t_(.7); S['X_air']=norm(hp(nz(len(t)),1800)*np.exp(-t/.14)*np.minimum(1,t/.01)+bp(nz(len(t)),500,2000)*np.exp(-t/.05)*.4,.7)
# ---------------- one sprite; loops carry a lead-in and tail so mp3 padding is never audible
M={};out=[];pos=0; gap=np.zeros(int(.12*SR))
for k,x in S.items():
    if k[0]=='L': p=int(.15*SR); x3=np.concatenate([x[-p:],x,x[:p]]); M[k]=[(pos+p)/SR,len(x)/SR]; y=x3
    else: M[k]=[pos/SR,len(x)/SR]; y=x
    out+=[y,gap]; pos+=len(y)+len(gap)
z=np.concatenate(out); wavfile.write('out/sfx.wav',SR,(np.clip(z,-1,1)*32000).astype(np.int16)); subprocess.run(['ffmpeg','-y','-loglevel','error','-i','out/sfx.wav','-ac','1','-b:a','112k','web/sfx.mp3']); json.dump(M,open('web/sfx.json','w')); print(len(S),'sounds',round(pos/SR,1),'s')
# self-check: level, pitch and seam of each sound
for k,x in S.items():
    X=np.abs(np.fft.rfft(x*np.hanning(len(x)))); f=np.fft.rfftfreq(len(x),1/SR); c=(f*X).sum()/X.sum(); print(f"{k}:{len(x)/SR:.2f}s rms{np.sqrt((x**2).mean()):.2f} pk{f[X[1:].argmax()+1]:.0f} c{c:.0f}"+(f" seam{abs(x[0]-x[-1])/(np.abs(np.diff(x)).max()+1e-9):.2f}" if k[0]=='L' else ''),end=' | ')
