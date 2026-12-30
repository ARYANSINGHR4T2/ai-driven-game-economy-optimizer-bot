// One row per economic event. Currency lives in integer hundredths until display.
const Ledger = (() => {
'use strict'
const DAY=86400000, columns=['timestamp','player','type','amount','counterparty','item','quantity','label']
const sum=values=>values.reduce((a,b)=>a+b,0)
const average=values=>sum(values)/values.length
const median=values=>{
  const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2)
  return a.length%2?a[i]:(a[i-1]+a[i])/2
}
const group=(map,k,init)=>{if(!map.has(k))map.set(k,init());return map.get(k)}
function splitRow(line,num){
  const row=[]
  let v='',quote=false,closed=false
  for(let i=0;i<line.length;i++){
    const c=line[i]
    if(quote){
      if(c!=='"')v+=c
      else if(line[i+1]==='"'){v+='"';i++}
      else{quote=false;closed=true}
    }else if(c===','){row.push(v.trim());v='';closed=false}
    else if(c==='"'&&!v&&!closed)quote=true
    else if(c==='"'||closed)throw Error('Invalid quotes on line '+num+'.')
    else v+=c
  }
  if(quote)throw Error('Unclosed quote on line '+num+'.')
  return [...row,v.trim()]
}
const token=/^[a-zA-Z0-9_][a-zA-Z0-9_ .:@-]{0,47}$/
function parse(csv){
  if(typeof csv!=='string'||csv.length>12582912)throw Error('Choose a UTF-8 CSV up to 12 MB.')
  const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r\n|\n|\r/)
  const header=splitRow(lines.shift(),1).map(h=>h.toLowerCase())
  if(new Set(header).size!==header.length||columns.slice(0,4).some(k=>!header.includes(k))||header.some(k=>!columns.includes(k)))
    throw Error('Use the template headers. The first four columns are required.')
  const result=[],labels=new Map(),accounts=new Set(),items=new Set()
  for(let i=0;i<lines.length;i++){
    if(!lines[i].trim())continue
    const row=splitRow(lines[i],i+2)
    const fail=msg=>{throw Error('Line '+(i+2)+' · '+msg)}
    if(row.length!==header.length)fail('Wrong number of columns.')
    const {timestamp,player,type,amount,counterparty='',item='',quantity='',label=''}=Object.fromEntries(header.map((k,j)=>[k,row[j]]))
    if(timestamp.startsWith('0000')||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(timestamp)||!Number.isFinite(Date.parse(timestamp))||
      new Date(timestamp).toISOString().slice(0,19)!==timestamp.slice(0,19))fail('Use a valid UTC timestamp ending in Z.')
    if(!token.test(player)||item&&!token.test(item))fail('Use short account IDs and item names from the template.')
    if(!['earn','spend','transfer','trade'].includes(type))fail('Expected earn, spend, transfer or trade.')
    if(!/^\d{1,7}(\.\d{1,2})?$/.test(amount)||Number(amount)<=0)fail('Gold must be positive with up to two decimals.')
    const exchange=type==='transfer'||type==='trade'
    if(exchange?!token.test(counterparty)||counterparty===player:counterparty!=='')fail('Only transfers and trades need a different recipient.')
    if(type==='trade'?!item||!/^[1-9]\d{0,5}$/.test(quantity):!!quantity)fail('Only trades need both item and a positive integer quantity.')
    if(label!==''&&(!['0','1'].includes(label)||labels.has(player)&&labels.get(player)!==label))fail('Use a consistent 0 or 1 label per account, or leave it blank.')
    if(label)labels.set(player,label)
    accounts.add(player)
    if(counterparty)accounts.add(counterparty)
    if(type==='trade')items.add(item)
    if(accounts.size>5000||items.size>100||result.length>=125000)fail('Limit of 5,000 accounts, 100 traded items or 125,000 events exceeded.')
    result.push({t:Date.parse(timestamp),player,type,cents:Math.round(Number(amount)*100),to:counterparty,item,qty:+quantity,label})
  }
  if(!result.length)throw Error('The file has no events yet.')
  return result.sort((a,b)=>a.t-b.t)
}
function toCSV(events){
  return [columns.join(','),...events.map(e=>[new Date(e.t).toISOString(),e.player,e.type,(e.cents/100).toFixed(2),e.to,e.item,e.qty||'',e.label].join(','))].join('\r\n')
}
function fromSave(save){
  const rows=save?.economy?.rows
  if(!Array.isArray(rows)||!rows.length)return []
  if(rows.length>125000)throw Error('Export the ledger in smaller files.')
  const csv=rows.map(r=>{
    if(!Number.isSafeInteger(r.at)||!Number.isSafeInteger(r.gold)||!r.gold||!['Victory','Guardian','Capture','Focus tonic'].includes(r.reason))throw Error('Unreadable game ledger.')
    return [new Date(r.at).toISOString(),'Arena-01',r.gold>0?'earn':'spend',Math.abs(r.gold),'',r.reason,'',''].join(',')
  })
  return parse([columns.join(','),...csv].join('\n'))
}

