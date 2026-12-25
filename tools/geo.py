"""Utilidades: red de calles como grafo y ruteo entre puntos por calles preferidas."""
import pyarrow.parquet as pq, struct, math, heapq, collections, numpy as np
KX=lambda la:111320*math.cos(math.radians(la)); KY=110900
def wkb(w):
    """devuelve (tipo, lista de anillos/líneas)"""
    def rd(o):
        e='<' if w[o] else '>'; t=struct.unpack_from(e+'I',w,o+1)[0]&0xff; o+=5
        if t==1: return 1,[[struct.unpack_from(e+'2d',w,o)]],o+16
        if t==2: n=struct.unpack_from(e+'I',w,o)[0]; v=struct.unpack_from(e+f'{2*n}d',w,o+4); return 2,[list(zip(v[::2],v[1::2]))],o+4+16*n
        if t==3:
            k=struct.unpack_from(e+'I',w,o)[0]; o+=4; R=[]
            for _ in range(k): n=struct.unpack_from(e+'I',w,o)[0]; v=struct.unpack_from(e+f'{2*n}d',w,o+4); R.append(list(zip(v[::2],v[1::2]))); o+=4+16*n
            return 3,R,o
        if t in(4,5,6):
            k=struct.unpack_from(e+'I',w,o)[0]; o+=4; R=[]
            for _ in range(k): _,r,o=rd(o); R+=r[:1]
            return t-3,R,o
        return 0,[],o
    t,r,_=rd(0); return t,r
ROADS={'trunk','primary','secondary','tertiary','residential','unclassified','living_street','motorway','service','pedestrian'}
class Net:
    def __init__(s,z):
        s.z=z; s.seg=[]; s.adj=collections.defaultdict(list); s.la0=-34.88 if z=='mvd' else -34.76; s.lo0=-56.2 if z=='mvd' else -56.42
        for r in pq.read_table(f'uy/{z}-segment.parquet').to_pylist():
            if r['subtype']!='road' or r['class'] not in ROADS: continue
            p=[s.xy(*q) for q in wkb(r['geometry'])[1][0]]; n=(r['names'] or {}).get('primary') or ''
            fl=set(v for f in (r['road_flags'] or []) for v in (f['values'] or [])); i=len(s.seg); s.seg.append((p,n,r['class'],fl))
            for a,b in zip(p,p[1:]):
                a=tuple(np.round(a,1)); b=tuple(np.round(b,1)); d=math.dist(a,b); s.adj[a].append((b,d,i)); s.adj[b].append((a,d,i))
        s.nodes=list(s.adj); s.arr=np.array(s.nodes)
    def xy(s,lo,la): return ((lo-s.lo0)*KX(s.la0),(la-s.la0)*KY)
    def ll(s,x,y): return (s.lo0+x/KX(s.la0),s.la0+y/KY)
    def near(s,lo,la,name=None):
        p=s.xy(lo,la); o=np.argsort(((s.arr-p)**2).sum(1))
        for k in o[:4000]:
            n=s.nodes[k]
            if not name or any(name in s.seg[i][1] for _,_,i in s.adj[n]): return n
    def route(s,A,B,pref):
        D={A:0}; P={}; H=[(0,A)]
        while H:
            d,u=heapq.heappop(H)
            if u==B: break
            if d>D[u]: continue
            for v,l,i in s.adj[u]:
                c=l*(1 if any(k in s.seg[i][1] for k in pref) else 4 if s.seg[i][2]!='service' else 9)
                if d+c<D.get(v,1e18): D[v]=d+c; P[v]=(u,i); heapq.heappush(H,(d+c,v))
        path=[(B,None)]; u=B
        while u!=A: u,i=P[u]; path.append((u,i))
        path.reverse(); return path
