"""Recompute the evidence and planning tables. Python 3.9+, no dependencies."""
import collections, csv, json, math, sys
from pathlib import Path
out = Path(__file__).resolve().parent
root = Path(sys.argv[1]) if len(sys.argv)>1 else out.parents[2]
base = root/'src/methodology/v1/matrix/content'
def read(p):
    return json.loads(p.read_text(encoding='utf8'))
def save(name, fields, data):
    with (out/name).open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(fields.split())
        w.writerows(data)

fit={p:{k for k,v in a.items() if v!='none'} for p,a in read(base/'fit.json')['professions'].items()}
freq=collections.Counter(k for a in fit.values() for k in a)
targets=collections.defaultdict(dict)
draft=read(root/'apps/web/src/content/generated/beta-1.json')
available={p['slug']:{c['id'] for s in p['sections'] for c in s['competencies']} for p in draft['professions']}
rows=[]
for p,keys in sorted(fit.items()):
    req=missing=0
    for g in read(base/'grades'/(p+'.json'))['grades']:
        for c in g['requirements']:
            k=c['competencyId']
            targets[g['code'],k][p]=c['targetLevel']
            req+=1
            missing+=k not in available[p]
    best=max(len(keys & other) for name,other in fit.items() if name!=p)
    peers='|'.join(sorted(name for name,other in fit.items() if name!=p and len(keys & other)==best))
    rows.append([p,len(keys),sum(freq[k]==1 for k in keys),peers,best,req,missing])
save('role-overlap.csv','role fit_count unique_to_role best_matches shared_with_best grade_requirements missing_in_draft',rows)
save('role-targets.csv','grade skill role_count distinct_targets assignments',[(g,k,len(v),len(set(v.values())),'|'.join(f'{p}={n}' for p,n in sorted(v.items()))) for (g,k),v in sorted(targets.items())])
print('roles links skills universal singleton requirements missing repeated_pairs varying_pairs',len(rows),sum(freq.values()),len(freq),sum(v==len(rows) for v in freq.values()),sum(v==1 for v in freq.values()),sum(r[-2] for r in rows),sum(r[-1] for r in rows),sum(len(v)>1 for v in targets.values()),sum(len(set(v.values()))>1 for v in targets.values()))

# Independent planning assumptions. Rates in USD/hour, costs before tax.
founder=25
margin=600
scenarios={'low':(.75,30,0),'base':(1,50,.15),'high':(1.5,90,.25)}
# Founder hours: scope, mapping, levels, cases, integration, pilot. Expert hours:
# primary, independent. Then direct USD, quarterly founder & expert maintenance hours.
jobs={
 'platform':([0,0,0,0,32,8],0,0,50,0,0),
 'discovery':([4,3,1,3,0,1],3,1,25,0,0),
 'adjacent':([4,8,6,8,6,8],6,2,60,4,1),
 'logistics':([8,18,12,16,12,14],16,8,150,8,3),
 'service':([12,24,16,24,20,16],24,16,300,12,6),
 'next_service':([6,12,8,12,8,10],12,6,100,6,3)}
save('role-work.csv','unit scope mapping levels cases integration pilot expert reviewer direct_USD quarterly_founder quarterly_expert',[[p,*h,x,y,a,f,e] for p,(h,x,y,a,f,e) in jobs.items()])
cost=[]
for name,(factor,rate,reserve) in scenarios.items():
    for role,(h,x,y,a,f,e) in jobs.items():
        fh=sum(h)*factor
        eh=(x+y)*factor
        cash=(eh*rate+a)*(1+reserve)
        full=cash+fh*founder
        upkeep=(e*factor*rate)*(1+reserve)
        total=upkeep+f*factor*founder
        cost.append([name,role,fh,eh,*[round(i,2) for i in (cash,full,upkeep,total,cash+4*upkeep,full+4*total)],math.ceil((full+4*total)/margin)])
save('role-cost.csv','scenario unit founder_hours expert_hours launch_cash launch_economic quarter_cash quarter_economic year_cash year_economic cycles_at_600',cost)
for z in cost: print(*z)

# Compare discrete projects. One discovery per new domain.
packages={'design_only':['adjacent'],
          'logistics_first':['discovery','platform','logistics'],
          'service_first':['discovery','platform','service'],
          'service_pair':['discovery','platform','service','next_service'],
          'two_domains':['discovery','discovery','platform','logistics','service'],
          'five_service':['discovery','platform','service']+['next_service']*4,
          'ten_service':['discovery','platform','service']+['next_service']*9}
totals=[]
for name in scenarios:
    by_role={r[1]:r[2:] for r in cost if r[0]==name}
    for key,parts in packages.items():
        fh,eh,cash,full,qc,qf,yc,yf,_=map(sum,zip(*(by_role[p] for p in parts)))
        totals.append([name,key,fh,eh,*[round(v,2) for v in (cash,full,qc,qf,yc,yf)],math.ceil(fh/40),math.ceil(yc/margin),math.ceil(yf/(margin-10*founder))])
save('portfolio.csv','scenario plan founder_hours expert_hours launch_cash launch_economic quarter_cash quarter_economic year_cash year_economic build_months_at_40 cash_cycles_at_600 economic_cycles_at_350',totals)

# Conditional cash stress test, no incremental sales; one discovery in M3.
source=list(csv.DictReader((out/'bp-008-model.csv').read_text().splitlines()))
stress=[]
for key,months in [('logistics_first',3),('service_first',4)]:
    project=next(r for r in totals if r[:2]==['base',key])
    for case in sorted({r['scenario'] for r in source}):
        cumulative=0
        for line in source:
            if line['scenario']!=case:
                continue
            m=int(line['month'])
            discovery=next(r[4] for r in cost if r[:2]==['base','discovery'])
            part=(project[4]-discovery)/months
            launch=discovery if m==3 else round(part*(m-3),2)-round(part*(m-4),2) if 4<=m<=3+months else 0
            upkeep=project[6] if m>3+months and (m-3-months)%3==0 else 0
            cumulative+=launch+upkeep
            stress.append([key,case,m,round(launch,2),upkeep,round(cumulative,2),round(float(line['cash_usd'])-cumulative,2),round(float(line['cash_without_support_usd'])-cumulative,2)])
save('expansion-cash.csv','unit scenario month build_cash maintenance_cash cumulative_extra cash_with_conditional_support cash_without_support',stress)

alternatives=[]
for project in totals:
    if project[0]!='base':
        continue
    _,key,fh,eh,cash,*_=project
    direct=sum(jobs[p][3] for p in packages[key])
    for payer,rate,cap in [('internal',0,0),('partner',0,direct),('paid',50,direct)]:
        alternatives.append([key,payer,fh,eh,cap,round((rate*eh+cap)*1.15,2),*[round(fh*2500/h,2) for h in (80,100,160)]])
save('resource-options.csv','unit mode founder_hours expert_hours other_allowance_USD new_cash_USD imputed_time_80h imputed_time_100h imputed_time_160h',alternatives)

# Primary plan: cap all external spending. No outsourced research.
limited=[]
for case in sorted({r['scenario'] for r in source}):
    cash=without=full=0
    for line in source:
        if line['scenario']!=case:
            continue
        served=min(5,int(line['cycles']))
        rev=served*750
        spent=250+served*150
        cash+=rev+float(line['optional_support_usd'])-2500-spent
        without+=rev-2500-spent
        full+=rev-3500
        limited.append([case,line['month'],served,rev,spent,1000-spent,cash,without,full])
save('limit-plan.csv','scenario month served revenue external_spent free_for_development cash_optional_support cash_no_support cash_full_limit_no_support',limited)
