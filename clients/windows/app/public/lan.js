// Transport DTOs never contain API configuration, debug data, images or persona.
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')
const types=/^(me|her|screen|photo|screenReply|photoReply|fact)$/
export async function mergeLan(state,incoming){
 const all=new Map(), refs=new Map(), prior=state.lanIndex||{}
 for(const area of ['history','memory','extra']){
  for(const m of state[area]){
   if(area==='history'&&!['her','me'].includes(m.kind))continue
   const privateRow=area==='extra'||(area==='history'&&!!m.intimate)
   const k=area!=='history'?'fact':m.syncKind||(m.pair?(m.kind==='me'?'photo':'photoReply'):m.kind)
   const t=m.ts||0,p=!!m.pin,b=m.text
   const seed=(privateRow?'1':'0')+'|'+k+'|'+(k==='fact'?0:t)+'|'+b
   let id=m.lid||await digest(seed)
   if(!m.lid&&(prior[id]?.deleted||all.has(id)))id=await digest(crypto.randomUUID())
   const sig=JSON.stringify(m.pair?[b,p,m.pair,m.note||""]:[b,p])
   let v=m.lv||(p?2:1)
   if(m.lsig&&m.lsig!==sig)v=(Math.floor(v/2)+1)*2+1
   const row={id,v,k,t,b,p,i:privateRow,n:String(m.note||''),pair:String(m.pair||'')}
   all.set(id,row);refs.set(id,[area,m])
   Object.assign(m,{lid:id,lv:v,lsig:sig})
  }
 }
 for(const [id,r] of Object.entries(prior))if(!all.has(id))
  all.set(id,{id,v:r.deleted?r.v:(Math.floor(r.v/2)+1)*2+1,deleted:true})
 for(const r of incoming){
  if(!/^[a-f0-9]{64}$/.test(r.id)||!Number.isSafeInteger(r.v)||r.v<1)throw Error()
  const prev=all.get(r.id)
  if(prev&&prev.v>=r.v)continue
  if(r.deleted===true){
   const ref=refs.get(r.id)
   if(ref)state[ref[0]]=state[ref[0]].filter(m=>m!==ref[1])
   all.set(r.id,{id:r.id,v:r.v,deleted:true});continue
  }
  if(!types.test(r.k)||typeof r.b!=='string'||typeof r.i!=='boolean'||!Number.isSafeInteger(r.t))throw Error()
  const area=r.k!=='fact'?'history':r.i?'extra':'memory'
  if(prev&&!prev.deleted&&(prev.k!==r.k||prev.i!==r.i))throw Error()
  let m=refs.get(r.id)?.[1]
  if(!m){m={};state[area].push(m);refs.set(r.id,[area,m])}
  Object.assign(m,{text:r.b,pin:!!r.p,ts:r.t,lid:r.id,lv:r.v,lsig:JSON.stringify(r.pair?[r.b,!!r.p,r.pair,r.n||""]:[r.b,!!r.p])})
  if(area==='history')Object.assign(m,{kind:['me','screen','photo'].includes(r.k)?'me':'her',intimate:r.i,
    syncKind:r.k,skip:!['me','her'].includes(r.k),pair:r.pair||'',note:r.n||''})
  all.set(r.id,r)
 }
 state.history.sort((a,b)=>a.ts-b.ts)
 state.lanIndex=Object.fromEntries([...all].map(([id,r])=>[id,{v:r.v,deleted:!!r.deleted}]))
 return [...all.values()]
}
