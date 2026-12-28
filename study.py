from common import *
from scipy.stats import spearmanr
N=len(c); rows=[]; allx=[]
for i in range(260,N-21,21):
    x=group(base(feats(i)))
    for h in(21,63,126):
        x[f'f{h}']=(P.iloc[i+h]/P.iloc[i]-1).reindex(x.index)-(c.IWM.iloc[i+h]/c.IWM.iloc[i]-1) if i+h<N else np.nan
    x['i']=i; x['d']=c.index[i]; allx.append(x)
A=pd.concat(allx); A.to_pickle('store/A.pkl'); F=['g','acc','iss','ps','r1','r3','r6','r12','hi','ext','mx','mx3','vol','ud','vt','smooth','ir3','ir6','ib','cap']
print('dates',A.d.nunique(),A.d.min(),A.d.max(),'names/date',A.groupby('d').size().describe()[['min','mean','max']].to_dict())
print('universe mean/median excess vs IWM', {h:(round(A[f'f{h}'].mean(),4),round(A[f'f{h}'].median(),4),'beat',round((A[f'f{h}'].dropna()>0).mean(),3)) for h in(21,63,126)})
def ic(a,k,h):
    s=a.groupby('d').apply(lambda y:y[[k,f'f{h}']].dropna().corr('spearman').iloc[0,1] if y[[k,f'f{h}']].dropna().shape[0]>50 else np.nan).dropna(); n=len(s)/(h/21); return s.mean(),s.mean()/s.std()*np.sqrt(n)
mid=pd.Timestamp('2024-07-01')
print('feature IC63 t | first half | second half | IC126')
for k in F:
    a=ic(A,k,63);b=ic(A[A.d<mid],k,63);e=ic(A[A.d>=mid],k,63);g=ic(A,k,126); print(f'{k:7s} {a[0]:+.3f} t{a[1]:+.1f} | {b[0]:+.3f} | {e[0]:+.3f} | {g[0]:+.3f} t{g[1]:+.1f}')
print('decile mean & median excess 63d')
for k in['g','acc','iss','r3','r6','r12','hi','ext','mx','ud','vt','ir3','ib','ps','vol']:
    D=A.dropna(subset=[k,'f63']); q=D.groupby('d')[k].transform(lambda s:pd.qcut(s.rank(method='first'),5,labels=False)); print(k,'mean',(D.groupby(q).f63.mean()*100).round(1).tolist(),'med',(D.groupby(q).f63.median()*100).round(1).tolist(),'beat',(D.groupby(q).f63.apply(lambda s:(s>0).mean())*100).round(0).tolist())
