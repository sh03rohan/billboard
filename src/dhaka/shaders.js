// One small lighting model shared by every surface of the city: sun with a static shadow map, sky and ground
// light with baked occlusion, a captured reflection cube, street lamps from a texture, fog, film-like tone curve.
export const LIGHT = /* glsl */ `
precision highp float; precision highp sampler2DShadow;
uniform vec3 uSunDir, uSunCol, uSky, uGnd, uFogC; uniform float uFogD, uNight, uDay, uExp, uRaw, uWet, uFlash; uniform samplerCube uCube; uniform sampler2D uLampT, uGrime; uniform sampler2DShadow uSh; uniform mat4 uShM; uniform float uShT;
float sunShadow(vec3 P, vec3 N){ vec4 q=uShM*vec4(P+N*.09,1.); if(q.x<0.||q.x>1.||q.y<0.||q.y>1.||q.z>1.) return 1.; vec3 c=q.xyz; c.z-=.0006; float e=uShT; return .5*(texture(uSh,c+vec3(-e,-.5*e,0.))+texture(uSh,c+vec3(e,.5*e,0.))); }
vec3 cityLight(vec3 p, vec3 n){
  float w=clamp(1.-p.y/9.,0.,1.); vec3 s=vec3(1.,.60,.28)*50.*texture2D(uLampT,(p.xz+n.xz*1.5+70.)/140.).r*mix(.38*w,1.,max(n.y,0.));
  float sd=p.x<0.?p.z-5.:(p.z<0.?p.x-5.:length(p.xz)-5.); vec2 g=p.x<0.?vec2(0.,1.):(p.z<0.?vec2(1.,0.):normalize(p.xz));
  s+=vec3(1.,.74,.46)*4.6*smoothstep(7.,2.,p.y)*exp(-max(sd,0.)*.30)*(max(dot(n.xz,-g),0.)+max(n.y,0.)*.55)*step(-.3,sd)*step(-24.,min(p.x,p.z));
  vec3 L=vec3(4.6,18.,4.6)-p; float d2=dot(L,L); L/=sqrt(d2); s+=vec3(.95,.55,.70)*170.*max(dot(n,L),0.)*max(dot(-L,vec3(.66,-.25,.66)),0.)/(d2+60.);
  return s*uNight; }
uniform highp sampler3D uLut;
vec3 tone(vec3 c){ if(uRaw>.5) return c; return texture(uLut,clamp((log2(max(c*uExp,1e-10))+12.47393)/16.5,0.,1.)*.975+.0125).rgb; } // table: see toneTable()
vec3 fogged(vec3 c, vec3 P){ float d=distance(P,cameraPosition)*uFogD; return mix(uFogC,c,exp(-d*d)); }
vec3 shade(vec3 P, vec3 N, vec3 alb, float rough, float metal, float ao, float clear){
  vec3 V=normalize(cameraPosition-P); float nl=dot(N,uSunDir), nv=max(dot(N,V),.02); vec3 dif=alb*(1.-metal), f0=mix(vec3(.04),alb,metal), o=vec3(0.);
  if(nl>0.){ float s=sunShadow(P,N)*mix(.55,1.,smoothstep(0.,.45,ao)); if(s>0.){ vec3 H=normalize(V+uSunDir); float a=max(rough*rough,.012),a2=a*a,nh=max(dot(N,H),0.),q=nh*nh*(a2-1.)+1.; float sp=a2/(q*q*3.1416)*.25/max(.12,max(nl,nv)); o+=uSunCol*nl*s*(dif*.3183+f0*min(sp,12.)+clear*min(.05/(pow(1.0002-nh*nh,2.)*900.+.02),1.5)); } }
  vec3 mb=max(vec3(ao),((ao*(2.0404*alb-.3324)+(-4.7951*alb+.6417))*ao+(2.7552*alb+.6903))*ao); o+=dif*.3183*mix(uGnd,uSky,N.y*.5+.5)*mb;
  vec3 R=reflect(-V,N); float fr=pow(1.-nv,5.); vec3 F=f0+(max(vec3(1.-rough),f0)-f0)*fr; float so=smoothstep(-.1,.8,ao); vec3 e=textureLod(uCube,vec3(-R.x,R.y,R.z),rough*6.).rgb; o+=e*F*so*(1.-.45*rough);
  if(clear>0.) o+=textureLod(uCube,vec3(-R.x,R.y,R.z),.6).rgb*(.04+.96*fr)*clear*so;
  if(uNight>.01) o+=dif*.55*cityLight(P,N)*mix(.35,1.,ao); return o; }
`
export const WORLD_V = (ground) => /* glsl */ `
attribute vec4 position; attribute vec3 normal; attribute vec4 aX, aD; varying vec3 vP, vN; varying vec4 vC; varying float vAo; flat varying vec3 vD; ${ground ? '' : 'varying vec3 vAmb, vSun; varying vec2 vUv;'}
${ground ? '' : LIGHT.replace('precision highp float;', '')}
void main(){ vec4 w=modelMatrix*vec4(position.xyz,1.); vP=w.xyz; vN=normal; vC=aX; vAo=position.w; vD=aD.xyz; gl_Position=projectionMatrix*viewMatrix*w;
${ground ? '' : `vec3 N=normalize(normal), an=abs(N); float ao=vAo; vSun=uSunCol*max(dot(N,uSunDir),0.)*.3183*mix(.55,1.,smoothstep(0.,.45,ao)); vAmb=.3183*mix(uGnd,uSky,N.y*.5+.5)*(ao*.75+.25*ao*ao+.06); if(uNight>.01) vAmb+=.55*cityLight(vP,N)*mix(.35,1.,ao);
  if(an.y>.7) vUv=vP.xz; else if(vP.x>0.&&vP.z>0.&&vP.x<7.&&vP.z<7.) vUv=vec2((1.5708-atan(vP.z,vP.x))*5.6,vP.y); else vUv=an.x>an.z?vec2(8.8-vP.z,vP.y):vP.xy;`} }`
