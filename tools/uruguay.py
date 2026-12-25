"""Convierte datos abiertos (Overture/OpenStreetMap + Google Open Buildings 2.5D) en las pistas uruguayas del juego.
Todo se guarda en coordenadas de pista (s, lat) o en el mismo mundo que integra RoadPath, así que el juego no necesita red."""
import sys,base64,json,random
from geo import *; from alt import Alt
import shapely as sh; from shapely.geometry import Polygon,LineString,Point,box; from shapely.ops import unary_union
from shapely.strtree import STRtree
EDGE=15.1; BACK=200; AHEAD=620
S={ # zona, calles preferidas, puntos del trazado, inicio, meta, suavizado
 'cerro':dict(z='mvd',pref=['Avenida Carlos María Ramírez','Grecia','Inglaterra','Rambla José Gurvich','Harretche','Avenida Cibils'],pts=[(-56.2395,-34.8670,'Carlos María Ramírez'),(-56.2485,-34.8742,'Grecia'),(-56.2476,-34.8928,'Inglaterra'),(-56.2551,-34.8965,'Gurvich'),(-56.2604,-34.8965,'Harretche'),(-56.2655,-34.8835,'Cibils'),(-56.2684,-34.8640,'Cibils')],a=210,L=7400,sig=28),
 'laboyada':dict(z='mvd',pref=['Camino la Boyada','Avenida Doctor Santín Carlos Rossi','Avenida Carlos María Ramírez','Grecia','Lateral Ruta 1'],pts=[(-56.2770,-34.8618,'Boyada'),(-56.2650,-34.8606,'Boyada'),(-56.2529,-34.8655,'Santín Carlos Rossi'),(-56.2528,-34.8738,'Santín Carlos Rossi'),(-56.2485,-34.8742,'Grecia'),(-56.2478,-34.8900,'Grecia')],a=210,L=4650,sig=24),
 'lateja':dict(z='mvd',pref=['Carlos María Ramírez','Agraciada'],pts=[(-56.2150,-34.8620,'Agraciada'),(-56.2223,-34.8549,'Agraciada'),(-56.2475,-34.8640,'Carlos María Ramírez'),(-56.2530,-34.8680,'Carlos María Ramírez')],a=210,L=2900,sig=26),
 'pasomolino':dict(z='mvd',pref=['Agraciada'],pts=[(-56.2225,-34.8551,'Agraciada'),(-56.1873,-34.8898,'Agraciada')],a=210,L=4800,sig=20),
 'ciudadvieja':dict(z='mvd',pref=['Avenida 18 de Julio','Buenos Aires','Sarandí','Ingeniero Juan Monteverde','Rambla 25 de Agosto','Franklin Delano Roosevelt','Rambla Sud América'],pts=[(-56.1965,-34.9062,'18 de Julio'),(-56.2018,-34.9074,'Buenos Aires'),(-56.2094,-34.9099,'Buenos Aires'),(-56.2145,-34.9080,'Monteverde'),(-56.2115,-34.9050,'25 de Agosto'),(-56.2045,-34.9022,'Roosevelt'),(-56.1935,-34.8950,'Sud América')],a=210,L=3800,sig=22),
 'centro':dict(z='mvd',pref=['18 de Julio','Sarandí','Luis Morquio'],pts=[(-56.2035,-34.9068,'Sarandí'),(-56.1985,-34.9063,'18 de Julio'),(-56.1646,-34.8976,'18 de Julio'),(-56.1600,-34.8965,None)],a=330,L=3400,sig=16),
 'pocitos':dict(z='mvd',pref=['Rambla Mahatma Gandhi','Rambla República del Perú','Rambla Armenia'],pts=[(-56.1610,-34.9275,'Mahatma Gandhi'),(-56.1535,-34.9245,'Mahatma Gandhi'),(-56.1489,-34.9185,'República del Perú'),(-56.1420,-34.9115,'República del Perú'),(-56.1355,-34.9095,'Armenia'),(-56.1220,-34.9025,'Armenia')],a=210,L=4300,sig=24),
 'trescruces':dict(z='mvd',pref=['Bulevar General Artigas'],pts=[(-56.1650,-34.9120,'Artigas'),(-56.1700,-34.8720,'Artigas')],a=210,L=3650,sig=22),
 'playapascual':dict(z='sj',pref=['Ruta 1 Brigadier','Rambla'],pts=[(-56.4330,-34.7440,'Ruta 1'),(-56.4488,-34.7392,None),(-56.4560,-34.7508,None),(-56.4655,-34.7506,None),(-56.4640,-34.7390,None)],a=700,L=3700,sig=30),
 'ciudadplata':dict(z='sj',pref=['Ruta 1 Vieja','Ruta 1 Brigadier'],pts=[(-56.3660,-34.7765,'Ruta 1'),(-56.3890,-34.7690,'Ruta 1 Brig'),(-56.3990,-34.7630,'Ruta 1 Vieja'),(-56.4400,-34.7385,'Ruta 1 Vieja')],a=1750,L=3900,sig=26)}
