import json, os, time, urllib.request, pathlib, datetime as dt
import pandas as pd, numpy as np, yfinance as yf
from yfinance import EquityQuery as Q
S=pathlib.Path('store'); S.mkdir(exist_ok=True)
inds=Q('eq',['region','us']).valid_values['industry']; rows=[]; t0=time.time()
for sec,names in inds.items():
    for ind in sorted(names):
        off=0
        while True:
            q=Q('and',[Q('eq',['region','us']),Q('is-in',['exchange','NMS','NYQ','NGM','NCM','ASE']),Q('eq',['industry',ind]),Q('gt',['intradaymarketcap',3e7])])
            for a in range(4):
                try: r=yf.screen(q,offset=off,size=250,sortField='intradaymarketcap',sortAsc=False); break
                except Exception as e:
                    err=e; time.sleep(5*(a+1))
            else: print('FAIL',ind,err); break
            qs=r.get('quotes',[])
            for x in qs: rows.append(dict(t=x['symbol'],name=x.get('shortName'),sector=sec,industry=ind,cap=x.get('marketCap'),type=x.get('quoteType'),analyst=x.get('averageAnalystRating'),vol=x.get('averageDailyVolume3Month'),cur=x.get('currency')))
            off+=250
            if len(qs)<250: break
u=pd.DataFrame(rows).drop_duplicates('t'); u=u[u.type=='EQUITY']; print('universe',len(u),time.time()-t0, list(qs[0].keys()) if qs else '')
u.to_pickle(S/'u.pkl')
ts=[*u.t,'IWM','SPY']; C=[];V=[]
for i in range(0,len(ts),200):
    for a in range(3):
        try:
            d=yf.download(ts[i:i+200],period='5y',auto_adjust=True,progress=False,threads=8); break
        except Exception as e: print(e); time.sleep(20)
    C.append(d['Close'].astype('float32'));V.append(d['Volume'].astype('float32')); print(i,d['Close'].notna().any().sum(),round(time.time()-t0),flush=True); time.sleep(2)
pd.concat(C,axis=1).to_pickle(S/'c.pkl');pd.concat(V,axis=1).to_pickle(S/'v.pkl')
def sec(url):
    for a in range(3):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':f"Catalyst Tracker {os.environ['SEC_CONTACT']}"}),timeout=60).read())
        except urllib.error.HTTPError as e:
            if e.code==404: return None
            time.sleep(3)
m=sec('https://www.sec.gov/files/company_tickers.json'); json.dump({v['ticker']:v['cik_str'] for v in m.values()},open(S/'cik.json','w')); F=[]
tags=[('us-gaap','Revenues','USD',''),('us-gaap','RevenueFromContractWithCustomerExcludingAssessedTax','USD',''),('us-gaap','RevenueFromContractWithCustomerIncludingAssessedTax','USD',''),('us-gaap','WeightedAverageNumberOfDilutedSharesOutstanding','shares',''),('us-gaap','WeightedAverageNumberOfSharesOutstandingBasic','shares',''),('us-gaap','GrossProfit','USD',''),('us-gaap','NetCashProvidedByUsedInOperatingActivities','USD',''),('us-gaap','CashAndCashEquivalentsAtCarryingValue','USD','I')]
for y in range(2020,2027):
    for tx,tag,un,ins in tags:
        for p in (['','Q1','Q2','Q3','Q4'] if not ins else ['Q1','Q2','Q3','Q4']):
            r=sec(f'https://data.sec.gov/api/xbrl/frames/{tx}/{tag}/{un}/CY{y}{p}{ins}.json'); time.sleep(.15)
            if r: F+= [(tag,f'{y}{p}',x['cik'],x['end'],x['val']) for x in r['data']]
f=pd.DataFrame(F,columns=['tag','per','cik','end','val']); f.to_pickle(S/'f.pkl'); print('facts',len(f),round(time.time()-t0)); print(f.groupby(['tag','per']).size().unstack(0).tail(12).to_string())
