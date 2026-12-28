import sys,os,json; sys.path.insert(0,'scripts')
import update as u, radar as r, suggest as s
k=os.environ['ANTHROPIC_API_KEY']; cfg=json.loads(u.WATCH.read_text()); L=json.loads(u.LATEST.read_text()); M=cfg['settings']['aiModel']
b=u.ai_brief(cfg,L['companies'],L['alerts'],k); print('BRIEF ok',b['headline'],len(b['items']))
P=json.loads(r.FILE.read_text())
for i in range(4):
    t,c=r.trends(P['names'],P,k,M); print('TRENDS ok',len(t),[x['name'] for x in t],len(c),'of',len(P['names']))
for tk in('EDIT','CRSP','QBTS'):
    src,_=s.sources_for(tk,L['companies'][tk],L['alerts'],set()); co=next(c for c in cfg['companies'] if c['ticker']==tk)
    e=u.ask_claude(s.PROMPT+json.dumps({'today':u.TODAY.isoformat(),'company':{x:co.get(x) for x in('ticker','name','statedRunway','cashUntil')},'balanceSheetDate':'2026-09-30','events':[c for c in cfg['catalysts'] if c['ticker']==tk],'alreadySuggested':[],'sources':[{x:y[x] for x in('id','kind','name','date','text')} for y in src]}),k,M,s.SHAPE)['edits']
    for x in e:
        try: s.apply(cfg,tk,x,{y['id']:y for y in src}); ok='accepted'
        except Exception as z: ok='dropped: '+str(z)
        print('EDIT',tk,x['type'],x.get('set') or x['event']['title'],ok)
