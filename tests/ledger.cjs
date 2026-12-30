const assert=require('node:assert/strict')
const test=require('node:test')
const m=require('../web/ledger.js')
const csv=rows=>[m.columns.join(','),...rows].join('\n')
test('a transfer and a sale conserve gold, prices use the median of unit prices',()=>{
  const rows=m.parse(csv([
    '2026-01-08T00:00:00Z,A,trade,30,B,Ore,5,',
    '2026-01-01T01:00:00Z,A,trade,10,B,Ore,2,',
    '2026-01-01T00:00:00Z,A,earn,200,,Quest,,',
    '2026-01-01T02:00:00Z,A,transfer,20,B,,,',
    '2026-01-01T02:00:00Z,B,spend,7.25,,Repair,,'
  ]))
  assert.deepEqual(m.parse(m.toCSV(rows)),rows)
  const r=m.analyze(rows)
  assert.equal(r.net,192.75)
  assert.equal(r.volume,40)
  assert.equal(r.players.reduce((s,p)=>s+p.net,0),19275)
  assert(Math.abs(r.inflation-.2)<1e-10)
  assert.equal(r.metrics.accuracy,null)
  assert.equal(m.analyze(rows.slice(0,-1)).inflation,null)
})
test('invalid dates, formulas, self transfers, malformed currency and inconsistent labels are rejected',()=>{
  for(const line of ['A,spend,-1,,,,','B,transfer,2,B,,,','A,trade,1,B,Ore,0,','A,earn,0.001,,,,','=BAD,earn,30,,,,','A,earn,30,,<bad>,,']){
    assert.throws(()=>m.parse(csv(['2026-01-01T00:00:00Z,'+line])))
  }
  assert.throws(()=>m.parse(csv(['2026-02-30T00:00:00Z,A,earn,1,,,,'])))
  assert.throws(()=>m.parse(csv(['2026-02-28T00:00:00Z,A,earn,1,,,,0','2026-02-28T00:00:00Z,A,earn,2,,,,1'])))
})
test('spread over many days, 24 different hours do not imply continuous daily activity',()=>{
  const rows=Array.from({length:24},(_,i)=>new Date(Date.UTC(2026,0,1+i%12,i)).toISOString()+',A,earn,10,,,,0')
  const p=m.analyze(m.parse(csv(rows))).players[0]
  assert.equal(p.peak,2)
  assert.equal(p.flags.length,0)
})
test('a clean simulation has no forced suspect and a changed supply affects actual executed prices',()=>{
  const a=m.analyze(m.simulate(0)),b=m.analyze(m.simulate(5)),c=m.analyze(m.simulate(20))
  assert.equal(a.review.length,0)
  assert.equal(a.metrics.recall,null)
  assert.equal(a.metrics.precision,null)
  assert(c.net>b.net&&b.net>a.net)
  assert(c.inflation>b.inflation&&b.inflation>a.inflation)
  assert(b.inflation<m.analyze(m.simulate(5,1.8)).inflation)
  assert.equal(b.metrics.n,500)
  assert.equal(b.metrics.tp+b.metrics.fn,25)
  assert(b.metrics.fp>0&&b.metrics.fn>0)
  assert(b.review.some(p=>p.feeders.length>=3))
  for(const result of [a,b,c]){
    assert(result.players.every(p=>p.anomaly>0&&p.anomaly<1))
    assert.equal(result.supply.length,21)
    assert.equal(result.supply.at(-1).value,result.net)
  }
})
test('reference labels never influence model inputs, review decisions or ranking',()=>{
  const rows=m.simulate(5)
  const a=m.analyze(rows)
  for(const e of rows)e.label=''
  const b=m.analyze(rows)
  assert.equal(b.metrics.n,0)
  const rank=r=>r.players.map(p=>[p.id,p.anomaly,p.review])
  assert.deepEqual(rank(a),rank(b))
})
