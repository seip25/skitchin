"""Corrige el trazado de src/data/cerro.json: Grecia sigue derecho hasta Suiza (antes doblaba en Inglaterra) y de ahí la rambla
hasta el Parque Vaz Ferreira, donde ahora está la meta. No descarga nada: vuelve a proyectar los datos ya convertidos.
Uso: python tools/cerro_rambla.py original.json salida.json"""
import json,base64,math,random,sys,numpy as np
LEN=4600; AHEAD=620; BACK=200; EDGE=15.1; DS=2
src,dst=sys.argv[1:3]; d=json.load(open(src,encoding='utf8')); b=base64.b64decode; i16=lambda x:np.frombuffer(b(x),'<i2'); enc=lambda a:base64.b64encode(np.asarray(a).tobytes()).decode()
if d['len']==LEN: sys.exit('ya estaba corregido')
def integrate(H):
    h=[H[0]/5000]; p=[np.array([0.,200.])]
    for i in range((len(H)-1)*4-1):
        j=(i+1)//4; f=(i+1)/4-j; hh=(H[j]+(H[j+1]-H[j])*f)/5000; h.append(hh); p.append(p[-1]+np.array([math.sin(hh),-math.cos(hh)])*DS)
    return np.array(p),np.array(h)
def frame(P,h,p):
    p=np.atleast_2d(p); i=np.concatenate([((c[:,None,0]-P[None,:,0])**2+(c[:,None,1]-P[None,:,1])**2).argmin(1) for c in np.array_split(p,max(1,len(p)//400))]); e=p-P[i]; a=h[i]
    return -BACK+i*DS+e[:,0]*np.sin(a)-e[:,1]*np.cos(a),e[:,0]*np.cos(a)+e[:,1]*np.sin(a),i
def world(P,h,s,l):
    f=(s+BACK)/DS; i=min(int(f),len(P)-2); t=f-i; return P[i]+(P[i+1]-P[i])*t+np.array([math.cos(h[i]),math.sin(h[i])])*l
H0=i16(d['h']).astype(int); P0,h0=integrate(H0); at=lambda s:int((s+BACK)/DS)
# --- eje nuevo: Grecia derecho, esquina de Suiza y rambla
K=(3232+BACK)//8; via=[P0[at(s)] for s in range(3200,3233,8)]+[np.array([-2633.,-1240.5]),np.array([-2611.,-1660.]),np.array([-2607.,-1745.])]+[P0[at(s)] for s in range(4012,5500,8)]
T=[]
for a,c in zip(via,via[1:]): n=max(1,int(np.hypot(*(c-a))/2)); T+=[a+(c-a)*k/n for k in range(n)]
T=np.array(T); w=np.exp(-.5*(np.arange(-14,15)/6)**2); w/=w.sum(); T=np.stack([np.convolve(np.pad(T[:,k],14,'edge'),w,'valid') for k in(0,1)],1)
H=list(H0[:K+1]); p=P0[at(K*8-BACK)].copy(); near=0
while len(H)*8<BACK+LEN+AHEAD+200:
    w0=max(0,near-5); near=w0+int(((T[w0:w0+60]-p)**2).sum(1).argmin()); a0=H[-1]/5000; q=T[min(len(T)-1,near+13)]
    dv=(math.atan2(q[0]-p[0],-(q[1]-p[1]))-a0+math.pi)%(2*math.pi)-math.pi; H.append(round((a0+max(-8/46,min(8/46,dv*.55)))*5000)); a1=H[-1]/5000
    for j in(1,2,3,4): hh=a0+(a1-a0)*j/4; p=p+np.array([math.sin(hh)*2,-math.cos(hh)*2])
H=np.array(H); P,h=integrate(H); d['h']=enc(H.astype('<i2')); d['len']=LEN; END=LEN+AHEAD
toNew=lambda s,l=0:tuple(float(x[0]) for x in frame(P,h,world(P0,h0,s,l))[:2])
# --- edificios
rec=np.frombuffer(b(d['b']),dtype=[('s','<u2'),('l','<i2'),('h','<u2'),('w','u1'),('d','u1'),('y','i1'),('k','u1')]); sd=d.get('sdiv',10); out=[]
for r in rec:
    s,l,wu,wv,y=r['s']/sd-300,r['l']/20,r['w']/2,r['d']/2,r['y']/127*math.pi/2
    if s>3180:
        q=world(P0,h0,s,l); A=h0[min(at(s),len(h0)-1)]+y; S,L,i=frame(P,h,q); s,l=float(S[0]),float(L[0]); y=(A-h[i[0]]+math.pi/2)%math.pi-math.pi/2
        if abs(y)>math.pi/4: wu,wv=wv,wu; y-=math.copysign(math.pi/2,y)
        if abs(y)<.12 and abs(l)<60: y=0
        e=abs(math.sin(y))*wv/2+abs(math.cos(y))*wu/2
        if s>END or abs(l)>128 or abs(l)<8: continue
        if abs(l)-e<EDGE:
            f=abs(l)+wu/2
            if y==0 and f-EDGE>5: wu=f-EDGE; l=math.copysign(EDGE+wu/2,l)
            else: l=math.copysign(EDGE+e,l)
        if l<0 and 3376<s<3960: continue                # plaza y costa de Suiza
        if l<0 and 3960<=s<4040 and l>-34: continue     # vereda ancha de la playa
        if l<-62 and 3218<s<3376: continue              # Estadio Olímpico
        if l>0 and s>4030 and l<20: continue
    out.append((s,l,r['h'],wu,wv,y,r['k']))
out.sort(key=lambda r:r[0]); sd=10 if END+300<6500 else 5; d['sdiv']=sd; q=np.zeros(len(out),rec.dtype)
for i,(s,l,hh,wu,wv,y,k) in enumerate(out): q[i]=(round((s+300)*sd),round(l*20),hh,round(wu*2),round(wv*2),round(y/(math.pi/2)*127),k)
d['b']=enc(q)
# --- calles: las de siempre lejos del cambio; se recorta lo que pisa la avenida nueva y se agrega el tramo que antes era pista
raw=i16(d['st']); st=[]; o=0
while o<len(raw): n=int(raw[o]); st.append((int(raw[o+1]),raw[o+2:o+2+n*2].reshape(-1,2)/5)); o+=2+n*2
st.append((37,np.array([P0[at(s)] for s in range(3300,3872,6)]))); keep=[]
for half,p in st:
    S,L,_=frame(P0,h0,p)
    if half!=37 or len(p)<60:
        if S.max()<3190: keep.append((half,p)); continue
    pts=[]
    for a,c in zip(p,p[1:]): n=max(1,int(np.hypot(*(c-a))/6)); pts+=[a+(c-a)*k/n for k in range(n)]
    pts=np.array(pts+[p[-1]]); S,L,_=frame(P,h,pts); g=np.gradient(L) if len(L)>1 else L*0; run=[]
    for q_,s,l,dl in zip(pts,S,L,g):
        if abs(l)>(19 if abs(dl)<2.2 else 9.8) and abs(l)<150 and s<END: run.append(q_)
        else:
            if len(run)>1: keep.append((half,np.array(run)))
            run=[]
    if len(run)>1: keep.append((half,np.array(run)))
def slim(p): # sin puntos alineados
    r=[p[0]]
    for a,c in zip(p[1:-1],p[2:]):
        u=a-r[-1]; v=c-r[-1]
        if abs(u[0]*v[1]-u[1]*v[0])/(np.hypot(*v)+1e-6)>.4: r.append(a)
    return np.array(r+[p[-1]])
d['st']=enc(np.concatenate([np.concatenate([[len(g),half],np.round(g*5).ravel()]) for half,g in((a,slim(c)) for a,c in keep)]).astype('<i2'))
# --- esquinas y cebras
new=[('Inglaterra',toNew(3262)[0]),('México',toNew(3262)[0]+97),('Suiza',float(frame(P,h,np.array([-2633.,-1240.5]))[0][0]))]+[(n,toNew(s)[0]) for n,s in(('Portugal',3455),('Bogotá',3554),('Río de Janeiro',3655))]+[('Rambla José Gurvich',toNew(4060)[0])]
new.insert(3,('Chile',new[2][1]+101)); d['n']=[x for x in d['n'] if x[0]<3200]+[[round(s),n] for n,s in new]; cell=lambda s:(math.floor(s/19)+.5)*19; near_=dict(new)
d['c']=[x for x in d['c'] if x[0]<3150]+[[cell(near_[n]),0,n] for n in('México','Chile','Bogotá')]+[[cell(near_['Rambla José Gurvich']-70),0,'Playa del Cerro']]
d['o']=[x for x in d['o'] if x<3200]
# --- suelos: fuera lo que quedó lejos o debajo de la avenida
F=[]
for k,x in d['f']:
    p=i16(x).reshape(-1,2)/2.5; S,L,_=frame(P,h,p)
    if k!='w' and (S.min()>END-40 or abs(L).min()>400): continue
    F.append([k,x])
d['f']=F
# --- árboles: Grecia igual; Suiza sólo del lado de las casas (la costa se planta aparte)
t0,ta=d['t']; ta=i16(ta); step=650/109; rnd=random.Random(29); T2=[]
occ=[(s,l,wu/2+1.2,wv/2+1.2) for s,l,_,wu,wv,_,_ in out if s>3150]; cr=[s for _,s in new]
for i in range(int((END-10)//step)-t0):
    s=(t0+i)*step
    if s<3180: T2.append(int(ta[i])); continue
    ok=s<4020 and all(abs(s-c)>11 for c in cr) and not any(abs(s-a)<e and abs(14.75-l)<w_ for a,l,w_,e in occ); side=-1 if s<3370 and rnd.random()<.5 else 1
    T2.append(round(side*14.75*20) if ok and rnd.random()<.42 else 0)
d['t']=[t0,enc(np.array(T2,'<i2'))]
for m in d['m'].values(): S,L,_=frame(P,h,np.array(m[:2],float)); m[2],m[3]=round(float(S[0]),2),round(float(L[0]),2)
json.dump(d,open(dst,'w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
print('esquinas',d['n'][-9:],'cebras',d['c'][-5:],'edificios',len(out),'radio min',round(1/abs(np.gradient(h)/2).max()),'hitos',{k:v[2:4] for k,v in d['m'].items()}); print('gurvich',toNew(4100),'curva parque',toNew(4600),'KB',len(json.dumps(d))//1024)