const SURF = `uniform mediump sampler2DArray uSurf, uSurfN; const float SZ[9]=float[9](2.4,2.4,3.2,3.,4.,1.2,4.,3.,1.1);`
export const WORLD_F = (hi) => /* glsl */ `${SURF} uniform float uBump, uSig[6]; varying vec3 vP, vN, vAmb, vSun; varying vec2 vUv; varying vec4 vC; varying float vAo; flat varying vec3 vD;
void main(){ vec3 alb=vC.rgb*vC.rgb; int kind=int(vD.y+.5), lay=int(vD.x+.5);
  if(kind>4){ gl_FragColor=vec4(tone(kind==5?alb*mix(.4,6.,uNight):alb*uSig[int(vD.z+.5)]),1.); return; }
  float rough=vC.a, metal=vD.z/255., wall=1.-abs(vN.y); vec3 sun=vSun;
  if(lay<9){ float s=SZ[lay]; vec3 q=vec3(vUv.x/s,-vUv.y/s,float(lay)); vec3 t=texture(uSurf,q).rgb; alb*=t*(t*(t*.3053+.6822)+.0125);
    ${hi ? 'if(uBump>0.&&wall>.3&&dot(sun,sun)>1e-4&&distance(vP,cameraPosition)<45.){ vec3 n=texture(uSurfN,q).rgb*2.-1.; vec3 N=normalize(vN), T=normalize(vec3(N.z,0.,-N.x)), B=normalize(N+(T*n.x+vec3(0.,n.y,0.))*uBump); sun*=max(dot(B,uSunDir),0.)/max(dot(N,uSunDir),.08); }' : ''} }
  if(kind==1){ vec3 g=texture2D(uGrime,vec2(vUv.x/13.,vP.y/26.)).rgb; alb*=mix(1.,.62+.60*g.r,.65*wall)*(.86+.28*g.b)*mix(vec3(1.),vec3(.66,.63,.59),(1.-smoothstep(0.,2.6,vP.y-g.g*1.6))*.75)*mix(vec3(.74,.72,.69),vec3(1.),smoothstep(.05,.6,vAo)); }
  else if(kind==4) alb=mix(alb,vec3(.68,.62,.51),step(.5,fract((abs(vN.x)>abs(vN.z)?vP.z:vP.x)*1.55)));
  vec3 o=vAmb; if(dot(sun,sun)>1e-5) o+=sun*sunShadow(vP,vN); o*=alb*(1.-metal*.7);
  if(rough<.7){ vec3 V=normalize(cameraPosition-vP), N=normalize(vN); vec3 R=reflect(-V,N); o+=mix(uGnd,uSky,R.y*.5+.5)*.3183*mix(vec3(.04),alb,metal)*(1.-rough)*vAo*(1.+6.*pow(1.-max(dot(N,V),0.),5.)); }
  gl_FragColor=vec4(tone(fogged(o,vP)),1.); }`