HITOS=('Palacio Salvo','Fortaleza General Artigas','Palacio Legislativo','Edificio Joaquín Torres García','Faro de Punta Brava','Kibon','Edificio Panamericano','World Trade Center Torre 1','World Trade Center Torre 2','World Trade Center Torre 3','Teatro Solís','Catedral Metropolitana','Mercado del Puerto','Edificio de Aduanas')
def load(z,t): return pq.read_table(f'uy/{z}-{t}.parquet').to_pylist()
def b64(a): return base64.b64encode(a.tobytes()).decode()
class Track:
    def __init__(s,n,c):
        nodes=[n.near(*p) for p in c['pts']]; path=[]
        for a,b in zip(nodes,nodes[1:]): path+=n.route(a,b,c['pref'])[1 if path else 0:]
        P=[p for i,(p,_) in enumerate(path) if i==0 or p!=path[i-1][0]]; s.bridge=[]
        ln=LineString(P); d=np.arange(0,ln.length,2); R=np.array([ln.interpolate(x).coords[0] for x in d]); k=c['sig']/2; m=int(4*k); w=np.exp(-.5*(np.arange(-m,m+1)/k)**2); w/=w.sum()
        ext=lambda A,e:np.vstack([A[0]-(A[min(12,len(A)-1)]-A[0])/24*np.arange(e,0,-1)[:,None]*2,A,A[-1]+(A[-1]-A[-13])/24*np.arange(1,e+1)[:,None]*2]); E=ext(R,m+400); Q=np.stack([np.convolve(E[:,i],w,'same') for i in(0,1)],1)[m:-m]; # con extensión recta de 800 m en cada punta
        l=LineString(Q); a=l.project(Point(R[0]))+c['a']; n_=int((BACK+c['L']+AHEAD+200)/2); T=np.array([l.interpolate(a-BACK+i*2).coords[0] for i in range(n_)]); s.end=l.project(Point(R[-1]))-a
        A,B=T[BACK//2],T[(BACK+c['L'])//2]; r=math.atan2(B[0]-A[0],B[1]-A[1]); C,Z=math.cos(r),math.sin(r); s.rot=(A,C,Z); T=s.w(T) # x a la derecha, z = -avance
        # Persecución con curvatura acotada: sigue la calle real pero nunca dobla con menos de 46 m de radio (la calzada mide 29).
        n_-=20; H=[round(math.atan2(T[2,0]-T[0,0],-(T[2,1]-T[0,1]))*5000)]; p=T[0].copy(); Q=[p.copy()]; near_=0
        while len(Q)<n_+4:
            w0=max(0,near_-5); near_=w0+int(((T[w0:w0+60]-p)**2).sum(1).argmin()); h0=H[-1]/5000
            if near_>=len(T)-14: dl=0.0
            else: q=T[min(len(T)-1,near_+13)]; want=math.atan2(q[0]-p[0],-(q[1]-p[1])); dv=(want-h0+math.pi)%(2*math.pi)-math.pi; dl=max(-8/46,min(8/46,dv*.55))
            H.append(round((h0+dl)*5000)); h1=H[-1]/5000
            for j in(1,2,3,4): hh=h0+(h1-h0)*j/4; p=p+np.array([math.sin(hh)*2,-math.cos(hh)*2]); Q.append(p.copy())
        T0=T; T=np.array(Q)[:n_]; H=np.array(H); s.H=H.astype('<i2'); assert abs(H).max()<32767; g=np.interp(np.arange(n_),np.arange(len(H))*4,H/5000); s.off=max(np.sqrt(((T[i]-T0)**2).sum(1).min()) for i in range(0,n_-60,10))
        Q=T-T[0]+np.array([0,BACK]); s.T=T; s.Q=Q; s.h=g; s.L=c['L']; s.kmax=abs(np.gradient(g)/2).max(); s.names=collections.Counter(n.seg[i][1] for _,i in path if i is not None)
    def w(s,p): p=np.asarray(p,float)-s.rot[0]; C,Z=s.rot[1:]; return np.stack([p[...,0]*C-p[...,1]*Z,-(p[...,0]*Z+p[...,1]*C)],-1)
    def sl(s,p): # punto en marco real (ya rotado) -> (s, lat, i)
        p=np.atleast_2d(p); i=((p[:,None,0]-s.T[None,:,0])**2+(p[:,None,1]-s.T[None,:,1])**2).argmin(1); d=p-s.T[i]; h=s.h[i]; return -BACK+i*2+d[:,0]*np.sin(h)-d[:,1]*np.cos(h),d[:,0]*np.cos(h)+d[:,1]*np.sin(h),i
    def game(s,p): _,_,i=s.sl(p); return np.atleast_2d(p)+s.Q[i]-s.T[i] # -> mundo del juego
def build(k,c,N,A,D):
    n=N[c['z']]; t=Track(n,c); z=c['z']; out={'len':c['L'],'h':b64(t.H)}; cor=LineString(t.T); near=cor.buffer(135,cap_style=2); wide=cor.buffer(2200); W=lambda g:[t.w([n.xy(*q) for q in r]) for r in g]; rnd=random.Random(len(k)*7+1); lb=near.buffer(700).bounds
    inb=lambda bb: (lambda x0,y0,x1,y1: x1>lb[0] and x0<lb[2] and y1>lb[1] and y0<lb[3])(*bb)
    # ---- calles
    st=[]; cr=[]; over=[]
    for p,nm,cl,fl in n.seg:
        q=t.w(p); l=LineString(q)
        if not l.intersects(near): continue
        s_,la,_=t.sl(np.array([l.interpolate(x).coords[0] for x in np.arange(0,l.length+3.9,4)]))
        cross=(la.min()<-1 and la.max()>1 and np.ptp(la)>max(8,np.ptp(s_)*.7)) 
        if 'is_bridge' in fl and cross and cl in('trunk','primary','secondary','motorway','tertiary'): over.append(float(s_[abs(la).argmin()]))
        j=abs(la).argmin(); touch=abs(la[j])<11 and np.ptp(la)>10
        if touch and cl not in('service','pedestrian') and nm and t.names[nm]<3: cr.append((float(s_[j]),nm))
        if cl in('service','pedestrian'): continue
        half={'trunk':5.2,'primary':5,'secondary':4.8,'tertiary':4.4}.get(cl,3.7); run=[]
        pts=[l.interpolate(x).coords[0] for x in np.arange(0,l.length+5.9,6)]; S_,La,_=t.sl(np.array(pts))
        for i,(pp,a) in enumerate(zip(pts,La)):
            par=abs(np.gradient(La)[i])<2.2 if len(La)>1 else True
            if abs(a)>(19 if par else 9.8) and abs(a)<150: run.append(pp)
            else:
                if len(run)>1: st.append((half,run))
                run=[]
        if len(run)>1: st.append((half,run))
    roads=unary_union([LineString(r).buffer(h_+.6,cap_style=2) for h_,r in st]) if st else Polygon()
    pol=[]; cnt=0
    for h_,r in st:
        g=np.round(t.game(np.array(LineString(r).simplify(.5).coords))*5).clip(-32000,32000).astype('<i2'); pol.append(np.concatenate([[len(g),int(h_*10)],g.ravel()]).astype('<i2')); cnt+=len(g)
    out['st']=b64(np.concatenate(pol))
    # ---- edificios
    B=[]; lots=[]; pts=[]
    for r in D[z,'building']:
        if r['names'] and r['names']['primary'] in HITOS: continue
        lo,la=r['_c']; q=t.w(n.xy(lo,la)); hs=r['height'] or (r['num_floors'] or 0)*3.1; 
        if not (lb[0]-10<q[0]<lb[2]+10 and lb[1]-10<q[1]<lb[3]+10): continue
        g=Polygon(W(wkb(r['geometry'])[1][:1])[0]).buffer(0); d=cor.distance(g)
        if d>128 and not(hs>30 and d<700) or g.area<18: continue
        if g.geom_type!='Polygon': g=max(g.geoms,key=lambda x:x.area)
        m=np.array(g.minimum_rotated_rectangle.exterior.coords)[:4]; u,v=m[1]-m[0],m[2]-m[1]; lu,lv=np.hypot(*u),np.hypot(*v); u/=lu; v/=lv; o=m[0]; big=g.area>330 and d<75 and hs==0; nu=max(1,round(lu/12.5)) if big else 1; nv=max(1,round(lv/(16 if d<45 else 24))) if big else 1
        # Los conjuntos de lotes pegados vienen como una sola mancha: se cortan en parcelas, cada una con su altura medida.
        sh.prepare(g)
        for i in range(nu):
            for j in range(nv):
                a0,a1,b0,b1=lu*i/nu,lu*(i+1)/nu,lv*j/nv,lv*(j+1)/nv; ga,gb=np.meshgrid(np.linspace(a0+.6,a1-.6,max(3,int((a1-a0)/2))),np.linspace(b0+.6,b1-.6,max(3,int((b1-b0)/2)))); X=o+ga.ravel()[:,None]*u+gb.ravel()[:,None]*v; ins=sh.contains_xy(g,X)
                if ins.mean()<(.3 if nu*nv>1 else 0): continue
                if nu*nv>1: aa,bb=ga.ravel()[ins],gb.ravel()[ins]; a0,a1,b0,b1=aa.min()-.6,aa.max()+.6,bb.min()-.6,bb.max()+.6
                sel=X[ins] if ins.any() else X; sel=sel[::max(1,len(sel)//14)][:14]; lots.append([o+u*(a0+a1)/2+v*(b0+b1)/2,a1-a0,b1-b0,u,hs,len(pts),len(sel),d]); 
                for x in sel: C,Z=t.rot[1:]; e,no=x[0],-x[1]; pts.append(n.ll(t.rot[0][0]+e*C+no*Z,t.rot[0][1]-e*Z+no*C))
    H=A.sample(pts,1) if pts else []
    occ=[]
    for ctr,wu,wv,u,hs,i0,m,d in lots:
        hm=H[i0:i0+m]; hm=hm[hm>1.5]; h=hs or (float(np.percentile(hm,80)) if len(hm)>=max(2,m*.2) else 3.4); h=max(3.0,min(h,165)); s_,la,i=(x[0] for x in t.sl(ctr)); th=math.atan2(u[1],u[0])-t.h[i]; th=(th+math.pi/2)%math.pi-math.pi/2
        if abs(th)>math.pi/4: wu,wv=wv,wu; th-=math.copysign(math.pi/2,th)
        if d<60 and abs(th)<.2 and abs(np.gradient(t.h)[i])<.004: th=0
        e=abs(math.sin(th))*wv/2+abs(math.cos(th))*wu/2; al=abs(la); sg=1 if la>=0 else -1
        if al-e<EDGE:
            if al<7 and wu*wv<150: continue
            if th==0 and al+wu/2-EDGE>5: f=al+wu/2; wu=f-EDGE; al=EDGE+wu/2
            else: al=EDGE+e
        if abs(s_)>BACK and s_<0 or s_>t.L+AHEAD: continue
        lat=sg*al; wu,wv=min(wu,120),min(wv,120); B.append((s_,lat,wu,wv,h,th)); 
        if al<60: occ.append(box(s_-wv/2-1.2,lat-wu/2-1.2,s_+wv/2+1.2,lat+wu/2+1.2))
    sdiv=5 if t.L+AHEAD>6100 else 10
    if sdiv!=10: out['sdiv']=sdiv
    B.sort(); q=np.zeros(len(B),dtype=[('s','<u2'),('l','<i2'),('h','<u2'),('w','u1'),('d','u1'),('y','i1'),('k','u1')]) 
    for i,(s_,la,wu,wv,h,th) in enumerate(B): q[i]=(max(0,min(65535,round((s_+300)*sdiv))),max(-32000,min(32000,round(la*20))),round(h*10),min(255,round(wu*2)),min(255,round(wv*2)),round(th/(math.pi/2)*127),rnd.randrange(256))
    out['b']=b64(q)
    # ---- cruces: semáforos reales y cebras
    P=[(float(a[0]),float(b[0]),r['class']) for r in D[z,'infrastructure'] if r['class'] in('traffic_signals','crossing') and wkb(r['geometry'])[0]==1 for a,b,_ in [t.sl(t.w(n.xy(*wkb(r['geometry'])[1][0][0])))]]
    P=sorted(x for x in P if abs(x[1])<24); sig=[x[0] for x in P if x[2]=='traffic_signals']; zeb=[x[0] for x in P if x[2]=='crossing']; name=lambda s_:min(((abs(a-s_),b) for a,b in cr if abs(a-s_)<45),default=min(((abs(a-s_),b) for a,b in cr if abs(a-s_)<120),default=(0,'')))[1]
    cand=[]; clus=lambda L:[L[0]]+[b for a,b in zip(L,L[1:]) if b-a>30] if L else []
    for s_ in clus(sig): cand.append((s_,1))
    for s_ in clus(zeb): 
        if all(abs(s_-a)>60 for a,_ in cand): cand.append((s_,0))
    tot=len(cand); C=[]
    for pr in(1,0):
        for s_,l in sorted(cand):
            if l==pr and 125<s_<t.L-60 and all(abs(s_-x[0])>=145 for x in C): C.append([s_,l])
    crs=sorted(set(a for a,_ in cr)); g=sorted([0]+[x[0] for x in C]+[t.L-40]) 
    for a,b in zip(g,g[1:]):
        while b-a>330:
            o_=[x for x in crs if a+170<x<min(b-150,a+300)]; 
            if not o_: a+=170; continue
            C.append([o_[0],0]); a=o_[0]
    C=sorted([[ (math.floor(s_/19)+.5)*19,l,name(s_)] for s_,l in C]); out['c']=C; seen=[]
    for a,b in sorted(cr):
        if not seen or (b!=seen[-1][1] and a-seen[-1][0]>25): seen.append([round(a),b])
    out['n']=[x for x in seen if 0<x[0]<t.L]; out['o']=sorted(set(round(x/10)*10 for x in over))
    # ---- suelos: agua, arena, verde
    F=[]
    keep=cor.buffer(15.5,cap_style=2)
    for ty in('water','land','land_use'):
        for r in D[z,ty]:
            kd={'river':'w','ocean':'w','bay':'w','pond':'w','water':'w','reservoir':'w','canal':'w','beach':'a','park':'v','pitch':'v','recreation_ground':'v','grass':'v','forest':'v','wood':'v','green':'v','grassland':'v','wetland':'v','cemetery':'v'}.get(r['class'])
            ty_,R=wkb(r['geometry'])
            if ty_!=3 or not kd: continue
            for ring in (R if r['class'] in('ocean',) and False else R[:1]):
                g=Polygon(W([ring])[0]).buffer(0); g=g.intersection(wide if kd=='w' else near).difference(keep)
                if g.is_empty: continue
                g=g.simplify(1.5 if kd!='w' else 3)
                for x in (g.geoms if hasattr(g,'geoms') else [g]):
                    if x.geom_type=='Polygon' and x.area>(120 if kd!='w' else 300): F.append((kd,x))
    wat=unary_union([g for a,g in F if a=='w']) if F else Polygon(); fs=[]; seen_f=set()
    for a,g in F:
        q_=np.round(t.game(np.array(g.exterior.coords)[:-1])*2.5).clip(-32000,32000).astype('<i2'); enc=b64(q_)
        if (a,enc) not in seen_f: seen_f.add((a,enc)); fs.append([a,enc])
    out['f']=fs
    # ---- árboles: los de OpenStreetMap y relleno verosímil, sin pisar casas, calles ni agua
    tree=STRtree(occ) if occ else None; T=[]; real=[]
    for r in D[z,'land']:
        if r['class']=='tree': a=t.w(n.xy(*wkb(r['geometry'])[1][0][0])); 
        else: continue
        if near.contains(Point(a)): s_,la,_=t.sl(a); real.append((float(s_[0]),float(la[0])))
    wood=unary_union([g for a,g in F if a=='v']) if F else Polygon(); step=650/109
    byc=collections.defaultdict(list); [byc[int(a//step)].append(b) for a,b in real if 14.4<abs(b)<60]
    def ok(s_,la,r=1.5):
        if tree is not None and abs(la)>EDGE+.2 and any(occ[j].intersects(Point(s_,la)) for j in tree.query(Point(s_,la))): return False
        i=int((s_+BACK)/2); p=Point(t.T[i][0]+math.cos(t.h[i])*la,t.T[i][1]+math.sin(t.h[i])*la); return not roads.contains(p) and not wat.contains(p) and (abs(la)>15 or roads.distance(p)>2)
    den={'centro':.4,'ciudadvieja':.32,'pocitos':.45,'trescruces':.75,'pasomolino':.6,'lateja':.6,'cerro':.58,'laboyada':.68,'playapascual':.8,'ciudadplata':.75}[k]
    for i in range(int(-150//step),int((t.L+AHEAD-10)//step)):
        s_=i*step+rnd.random()*4; la=None
        if byc[i]: la=min(byc[i],key=abs)
        elif rnd.random()<den:
            for _ in range(5):
                sg=rnd.choice((-1,1)); x=sg*(14.75 if z=='mvd' and rnd.random()<.8 else 16+rnd.random()**1.5*38)
                if ok(s_,x): la=x; break
        T.append(0 if la is None else round(la*20))
    out['t']=[int(-150//step),b64(np.array(T,'<i2'))]
    # ---- hitos y tanques
    tk=[]
    for r in D[z,'infrastructure']:
        if r['class'] in('storage_tank','communication_tower','chimney','water_tower'):
            ty_,R=wkb(r['geometry']); p=W(R[:1])[0]; o=p.mean(0); d=cor.distance(Point(o))
            if d<1900 and d>20: g=t.game(o)[0]; tk.append([r['class'][0],round(float(g[0])),round(float(g[1])),round(math.sqrt(max(4,Polygon(p).area if len(p)>3 else 8)/math.pi),1)])
    out['k']=tk; out['m']={}
    for nm in HITOS:
        for r in D[z,'building']:
            if r['names'] and r['names']['primary']==nm:
                g_=Polygon(W(wkb(r['geometry'])[1][:1])[0]); p=np.array(g_.centroid.coords[0]); s_,la,i=t.sl(p)
                if abs(la[0])<4200:
                    g=t.game(p)[0]; m=np.array(g_.minimum_rotated_rectangle.exterior.coords)[:3]; e=m[1]-m[0]
                    out['m'][nm]=[round(float(x),2) for x in(*g,s_[0],la[0],np.hypot(*e),np.hypot(*(m[2]-m[1])),math.atan2(e[1],e[0]))]
    if z=='mvd':
        for nm,(lo,la0) in (('Obelisco',(-56.16405,-34.89745)),('Letras de Montevideo',(-56.13775,-34.91085)),('Puerta de la Ciudadela',(-56.20085,-34.90655)),('Estadio Luis Tróccoli',(-56.25187,-34.86731))):
            p=t.w(n.xy(lo,la0)); s_,la,_=t.sl(p)
            if abs(la[0])<3600: out['m'][nm]=[round(float(x)) for x in(*t.game(p)[0],s_[0],la[0])]
    nm=collections.Counter(); 
    print(k,'largo',t.L,'datos hasta',int(t.end),'radio mín %.0f'%(1/t.kmax),'desvío máx %.1f m'%t.off,'por',[x for x,_ in t.names.most_common(6)],'edif',len(B),'alt med %.1f máx %.0f'%(np.median([b[4] for b in B]),max(b[4] for b in B)),'frente',sum(abs(b[1])-b[2]/2<18 for b in B),'calles',len(st),'cruces',len(C),'semáf',sum(x[1] for x in C),'de',tot,'suelos',collections.Counter(a for a,_ in fs),'árboles',sum(x!=0 for x in T),'reales',len(real),'tanques',len(tk),'puentes',out['o'],'hitos',{a:b[2:] for a,b in out['m'].items() if abs(b[3])<3000},'KB',len(json.dumps(out))//1024); print('   ',[(int(a),l,x) for a,l,x in C],flush=True)
    return out
if __name__=='__main__':
    ks=sys.argv[1:] or list(S); zs={S[k]['z'] for k in ks}; N={z:Net(z) for z in zs}; A=Alt(); D={(z,t):load(z,t) for z in zs for t in('building','infrastructure','land','land_use','water')}
    for z in zs:
        for r in D[z,'building']: w=r['geometry']; o=9 if w[1]==3 or w[4]==3 else 18; r['_c']=struct.unpack_from('<2d',w,o+4)
    for k in ks: json.dump(build(k,S[k],N,A,D),open(f'uy/{k}.json','w'),ensure_ascii=False,separators=(',',':'))
