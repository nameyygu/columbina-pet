export function memoryMap(items){
  const result=Object.create(null)
  for(const {text,pin} of items){
    if(typeof text!=='string'||!text.trim()||text.length>400||typeof pin!=='boolean')throw Error('记忆格式无效')
    result[text]=result[text]===true||pin
  }
  return result
}
export function delta(before,after){
  const additions=Object.create(null),pins=Object.create(null)
  for(const [text,pin] of Object.entries(after)){
    if(!Object.hasOwn(before,text))additions[text]=pin
    else if(before[text]!==pin)pins[text]=pin
  }
  return {additions,pins,removals:Object.keys(before).filter(text=>!Object.hasOwn(after,text))}
}
function changed(d){return Object.keys(d.additions).length||Object.keys(d.pins).length||d.removals.length}
export function apply(items,d){
  const map=Object.assign(Object.create(null),items)
  for(const text of d.removals)delete map[text]
  for(const [text,pin] of Object.entries(d.additions))map[text]=map[text]===true||pin
  for(const [text,pin] of Object.entries(d.pins))if(Object.hasOwn(map,text))map[text]=pin
  return map
}
export function project(url,key){
  url=url.trim().replace(/\/$/,'')
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!/^sb_publishable_[\w-]+$/.test(key.trim()))
    throw Error('请填写 Supabase 项目的 HTTPS 地址和 publishable key')
  return {url,key:key.trim()}
}
async function request(cfg,path,body,token){
  project(cfg.url,cfg.key)
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000)
  try{
    const headers={'Content-Type':'application/json',apikey:cfg.key}
    if(token)headers.Authorization='Bearer '+token
    const res=await fetch(cfg.url+path,{method:'POST',headers,body:JSON.stringify(body),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal})
    if(!res.ok)throw Error(res.status===429?'请求太频繁，请稍后重试':
      res.status===401||res.status===403?'登录已失效或项目配置错误，请重新验证邮箱':
      res.status===404?'同步服务尚未配置':path.includes('/auth/')?'邮箱验证失败，请检查验证码和项目配置':'同步失败，请检查数据库配置或记忆容量')
    return await res.json()
  }finally{clearTimeout(timer)}
}
export const api={
  send:(cfg,email)=>request(cfg,'/auth/v1/otp',{email,create_user:true}),
  verify:(cfg,email,token)=>request(cfg,'/auth/v1/verify',{type:'email',email,token}),
  refresh:s=>request(s,'/auth/v1/token?grant_type=refresh_token',{refresh_token:s.refresh}),
  cloud:(s,body)=>request(s,'/rest/v1/rpc/pet_memory',body,s.access)
}
function tokens(response){
  if(!response.access_token||!response.refresh_token||!response.user?.id)throw Error('登录服务返回无效')
  return {access:response.access_token,refresh:response.refresh_token,
    expires:Date.now()+response.expires_in*1000,user:response.user.id,email:response.user.email}
}
function validate(cloud){
  if(!cloud||!Number.isSafeInteger(cloud.revision)||!cloud.items||Array.isArray(cloud.items)||typeof cloud.items!=='object')
    throw Error('云端数据格式无效')
  memoryMap(Object.entries(cloud.items).map(([text,pin])=>({text,pin})))
  return cloud
}
export function createSync(store,remote=api){
  let running=null
  function run(work){
    if(running)return Promise.reject(Error('同步进行中，请稍候'))
    running=Promise.resolve().then(work).finally(()=>{running=null})
    return running
  }
  async function update(fn){
    for(let i=0;i<5;i++){
      const snap=store.read()
      const next=fn(snap)
      if(await store.write(snap,next))return
    }
    throw Error('本机记忆正在变更，请重试')
  }
  async function sync(){
    let {account:a,items:sent}=store.read()
    if(!a)return
    if(Date.now()+60000>=a.expires){
      const fresh=tokens(await remote.refresh(a))
      if(fresh.user!==a.user)throw Error('账号不一致')
      await update(s=>{
        if(s.account?.device!==a.device)throw Error('账号已变更')
        return {...s,account:{...s.account,...fresh}}
      })
      a=store.read().account
    }
    let pending=a.pending
    if(!pending){
      const edits=delta(a.base,sent)
      if(changed(edits)){
        pending={sent,body:{device_id:a.device,step:a.seq+1,...edits}}
        await update(s=>{
          if(s.account?.device!==a.device||s.account.seq!==a.seq)throw Error('账号已变更')
          return {...s,account:{...s.account,pending}}
        })
      }
    }
    const cloud=validate(await remote.cloud(a,pending?.body||{}))
    const captured=pending?.sent||sent
    if(!pending&&cloud.revision===a.revision&&Date.now()-a.last<60000)return
    await update(s=>{
      if(s.account?.device!==a.device)throw Error('账号已变更')
      const items=apply(cloud.items,delta(captured,s.items))
      return {items,account:{...s.account,base:cloud.items,pending:null,
        seq:pending?.body.step??a.seq,revision:cloud.revision,last:Date.now()}}
    })
  }
  return {
    busy:()=>!!running,
    tick:()=>running||run(sync),
    send:(cfg,email)=>run(()=>remote.send(cfg,email)),
    verify:(cfg,email,code)=>run(async()=>{
      const session={...cfg,...tokens(await remote.verify(cfg,email,code))}
      const current=store.read().account
      if(current){
        if(current.user!==session.user||current.url!==session.url)throw Error('请使用当前账号重新验证')
        await update(s=>({...s,account:{...s.account,...session}}))
        await sync()
        return null
      }
      return {session,cloud:validate(await remote.cloud(session,{})),local:store.read().items}
    }),
    join:(preview,merge)=>run(async()=>{
      const cloud=validate(await remote.cloud(preview.session,{}))
      if(!merge&&(preview.cloud.revision!==cloud.revision||changed(delta(preview.local,store.read().items)))){
        preview.cloud=cloud;preview.local=store.read().items
        throw Error('记忆已变化，请核对数量并重新选择')
      }
      await update(s=>{
        if(s.account)throw Error('设备已登录')
        if(!merge&&changed(delta(preview.local,s.items)))throw Error('本机记忆已变化，请重新核对')
        const device=crypto.randomUUID()
        const pending=merge?{sent:s.items,body:{device_id:device,step:1,additions:s.items}}:null
        return {account:{...preview.session,device,seq:0,base:cloud.items,pending,last:0,local:s.items},
          items:merge?s.items:cloud.items}
      })
      await sync()
    }),
    logout:keep=>run(()=>update(s=>({account:null,items:keep?s.items:(s.account?.local??s.items)})))
  }
}