export const GROUND_F = /* glsl */ `${SURF} uniform sampler2D uGAO; uniform float uBump; varying vec3 vP, vN; varying vec4 vC; varying float vAo; flat varying vec3 vD;
void main(){ vec3 N=normalize(vN), alb=vC.rgb*vC.rgb; float rough=vC.a; int kind=int(vD.y+.5), lay=int(vD.x+.5); vec2 uv=abs(N.y)>.7?vP.xz:vec2(vP.x+vP.z,vP.y);
  if(lay<9){ float s=SZ[lay]; vec3 q=vec3(uv.x/s,-uv.y/s,float(lay)); vec3 t=texture(uSurf,q).rgb; alb*=t*(t*(t*.3053+.6822)+.0125); if(uBump>0.&&distance(vP,cameraPosition)<60.){ vec3 n=texture(uSurfN,q).rgb*2.-1.; N=normalize(N+vec3(n.x,0.,-n.y)*uBump*.55); } }
  vec2 gu=(vP.xz+64.)/128., e=smoothstep(vec2(.5),vec2(.46),abs(gu-.5)); float ao=mix(.8,texture2D(uGAO,gu).r,e.x*e.y); vec3 g=texture2D(uGrime,vP.xz/37.).rgb, h=texture2D(uGrime,vP.zx/11.+.37).rgb;
  if(kind==3){ float w=texture2D(uGrime,vP.xz/2.3).g*.6+h.b*.4, k=smoothstep(.36,.47,w); alb=mix(alb*.35,vC.rgb*vC.rgb*1.9*(.8+.4*w),k); }
  alb*=(.66+.62*g.b)*(.86+.28*h.g)*mix(vec3(.62,.58,.54),vec3(1.),smoothstep(.2,.85,ao)); rough=clamp(rough-.30*smoothstep(.52,.72,g.g)-.12*(h.b-.5),.22,1.); float pud=smoothstep(.50,.66,g.b*.6+h.g*.4); rough=mix(rough,mix(.34,.05,pud),uWet); alb*=1.-uWet*mix(.38,.58,pud);
  gl_FragColor=vec4(tone(fogged(shade(vP,N,alb,rough,vD.z/255.,ao,0.),vP)),1.); }`
