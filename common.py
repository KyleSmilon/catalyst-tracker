import pandas as pd, numpy as np, json, warnings; warnings.filterwarnings('ignore')
u,c,v,f=[pd.read_pickle(f'store/{x}.pkl') for x in 'ucvf']; cik=json.load(open('store/cik.json'))
c=c.loc[:,~c.columns.duplicated()]; v=v.loc[:,~v.columns.duplicated()].reindex(columns=c.columns)
bad=c.index[c['IWM'].isna()]; c=c.drop(bad); v=v.drop(bad); c=c.ffill(limit=3)
u=u[u.t.isin(c.columns)&~u.industry.isin(['Shell Companies','Asset Management'])&~u.t.str.contains('-')&u.t.isin(cik)].copy()
u['cik']=u.t.map(cik); u=u.sort_values('vol',ascending=False).drop_duplicates('cik'); u=u.set_index('t')
qs=[f'{y}Q{q}' for y in range(2020,2027) for q in(1,2,3,4)]
def quarterly(tags,share=False):
    out=None
    for t in tags:
        p=f[f.tag==t].drop_duplicates(['cik','per']).pivot(index='cik',columns='per',values='val')
        for y in range(2020,2027):
            a=str(y); 
            if a in p and all(f'{a}Q{i}' in p for i in(1,2,3)):
                q4=(p[f'{a}Q3'] if share else p[a]-p[f'{a}Q1']-p[f'{a}Q2']-p[f'{a}Q3'])
                p[f'{a}Q4']=p[f'{a}Q4'].fillna(q4) if f'{a}Q4' in p else q4
        p=p.reindex(columns=qs); out=p if out is None else out.combine_first(p)
    return out.reindex(u.cik).set_axis(u.index)
rev=quarterly(['Revenues','RevenueFromContractWithCustomerExcludingAssessedTax','RevenueFromContractWithCustomerIncludingAssessedTax'])
sh=quarterly(['WeightedAverageNumberOfDilutedSharesOutstanding','WeightedAverageNumberOfSharesOutstandingBasic'],True)
qend={q:pd.Period(q,'Q').end_time.normalize() for q in qs}
def known(d): return [q for q in qs if qend[q]+pd.Timedelta(days=105 if q.endswith('4') else 60)<=d][-1]
P=c[u.index]; DV=(P*v[u.index]); R=P.pct_change(fill_method=None); 
def feats(i):
    d=c.index[i]; q=known(d); k=qs.index(q); p=P.iloc[i]; x=pd.DataFrame(index=u.index); x['ind']=u.industry; x['sec']=u.sector; x['p']=p
    r0,r4=rev.iloc[:,k],rev.iloc[:,k-4]; r1,r5=rev.iloc[:,k-1],rev.iloc[:,k-5] if k>=5 else np.nan
    x['rev']=r0; x['g']=(r0/r4-1).where((r4>1e6)&(r0>0)); x['acc']=x.g-(r1/r5-1).where(r5>1e6); 
    s0,s4=sh.iloc[:,k].fillna(sh.iloc[:,k-1]),sh.iloc[:,k-4]; x['iss']=s0/s4-1; x['cap']=p*s0
    x['ps']=x.cap/(r0*4).where(r0>5e5)
    x['r1']=p/P.iloc[i-21]-1; x['r3']=p/P.iloc[i-63]-1; x['r6']=p/P.iloc[i-126]-1; x['r12']=P.iloc[i-21]/P.iloc[i-252]-1
    w=P.iloc[i-251:i+1]; x['hi']=p/w.max(); x['ext']=p/w.iloc[-200:].mean(); rr=R.iloc[i-20:i+1]; x['mx']=rr.max(); x['mx3']=R.iloc[i-62:i+1].max()
    x['vol']=R.iloc[i-62:i+1].std(); dv=DV.iloc[i-49:i+1]; r50=R.iloc[i-49:i+1]; x['dv']=dv.mean(); x['ud']=np.log(dv.where(r50>0).sum()/dv.where(r50<0).sum().clip(lower=1)); x['vt']=np.log(DV.iloc[i-19:i+1].mean()/DV.iloc[i-139:i-19].mean())
    x['smooth']=(R.iloc[i-62:i+1]>0).mean(); x['days']=w.notna().sum()
    return x
def base(x): return x[(x.p>=1)&(x.dv>=1e6)&x.cap.between(1e8,5e9)&(x.days>=240)&x.r12.notna()&x.r6.notna()].copy()
def group(x):
    n=x.groupby('ind').r3.transform('count'); m=x.groupby('ind').r3.transform('median'); b=x.groupby('ind').ext.transform(lambda s:(s>1).mean()); sm=x.groupby('sec').r3.transform('median')
    x['ir3']=m.where(n>=5,sm); x['ib']=b.where(n>=5); x['ir6']=x.groupby('ind').r6.transform('median').where(n>=5); return x
