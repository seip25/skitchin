"""Descarga un recorte de Overture Maps: python descargar.py <tema> <tipo> <zona> <lonmin> <latmin> <lonmax> <latmax>"""
import sys,time,os,pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, pyarrow.parquet as pq
theme,typ,name,x0,y0,x1,y1=(*sys.argv[1:4],*map(float,sys.argv[4:8]))
f=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY')); t=time.time(); os.makedirs('uy',exist_ok=True)
d=ds.dataset(f'overturemaps-us-west-2/release/2026-12-16.0/theme={theme}/type={typ}/',filesystem=f,format='parquet')
b=lambda k: pc.field('bbox',k)
flt=(b('xmin')<x1)&(b('xmax')>x0)&(b('ymin')<y1)&(b('ymax')>y0)
want={'segment':['id','geometry','names','class','subtype','road_flags','sources','connectors'],'connector':['id','geometry'],'building':['id','geometry','names','height','num_floors','class','sources'],'place':['id','geometry','names','categories','confidence'],'infrastructure':['id','geometry','names','class','subtype'],'water':['id','geometry','names','class','subtype'],'land_use':['id','geometry','names','class','subtype'],'land':['id','geometry','names','class','subtype']}[typ]
cols=[c for c in want if c in d.schema.names]
r=d.to_table(columns=cols,filter=flt); pq.write_table(r,f'uy/{name}-{typ}.parquet'); print(name,typ,r.num_rows,'%.0fs'%(time.time()-t),flush=True)