// windows: a real room is traced behind each pane; far away it fades to a flat lit or dark pane
export const GLASS_V = /* glsl */ `
attribute vec4 position; attribute vec3 normal; attribute vec2 aX; attribute vec4 aD; varying vec3 vP, vN; varying vec2 vU; flat varying vec4 vR; void main(){ vec4 w=modelMatrix*vec4(position.xyz,1.); vP=w.xyz; vN=normal; vU=aX*16.; vR=aD; gl_Position=projectionMatrix*viewMatrix*w; }`
export const GLASS_F = (room) => /* glsl */ `
uniform float uLit; varying vec3 vP, vN; varying vec2 vU; flat varying vec4 vR; float h1(float n){ return fract(sin(n*127.1)*43758.5453); } float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
void main(){ vec3 N=normalize(vN), V=normalize(vP-cameraPosition), Tn=normalize(cross(vec3(0.,1.,0.),N)); float W=vR.x/20., H=vR.y/20., rnd=vR.z/255., kind=vR.w, dist=distance(vP,cameraPosition); bool shop=kind>1.5, resi=kind>.5&&!shop; float r1=h1(rnd*91.+1.),r2=h1(rnd*57.+3.),r3=h1(rnd*33.+7.),r4=h1(rnd*71.+9.);
  float lit=shop?1.:step(1.-uLit*(resi?.95:1.1),r1); vec3 warm=mix(vec3(1.,.72,.42),vec3(.86,.93,1.),step(.62,r4)*(resi?.35:1.)); if(shop) warm=vec3(1.,.80,.56); vec3 inside;
  float blind=!shop&&r2>.45?r3*r3*.95:0.; float sl=resi?1.:(.62+.38*smoothstep(0.,.5,fract(vU.y*17.))*smoothstep(60.,25.,dist)+.2*smoothstep(25.,60.,dist));
  if(!shop&&vU.y/H>1.-blind) inside=mix(vec3(.80,.76,.67),vec3(.55,.52,.48),r4)*sl*(uDay*.40+warm*lit*.42*(.5+uNight*.5));
  else if(${room ? 'dist>85.' : 'dist>40.'}){ inside=(shop?vec3(.42,.34,.27):vec3(.34,.29,.23))*(warm*lit*(shop?1.:1.25)+vec3(.8,.9,1.)*uDay*.12); }
  else { vec3 d=vec3(dot(V,Tn),V.y,max(-dot(V,N),.02)), o=vec3(vU,0.); float dep=shop?5.5:(resi?3.6:6.), e=shop?0.:.55, x0=-e,x1=W+e,y0=shop?0.:-.8,y1=shop?H:H+.75; vec2 a=vec2(((d.x>0.?x1:x0)-o.x)/(abs(d.x)<1e-4?1e-4:d.x),((d.y>0.?y1:y0)-o.y)/(abs(d.y)<1e-4?1e-4:d.y)); float t=min(min(a.x,a.y),dep/d.z); vec3 q=o+d*t, c; float L=1.;
    vec3 wc=mix(vec3(.62,.54,.43),mix(vec3(.45,.50,.52),vec3(.66,.60,.52),r2),r3); if(shop) wc=mix(vec3(.72,.66,.56),vec3(.30,.26,.23),step(.6,r2));
    if(t==a.y){ if(d.y>0.){ c=vec3(.75); vec2 g=abs(fract(vec2(q.x/1.3,q.z/1.6))-.5); L=1.+(shop?3.4:4.6)*step(max(g.x*.55,g.y),.10)*lit; } else c=shop?vec3(.34,.27,.20):vec3(.16,.13,.11); }
    else { c=wc*(t==a.x?.85:1.); if(shop&&q.y<2.7){ float w=t==a.x?q.z:q.x; vec2 id=vec2(floor(w*6.),floor(q.y*2.2)); c=mix(vec3(.13,.10,.08),mix(vec3(.75,.45,.25),.2+.7*vec3(h2(id),h2(id+5.),h2(id+9.)),.6),step(.12,fract(q.y*2.2))*step(fract(q.y*2.2),.40+.5*h2(id+2.))*step(.08,fract(w*6.))); } else if(!shop) c*=1.-.48*step(q.y,.7+.5*step(.5,h1(floor(q.x*1.6)+rnd*9.))); }
    inside=c*(warm*lit*L*mix(.85,1.15,uNight)*(shop?.95:.72)/(1.+q.z*.16)+vec3(.80,.90,1.)*uDay*.55*exp(-q.z*.55));
    if(resi&&r3>.45){ float cu=min(vU.x,W-vU.x)/W; if(cu<.10+.20*r1) inside=mix(vec3(.72,.66,.58),vec3(.48,.30,.28),step(.7,r4))*(.72+.28*sin(vU.x*46.))*(uDay*.36+warm*lit*.40); } }
  vec2 id=vec2(rnd*61.,floor(vU.x/max(W*.334,.1))); vec3 n2=normalize(N+Tn*(h2(id)-.5)*.034+vec3(0.,1.,0.)*(h2(id+7.)-.5)*.026), R=reflect(V,n2); float nv=max(-dot(V,N),0.), F=(shop?.05:.13)+(shop?.80:.87)*pow(1.-nv,5.), dirt=texture2D(uGrime,vec2(vU.x*.3+rnd,vU.y*.22)).r;
  gl_FragColor=vec4(tone(fogged(inside*(.86-.18*dirt)*(1.-F)+textureLod(uCube,vec3(-R.x,R.y,R.z),1.2).rgb*F*vec3(.94,1.,.99)+vec3(.5,.47,.42)*dirt*dirt*.045*uDay,vP)),1.); }`
