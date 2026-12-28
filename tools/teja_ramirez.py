"""Da vuelta src/data/lateja.json: ahora sale del puente de los Accesos (comienzo de La Teja) por Carlos María Ramírez y termina
donde empieza la pista de Paso Molino. No descarga nada: gira media vuelta los datos ya convertidos.
Uso: python tools/teja_ramirez.py original.json salida.json"""
import json,base64,math,sys,numpy as np
S0=3352; LEN=2750; AHEAD=620; BACK=200; STEP=650/109; VERGE=9.7
src,dst=sys.argv[1:3]; d=json.load(open(src,encoding='utf8')); b=base64.b64decode; i16=lambda x:np.frombuffer(b(x),'<i2'); enc=lambda a:base64.b64encode(np.asarray(a).tobytes()).decode()
if d['len']==LEN: sys.exit('ya estaba dada vuelta')
def integrate(H):
    h=[H[0]/5000]; p=[np.array([0.,200.])]
    for i in range((len(H)-1)*4-1):
        j=(i+1)//4; f=(i+1)/4-j; hh=(H[j]+(H[j+1]-H[j])*f)/5000; h.append(hh); p.append(p[-1]+np.array([math.sin(hh),-math.cos(hh)])*2)
    return np.array(p),np.array(h)
def frame(P,h,p):
    p=np.atleast_2d(p); i=np.concatenate([((c[:,None,0]-P[None,:,0])**2+(c[:,None,1]-P[None,:,1])**2).argmin(1) for c in np.array_split(p,max(1,len(p)//400))]); e=p-P[i]; a=h[i]
    return -BACK+i*2+e[:,0]*np.sin(a)-e[:,1]*np.cos(a),e[:,0]*np.cos(a)+e[:,1]*np.sin(a),i
H0=i16(d['h']).astype(int); P0,h0=integrate(H0); top=(S0+BACK+BACK)//8; need=(BACK+LEN+AHEAD+BACK)//8+2
at0=lambda i:h0[min(len(h0)-1,max(0,i))]; H=np.array([round(at0((top-j)*4+1)*5000) for j in range(need)]); P,h=integrate(H); T=np.array([0.,200.])+P0[(S0+2*BACK)//2]; turn=lambda p:T-np.asarray(p,float); END=LEN+AHEAD
# desvío entre el eje nuevo y el viejo girado
e=[abs(frame(P,h,turn(P0[(s+BACK)//2]))[1][0]) for s in range(0,3300,50)]; print('desvío máximo del eje %.2f m'%max(e))
d['h']=enc(H.astype('<i2')); d['len']=LEN
# --- edificios: misma cuadra, del otro lado
rec=[('s','<u2'),('l','<i2'),('h','<u2'),('w','u1'),('d','u1'),('y','i1'),('k','u1')]; B=np.frombuffer(b(d['b']),dtype=rec).copy(); sd=d.get('sdiv',10); s=S0-(B['s']/sd-300); ok=(s>-290)&(s<END); B=B[ok]; s=s[ok]; sd=10 if END+300<6500 else 5; d['sdiv']=sd
B['s']=np.round((s+300)*sd); B['l']=-B['l']; B=B[np.argsort(B['s'],kind='stable')]; d['b']=enc(B)
# --- calles, suelos, tanques e hitos
raw=i16(d['st']); st=[]; o=0
while o<len(raw): n=int(raw[o]); st.append((int(raw[o+1]),turn(raw[o+2:o+2+n*2].reshape(-1,2)/5))); o+=2+n*2
st=[(w,p) for w,p in st if abs(p).max()<6500]; d['st']=enc(np.concatenate([np.concatenate([[len(p),w],np.round(p*5).ravel()]) for w,p in st]).astype('<i2'))
F=[[k,turn(i16(x).reshape(-1,2)/2.5)] for k,x in d['f']]; assert max(abs(p).max() for _,p in F)<13000; d['f']=[[k,enc(np.round(p*2.5).astype('<i2').ravel())] for k,p in F]
r1=lambda x:round(float(x),2); d['k']=[[k[0],*(round(float(v)) for v in turn(k[1:3])),*k[3:]] for k in d['k']]
for m in d['m'].values(): q=turn(m[:2]); m[0],m[1]=r1(q[0]),r1(q[1]); m[2],m[3]=r1(S0-m[2]),r1(-m[3]); m[6:]=[r1((v+2*math.pi)%(2*math.pi)-math.pi) for v in m[6:]]
# --- esquinas y cruces
new=[(232,'Camambú'),(334,'Concordia'),(437,'Elbio Fernández')]; d['n']=sorted([[S0-s,n] for s,n in d['n']]+[[s,n] for s,n in new]); at={n:s for s,n in d['n']}; cell=lambda s:(math.floor(s/19)+.5)*19
LIGHT=['Camambú','Humboldt','Rivera Indarte','General Agustín Muñoz','Vicente Yáñez Pinzón','Avenida Luis Batlle Berres','Bulevar Doctor Manuel Herrera y Obes','Julián Laguna']; ZEBRA=['Elbio Fernández','Pedro Giralt','Real','Gobernador del Pino','Carlos de la Vega']
d['c']=sorted([[cell(at[n]),1,n] for n in LIGHT]+[[cell(at[n]),0,n] for n in ZEBRA])
# --- árboles: los mismos, y buena parte pasa al cantero junto al cordón
mouths=[]
for w,p in st:
    S,L,_=frame(P,h,p)
    for k in(0,-1):
        if abs(L[k])<16: mouths.append((float(S[k]),np.sign(L[k]),w/10))
t0,ta=d['t']; ta=i16(ta); first=t0; out=[]; moved=0
for i in range(first,int((END-10)//STEP)):
    s=i*STEP; j=round((S0-s)/STEP)-t0; v=-int(ta[j]) if 0<=j<len(ta) else 0
    if v and (any(abs(s-a)<w+3.5 and k==np.sign(v) for a,k,w in mouths) or any(abs(s-c[0])<13 for c in d['c'])): v=0
    if v and abs(v)/20<16 and 100<s<LEN+300 and (i*7)%10<6: v=int(np.sign(v)*VERGE*20); moved+=1
    out.append(v)
d['t']=[first,enc(np.array(out,'<i2'))]
json.dump(d,open(dst,'w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
print('edificios',len(B),'calles',len(st),'cruces',d['c'],'árboles',sum(v!=0 for v in out),'al cantero',moved); print(d['n']); print({k:v[2:4] for k,v in d['m'].items()})
for k,p in F:
    S,L,_=frame(P,h,p); print(k,[round(float(v)) for v in (S.min(),S.max(),L.min(),L.max())],end=' ')
