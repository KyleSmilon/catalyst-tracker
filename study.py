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

A['q_r3']=A.groupby('d').r3.rank(pct=True);A['q_r12']=A.groupby('d').r12.rank(pct=True);A['q_acc']=A.groupby('d').acc.rank(pct=True)
OUT={'Financial Services','Real Estate','Consumer Defensive'}
offi=A.ind.str.contains('Marine|Oil & Gas|Airlines|Restaurants|Retail|Lodging|Resorts|Residential|Apparel|Auto & Truck Dealer|Thermal|Coking|Trucking|Railroads|Staffing|Waste|Rental|Broadcasting|Publishing|Medical Care|Telecom|Travel|Footwear|Department|Luxury|Leisure|Utilities.Regulated|Lumber|Paper|Building',regex=True)
inn=~A.sec.isin(OUT)&~offi
g=(A.g>=.2)&(A.rev>5e6); el=g&(A.ext>1)&(A.r6>0)
C5=[('g',1),('hi',1),('smooth',1),('mx3',-1),('ib',1)]
def top(name,cols,m,n=25):
    s=sum(A['q_'+k] if w>0 else 1-A['q_'+k] for k,w in cols); s=(s/len(cols)).where(m); rep(f'TOP{n} '+name,s.groupby(A.d).rank(ascending=False,method='first')<=n)
rep('innovation universe',inn); rep('innovation + growth>=20 + uptrend',inn&el)
rep('innovation hottest 5%',inn&(A.q_r3>.95))
top('ORIGINAL all sectors',C5,el); top('innovation, same rule',C5,el&inn)
fresh=(A.q_r3>=.7)&(A.q_r12<=.6)&(A.hi>=.7)
rep('innovation FRESH: growth, r3 top30, r12 bottom60, near high',inn&g&(A.ext>1)&fresh)
rep('  fresh, no spike>=25%',inn&g&(A.ext>1)&fresh&(A.mx3<.25))
rep('  fresh, spike>=25%',inn&g&(A.ext>1)&fresh&(A.mx3>=.25))
rep('innovation ALREADY RUN: growth, r3 top30, r12 top20',inn&g&(A.ext>1)&(A.q_r3>=.7)&(A.q_r12>.8))
print(A[inn].groupby('sec').ind.unique().apply(sorted).to_dict())
