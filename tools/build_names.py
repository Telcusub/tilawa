"""Finds which outlines of the printed pages are the Name of Allah and the names of the prophets, and writes mushafnames.js.
The words come from names.js. Where each word is on the page comes from the QCF4 fonts (npm quran-qcf4), whose glyph for a word is the
same drawing as on the page: each line's glyphs are laid over the line, then an outline belongs to a word if every point of it lies
on the glyph's own outline, and the two are drawn and compared. The page files are only read.
Usage: pip install brotli fonttools numpy opencv-python-headless; clone quran-ws/quran-svg (see build_mushaf.py); npm pack quran-qcf4; then
       python3 tools/build_names.py <quran-svg>/mushafs/hafs/kfqc/ <quran-qcf4>/package/ mushafnames.js      (about 15 minutes)"""
import sys, os, json, re, math, collections, functools, subprocess
HERE=os.path.dirname(os.path.abspath(__file__)); QSVG,Q,DEST=sys.argv[1:4]; Q=Q.rstrip('/')+'/'
sys.argv=['build_mushaf',QSVG,'/tmp/unused']; sys.path.insert(0,HERE)
from build_mushaf import *
import numpy as np, cv2
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.basePen import decomposeQuadraticSegment
T=[i/8 for i in range(1,9)]
def bez(p,a,b,c): return [((1-t)**3*p[0]+3*t*(1-t)**2*a[0]+3*t*t*(1-t)*b[0]+t**3*c[0],(1-t)**3*p[1]+3*t*(1-t)**2*a[1]+3*t*t*(1-t)*b[1]+t**3*c[1]) for t in T]
def quad(p,a,c): return [((1-t)**2*p[0]+2*t*(1-t)*a[0]+t*t*c[0],(1-t)**2*p[1]+2*t*(1-t)*a[1]+t*t*c[1]) for t in T]
@functools.lru_cache(3)
def font(n):
    f=TTFont(f'{Q}fonts-woff2/{n}_W.woff2' if n!='QCF4_QBSML' else f'{Q}fonts-woff2/{n}.woff2'); return f,f.getGlyphSet(),f.getBestCmap(),f['head'].unitsPerEm
def bb(pts):
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]; return min(xs),min(ys),max(xs),max(ys)
@functools.lru_cache(200)
def glyph(fn,code):      # contours as bounding boxes + points, y down, in em
    f,gs,cm,u=font(fn); g=cm.get(code)
    if g is None: return None
    pen=DecomposingRecordingPen(gs); gs[g].draw(pen); out=[]; cur=[]
    for op,a in pen.value:
        if op=='moveTo': cur=[a[0]]
        elif op in('closePath','endPath'):
            if len(cur)>1: out.append([(x/u,-y/u) for x,y in cur])
            cur=[]
        elif op=='lineTo': cur.append(a[0])
        elif op=='curveTo': cur+=bez(cur[-1],*a)
        elif op=='qCurveTo':
            for c,e in decomposeQuadraticSegment(a): cur+=quad(cur[-1],c,e)
        else: raise ValueError(op)
    return out, gs[g].width/u
def pagecontours(p):     # exactly the order of build_mushaf's ink layer, before dropping empty ones
    root=ET.fromstring(brotli.decompress(open(f'{D}svg-br/{p:03}.svg.br','rb').read())); vb=[float(x) for x in root.get('viewBox').split()]; ink=[]
    def walk(e,m,z):
        m=mul(m,tr(e.get('transform')))
        if e.get('id')=='content': z='ink'
        elif e.get('id')=='ayah_markers': z='dig'
        if e.tag==S+'path':
            if e.get('class')=='ayahPolygon': return
            if z=='ink': ink.extend(path(e.get('d'),m))
        for c in e: walk(c,m,z)
    walk(root,(1,0,0,1,0,0),None)
    out=[]
    for c in contours(ink):
        if shape(c) is None: continue
        pts=[]
        for sg in c:
            if sg[0] in 'ML': pts.append(sg[1])
            elif sg[0]=='C': pts+=bez(pts[-1],*sg[1:])
        out.append([(x-vb[0],y-vb[1]) for x,y in pts])
    return out

