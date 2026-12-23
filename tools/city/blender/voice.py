import ctypes, numpy as np, os
B=os.path.abspath('../hum/espk/espeakng_loader'); E=ctypes.CDLL(B+'/libespeak-ng.so.1'); buf=[]
CB=ctypes.CFUNCTYPE(ctypes.c_int,ctypes.POINTER(ctypes.c_short),ctypes.c_int,ctypes.c_void_p)
def cb(w,n,e):
    if w and n>0: buf.append(np.ctypeslib.as_array(w,(n,)).copy())
    return 0
_cb=CB(cb); SRV=E.espeak_Initialize(1,0,B.encode(),0); E.espeak_SetSynthCallback(_cb)
def say(t,voice='bn+m3',rate=165,pitch=45,rng=55):
    buf.clear(); r=E.espeak_SetVoiceByName(voice.encode()); E.espeak_SetParameter(1,rate,0); E.espeak_SetParameter(3,pitch,0); E.espeak_SetParameter(4,rng,0); b=t.encode(); E.espeak_Synth(b,len(b)+1,0,0,0,1,None,None); E.espeak_Synchronize(); return (np.concatenate(buf).astype(float)/32768 if buf else np.zeros(10)),SRV
