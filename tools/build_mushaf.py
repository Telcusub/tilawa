"""Turns the King Fahd Complex's vector mushaf pages (quran-ws/quran-svg) into small page files for Tilawa.
Usage: pip install brotli; clone https://github.com/quran-ws/quran-svg (sparse: mushafs/hafs/kfqc/svg-br), then
       python3 tools/build_mushaf.py <quran-svg>/mushafs/hafs/kfqc/ data/mushaf
Page file (all numbers are varints unless said):
  'TM' 1 | n marks: x y (centre of each ayah ornament) | n ayahs: surah ayah nRects (x y w h)*
Then: nShapes, each shape = nOps, ops as bits (0 line, 1 curve), zigzag deltas from the contour's start;
  ink: nPlaced, (shape number, start x, start y as zigzag deltas)*; digits: the same. Units: 1/20 of the page's 345 x 550."""
import brotli, re, math, json, sys, os
import xml.etree.ElementTree as ET
from multiprocessing import Pool
D=sys.argv[1].rstrip('/')+'/'; OUT=sys.argv[2]
K=20
NUM=re.compile(r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?'); TOK=re.compile(r'([mMlLhHvVcCsSqQtTaAzZ])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)')
def mul(m,n): a,b,c,d,e,f=m; A,B,C,D_,E,F=n; return (a*A+c*B,b*A+d*B,a*C+c*D_,b*C+d*D_,a*E+c*F+e,b*E+d*F+f)
def tr(t):
    m=(1,0,0,1,0,0)
    for n,a in re.findall(r'(\w+)\(([^)]*)\)',t or ''):
        v=[float(x) for x in NUM.findall(a)]
        if n=='matrix': k=tuple(v)
        elif n=='translate': k=(1,0,0,1,v[0],v[1] if len(v)>1 else 0)
        elif n=='scale': k=(v[0],0,0,v[1] if len(v)>1 else v[0],0,0)
        else: raise ValueError(n)
        m=mul(m,k)
    return m
def path(d,m):       # absolute M L C Z segments in page units
    out=[]; toks=[(c,float(n) if n else None) for c,n in TOK.findall(d)]; i=0; cmd=None; x=y=sx=sy=0.; px=py=qx=qy=None
    def P(u,v): return (m[0]*u+m[2]*v+m[4], m[1]*u+m[3]*v+m[5])
    def take(n):
        nonlocal i; r=[t[1] for t in toks[i:i+n]]; assert len(r)==n and None not in r,(cmd,r); i+=n; return r
    while i<len(toks):
        if toks[i][0]: cmd=toks[i][0]; i+=1
        elif cmd in 'zZ': raise ValueError('num after z')
        r=cmd.islower(); c=cmd.upper(); ox,oy=(x,y) if r else (0.,0.); np=nq=None
        if c=='M': u,v=take(2); x,y=ox+u,oy+v; sx,sy=x,y; out.append(('M',P(x,y))); cmd='l' if r else 'L'
        elif c=='L': u,v=take(2); x,y=ox+u,oy+v; out.append(('L',P(x,y)))
        elif c=='H': u,=take(1); x=ox+u; out.append(('L',P(x,y)))
        elif c=='V': v,=take(1); y=oy+v; out.append(('L',P(x,y)))
        elif c in 'CS':
            if c=='C': a=take(6); x1,y1=ox+a[0],oy+a[1]; a=a[2:]
            else: a=take(4); x1,y1=(2*x-px,2*y-py) if px is not None else (x,y)
            x2,y2=ox+a[0],oy+a[1]; x,y=ox+a[2],oy+a[3]; np=(x2,y2); out.append(('C',P(x1,y1),P(x2,y2),P(x,y)))
        elif c in 'QT':
            if c=='Q': a=take(4); x1,y1=ox+a[0],oy+a[1]; a=a[2:]
            else: a=take(2); x1,y1=(2*x-qx,2*y-qy) if qx is not None else (x,y)
            u,v=ox+a[0],oy+a[1]; out.append(('C',P(x+2/3*(x1-x),y+2/3*(y1-y)),P(u+2/3*(x1-u),v+2/3*(y1-v)),P(u,v))); x,y=u,v; nq=(x1,y1)
        elif c=='Z': x,y=sx,sy; out.append(('Z',))
        else: raise ValueError(cmd)
        px,py=np if np else (None,None)
        qx,qy=nq if nq else (None,None)
    return out
def vi(n):
    b=bytearray()
    while n>127: b.append(n&127|128); n>>=7
    b.append(n); return bytes(b)
zz=lambda n:(n<<1)^(n>>63)
def contours(segs):
    out=[]; cur=None
    for g in segs:
        if g[0]=='M':
            if cur and len(cur)>1: out.append(cur)
            cur=[g]
        else:
            cur.append(g)
            if g[0]=='Z': out.append(cur); cur=[('M',cur[0][1])]
    if cur and len(cur)>1: out.append(cur)
    return out
