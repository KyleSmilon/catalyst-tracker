from common import *
import os
if not os.path.exists('store/A.pkl'):
    N=len(c); X=[]
    for i in range(260,N-21,21):
        x=group(base(feats(i)))
        for h in(21,63,126): x[f'f{h}']=(P.iloc[i+h]/P.iloc[i]-1).reindex(x.index)-(c.IWM.iloc[i+h]/c.IWM.iloc[i]-1) if i+h<N else np.nan
        x['d']=c.index[i]; X.append(x)
    A=pd.concat(X)
else: A=pd.read_pickle('store/A.pkl')
mid=pd.Timestamp('2024-07-01')
for k in['g','hi','smooth','mx3','ib','ps','r6','vol','ud','ir3','iss','ext']: A['q_'+k]=A.groupby('d')[k].rank(pct=True)
def rep(name,m):
    o=[]
    for lab,a in(('all',A[m]),('1st',A[m&(A.d<mid)]),('2nd',A[m&(A.d>=mid)])):
        z=a.dropna(subset=['f63']); z6=a.dropna(subset=['f126']); d=z.groupby('d').f63.mean(); u0=A[A.d.isin(d.index)].groupby('d').f63.mean(); e=d-u0; t=e.mean()/e.std()*np.sqrt(len(e)/3)
        o.append(f"{lab}: n/mo {len(z)/max(1,z.d.nunique()):.0f} mean3m {d.mean()*100:+.1f} vsUniv {e.mean()*100:+.1f} (t{t:.1f}) med {z.f63.median()*100:+.1f} beat {(z.f63>0).mean()*100:.0f}% win mo {(e>0).mean()*100:.0f}% | 6m mean {z6.f126.mean()*100:+.1f} med {z6.f126.median()*100:+.1f} beat {(z6.f126>0).mean()*100:.0f}% >+50 {(z6.f126>.5).mean()*100:.0f}% <-40 {(z6.f126<-.4).mean()*100:.0f}%")
    print('##',name); [print('   ',s) for s in o]
T=pd.Series(True,A.index)
A=A.reset_index(names='t'); T=pd.Series(True,A.index)
rep('universe',T)
rep('hottest 5% 3m gainers',A.groupby('d').r3.rank(pct=True)>.95)
g=(A.g>=.2)&(A.rev>5e6)
rep('growth>=20%',g)
tr=g&(A.ext>1)&(A.hi>=.75)
rep('+ uptrend near high',tr)
rep('+ no spike <20%',tr&(A.mx3<.2))
rep('+ smooth>=.52',tr&(A.mx3<.2)&(A.smooth>=.52))
rep('+ group breadth>=.5',tr&(A.mx3<.2)&(A.smooth>=.52)&(A.ib>=.5))
rep('trend+nospike+breadth',tr&(A.mx3<.2)&(A.ib>=.5))
rep('trend+spike>=20%',tr&(A.mx3>=.2))
rep('trend nospike, ps<8',tr&(A.mx3<.2)&(A.ps<8))
rep('trend nospike, iss<10%',tr&(A.mx3<.2)&(A.iss<.1))
rep('trend nospike cap<1B',tr&(A.mx3<.2)&(A.cap<1e9))
rep('trend nospike cap 1-5B',tr&(A.mx3<.2)&(A.cap>=1e9))
rep('trend nospike ext<1.3',tr&(A.mx3<.2)&(A.ext<1.3))
rep('trend nospike ext 1.3+',tr&(A.mx3<.2)&(A.ext>=1.3))
rep('g>=20, down <200d',g&(A.ext<=1))
def top(name,cols,m,n=25):
    s=sum(A['q_'+k] if w>0 else 1-A['q_'+k] for k,w in cols); s=(s/len(cols)).where(m); rep(f'TOP{n} '+name,s.groupby(A.d).rank(ascending=False,method='first')<=n)
el=g&(A.ext>1)&(A.r6>0)
C5=[('g',1),('hi',1),('smooth',1),('mx3',-1),('ib',1)]
top('g hi smooth -mx3 ib',C5,el); top('same n50',C5,el,50); top('g hi smooth -mx3 (no group)',C5[:4],el); top('+ -ps',C5+[('ps',-1)],el); top('g r6 ib',[('g',1),('r6',1),('ib',1)],el); top('g only',[('g',1)],el); top('r6 only no growth req',[('r6',1)],T)
top('g hi ib r6 -mx3 ',[('g',1),('hi',1),('ib',1),('r6',1),('mx3',-1)],el)
# industry level: does breadth/strength persist
I=A[A.ib.notna()].groupby(['d','ind']).agg(ib=('ib','first'),ir3=('ir3','first'),ir6=('ir6','first'),f=('f63','mean'),n=('t','size'),gr=('g','median')).reset_index(); I['f']-=I.groupby('d').f.transform('mean')
for k in['ib','ir3','ir6','gr']:
    q=I.groupby('d')[k].rank(pct=True)
    for l,m in(('1st',I.d<mid),('2nd',I.d>=mid)): print('industry',k,l,'top20% excess',round(I[m&(q>.8)].f.mean()*100,1),'bottom',round(I[m&(q<=.2)].f.mean()*100,1))