// moving things: vehicles, wheels, trees. INST = instanced; the matrix places quantised geometry
export const OBJ_V = (atlas) => /* glsl */ `
attribute vec4 position; attribute vec3 normal; attribute ${atlas ? 'vec2' : 'vec4'} aX; attribute vec4 aD; attribute vec3 iCol, iCol2; uniform vec3 uC, uE; varying vec3 vP, vN, vL, vLN; varying ${atlas ? 'vec2' : 'vec4'} vC; varying float vAo; flat varying vec3 vD; varying vec3 vI;
void main(){ vL=position.xyz*uE+uC; vLN=normal; vec4 w=instanceMatrix*vec4(vL,1.); vP=w.xyz; vN=normalize(mat3(instanceMatrix)*normal); vC=aX; vAo=position.w; vD=aD.xyz; vI=aD.y>8.5?iCol2:(aD.y>6.5?iCol:vec3(1.)); gl_Position=projectionMatrix*viewMatrix*w; }`
export const OBJ_F = (car, arches) => /* glsl */ `
uniform float uSig[6]; ${car ? 'uniform vec4 uDoorA, uDoorB;' : ''} varying vec3 vP, vN, vL, vLN, vI; varying vec4 vC; varying float vAo; flat varying vec3 vD;
void main(){ int kind=int(vD.y+.5); ${arches.map(([x, y, r]) => `if(kind==7&&abs(vL.z)>.3&&length(vL.xy-vec2(${x.toFixed(3)},${y.toFixed(3)}))<${r.toFixed(3)}) discard;`).join('')}
  vec3 N=normalize(vN), alb=vC.rgb*vC.rgb*vI; if(!gl_FrontFacing) N=-N; float rough=vC.a, clear=0.;
  if(kind==7){ vec3 g=texture2D(uGrime,vL.xy*vec2(.21,.33)+.1).rgb; alb*=mix(vec3(1.),vec3(.70,.64,.56),smoothstep(1.,.25,vL.y+g.g*.4)*.7)*(.88+.20*g.b); clear=.4; }
  ${car ? `if(kind==8){ clear=1.; vec2 k=vL.xy; float sd=step(.55,abs(normalize(vLN).z)), w=max(.0042,fwidth(k.x)*.7), v=max(.0042,fwidth(k.y)*.7), xa=uDoorA.x+uDoorA.y*smoothstep(.60,.95,k.y), rr=uDoorB.w+.155, h=k.y-uDoorB.w, xc=max(uDoorA.w,uDoorB.z+sqrt(max(rr*rr-h*h,0.))), g=max(max(1.-smoothstep(w*.5,w*1.6,abs(k.x-xa)),1.-smoothstep(w*.5,w*1.6,abs(k.x-uDoorA.z))),1.-smoothstep(w*.5,w*1.6,abs(k.x-xc)))*step(uDoorB.x,k.y)*step(k.y,uDoorB.y); g=max(g,(1.-smoothstep(v*.5,v*1.6,abs(k.y-uDoorB.x)))*step(xc,k.x)*step(k.x,xa)); alb*=(1.-.80*g*sd)*mix(.68,1.,smoothstep(.20,.52,k.y)); }` : ''}
  gl_FragColor=vec4(tone(fogged(shade(vP,N,alb,rough,vD.z/255.,vAo,clear),vP)),1.); }`
