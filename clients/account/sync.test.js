import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {api,createSync} from '../web/public/account/sync.js'
import defaults from '../web/public/account/project.js'

test('OTP purpose, registration, password reset, reauthentication and legacy account requests',async t=>{
  const email='test@example.org',password='example-password',code='001234'
  const session={access_token:'access',refresh_token:'refresh',expires_in:3600,user:{email,id:'example'}}
  let state={items:{茶:true},account:null}
  const store={
    read:()=>structuredClone(state),
    write:async(_,next)=>{state=structuredClone(next);return true}
  }
  const engine=createSync(store)
  const calls=[]
  let status=200
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const path=url.slice(new URL(url).origin.length)
    calls.push([path,JSON.parse(options.body)])
    if(path==='/rest/v1/rpc/pet_memory')return Response.json({items:{茶:true},revision:1},{status})
    return Response.json(path.endsWith('/otp')||path.endsWith('/reset')?{}:session,{status})
  })
  for(const purpose of ['signup','login','reset']){
    await engine.send(defaults,email,purpose)
    assert.deepEqual(calls.at(-1),['/auth/v1/otp',{email,purpose}])
  }
  const preview=await engine.signup(defaults,email,password,code)
  assert.deepEqual(calls.at(-2),['/auth/v1/signup',{email,password,code}])
  assert.equal(state.account,null)
  await engine.join(preview,true)
  const device=state.account.device
  await engine.reset(defaults,email,password,code)
  assert.deepEqual(calls.at(-1),['/auth/v1/reset',{email,password,code}])
  assert.equal(state.account.refresh,'')
  await assert.rejects(engine.tick(),/重新登录/)
  assert.equal(await engine.password(defaults,email,password),null)
  assert.deepEqual(calls.at(-2),['/auth/v1/token?grant_type=password',{email,password}])
  status=401
  state.items.梨=true
  await assert.rejects(engine.tick(),/重新登录/)
  assert.deepEqual(state.account.pending.body.additions,{梨:true})
  await assert.rejects(engine.verify(defaults,email,code),/验证码/)
  status=404
  await assert.rejects(engine.verify(defaults,email,code),/尚未注册/)
  status=409
  await assert.rejects(engine.signup(defaults,email,password,code),/已注册/)
  status=503
  await assert.rejects(engine.send(defaults,email,'reset'),/邮件服务/)
  status=429
  await assert.rejects(engine.send(defaults,email,'login'),{status:429})
  status=200
  assert.equal(await engine.verify(defaults,email,code),null)
  assert.deepEqual(calls.at(-2),['/auth/v1/verify',{email,code}])
  assert.equal(state.account.device,device)
  assert.equal(state.account.pending,null)
  const legacy={url:'https://legacy.supabase.co',key:'sb_publishable_test'}
  await api.send(legacy,email,'login')
  assert.deepEqual(calls.at(-1),['/auth/v1/otp',{email,create_user:false}])
  await api.verify(legacy,email,code)
  assert.deepEqual(calls.at(-1),['/auth/v1/verify',{type:'email',email,token:code}])
})

test('independent device choices, reconnect, replay, and account isolation',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`create schema auth; create role anon; create role authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as
      $$select current_setting('app.uid')::uuid$$;`)
    await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
    const uid=crypto.randomUUID(),other=crypto.randomUUID()
    await db.query('insert into auth.users values($1),($2)',[uid,other])
    await db.exec('set role authenticated')
    const rpc=(user,body)=>db.transaction(async tx=>{
      await tx.query("select set_config('app.uid',$1,true)",[user])
      const {rows}=await tx.query('select public.pet_memory($1,$2,$3,$4,$5) as result',[
        body.device_id??null,body.step??0,body.additions??{},body.pins??{},body.removals??[]])
      return rows[0].result
    })
    let loseResponse=false,calls=0
    const fake={
      verify:async()=>({access_token:'test',refresh_token:'local',expires_in:3600,user:{id:uid,email:'test@example.org'}}),
      cloud:async(_,body)=>{
        calls++;const result=await rpc(uid,body)
        if(loseResponse){loseResponse=false;throw Error('network lost')}
        return result
      }
    }
    function device(items){
      let state={items,account:null}
      const store={read:()=>structuredClone(state),write:async(_,value)=>{state=structuredClone(value);return true}}
      return {engine:createSync(store,fake),state:()=>state}
    }
    const a=device({梨:false,茶:false}),b=device({梨:true,散步:false}),c=device({仅本地:true})
    await a.engine.tick()
    assert.equal(calls,0)
    const login=d=>d.engine.verify({},'test@example.org','000000')
    const [pa,pb,pc]=await Promise.all([login(a),login(b),login(c)])
    await c.engine.join(pc,false)
    assert.deepEqual({...c.state().items},{})
    const whilePending=await login(device({另外:true}))
    await Promise.all([a.engine.join(pa,true),b.engine.join(pb,true)])
    const d=device({另外:true})
    await assert.rejects(d.engine.join(whilePending,false),/重新选择/)
    assert.equal(d.state().account,null)
    await c.engine.tick()
    assert.deepEqual({...c.state().items},{梨:true,茶:false,散步:false})
    await a.engine.tick()
    a.state().items.茶=true
    await a.engine.tick()
    delete a.state().items.茶
    loseResponse=true
    await assert.rejects(a.engine.tick(),/network lost/)
    assert(a.state().account.pending)
    c.state().items.茶=true
    await c.engine.tick()
    assert(!Object.hasOwn(c.state().items,'茶'))
    c.state().items.新条目=false
    await c.engine.tick()
    a.state().items.离线修改=true
    await a.engine.tick();await a.engine.tick()
    await b.engine.tick()
    assert.deepEqual({...b.state().items},{梨:true,散步:false,新条目:false,离线修改:true})
    assert.deepEqual((await rpc(other,{})).items,{})
    await assert.rejects(db.query('select * from pet_sync.accounts'),/permission denied/)
    await db.exec('set role anon')
    await assert.rejects(db.query('select public.pet_memory()'),/permission denied/)
    await c.engine.logout(false)
    assert.deepEqual(c.state(),{items:{仅本地:true},account:null})
  }finally{await db.close()}
})