function random(seed){
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
}
function shuffleWith(a,rng){
  for(let i=a.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1))
    ;[a[i],a[j]]=[a[j],a[i]]
  }
  return a
}
function scorePlayers(players){
  const rng=random(42),sample=Math.min(256,players.length),nTrees=160
  if(sample<10)return
  const correction=n=>n<=1?0:n===2?1:2*(Math.log(n-1)+0.5772156649)-2*(n-1)/n
  // Axis-aligned random cuts are invariant under per-feature linear rescaling.
  function tree(rows,depth){
    if(rows.length<=1||depth===8)return {length:depth+correction(rows.length)}
    for(const k of shuffleWith(Array.from({length:players[0].features.length},(_,i)=>i),rng)){
      let lo=Infinity,hi=-Infinity
      for(const a of rows){lo=Math.min(lo,a[k]);hi=Math.max(hi,a[k])}
      if(hi<=lo)continue
      const cut=lo+rng()*(hi-lo),left=[],right=[]
      for(const a of rows)(a[k]<cut?left:right).push(a)
      return {k,cut,left:tree(left,depth+1),right:tree(right,depth+1)}
    }
    return {length:depth+correction(rows.length)}
  }
  const rows=players.map(p=>p.features)
  for(let i=0;i<nTrees;i++){
    const root=tree(shuffleWith(rows,rng).slice(0,sample),0)
    for(const p of players){
      let node=root
      while(node.left)node=p.features[node.k]<node.cut?node.left:node.right
      p.distance+=node.length
    }
  }
  const scores=players.map(p=>2**(-p.distance/nTrees/correction(sample)))
  players.forEach((p,i)=>p.anomaly=scores[i])
}
// Synthetic labels are used only after scoring. All payments have a matching credit.
function simulate(botShare=5,reward=1,shock=1){
  const rng=random(42), ids=shuffleWith(Array.from({length:500},(_,i)=>'P'+String(i+1).padStart(4,'0')),rng)
  const count=botShare*5, rows=[],wallet=new Map(ids.map(id=>[id,0]))
  let supply=0
  const items=[['Iron',12],['Crystal',55],['Herbs',8],['Rune',120]]
  const groupSize=5, pools=Math.floor(count/groupSize)
  for(let day=0;day<21;day++){
    const origin=Date.UTC(2026,0,day+1)
    function add(i,minute,type,gold,to='',item='',qty=0){
      const player=ids[i],cents=Math.round(gold*100),sign=type==='earn'?1:-1
      if(cents<=0||sign<0&&wallet.get(player)<cents)return
      wallet.set(player,wallet.get(player)+sign*cents)
      if(to)wallet.set(to,wallet.get(to)+cents)
      else supply+=sign*cents
      rows.push({t:origin+minute*60000,player,type,cents,to,item,qty,label:i<count?'1':'0'})
    }
    const pressure=1+(supply/100/500)/18000
    for(let i=0;i<ids.length;i++){
      const bot=i<count, to=ids[499-Math.floor(i/groupSize)]
      const quiet=bot&&i%9===8, collector=i>=500-pools
      const n=bot?(quiet?9:23+Math.floor(rng()*6)):2+Math.floor(rng()*6)
      const start=Math.floor(rng()*850)
      let earnings=0
      for(let j=0;j<n;j++){
        const at=bot&&!quiet?Math.floor(1400*j/n):start+Math.floor(rng()*345)
        const gold=Math.round((bot?48+rng()*54:10+rng()*54)*reward)
        add(i,at,'earn',gold,'',bot?'Gathering':'Quest')
        earnings+=gold
      }
      if(bot){
        add(i,1435,'transfer',Math.floor(earnings*.8),to)
      }else{
        add(i,1210,'spend',Math.floor(earnings*(.37+rng()*.31)),'','Crafting')
        if(!collector&&rng()<.16)add(i,1230,'transfer',10,ids[(i+1+Math.floor(rng()*499))%500])
        const [item,base]=items[Math.floor(rng()*items.length)]
        const scarcity=item==='Crystal'?1+shock*Math.max(0,day-12)*.045:1
        const price=base*pressure*scarcity*(.90+.20*rng()),qty=1+Math.floor(rng()*3)
        const seller=ids[count+(i-count+1+Math.floor(rng()*(499-count)))%(500-count)]
        add(i,1250+Math.floor(rng()*170),'trade',price*qty,seller,item,qty)
      }
    }
  }
  return rows.sort((a,b)=>a.t-b.t)
}
function evaluate(players){
  let tp=0,fp=0,tn=0,fn=0
  for(const p of players){
    if(p.label==='1')p.review?tp++:fn++
    if(p.label==='0')p.review?fp++:tn++
  }
  const n=tp+fp+fn+tn
  return {n,tp,fp,tn,fn,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,accuracy:n?(tp+tn)/n:null}
}
function analyze(events){
  if(!events.length)throw Error('No activity to analyze.')
  const first=Math.floor(events[0].t/DAY), last=Math.floor(events.at(-1).t/DAY)
  const accounts=new Map(),trades=new Map(),daily=new Map()
  let generated=0,sunk=0,volume=0
  const account=id=>group(accounts,id,()=>({id,count:0,net:0,earned:0,days:new Map(),times:[],out:new Map(),feeders:[],flags:[],distance:0}))
  for(const e of events){
    const d=Math.floor(e.t/DAY),a=account(e.player),b=e.to?account(e.to):null
    if(e.label)a.label=e.label
    const delta=e.type==='earn'?e.cents:e.type==='spend'?-e.cents:0
    if(delta>0)generated+=delta
    if(delta<0)sunk-=delta
    daily.set(d,(daily.get(d)||0)+delta)
    if(e.type==='trade'){
      volume+=e.cents
      const history=group(trades,e.item,()=>new Map())
      const bucket=group(history,d,()=>({prices:[],qty:0}))
      bucket.prices.push(e.cents/100/e.qty)
      bucket.qty+=e.qty
    }
    if(d<last-13)continue
    a.net+=b?-e.cents:delta
    if(b)b.net+=e.cents
    a.count++
    const hours=group(a.days,d,()=>new Set())
    hours.add(Math.floor(e.t/3600000)%24)
    if(e.type==='earn'){a.earned+=e.cents;a.times.push(e.t)}
    if(e.type==='transfer'){
      const edge=group(a.out,b.id,()=>({id:b.id,n:0,total:0}))
      edge.n++;edge.total+=e.cents
    }
  }
  const players=[...accounts.values()].filter(p=>p.count||p.net!==0)
  for(const p of players){
    const active=[...p.days.values()].map(h=>h.size)
    p.peak=Math.max(0,...active)
    const longDays=active.filter(h=>h>=19).length
    const links=[...p.out.values()].sort((a,b)=>b.total-a.total)
    p.sent=sum(links.map(l=>l.total))
    const top=p.top=links[0],share=top?top.total/p.sent:0
    const gaps=p.times.slice(1).map((t,j)=>t-p.times[j]),mean=gaps.length?average(gaps):0
    const cv=mean?Math.sqrt(average(gaps.map(g=>(g-mean)**2)))/mean:1
    if(longDays>=2)p.flags.push('Active across 19+ UTC hours on '+longDays+' days')
    if(p.times.length>=24&&mean<=3600000&&cv<.12)p.flags.push(p.times.length+' rewards at nearly fixed intervals')
    if(top&&top.n>=4&&share>=.8&&p.earned>0&&top.total>=p.earned*.5){
      p.flags.push(Math.round(share*100)+'% of outgoing gifts to '+top.id+' in '+top.n+' payments')
      accounts.get(top.id).feeders.push({id:p.id,total:top.total,n:top.n})
    }
    p.features=[p.count,p.earned,p.net,p.times.length,p.days.size,p.peak,longDays,p.sent,links.length,share,cv]
  }
  for(const p of players){
    if(p.feeders.length>=3)p.flags.push('Receives concentrated transfers from '+p.feeders.length+' accounts')
    p.features.push(p.feeders.length)
    p.review=p.flags.length>=2||p.feeders.length>=3
  }
  scorePlayers(players)
  players.sort((a,b)=>b.review-a.review||b.flags.length-a.flags.length||(b.anomaly||0)-(a.anomaly||0)||a.id.localeCompare(b.id))
  let running=0
  const supply=[...daily].map(([day,delta])=>({day,value:(running+=delta)/100}))
  const resources=[...trades].map(([name,series])=>{
    const points=[...series].map(([day,b])=>({day,value:median(b.prices),qty:b.qty}))
    const end=points.find(v=>v.day===last),start=points.find(v=>v.day===last-7)
    return {name,points,change:end&&start?end.value/start.value-1:null}
  })
  const comparable=resources.filter(r=>r.change!==null)
  const inflation=comparable.length?average(comparable.map(r=>r.change)):null
  const review=players.filter(p=>p.review)
  const hints=[]
  for(const r of comparable){
    if(Math.abs(r.change)>=.15)hints.push(r.name+' moved '+(r.change*100).toFixed(1)+'% in seven days. Check stock and recent orders before changing drop rates.')
  }
  if(inflation!==null&&inflation>.05&&generated>sunk)
    hints.push('Prices and currency issuance are rising together. Test a smaller reward increase or a higher crafting fee before changing the live game.')
  if(sunk>generated)hints.push('Spending exceeds rewards. Check whether essential upgrades are affordable for new players.')
  if(!comparable.length)hints.push('Inflation needs sales of the same item on the final date and exactly seven days earlier.')
  if(!hints.length)hints.push('No large price moves in the matched basket. Keep monitoring rewards and fees.')
  return {first,last,generated:generated/100,sunk:sunk/100,net:(generated-sunk)/100,volume:volume/100,
    supply,resources,inflation,basket:comparable.length,players,review,metrics:evaluate(players),hints}
}
return {parse,toCSV,fromSave,simulate,analyze,columns,DAY}
})()
if(typeof module!=='undefined')module.exports=Ledger
