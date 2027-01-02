import defaults from './project.js'

const owns=(map,key)=>Object.prototype.hasOwnProperty.call(map,key)
function deviceId(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID()
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64
  bytes[8]=(bytes[8]&63)|128
  return Array.from(bytes,(byte,i)=>([4,6,8,10].includes(i)?'-':'')+byte.toString(16).padStart(2,'0')).join('')
}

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
    if(!owns(before,text))additions[text]=pin
    else if(before[text]!==pin)pins[text]=pin
  }
  return {additions,pins,removals:Object.keys(before).filter(text=>!owns(after,text))}
}
function changed(d){return Object.keys(d.additions).length||Object.keys(d.pins).length||d.removals.length}
export function apply(items,d){
  const map=Object.assign(Object.create(null),items)
  for(const text of d.removals)delete map[text]
  for(const [text,pin] of Object.entries(d.additions))map[text]=map[text]===true||pin
  for(const [text,pin] of Object.entries(d.pins))if(owns(map,text))map[text]=pin
  return map
}
export function project(url,key=''){
  url=url.trim().replace(/\/$/,'')
  if(url===defaults.url&&!key)return {url}
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!/^sb_publishable_[\w-]+$/.test(key.trim()))
    throw Error('无法连接原账号服务，请退出后重新登录。')
  return {url,key:key.trim()}
}
function expiredSession(){
  return Object.assign(Error('登录已失效，请重新登录后继续同步。'),{reauth:true})
}
async function request(cfg,path,body,token){
  const source=project(cfg.url,cfg.key)
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000)
  try{
    const headers={'Content-Type':'application/json'}
    if(source.key)headers.apikey=source.key
    if(token)headers.Authorization='Bearer '+token
    const res=await fetch(source.url+path,{method:'POST',headers,body:JSON.stringify(body),
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal})
    if(res.status===429)throw Object.assign(Error('操作频繁，请稍后重试。'),{status:429})
    if(path==='/auth/v1/otp'&&res.status===503)throw Error('邮件服务暂时不可用，请稍后重试。')
    if(path.includes('grant_type=password')&&res.status===401)throw Error('邮箱或密码有误，请重试。')
    if(path.includes('grant_type=refresh_token')&&[400,401,403].includes(res.status))throw expiredSession()
    if(path==='/auth/v1/signup'&&res.status===409)throw Error('该邮箱已注册，请直接登录。')
    if(!source.key&&res.status===404&&(path==='/auth/v1/verify'||path==='/auth/v1/reset'))
      throw Error('该邮箱尚未注册，请先注册。')
    if((res.status===401||res.status===403)&&['/auth/v1/verify','/auth/v1/signup','/auth/v1/reset'].includes(path))
      throw Error('验证码有误或已过期，请检查后重试。')
    if(res.status===400&&!source.key&&path.startsWith('/auth/'))throw Error('输入格式有误，请检查后重试。')
    if(res.status===401||res.status===403)throw expiredSession()
    if(res.status===413)throw Error('记忆超过同步容量，请先导出并整理记忆。')
    if(!res.ok)throw Error(path.includes('/auth/')?'邮箱或验证码有误，请检查后重试。':'同步失败，请稍后重试。')
    if(res.status===204)return {}
    return await res.json()
  }finally{clearTimeout(timer)}
}
export const api={
  password:(cfg,email,password)=>request(cfg,'/auth/v1/token?grant_type=password',{email,password}),
  signup:(cfg,email,password,code)=>request(cfg,'/auth/v1/signup',{email,password,code}),
  send:(cfg,email,purpose)=>request(cfg,'/auth/v1/otp',cfg.key?{email,create_user:false}:{email,purpose}),
  verify:(cfg,email,code)=>request(cfg,'/auth/v1/verify',cfg.key?{type:'email',email,token:code}:{email,code}),
  reset:(cfg,email,password,code)=>request(cfg,'/auth/v1/reset',{email,password,code}),
  refresh:s=>request(s,'/auth/v1/token?grant_type=refresh_token',{refresh_token:s.refresh}),
  logout:s=>request(s,'/auth/v1/logout?scope=local',{},s.access),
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
  async function clearTokens(account){
    await update(s=>{
      if(s.account?.device!==account.device)throw Error('账号已变更')
      return {...s,account:{...s.account,access:'',refresh:'',expires:0}}
    })
  }
  async function sync(){
    const {account,items}=store.read()
    if(!account)return
    if(!account.refresh)throw expiredSession()
    try{await synchronize(account,items)}
    catch(error){
      if(error.reauth)await clearTokens(account)
      throw error
    }
  }
  async function synchronize(a,sent){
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
  async function login(cfg,credentials){
    const session={...cfg,...tokens(await credentials)}
    const current=store.read().account
    if(current){
      if(current.user!==session.user||current.url!==session.url)throw Error('请使用当前账号重新验证')
      await update(s=>({...s,account:{...s.account,...session}}))
      await sync()
      return null
    }
    try{return {session,cloud:validate(await remote.cloud(session,{})),local:store.read().items}}
    catch(error){revoke(session);throw error}
  }
  function revoke(session){
    if(session?.access&&remote.logout)remote.logout(session).catch(()=>{})
  }
  return {
    busy:()=>!!running,
    cancel:preview=>revoke(preview?.session),
    tick:()=>running||run(sync),
    send:(cfg,email,purpose='login')=>run(()=>remote.send(cfg,email,purpose)),
    verify:(cfg,email,code)=>run(()=>login(cfg,remote.verify(cfg,email,code))),
    password:(cfg,email,password)=>run(()=>login(cfg,remote.password(cfg,email,password))),
    signup:(cfg,email,password,code)=>run(()=>login(cfg,remote.signup(cfg,email,password,code))),
    reset:(cfg,email,password,code)=>run(async()=>{
      const current=store.read().account
      if(current&&(current.url!==cfg.url||current.email!==email))throw Error('请使用当前账号重置密码。')
      await remote.reset(cfg,email,password,code)
      if(current)await clearTokens(current)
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
        const device=deviceId()
        const pending=merge?{sent:s.items,body:{device_id:device,step:1,additions:s.items}}:null
        return {account:{...preview.session,device,seq:0,base:cloud.items,pending,last:0,local:s.items},
          items:merge?s.items:cloud.items}
      })
      await sync()
    }),
    logout:keep=>run(async()=>{
      const old=store.read().account
      await update(s=>({account:null,items:keep?s.items:(s.account?.local??s.items)}))
      revoke(old)
    })
  }
}
