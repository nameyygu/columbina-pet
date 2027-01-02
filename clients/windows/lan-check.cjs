const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const root=__dirname+'/app/'
const use=file=>import('data:text/javascript;base64,'+fs.readFileSync(root+'public/'+file+'.js').toString('base64'))
const owner=crypto.randomUUID(),device=crypto.randomUUID(),other=crypto.randomUUID()
const fixture=()=>({history:[],memory:[],extra:[],account:{user:owner,device,refresh:'valid'}})

async function checkHost(){
 const src=fs.readFileSync(root+'main.js','utf8')
 const mock={setTimeout,clearTimeout,Buffer,locked:false,
  safeStorage:{encryptString:x=>x},atomicWrite:()=>{},
  chat:{isDestroyed:()=>false,webContents:{send:(name,msg)=>{mock.pending=msg}}},
  require(name){
   if(name==='./lan.cjs')return {ips:()=>[],host:(keys,exchange)=>{
    mock.exchange=exchange
    return {status:()=>'',close:()=>{mock.exchange=null}}
   }}
   if(name==='./qr')return class {addData(){} make(){}}
   return require(name)
  }}
 vm.runInNewContext(src.slice(src.indexOf("const lan=require('./lan.cjs')"),src.indexOf('function bind(name,')),mock)
 const call=op=>mock.manageSync(op,owner,device)
 assert.equal(call('enable'),undefined)
 mock.manageSync('account',owner,device)
 assert.equal(call('status').enabled,false)
 assert.equal(call('enable').enabled,true)
 const code=call('show').code,session={key:Buffer.from(code,'hex')}
 await assert.rejects(mock.exchange({owner:other,hello:true},session))
 await assert.rejects(mock.exchange({hello:true},session))
 assert.equal(call('status').paired,false)
 assert.equal(call('show').code,code)
 assert.equal((await mock.exchange({owner,hello:true},session)).owner,owner)
 assert.equal(call('status').paired,true)
 const pending=mock.exchange({owner,manual:true,rows:[]},session)
 assert.equal(mock.pending.owner,owner)
 assert.equal(mock.manageSync('pending',owner,device,mock.pending.id),true)
 mock.manageSync('account','','')
 await assert.rejects(pending)
 assert.equal(mock.exchange,null)
 assert.equal(call('enable'),undefined)
 mock.manageSync('account',other,device)
 assert.equal(mock.manageSync('status',other,device).paired,false)
 assert.equal(mock.manageSync('status',other,device).enabled,false)
 assert.equal(call('enable'),undefined)
}
;(async()=>{
 const {mergeLan,bindLanAccount,lanOwner}=await use('lan'),{recent}=await use('plus')
 for(const k of ['screen','photo']){
  const s=fixture()
  bindLanAccount(s)
  const rows=[k,'me',k+'Reply'].map((kind,n)=>({id:String(n+1).repeat(64),k:kind,b:'fixture'+n,t:n+1,v:1,i:false,p:false,pair:n===1?'':'1'.repeat(64),n:n===2?'摘要':''}))
  await mergeLan(s,rows.reverse(),owner)
  assert.equal(recent(s.history,false,true).length,3)
  assert(recent(s.history,false,true).at(-1)[1].includes('摘要'))
  s.history[2].note='补充';const out=await mergeLan(s,[],owner)
  assert(out.find(x=>x.k===k+'Reply').v>1)
  await mergeLan(s,[{id:'1'.repeat(64),v:8,deleted:true}],owner)
  assert.equal(recent(s.history,false,true).length,1)
 }
 const s=fixture(),merge=rows=>mergeLan(s,rows,owner)
 s.history=[{kind:'me',text:'测试',ts:10,debug:'ignored',detail:'ignored'},
  {intimate:true,kind:'me',text:'ignored',ts:12},
  {kind:'error',text:'ignored',ts:11}]
 s.extra=[{text:'ignored',pin:true}]
 assert.equal(lanOwner(s.account),owner)
 assert.equal(bindLanAccount(s),true)
 const out=await merge([])
 assert.equal(out.length,1)
 assert(!JSON.stringify(out).includes('ignored'))
 const fact={id:'a'.repeat(64),k:'fact',b:'茶',i:false,t:0,p:true,v:2}
 for(const bad of [{i:true},{i:undefined},{b:''},{b:'a'.repeat(401)},{t:-1},{v:0},{k:'invalid'}])
  await assert.rejects(merge([{...fact,...bad}]))
 await assert.rejects(merge([fact,fact]))
 await assert.rejects(mergeLan(s,[],other))
 s.memory.push({text:'茶',pin:false})
 const joined=await merge([{...fact,token:'ignored',pair:'b'.repeat(64),n:'ignored'}])
 assert(!JSON.stringify(joined).includes('ignored'))
 assert.equal(s.memory.length,1)
 assert.equal(s.memory[0].lid,fact.id)
 assert.equal(s.memory[0].pin,true)
 const duplicate=await merge([{...fact,id:'b'.repeat(64)}])
 assert.equal(s.memory.length,1)
 assert.equal(duplicate.filter(r=>r.deleted).length,0)
 s.memory=[]
 const removed=(await merge([fact])).find(r=>r.id===fact.id)
 assert(removed.deleted&&removed.v>fact.v)
 assert.equal(s.memory.length,0)
 assert.equal(bindLanAccount(s),false)
 s.account.refresh=''
 assert.equal(lanOwner(s.account),'')
 assert.equal(bindLanAccount(s),true)
 assert(!s.lanIndex&&!s.history[0].lid)
 await assert.rejects(merge([]))
 s.account={user:other,device:crypto.randomUUID(),refresh:'valid'}
 bindLanAccount(s)
 assert.deepEqual(await mergeLan(s,[],other),[])
 await checkHost()
 console.log('PASS LAN pairing, account changes, exclusions, photo/screen, memory deduplication and deletion')
})().catch(e=>{console.error(e);process.exitCode=1})