JS="""const N=require(process.argv[1]+'/names.js'),fs=require('fs'),out=[];for(let s=1;s<=114;s++)JSON.parse(fs.readFileSync(process.argv[1]+`/data/text/${String(s).padStart(3,'0')}.json`)).ar.forEach((x,i)=>{
const w=N.words(x);let k=0;const pos=w.map(v=>N.bare(v)?++k:0);for(const m of N.find(s,i+1,x))out.push([s,i+1,pos[m.i],m.k,m.c>0?1:0,w[m.i]])});console.log(JSON.stringify(out))"""
NM=collections.defaultdict(list)
for s,a,i,k,c,w in json.loads(subprocess.run(['node','-e',JS,os.path.dirname(HERE)],capture_output=True,text=True,check=True).stdout): NM[f'{s}:{a}'].append((i,k,c,w))
def boxes(g,sx,sy): return [((b[0]+b[2])/2*sx,(b[1]+b[3])/2*sy,(b[2]-b[0])*sx,(b[3]-b[1])*sy) for b in map(bb,g[0])]
S0=20.465                                                    # page units to one em of the font
def votes(G,C,idx,tol=.32):
    A=[(C[j][0],C[j][1],C[j][2],C[j][3],j) for j in idx]; pts=[]
    for n,h in enumerate(G):
        for x,y,w,v,j in A:
            if abs(w-h[2])<tol+.015*h[2] and abs(v-h[3])<tol+.015*h[3]: pts.append((x-h[0],y-h[1],n,j))
    grid=collections.defaultdict(list)
    for q in pts: grid[(round(q[0]/.8),round(q[1]/.8))].append(q)
    res={}
    for (a,b),v in grid.items():
        near=[q for da in(-1,0,1) for db in(-1,0,1) for q in grid.get((a+da,b+db),())]
        cx=sorted(q[0] for q in v)[len(v)//2]; cy=sorted(q[1] for q in v)[len(v)//2]; got={}
        for x,y,n,j in near:
            e=abs(x-cx)+abs(y-cy)
            if e<1.1 and (n not in got or e<got[n][0]): got[n]=(e,j)
        if len(got)>=max(2,.45*len(G)): res[(round(cx),round(cy))]=max(res.get((round(cx),round(cy)),(0,)),(len(got),cx,cy,tuple(sorted({j for _,j in got.values()}))))
    return sorted(res.values(),reverse=True)[:10]
def place(W,C,idx,s):         # right to left, nothing used twice, as many outlines explained as possible
    cs=[votes(boxes(glyph(w['font'],w['code']),s,s),C,idx) for w in W]; states=[(0,None,None,frozenset(),())]
    for w,r in zip(W,cs):
        n=len(glyph(w['font'],w['code'])[0]); nx=[]
        for cost,x,y,used,ch in states:
            nx.append((cost+n,x,y,used,ch+(None,)))
            for m,tx,ty,u in r:
                us=set(u)
                if len(us&used)>0 or (x is not None and (tx>x-1 or abs(ty-y)>3)): continue
                nx.append((cost+n-m,tx,ty,used|us,ch+((m,n,tx,ty),)))
        nx.sort(key=lambda z:z[0]); states=nx[:80]
    return states[0][4]
def outline(pts,step=.25):
    out=[]
    for (x0,y0),(x1,y1) in zip(pts,pts[1:]+pts[:1]):
        k=max(1,int(max(abs(x1-x0),abs(y1-y0))/step)); out+=[(x0+(x1-x0)*i/k,y0+(y1-y0)*i/k) for i in range(k)]
    return np.array(out)
K=16
def ras(cs,ox,oy,w,h):
    m=np.zeros((h,w),np.uint8)
    if cs: cv2.fillPoly(m,[np.round((np.array(c)-(ox,oy))*K*16).astype(np.int32) for c in cs],255,lineType=cv2.LINE_8,shift=4)
    return m>0
def page_names(p):
    d=json.load(open(f'{Q}pages/{p:03}.json')); PC=pagecontours(p); P=[bb(c) for c in PC]; C=[((b[0]+b[2])/2,(b[1]+b[3])/2,b[2]-b[0],b[3]-b[1]) for b in P]; out=[]
    s=page_scale(p) if p<3 else 20.9 if p==240 else S0      # page 240 is printed a little larger
    for l in d['lines']:
        W=[w for w in l['words'] if w['type']=='word']; want=[(q,w,n) for q,w in enumerate(W) for n in NM.get(w['verse_key'],()) if n[0]==w['position']]
        if not want: continue
        yc=l['line']*35.9-13; idx=[i for i,c in enumerate(C) if p<3 or abs(c[1]-yc)<34]
        ch=place(W,C,idx,s)
        for q,w,n in want:
            if ch[q] is None: out.append((p,l['line'],w['verse_key'],w['position'],n[1],n[2],n[3],None)); continue
            m,tot,tx,ty=ch[q]; g=[[(x*s+tx,y*s+ty) for x,y in c] for c in glyph(w['font'],w['code'])[0]]
            O=np.concatenate([outline(c) for c in g]); b=bb([tuple(v) for v in O]); sel=[]
            for i in idx:
                if P[i][0]<b[0]-1 or P[i][2]>b[2]+1 or P[i][1]<b[1]-1 or P[i][3]>b[3]+1: continue
                t=np.array(PC[i]); dm=np.sqrt(((t[:,None,:]-O[None,:,:])**2).sum(2)).min(1)
                if dm.max()<.55: sel.append(i)
            w_,h_=int((b[2]-b[0]+4)*K),int((b[3]-b[1]+4)*K); A=ras(g,b[0]-2,b[1]-2,w_,h_); B=ras([PC[i] for i in sel],b[0]-2,b[1]-2,w_,h_)
            # everything on the page inside the word's own ink must be the word
            iou=(A&B).sum()/max(1,(A|B).sum()); er=cv2.erode((A^B).astype(np.uint8),np.ones((5,5))).sum()
            out.append((p,l['line'],w['verse_key'],w['position'],n[1],n[2],n[3],dict(m=m,tot=tot,sel=sel,iou=round(float(iou),4),bad=int(er),t=(tx,ty),box=b,code=w['code'],font=w['font'])))
    return out
def page_scale(p):
    d=json.load(open(f'{Q}pages/{p:03}.json')); P=[bb(c) for c in pagecontours(p)]; C=[((b[0]+b[2])/2,(b[1]+b[3])/2,b[2]-b[0],b[3]-b[1]) for b in P]; best=None
    W=[w for l in d['lines'] for w in l['words'] if w['type']=='word'][:8]
    for s in np.arange(12,24,.05):
        n=sum((votes(boxes(glyph(w['font'],w['code']),s,s),C,range(len(C)),.12) or [(0,)])[0][0] for w in W)
        if best is None or n>best[0]: best=(n,float(s))
    return best[1]

# What is left out of a word: pause signs, the line over a sajdah, and letters that only stand before the name (the و of والله)
nm=lambda b:(b[2]-b[0],b[3]-b[1]); ins=lambda a,b,e=.45:a[0]>=b[0]-e and a[1]>=b[1]-e and a[2]<=b[2]+e and a[3]<=b[3]+e
def near(b,w,h,e=.35): return abs(b[2]-b[0]-w)<e and abs(b[3]-b[1]-h)<e
def name_only(p,o,B):
    (_,li,key,pos,k,c,w,r)=o; sel=list(r['sel'])
    g=[bb(q) for q in glyph(r['font'],r['code'])[0]]; s=(r['box'][2]-r['box'][0])/(max(b[2] for b in g)-min(b[0] for b in g)); tx,ty=r['t']; f=s/S0
    g=[(b[0]*s+tx,b[1]*s+ty,b[2]*s+tx,b[3]*s+ty) for b in g]; sign=[]
    for b in g:
        hole=lambda W,H:any(q is not b and ins(q,b) and near(q,W*f,H*f,.25) for q in g)
        if (near(b,9.0*f,7.1*f) and hole(2.7,1.4)) or (near(b,7.0*f,7.5*f) and hole(1.0,.7)) or (near(b,5.3*f,6.6*f,.25) and hole(1.2,1.2) and not hole(1.4,1.6)) or (key in('4:118','6:124','29:26') and b[1]<min(q[1] for q in g)+.2 and hole(1.9,1.15)): sign.append(b)
    if sign: sel=[i for i in sel if not any(ins(B[i],z,.8) for z in sign)]
    sel=[i for i in sel if not (nm(B[i])[1]<1.4 and nm(B[i])[0]>9)]
    if (p,key)==(512,'48:14') and w[0]=='و':     # its last kasra is printed a little off the font's place
        sel+=[i for i,b in enumerate(B) if i not in sel and 5<nm(b)[0]<8 and 2.5<nm(b)[1]<4.2 and abs((b[1]+b[3])/2-r['box'][3])<8 and r['box'][0]-4<b[0]<r['box'][0]+4]
    if not c: return sel
    if w[0]!='و': drop={'9:65':[681,678,675],'10:59':[573,570],'27:59':[845,842]}[key]; assert set(drop)<=set(sel); return [i for i in sel if i not in drop]     # the asking hamza
    body=max((i for i in sel if near(B[i],9.9*f,10.8*f,.9) or near(B[i],12.1,11.6,.3)),key=lambda i:B[i][2]); z=B[body]
    drop=[body]+sorted((i for i in sel if i!=body and ins(B[i],z,.1) and nm(B[i])[0]<3),key=lambda i:abs(z[2]-B[i][2]-2.2)+abs(B[i][1]-z[1]-2.4))[:1]
    drop.append(min((i for i in sel if 4.2<nm(B[i])[0]<8.6 and 2.2*f<nm(B[i])[1]<4.7 and (B[i][1]+B[i][3])/2<z[1]+5 and i not in drop),key=lambda i:abs((B[i][0]+B[i][2]-z[0]-z[2])/2-2.3)))
    return [i for i in sel if i not in drop]
# The basmala over a surah is one drawing. Its outlines around «لله», measured on page 77: centre from the middle of «لله», width, height
TB=[(0.0, 0.0, 12.04, 9.2), (7.59, -11.22, 4.49, 2.98), (8.37, -11.33, 1.87, 1.07), (8.04, -2.61, 2.34, 13.49), (0.34, -9.82, 6.22, 3.15), (0.75, -6.65, 3.87, 3.46), (-3.7, 1.11, 2.85, 1.74), (-4.39, 6.79, 4.98, 3.18)]
def basmala(p,B,line,T):
    C=[((b[0]+b[2])/2,(b[1]+b[3])/2,b[2]-b[0],b[3]-b[1]) for b in B]; idx=[i for i,c in enumerate(C) if abs(c[1]-(line*35.9-13))<18]; best=None
    for i in idx:
        c=C[i]
        if abs(c[2]-T[0][2])>.6 or abs(c[3]-T[0][3])>.6: continue
        got=[i]; e=0
        for t in T[1:]:
            b=min((abs(C[j][0]-c[0]-t[0])+abs(C[j][1]-c[1]-t[1])+abs(C[j][2]-t[2])+abs(C[j][3]-t[3]),j) for j in idx if j not in got); got.append(b[1]); e=max(e,b[0])
        if best is None or e<best[0]: best=(e,got)
    assert best and best[0]<1,(p,line,best); return best[1]
def one(p):
    B=[bb(c) for c in pagecontours(p)]; out=([],[]); bad=[]
    for o in page_names(p):
        if o[7] is None: bad.append(o[:7]); continue
        out[o[4]-1].append(name_only(p,o,B))
    if p==2: out[0].append([453,454,456,463,464,470,471,481])
    else:
        for l in json.load(open(f'{Q}pages/{p:03}.json'))['lines']:
            if any(w['type']=='bismillah' for w in l['words']): out[0].append(basmala(p,B,l['line'],TB))
    return p,out,bad
def b36(n):
    d='0123456789abcdefghijklmnopqrstuvwxyz'; s=''
    while True:
        s=d[n%36]+s; n//=36
        if not n: return s
def runs(words):      # numbers in order; a step of 1 is left out, so "3 9 12" and runs stay short: each item is step or step.run
    v=sorted(i for w in words for i in w); r=[]; prev=0; k=0
    while k<len(v):
        n=1
        while k+n<len(v) and v[k+n]==v[k]+n: n+=1
        r.append(b36(v[k]-prev)+('.'+b36(n) if n>1 else '')); prev=v[k]+n-1; k+=n
    return ' '.join(r)

if __name__=='__main__':
    with Pool(2,maxtasksperchild=40) as P: R=dict((p,o) for p,o,bad in P.imap(one,range(1,605)) if not (bad and sys.exit(f'not found: {bad}')))
    al=[(p,i) for p,o in R.items() for k in (0,1) for w in o[k] for i in w]; assert len(al)==len(set(al)); print('Allah',sum(len(o[0]) for o in R.values()),'prophets',sum(len(o[1]) for o in R.values()))
    s='|'.join(','.join(runs(R[p][k]) for k in (0,1)) if R[p][1] else runs(R[p][0]) for p in range(1,605))
    old=open(os.path.dirname(HERE)+'/mushafnames.js',encoding='utf8').read(); open(DEST,'w',encoding='utf8').write(re.sub(r'(MUSHAF_NAMES=")[^"]*',lambda m:m[1]+s,old))