def shape(c):        # a contour measured from its own start, so the same letter always gives the same bytes
    x0,y0=c[0][1]; ops=[]; body=bytearray(); x=y=0; q=lambda p:(round((p[0]-x0)*K),round((p[1]-y0)*K))
    for s in c[1:]:
        if s[0]=='Z': continue
        pts=[q(p) for p in s[1:]]
        if all(p==(x,y) for p in pts): continue
        ops.append(1 if s[0]=='C' else 0)
        for u,v in pts: body+=vi(zz(u-x)); body+=vi(zz(v-y)); x,y=u,v
    pk=bytearray((len(ops)+7)//8)
    for i,o in enumerate(ops): pk[i>>3]|=o<<(i&7)
    return (vi(len(ops))+bytes(pk)+bytes(body)) if ops else None
def enc(segs,off,tab):   # placements: shape number, then where it starts
    out=bytearray(); n=0; X=Y=0
    for c in contours(segs):
        k=shape(c)
        if k is None: continue
        i=tab.setdefault(k,len(tab)); x,y=round((c[0][1][0]-off[0])*K),round((c[0][1][1]-off[1])*K)
        out+=vi(i)+vi(zz(x-X))+vi(zz(y-Y)); X,Y=x,y; n+=1
    return vi(n)+bytes(out)
S='{http://www.w3.org/2000/svg}'
def page(p):
    root=ET.fromstring(brotli.decompress(open(f'{D}svg-br/{p:03}.svg.br','rb').read()))
    vb=[float(x) for x in root.get('viewBox').split()]; off=vb[:2]
    ink=[]; dig=[]; orn=[]; ay=[]; stray=[]
    def walk(e,m,zone):
        m=mul(m,tr(e.get('transform'))); cl=e.get('class') or ''; 
        if e.get('id')=='content': zone='ink'
        elif e.get('id')=='ayah_markers': zone='dig'
        if 'ayah-mark-ornament' in cl: zone='orn'
        if e.tag==S+'path':
            if cl=='ayahPolygon': ay.append((int(e.get('surah')),int(e.get('ayah')),e.get('d'))); return
            sg=path(e.get('d'),m)
            if zone=='orn':
                xs=[q[0] for s in sg for q in s[1:]]; ys=[q[1] for s in sg for q in s[1:]]; orn.append(((min(xs)+max(xs))/2,(min(ys)+max(ys))/2,max(xs)-min(xs),max(ys)-min(ys),sg))
            else:
                (dig if zone=='dig' else ink if zone=='ink' else []).extend(sg)      # page 17 also carries its page number and header, outside the page
                if zone is None: stray.append((e.get('id'),e.get('class'),len(sg)))
        for c in e: walk(c,m,zone)
    walk(root,(1,0,0,1,0,0),None)
    b=bytearray(b'TM\x01'); Q=lambda v:round(v*K)
    b+=vi(len(orn))
    for o in orn: b+=vi(Q(o[0]-off[0]))+vi(Q(o[1]-off[1]))
    ay.sort(key=lambda t:(t[0],t[1])); b+=vi(len(ay)); boxes=[]
    for s,a,d in ay:
        rs=[]
        for sub in re.findall(r'M([^M]*)',d):
            n=[float(v) for v in NUM.findall(sub)]; pt=[(x-off[0],y-off[1]) for x,y in zip(n[0::2],n[1::2])]
            ys=sorted({round(y,2) for _,y in pt})
            for y0,y1 in zip(ys,ys[1:]):                       # stepped areas (pages 1 and 2) become one box per band
                if y1-y0<1: continue
                m=(y0+y1)/2; xs=sorted(p[0] for p,q in zip(pt,pt[1:]+pt[:1]) if (p[1]<m)!=(q[1]<m))
                for x0,x1 in zip(xs[0::2],xs[1::2]):
                    if x1-x0>1: rs.append([x0,y0,x1,y1])
        rs.sort(key=lambda r:(r[1],-r[0])); mg=[]
        for r in rs:
            if mg and abs(mg[-1][3]-r[1])<.6 and abs(mg[-1][0]-r[0])<.6 and abs(mg[-1][2]-r[2])<.6 and r[3]-mg[-1][1]<46: mg[-1][3]=r[3]
            else: mg.append(r)
        rs=[tuple(r)+(4,) for r in mg if r[3]-r[1]>4]
        boxes.append((s,a,rs)); b+=vi(s)+vi(a)+vi(len(rs))
        for r in rs: b+=vi(max(0,Q(r[0])))+vi(max(0,Q(r[1])))+vi(Q(r[2]-r[0]))+vi(Q(r[3]-r[1]))
    tab={}; e1=enc(ink,off,tab); e2=enc(dig,off,tab)
    b+=vi(len(tab))+b''.join(tab)+e1+e2
    open(f'{OUT}/{p:03}.bin','wb').write(b)
    xs=[q[0]-off[0] for s in ink for q in s[1:]]; ys=[q[1]-off[1] for s in ink for q in s[1:]]
    return dict(p=p,stray=stray,size=len(b),n=len(ink),u=len(tab),bb=(min(xs),min(ys),max(xs),max(ys)),boxes=boxes,orn=[o[:4] for o in orn],osg=[(s[0],)+tuple((round(q[0]-orn[0][0],3),round(q[1]-orn[0][1],3)) for q in s[1:]) for s in orn[0][4]] if p==562 else None)
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True)
    with Pool(2) as P: R=P.map(page,range(1,605),chunksize=8)
    sz=[r['size'] for r in R]; print(len(R),'pages,',round(sum(sz)/1e6,1),'MB, largest',max(sz))