export const ATLAS_V = (inst) => inst ? OBJ_V(true) : /* glsl */ `
attribute vec4 position; attribute vec3 normal; attribute vec2 aX; attribute vec4 aD; varying vec3 vP, vN; varying vec2 vC; varying float vAo; flat varying vec3 vD; void main(){ vec4 w=modelMatrix*vec4(position.xyz,1.); vP=w.xyz; vN=normal; vC=aX; vAo=position.w; vD=aD.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`
export const ATLAS_F = /* glsl */ `
uniform sampler2D uSigns, uDk, uLeaf; uniform float uLamp; varying vec3 vP, vN; varying vec2 vC; varying float vAo; flat varying vec3 vD;
void main(){ int s=int(vD.x+.5); vec2 q=vC, u=vec2(q.x,q.y); vec3 N=normalize(vN), c; float rough=.6;
  if(s<2){ c=texture2D(uSigns,u).rgb; gl_FragColor=vec4(tone(fogged(c*(s==1?mix(1.2,2.2,uNight):mix(.62,.95,uNight)),vP)),1.); return; }
  if(s==2){ vec4 t=texture2D(uDk,u); if(t.a<.5) discard; c=t.rgb; }
  else if(s==3){ vec4 t=texture2D(uLeaf,u); if(t.a<.42) discard; c=t.rgb*vec3(.74,.80,.50); N=normalize(vN); }
  else if(s==6){ q.y=1.-q.y; c=vec3(.34,.012,.014)*(.75+.35*step(.5,fract(q.y*9.))); c=mix(c,vec3(.55,.20,.02),step(.80,q.x)*step(.5,q.y)); c=mix(c,vec3(.6),step(.80,q.x)*step(q.y,.42)); float e=min(min(q.x,1.-q.x)*1.6,min(q.y,1.-q.y)); c=mix(vec3(.02),c,smoothstep(.03,.07,e)); rough=.14; gl_FragColor=vec4(tone(fogged(shade(vP,N,c,rough,0.,vAo,0.)+vec3(1.,.02,.015)*uLamp*1.6,vP)),1.); return; }
  else { if(s==4){ float a=length((q-vec2(.30,.5))*vec2(2.1,1.)),b=length((q-vec2(.70,.5))*vec2(2.1,1.)),l=min(a,b); c=mix(vec3(.036),vec3(.80,.83,.88)*(.65+.35*cos(l*46.)),1.-smoothstep(.36,.40,l)); c=mix(c,vec3(.97),1.-smoothstep(.13,.16,l)); float e=min(min(q.x,1.-q.x)*2.,min(q.y,1.-q.y)); c=mix(vec3(.64),c,smoothstep(.02,.05,e)); } else { float l=length(q-.5)*2.; c=mix(vec3(.80)*(.72+.28*cos(l*30.)),vec3(.98),1.-smoothstep(.24,.30,l))*(1.-.6*smoothstep(.86,.98,l)); } gl_FragColor=vec4(tone(fogged(shade(vP,N,c,.1,.2,vAo,0.)+vec3(1.,.93,.80)*uLamp*4.,vP)),1.); return; }
  gl_FragColor=vec4(tone(fogged(shade(vP,N,c,rough,0.,vAo,0.),vP)),1.); }`
export const PANE_F = /* glsl */ `varying vec3 vP, vN, vL, vLN, vI; varying vec4 vC; varying float vAo; flat varying vec3 vD; void main(){ vec3 N=normalize(vN), V=normalize(vP-cameraPosition); if(dot(N,V)>0.) N=-N; vec3 R=reflect(V,N); float f=.05+.95*pow(1.-max(-dot(V,N),0.),5.); vec3 e=textureLod(uCube,vec3(-R.x,R.y,R.z),.8).rgb*f; float a=vD.x>.5?.58:.34; vec3 c=vec3(.004,.006,.008)*(uDay+.2)*a+e; gl_FragColor=vec4(tone(fogged(c,vP)),max(a,min(1.,f*1.5))); }`
// people: skinned on the GPU from a small texture of poses
export const FOLK_V = /* glsl */ `
attribute vec4 position; attribute vec3 normal; attribute vec4 aB, iClip; attribute vec3 iTop, iBot, iSkin; uniform highp sampler2D uBones; varying vec3 vP, vN, vPC;
mat4 bone(float b,float r){ int x=int(b+.5)*3,y=int(r+.5); vec4 p=texelFetch(uBones,ivec2(x,y),0),q=texelFetch(uBones,ivec2(x+1,y),0),s=texelFetch(uBones,ivec2(x+2,y),0); return mat4(p.x,q.x,s.x,0.,p.y,q.y,s.y,0.,p.z,q.z,s.z,0.,p.w,q.w,s.w,1.); }
void main(){ float f=fract(iClip.z)*iClip.y,a=floor(f),n=mod(a+1.,iClip.y),t=f-a,w=aB.z/255.; float r0=iClip.x+a,r1=iClip.x+n; mat4 M=(bone(aB.x,r0)*w+(w<.99?bone(aB.y,r0)*(1.-w):mat4(0.)))*(1.-t)+(bone(aB.x,r1)*w+(w<.99?bone(aB.y,r1)*(1.-w):mat4(0.)))*t;
  vec4 p=instanceMatrix*(M*vec4(position.xyz*4.095875,1.)); vP=p.xyz; vN=normalize(mat3(instanceMatrix)*(mat3(M)*normal)); int k=int(aB.w+.5); vPC=k==0||k==9?iSkin:(k==1||k==10?vec3(.012,.010,.009):(k==2?iTop:(k==3?iBot:(k==4?vec3(.022,.018,.016):(k==5?vec3(.62,.58,.54):(k==6?vec3(.02,.012,.008):(k==7?iSkin*vec3(.92,.62,.60):mix(iBot,iTop,.35)))))))); if(k==9) vPC*=.32; gl_Position=projectionMatrix*viewMatrix*p; }`
