import urllib.request,json,datetime as dt,re
key=re.search(r"SHARED_KEY = '(\w+)'",urllib.request.urlopen('https://raw.githubusercontent.com/KyleSmilon/catalyst-tracker/main/app.js').read().decode())[1]
t=dt.date.today();f=t-dt.timedelta(days=7)
for p in('quote?symbol=PLTR',f'company-news?symbol=MXCT&from={f}&to={t}','stock/profile2?symbol=MXCT','stock/recommendation?symbol=MXCT',f'stock/insider-transactions?symbol=MXCT',f'calendar/earnings?symbol=MXCT&from={t}&to={t+dt.timedelta(days=120)}','quote?symbol=SPY'):
    try:
        x=urllib.request.urlopen(urllib.request.Request('https://finnhub.io/api/v1/'+p+'&token='+key,headers={'Origin':'https://kylesmilon.github.io','User-Agent':'Mozilla/5.0'})); b=x.read().decode(); print('FH',p.split('?')[0],x.status,'cors',x.headers.get('access-control-allow-origin'),len(b),b[:220].replace('\n',' '))
    except Exception as e: print('FH',p.split('?')[0],e,getattr(e,'headers',{}).get('access-control-allow-origin'))
