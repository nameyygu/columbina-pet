const assert=require('node:assert/strict'),fs=require('fs')
const root=__dirname+'/dist/Windows-x64/resources/app/'
const use=file=>import('data:text/javascript;base64,'+fs.readFileSync(root+'public/'+file+'.js').toString('base64'))
;(async()=>{
 const {mergeLan}=await use('lan'),{recent}=await use('plus')
 for(const k of ['screen','photo'])for(const i of [false,true]){
  const s={history:[],memory:[],extra:[]}
  const rows=[k,'me',k+'Reply'].map((kind,n)=>({id:String(n+1).repeat(64),k:kind,b:'fixture'+n,t:n+1,v:1,i,p:false,pair:n===1?'':'1'.repeat(64),n:n===2?'摘要':''}))
  await mergeLan(s,rows.reverse())
  assert.equal(recent(s.history,i,true).length,3)
  assert(recent(s.history,i,true).at(-1)[1].includes('摘要'))
  if(i)assert(!recent(s.history,false,true).length)
  s.history[2].note='补充';const out=await mergeLan(s,[])
  assert(out.find(x=>x.k===k+'Reply').v>1)
  await mergeLan(s,[{id:'1'.repeat(64),v:8,deleted:true}])
  assert.equal(recent(s.history,i,true).length,1)
 }
 console.log('PASS LAN photo/screen, interleaving, privacy, late notes and deletion')
})().catch(e=>{console.error(e);process.exitCode=1})