export const FOLK_F = /* glsl */ `varying vec3 vP, vN, vPC; void main(){ vec3 N=normalize(vN); gl_FragColor=vec4(tone(fogged(shade(vP,N,vPC,.8,0.,.72+.28*max(0.,N.y*.5+.5),0.),vP)),1.); }`
export const SKY_V = 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }'
export const SKY_F = 'uniform sampler2D a,b,n; uniform vec3 w,k,haze; uniform float rot,grey; varying vec3 d; void main(){ vec3 v=normalize(d); float el=asin(clamp(v.y,-1.,1.)); vec2 u=vec2(atan(v.z,v.x)/6.2831853+.5+rot, 1.-min(.998,(.5-el/3.14159265)*1024./560.)); vec3 x=texture2D(a,u).rgb,y=texture2D(b,u).rgb,z=texture2D(n,u).rgb; vec3 c=(x*x*w.x*k.x+y*y*w.y*k.y+z*z*w.z*k.z)*9.; float l=dot(c,vec3(.3,.55,.15)); c=mix(c,mix(vec3(l)*vec3(.95,.98,1.04),haze,.55*(1.-clamp(v.y*1.5,0.,1.)))*.9,grey)+vec3(.75,.8,1.)*uFlash; gl_FragColor=vec4(tone(c),1.); }'

/** The tone curve as a 40x40x40 table: AgX (Troy Sobotka's fit) plus the city's contrast grade, output ready for the screen. */
export function toneTable(n = 40) {
  const m = (M, v) => [0, 1, 2].map((r) => M[r] * v[0] + M[3 + r] * v[1] + M[6 + r] * v[2]), A = [0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956], B = [0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859], C = [1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364067950405], E = [1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187]
  const cl = (x) => Math.min(1, Math.max(0, x)), d = new Uint8Array(n ** 3 * 4), lin = Array.from({ length: n }, (_, i) => 2 ** ((i / (n - 1)) * 16.5 - 12.47393)); let p = 0
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    let c = m(B, m(A, [lin[r], lin[g], lin[b]])).map((x) => cl((Math.log2(Math.max(x, 1e-10)) + 12.47393) / 16.5)).map((x) => 15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x * x + 0.1191 * x - 0.00232)
    c = m(E, m(C, c).map((x) => Math.max(0, x) ** 2.2)).map(cl).map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], w = cl((l - 0.1) / 0.7), k = w * w * (3 - 2 * w), T = [[-0.006, 0.012], [0, 0.003], [0.014, -0.01]]
    c.forEach((x, i) => { x = cl(l + (x - l) * 1.22); x += (x * x * (3 - 2 * x) - x) * 0.55 + T[i][0] + (T[i][1] - T[i][0]) * k; d[p + i] = Math.round(cl(x) * 255) }); d[p + 3] = 255; p += 4 }
  return d
}
