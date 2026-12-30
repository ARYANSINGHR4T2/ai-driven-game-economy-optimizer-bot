// The portfolio and the offline dashboard use the same client.
;(()=>{
'use strict'
const el=id=>document.getElementById(id),shell=el('stage')
const portfolio=!!el('back')
const h=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num=n=>n.toLocaleString('en-US',{maximumFractionDigits:2})
const pct=n=>n===null?'—':(n*100).toFixed(1)+'%'
const date=d=>new Date(d*Ledger.DAY).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const money=n=>num(n/100)
const play=portfolio?'./zeronom/index.html?portfolio=1':'https://github.com/ARYANSINGHR4T2/zeronom-battle'
let source='',events=[],r,range=[5,1,1],selected='',page=0,filter='',filename='',request=0
const icon='<svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true"><path d="M9 1v10m-4-4 4 4 4-4M2 11v5h14v-5"/></svg>'
shell.innerHTML=`<div id="monitor">
  <div class="flex top"><div class="mode" role="group" aria-label="Data source">
  <button data-source="demo">Simulation</button><button data-source="csv">Import CSV</button><button data-source="arena">Zeronom</button></div>
  <button id="exportLog">${icon} Export CSV</button></div>
  <div id="fileTools" hidden>
    <div class="flex"><div><h2>Analyze a ledger</h2><p>CSV files stay in this tab. Use anonymous player IDs.</p></div>
    <div class="flex"><button id="template">${icon} Example CSV</button><button id="pickFile" class="bright">Choose file</button></div></div>
    <input id="csvInput" type="file" accept=".csv,text/csv" hidden>
    <details><summary>View CSV format and limits</summary>
      <code>${Ledger.columns.join(',')}</code>
      <p>Use UTC times like 2026-01-01T12:00:00Z. The first four columns are required. Each row records one event with a positive gold amount. Use earn for new gold and spend for fees or purchases from the game.</p>
      <p>For transfer, the player pays the counterparty. For trade, the player buys from the counterparty. Include item and quantity, with the total purchase price in amount. Enter each payment once. Optional label values are 1 for a known bot or 0 for a known human.</p>
      <p>Use letters, numbers, spaces, periods, underscores, hyphens, colons or @ in IDs, starting with a letter, digit or underscore. Up to 48 characters per name, 12 MB per file, 125,000 rows, 5,000 accounts and 100 traded items.</p>
    </details>
  </div>
  <div id="gameTools" hidden class="flex"><p>${portfolio?'Read rewards and purchases from this browser’s current save.':'Open a CSV from the Gold menu in Zeronom Battle.'}</p>
  <div class="flex"><a href="${play}">${portfolio?'Play Zeronom ↗':'Get Zeronom ↗'}</a><button id="loadArena">${portfolio?'Refresh save':'Load CSV'}</button></div></div>
  <p id="dataMessage" role="status"></p>
  <div id="report" hidden>
    <div id="summary"></div>
    <div class="mgrid">
      <div class="pane trend"><div class="flex"><div class="micro" id="seriesLabel"></div><select aria-label="Chart series" id="series"></select></div><div id="chart"></div></div>
      <div class="pane" id="controls"></div>
    </div>
    <section class="pane advice"><h3>Market notes</h3><div id="notes"></div></section>
    <section class="pane">
      <div class="flex"><h2>Account review</h2><div class="mode"><button id="flagged">Review queue</button><button id="everyone">All accounts</button></div></div>
      <p class="explain">Last 14 calendar days · Select a player to inspect their activity. Review signals are leads for a human moderator.</p>
      <div id="evaluation"></div>
      <div class="inspect">
        <div><input id="searchPlayer" type="search" placeholder="Find a player ID" aria-label="Find a player ID"><div id="list"></div>
        <div class="flex pager"><button id="prev" aria-label="Previous accounts">←</button><span id="pages"></span><button id="next" aria-label="Next accounts">→</button></div></div>
        <div id="caseView"></div>
      </div>
      <details><summary>How are accounts selected?</summary><p>Review starts with two independent signals or at least three concentrated senders. A signal can mean activity in 19 different hours on two or more UTC days, 24 or more regularly timed rewards averaging at most an hour apart, or at least four payments to one account taking 80% of outgoing transfers and half of earned gold.</p><p>A 160-tree Isolation Forest orders comparable cases by how unusual their behaviour is. Its raw score is not a probability. The model needs at least ten accounts. Labels are used only to evaluate the review queue. No account is automatically penalized.</p></details>
    </section>
    <details class="pane" id="ledgerRows"><summary>Recent transactions</summary><div class="scrollTable" id="tx"></div></details>
  </div></div>`
const example=Ledger.columns.join(',')+'\n'+[
 '2026-01-01T08:00:00Z,P01,earn,200,,Quest,,',
 '2026-01-01T09:00:00Z,P01,trade,10,P02,Iron,2,',
 '2026-01-02T15:00:00Z,P01,transfer,40,P03,,,',
 '2026-01-03T06:00:00Z,P02,spend,5,,Repair,,',
 '2026-01-08T09:00:00Z,P01,trade,12,P02,Iron,2,'
].join('\n')
function download(csv,name){
  const u=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=u;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(u),1500)
}
function metric(label,value,note){
  return `<div><span>${label}</span><strong>${value}</strong><span>${note}</span></div>`
}
function drawChart(){
  const res=r.resources[el('series').selectedIndex-1]
  const intraday=!res&&r.first===r.last&&events.length>1
  let running=0
  const points=intraday?events.map((e,i)=>({
    day:i,value:(running+=e.type==='earn'?e.cents:e.type==='spend'?-e.cents:0)/100
  })):res?res.points:r.supply
  const caption=p=>intraday?'Event '+(p.day+1):date(p.day)
  const min=points.reduce((v,p)=>Math.min(v,p.value),Infinity),max=points.reduce((v,p)=>Math.max(v,p.value),-Infinity)
  const ends=points.at(-1),start=points[0]
  const x=p=>points.length===1?320:8+(p.day-start.day)*624/Math.max(1,ends.day-start.day)
  const y=p=>max===min?100:184-(p.value-min)*163/(max-min)
  const stride=Math.max(1,Math.ceil(points.length/350))
  const visible=points.filter((p,i)=>!(i%stride)||i===points.length-1)
  const path=visible.map(p=>x(p).toFixed(1)+' '+y(p).toFixed(1)).join(' L')
  el('seriesLabel').textContent=res?'Median unit price':'Cumulative net issuance'
  el('chart').innerHTML=`<div class="balance">${num(ends.value)} <small>gold</small></div>
    <p>${res?num(ends.qty)+' units traded on '+caption(ends):num(r.generated)+' issued · '+num(r.sunk)+' removed'}</p>
    <svg class="graph" viewBox="0 0 640 205" role="img" aria-label="${h(el('series').selectedOptions[0].textContent)} from ${num(start.value)} to ${num(ends.value)} gold">
     <defs><linearGradient id="mist" x2="0" y2="1"><stop stop-color="#c4dece" stop-opacity=".25"/><stop offset="1" stop-color="#c4dece" stop-opacity=".01"/></linearGradient></defs>
     <path d="M8 21H632 M8 75H632 M8 130H632 M8 184H632" stroke="#353738" stroke-dasharray="3 5"/>
     <path d="M${x(start)} 200 L${path} L${x(ends)} 200Z" fill="url(#mist)"/>
     <path d="M${path}" stroke="#d4f6df" stroke-width="2.7" stroke-linejoin="round" fill="none"/>
     ${visible.map(p=>`<circle cx="${x(p)}" cy="${y(p)}" r="${p===ends?5:visible.length<=30?3:1.4}" fill="#dcf5e4"><title>${caption(p)} · ${num(p.value)} gold</title></circle>`).join('')}
    </svg><div class="flex axis"><span>${caption(start)}</span><span>${num(min)} – ${num(max)} gold</span><span>${caption(ends)}</span></div>`
}
function showControls(){
  if(source!=='demo'){
    el('controls').innerHTML=`<h3>${source==='arena'?'Arena wallet':'Currency flow'}</h3>
      <div class="facts">${[['Rewards',r.generated],['Spending',r.sunk],['Trade volume',r.volume],['Net change',r.net]].map(([l,v])=>`<div class="flex">${l}<b>${num(v)}</b></div>`).join('')}</div>
      <p>${source==='arena'?'Zeronom is a single-player game. You can inspect earnings and purchases here. There is no player market.':'Trades and player transfers move existing gold. Only rewards and fees change the supply.'}</p>`
    return
  }
  const controls=[['Bot share',0,20,1],['Reward multiplier',50,180,5],['Crystal scarcity',0,200,10]]
  el('controls').innerHTML=`<div class="flex"><h3>Market settings</h3><button id="reset">Reset</button></div>
    ${controls.map(([label,min,max,step],i)=>`<label><span class="flex">${label}<output id="v${i}"></output></span><input id="r${i}" type="range" min="${min}" max="${max}" step="${step}" value="${range[i]*(i?100:1)}"></label>`).join('')}
    <button id="runModel" class="bright">Run simulation</button>`
  const values=()=>controls.map((_,i)=>{
    const v=+el('r'+i).value/(i?100:1)
    el('v'+i).textContent=i?v.toFixed(2)+'×':v+'%'
    return v
  })
  controls.forEach((_,i)=>el('r'+i).oninput=values)
  values()
  el('runModel').onclick=()=>{range=values();load('demo')}
  el('reset').onclick=()=>{range=[5,1,1];load('demo')}
}
function showList(){
  const q=el('searchPlayer').value.trim().toLowerCase()
  const list=(filter==='queue'?r.review:r.players).filter(p=>p.id.toLowerCase().includes(q))
  const start=page*6,visible=list.slice(start,start+6)
  el('prev').disabled=!page;el('next').disabled=start+6>=list.length
  el('pages').textContent=list.length?(start+1)+'–'+(start+visible.length)+' of '+num(list.length):'0 accounts'
  el('flagged').setAttribute('aria-pressed',String(filter==='queue'))
  el('everyone').setAttribute('aria-pressed',String(filter==='all'))
  if(!visible.some(p=>p.id===selected))selected=visible[0]?.id
  el('list').innerHTML=visible.map((p,i)=>`<button data-pos="${i}" aria-pressed="${p.id===selected}"><b>${h(p.id)}</b><span>${p.review?'Review':p.flags.length?'Observe':'No flags'} →</span></button>`).join('')||'<p>No matching accounts.</p>'
  el('list').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{selected=visible[i].id;showList();el('list').querySelectorAll('button')[i].focus({preventScroll:true})})
  const p=visible.find(v=>v.id===selected)
  if(!p){el('caseView').innerHTML='<h3>Queue clear</h3><p>Check all accounts or change your search.</p>';return}
  const hub=p.feeders.length?p:r.players.find(v=>v.id===p.top?.id&&v.feeders.some(f=>f.id===p.id))
  const flows=hub?[...hub.feeders].sort((a,b)=>b.total-a.total):[...p.out.values()].sort((a,b)=>b.total-a.total)
  el('caseView').innerHTML=`<div class="flex"><h3>${h(p.id)}</h3><span class="micro">${p.review?'Review requested':'No review required'}</span></div>
    <div class="caseStats">${metric('Events',num(p.count),'')+metric('Gold earned',money(p.earned),'')+metric('Anomaly',p.anomaly?.toFixed(3)??'—','')}</div>
    ${p.flags.map(reason=>'<p class="signal">'+h(reason)+'</p>').join('')||'<p>No rule thresholds crossed.</p>'}
    ${flows.length?`<h4>${hub?'Concentrated transfers to '+h(hub.id):'Outgoing transfers'}</h4><div class="wires">${flows.slice(0,6).map(a=>`<div class="wire">
      <button data-account="${h(a.id)}">${h(a.id)}</button><span style="--width:${Math.max(1,4*a.total/flows[0].total)}px">${hub?'→':'←'} ${money(a.total)} gold · ${a.n}×</span></div>`).join('')}</div>
      <p>${hub?'Receiving account · ':'Sending account · '}<button class="link" data-account="${h(hub?.id||p.id)}">${h(hub?.id||p.id)}</button>${flows.length>6?' · Largest six shown':''}</p>`:'<p>No outgoing transfer network in this window.</p>'}
    ${p.label?'<p>Reference label · '+(p.label==='1'?'Bot':'Human')+'</p>':''}`
  el('caseView').querySelectorAll('[data-account]').forEach(b=>b.onclick=()=>{
    filter='all';selected=b.dataset.account;page=0;el('searchPlayer').value=selected;showList()
  })
}
function display(){
  el('report').hidden=false
  el('exportLog').disabled=false
  const title=source==='demo'?'Synthetic · '+range[0]+'% bots · '+range[1].toFixed(2)+'× rewards':source==='arena'?'Zeronom · Local save':filename
  el('dataMessage').textContent=title+'   /   '+num(events.length)+' events   /   '+date(r.first)+' – '+date(r.last)+' UTC'
  el('summary').innerHTML=metric('Gold issued',num(r.generated),'All rewards')+metric('Gold removed',num(r.sunk),'Fees and purchases')+metric('7-day inflation',pct(r.inflation),r.basket?r.basket+' matched items':'Insufficient sales')+metric('For review',num(r.review.length),'Of '+num(r.players.length)+' active accounts')
  el('series').innerHTML='<option>Net gold</option>'+r.resources.map(v=>'<option>'+h(v.name)+'</option>').join('')
  drawChart();showControls()
  el('notes').innerHTML=r.hints.map(s=>'<p>'+h(s)+'</p>').join('')+
    '<details><summary>How prices work</summary><p>For each item traded on both dates, we compare the median gold paid per unit on the latest date with the median seven days earlier. We average those percentage changes equally. Missing trades stay unknown.</p>'+
    (source==='demo'?'<p>This simulation models higher bids as gold accumulates. Each day’s starting money supply per player changes the base price, with extra scarcity for Crystal. Only completed trades enter the chart. These assumptions are illustrative.</p>':'')+'</details>'
  const m=r.metrics
  el('evaluation').innerHTML=m.n?`<p>${source==='demo'?'Simulation check':'Label check'} · ${m.n} labeled accounts · ${m.tp} caught · ${m.fp} false positives · ${m.fn} missed · ${m.tn} correctly cleared</p>
  <div class="scoreline"><span>Precision <b>${pct(m.precision)}</b></span><span>Recall <b>${pct(m.recall)}</b></span><span>Accuracy <b>${pct(m.accuracy)}</b></span></div>`:'<p>No verified labels supplied. Accuracy, precision and recall are unavailable.</p>'
  el('tx').innerHTML='<table><thead><tr><th>UTC</th><th>Account</th><th>Event</th><th>Gold</th><th>Recipient</th><th>Item</th><th>Qty</th></tr></thead><tbody>'+
    events.slice(-25).reverse().map(e=>'<tr>'+[new Date(e.t).toISOString().slice(0,19).replace('T',' '),e.player,e.type,money(e.cents),e.to||'—',e.item||'—',e.qty||'—'].map(v=>'<td>'+h(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
  choose(r.review.length?'queue':'all')
}
function choose(mode){
  filter=mode;page=0;selected='';el('searchPlayer').value='';showList()
}
function load(mode,raw=null){
  source=mode;request++;r=null;events=[]
  el('fileTools').hidden=mode!=='csv'
  el('gameTools').hidden=mode!=='arena'
  el('report').hidden=true;el('exportLog').disabled=true
  shell.querySelectorAll('[data-source]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.source===mode)))
  el('dataMessage').textContent=''
  try{
    if(mode==='demo')events=Ledger.simulate(...range)
    if(mode==='csv'){
      if(raw===null)return
      events=Ledger.parse(raw)
    }
    if(mode==='arena'){
      if(!portfolio)return
      events=Ledger.fromSave(JSON.parse(localStorage.getItem('zeronom-moonfall-v1')))
      if(!events.length){el('dataMessage').textContent='No rewards yet. Win a battle or capture a companion, then return to your ledger.';return}
    }
    r=Ledger.analyze(events)
    display()
  }catch(err){el('dataMessage').textContent=mode==='arena'?'Couldn’t read this save. Import a CSV from the Gold menu instead.':err.message}
}
shell.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>load(b.dataset.source))
el('series').onchange=drawChart
el('flagged').onclick=()=>choose('queue')
el('everyone').onclick=()=>choose('all')
el('searchPlayer').oninput=()=>{page=0;showList()}
el('prev').onclick=()=>{page--;showList()}
el('next').onclick=()=>{page++;showList()}
el('template').onclick=()=>download(example,'economy-example.csv')
el('exportLog').onclick=()=>download(Ledger.toCSV(events),'economy-'+source+'.csv')
el('pickFile').onclick=()=>el('csvInput').click()
el('loadArena').onclick=()=>{if(portfolio)load('arena');else{load('csv');el('csvInput').click()}}
el('csvInput').onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  load('csv')
  const token=++request
  el('dataMessage').textContent='Reading ledger…'
  try{
    if(file.size>12582912)throw Error('Select a file up to 12 MB.')
    const raw=await file.text()
    if(request===token){filename=file.name;load('csv',raw)}
  }catch(err){if(request===token)el('dataMessage').textContent=err.message}
}
window.addEventListener('pageshow',e=>{if(source==='arena'&&e.persisted)load('arena')})
window.addEventListener('storage',e=>{if(source==='arena'&&e.key==='zeronom-moonfall-v1')load('arena')})
load(new URLSearchParams(location.search).get('from')==='zeronom'?'arena':'demo')
})()
