"""Alturas medidas (Google Open Buildings 2.5D Temporal, CC BY 4.0): lee sólo los bloques del GeoTIFF que hacen falta."""
import json,struct,urllib.request,math,numpy as np,imagecodecs,threading,concurrent.futures as cf,os
G='https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/9'
def utm(lo,la): # WGS84 -> UTM 21S
    a=6378137;f=1/298.257223563;e2=f*(2-f);ep=e2/(1-e2);k=.9996;p=math.radians(la);l=math.radians(lo+57)
    N=a/math.sqrt(1-e2*math.sin(p)**2);T=math.tan(p)**2;C=ep*math.cos(p)**2;A=l*math.cos(p)
    M=a*((1-e2/4-3*e2**2/64-5*e2**3/256)*p-(3*e2/8+3*e2**2/32+45*e2**3/1024)*math.sin(2*p)+(15*e2**2/256+45*e2**3/1024)*math.sin(4*p)-35*e2**3/3072*math.sin(6*p))
    return 500000+k*N*(A+(1-T+C)*A**3/6+(5-18*T+T*T+72*C-58*ep)*A**5/120),1e7+k*(M+N*math.tan(p)*(A*A/2+(5-T+9*C+4*C*C)*A**4/24+(61-58*T+T*T+600*C-330*ep)*A**6/720))
def get(u,a,b):
    for t in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers={'Range':f'bytes={a}-{b-1}'}),timeout=40).read()
        except Exception as e: err=e
    raise err
class Tif:
    def __init__(s,u):
        s.u=u; h=get(u,0,65536); s.e='<' if h[:2]==b'II' else '>'; big=struct.unpack(s.e+'H',h[2:4])[0]==43
        o=struct.unpack(s.e+('Q' if big else 'I'),h[8:16] if big else h[4:8])[0]; d=h[o:] if o+4000<len(h) else get(u,o,o+8192)
        n=struct.unpack(s.e+('Q' if big else 'H'),d[:8 if big else 2])[0]; p=8 if big else 2; s.t={}
        for _ in range(n):
            tag,ty=struct.unpack(s.e+'HH',d[p:p+4]); c=struct.unpack(s.e+('Q' if big else 'I'),d[p+4:p+(12 if big else 8)])[0]; f={1:'B',2:'s',3:'H',4:'I',12:'d',16:'Q',5:'II',11:'f'}.get(ty,'B'); sz=struct.calcsize('<'+f)*c; vo=p+(12 if big else 8); w=8 if big else 4
            if sz<=w: raw=d[vo:vo+sz]
            else: q=struct.unpack(s.e+('Q' if big else 'I'),d[vo:vo+w])[0]; raw=get(u,q,q+sz)
            s.t[tag]=np.frombuffer(raw,dtype=np.dtype(f).newbyteorder(s.e)) if f not in('s','II') else raw; p+=20 if big else 12
        s.w,s.h=int(s.t[256][0]),int(s.t[257][0]); s.tw=int(s.t[322][0]); s.th=int(s.t[323][0]); s.nb=int(s.t[277][0]); s.pl=int(s.t.get(284,[1])[0]); s.comp=int(s.t[259][0]); s.pred=int(s.t.get(317,[1])[0]); s.nx=-(-s.w//s.tw); s.ny=-(-s.h//s.th); s.c={}; s.L=threading.Lock()
        s.dt={(3,32):'f4',(1,8):'u1',(3,16):'f2',(1,16):'u2'}[(int(s.t.get(339,[1])[0]),int(s.t[258][0]))]
    def block(s,bx,by,band):
        k=(bx,by,band)
        if k in s.c: return s.c[k]
        i=by*s.nx+bx+(band*s.nx*s.ny if s.pl==2 else 0); o,n=int(s.t[324][i]),int(s.t[325][i])
        if n==0: r=np.zeros((s.th,s.tw),'f4')
        else:
            b=get(s.u,o,o+n); b={5:imagecodecs.lzw_decode,8:imagecodecs.zlib_decode,32946:imagecodecs.zlib_decode,50000:imagecodecs.zstd_decode,1:bytes}[s.comp](b); m=1 if s.pl==2 else s.nb; r=np.frombuffer(b,np.dtype(s.dt).newbyteorder(s.e)).reshape(s.th,s.tw,m) if s.pred!=3 else imagecodecs.floatpred_decode(np.frombuffer(b,'>f4' if s.dt=='f4' else s.dt).reshape(s.th,s.tw,m),axis=-2)
            if s.pred==2: r=np.cumsum(r,axis=1,dtype=r.dtype)
            r=r[...,band if m>1 else 0].astype('f4')
        s.c[k]=r; return r
class Alt:
    def __init__(s):
        m=json.load(urllib.request.urlopen('https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/95_EPSG_32721_2023_06_30.json')); s.src=m['tilesets'][0]['sources']; s.bands=m['bands']; s.o={}
    def tif(s,x,y):
        for q in s.src:
            t=q['affineTransform'];d=q['dimensions']; i=(x-t['translateX'])/.5; j=(t['translateY']-y)/.5
            if 0<=i<d['width'] and 0<=j<d['height']:
                u=G+q['uris'][0]
                if u not in s.o: s.o[u]=Tif(u); T=s.o[u]; print(q['uris'][0],T.w,T.h,'tile',T.tw,T.th,'bandas',T.nb,'plan',T.pl,'comp',T.comp,'pred',T.pred,T.dt,flush=True)
                return s.o[u],int(i),int(j)
        return None
    def sample(s,pts,band):
        """pts: [(lon,lat)] -> valores; descarga los bloques en paralelo"""
        L=[s.tif(*utm(*p)) for p in pts]; need={(id(a[0]),a[1]//a[0].tw,a[2]//a[0].th):a[0] for a in L if a}
        with cf.ThreadPoolExecutor(16) as ex: list(ex.map(lambda k:need[k].block(k[1],k[2],band),need))
        return np.array([a[0].block(a[1]//a[0].tw,a[2]//a[0].th,band)[a[2]%a[0].th,a[1]%a[0].tw] if a else 0 for a in L])
