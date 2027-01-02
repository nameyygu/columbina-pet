const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')
const types=/^(me|her|screen|photo|screenReply|photoReply|fact)$/
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
const validRevision=v=>Number.isSafeInteger(v)&&v>=1&&v<Number.MAX_SAFE_INTEGER-3
const next=v=>(Math.floor(v/2)+1)*2+1
const signature=r=>JSON.stringify(r.pair?[r.b,r.p,r.pair,r.n]:[r.b,r.p])

export function lanOwner(account){
 return account?.refresh&&uuid.test(account.user)&&uuid.test(account.device)?account.user:''
}
export function bindLanAccount(state){
 const owner=lanOwner(state.account),device=owner?state.account.device:''
 if(state.lanOwner===owner&&state.lanDevice===device)return false
 for(const area of ['history','memory'])for(const m of state[area]){
  if(area==='history'&&!m.lanOwner&&(state.lanOwner||owner))m.lanOwner=state.lanOwner||owner
  delete m.lid;delete m.lv;delete m.lsig
 }
 delete state.lanIndex
 state.lanOwner=owner;state.lanDevice=device
 return true
}
export function shareMessage(m,owner){
 return !!owner&&!m.intimate&&['me','her'].includes(m.kind)&&m.lanOwner===owner
}
function checked(r){
 const {id,v}=r
 if(!validId(id)||!validRevision(v))throw Error('无效的版本')
 if(r.deleted===true)return {id,v,deleted:true}
 const {k,t,b,p}=r
 if(r.i!==false||typeof k!=='string'||!types.test(k)||typeof b!=='string'||typeof p!=='boolean'||
    !Number.isSafeInteger(t)||t<0||t>8640000000000000||k==='fact'&&(!b.trim()||b.length>400))throw Error('无效的记录')
 const pair=/^(photo|screen)/.test(k)&&typeof r.pair==='string'&&/^[a-f0-9-]{32,64}$/.test(r.pair)?r.pair:''
 const n=k.endsWith('Reply')&&typeof r.n==='string'?r.n:''
 return {id,v,k,t,b,p,i:false,n,pair}
}

export async function mergeLan(state,incoming,owner){
 if(!owner||owner!==state.lanOwner||!uuid.test(owner))throw Error('账号不一致')
 const all=new Map(),refs=new Map(),prior=state.lanIndex||{}
 const remote=new Map(),facts=new Map()
 for(const raw of incoming){
  const r=checked(raw)
  if(remote.has(r.id))throw Error('记录重复')
  remote.set(r.id,r)
  if(r.k==='fact'&&!prior[r.id])facts.set(r.b,r.id)
 }
 for(const area of ['history','memory']){
  for(const m of state[area]){
   if(area==='history'&&!shareMessage(m,owner))continue
   const k=area==='memory'?'fact':m.syncKind||(m.pair?(m.kind==='me'?'photo':'photoReply'):m.kind)
   const t=m.ts||0,p=!!m.pin,b=m.text
   let id=m.lid||(k==='fact'&&facts.get(b))||await digest('0|'+k+'|'+(k==='fact'?0:t)+'|'+b)
   if(!m.lid&&(prior[id]?.deleted||all.has(id)))id=await digest(crypto.randomUUID())
   const row=checked({id,v:m.lv||(p?2:1),k,t,b,p,i:false,n:m.note,pair:m.pair})
   const sig=signature(row)
   if(m.lsig&&m.lsig!==sig)row.v=next(row.v)
   all.set(id,row);refs.set(id,[area,m])
   Object.assign(m,{lid:id,lv:row.v,lsig:sig})
  }
 }
 for(const [id,r] of Object.entries(prior))if(!all.has(id)&&validId(id)&&validRevision(r.v))
  all.set(id,{id,v:r.deleted?r.v:next(r.v),deleted:true})
 for(const r of remote.values()){
  const prev=all.get(r.id)
  if(prev&&prev.v>=r.v)continue
  if(r.deleted){
   const ref=refs.get(r.id)
   if(ref)state[ref[0]]=state[ref[0]].filter(m=>m!==ref[1])
   all.set(r.id,r);continue
  }
  const area=r.k==='fact'?'memory':'history'
  if(prev&&!prev.deleted&&prev.k!==r.k)throw Error('类型不一致')
  let m=refs.get(r.id)?.[1]
  if(area==='memory'){
   const same=state.memory.find(x=>x!==m&&x.text===r.b)
   if(same){
    if(r.p&&!same.pin){
     const existing=all.get(same.lid)
     same.pin=existing.p=true
     same.lv=existing.v=next(existing.v)
     same.lsig=signature(existing)
    }
    continue
   }
  }
  if(!m){m={};state[area].push(m);refs.set(r.id,[area,m])}
  Object.assign(m,{text:r.b,pin:r.p,ts:r.t,lid:r.id,lv:r.v,lsig:signature(r)})
  if(area==='history')Object.assign(m,{kind:['me','screen','photo'].includes(r.k)?'me':'her',intimate:false,lanOwner:owner,
    syncKind:r.k,skip:!['me','her'].includes(r.k),pair:r.pair,note:r.n})
  all.set(r.id,r)
 }
 state.history.sort((a,b)=>a.ts-b.ts)
 state.lanIndex=Object.fromEntries([...all].map(([id,r])=>[id,{v:r.v,deleted:!!r.deleted}]))
 return [...all.values()]
}
