'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const {DatabaseSync} = require('node:sqlite')
const {randomUUID} = require('node:crypto')
const {createHandler} = require('./server')

async function setup(t,delivery){
  const db=new DatabaseSync(':memory:')
  const inbox=[]
  const server=http.createServer(createHandler(db, delivery===undefined?async message=>inbox.push(message):delivery))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();db.close()})
  const auth='/auth/v1/',memory='/rest/v1/rpc/pet_memory'
  async function post(path,body,access,status=200){
    const headers={'Content-Type':'application/json'}
    if(access)headers.Authorization='Bearer '+access
    const res=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers,body:JSON.stringify(body)})
    assert.equal(res.status,status,path)
    return res.json()
  }
  async function send(email,purpose){
    const before=inbox.length
    assert.deepEqual(await post(auth+'otp',{email,purpose}),{})
    assert.equal(inbox.length,before+1)
    const message=inbox.at(-1)
    assert.equal(message.email,email.toLowerCase())
    assert.equal(message.purpose,purpose)
    assert.match(message.code,/^\d{6}$/)
    return message.code
  }
  return {auth,memory,db,post,send}
}
test('verified registration, isolated sessions, refresh, logout and sync',async t=>{
  const {auth,memory,post,send}=await setup(t)
  async function login(email){
    const password=randomUUID()
    const code=await send(email,'signup')
    const signup=await post(auth+'signup',{email,password,code})
    assert.deepEqual(Object.keys(signup.user).sort(),['email','id'])
    await post(auth+'signup',{email,password,code},null,401)
    await post(auth+'token?grant_type=password',{email,password:'invalid-password'},null,401)
    const session=await post(auth+'token?grant_type=password',{email:email.toUpperCase(),password})
    assert.equal(session.user.id,signup.user.id)
    return session
  }
  const a=await login('a@example.org'),b=await login('b@example.org')
  await post(memory,{},null,401)
  const patch={device_id:randomUUID(),step:1,additions:{茶:true}}
  const result=await post(memory,patch,a.access_token)
  assert.equal(result.items.茶,true)
  assert.deepEqual(await post(memory,{},b.access_token),{items:{},revision:0})
  const refreshed=await post(auth+'token?grant_type=refresh_token',{refresh_token:a.refresh_token})
  assert.deepEqual(await post(memory,patch,refreshed.access_token),result)
  await post(memory,{},a.access_token,401)
  await post(auth+'logout?scope=local',{},refreshed.access_token)
  await post(memory,{},refreshed.access_token,401)
  await post(auth+'token?grant_type=refresh_token',{refresh_token:a.refresh_token},null,401)
  await post(memory,{},b.access_token)
})

test('password reset revokes every session and other codes, retains memory',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {auth,memory,post,send}=await setup(t)
  const email='a@example.org',password=randomUUID()
  const initial=await post(auth+'signup',{email,password,code:await send(email,'signup')})
  const patch={device_id:randomUUID(),step:1,additions:{pear:false}}
  await post(memory,patch,initial.access_token)
  const code=await send(email.toUpperCase(),'login')
  await post(auth+'reset',{email,password,code},null,401)
  const second=await post(auth+'verify',{email,code})
  assert.equal(initial.user.id,second.user.id)
  await post(auth+'verify',{email,code},null,401)
  t.mock.timers.tick(61000)
  const login=await send(email,'login')
  const reset=await send(email,'reset')
  const next=randomUUID()
  await post(auth+'reset',{email,code:reset,password:'short'},null,400)
  assert.deepEqual(await post(auth+'reset',{email,code:reset,password:next}),{})
  await post(auth+'reset',{email,code:reset,password},null,401)
  await post(auth+'verify',{email,code:login},null,401)
  for(const old of [initial,second]){
    await post(memory,{},old.access_token,401)
    await post(auth+'token?grant_type=refresh_token',{refresh_token:old.refresh_token},null,401)
  }
  await post(auth+'token?grant_type=password',{email,password},null,401)
  const fresh=await post(auth+'token?grant_type=password',{email,password:next})
  assert.deepEqual((await post(memory,{},fresh.access_token)).items,patch.additions)
  await post(auth+'signup',{email,password,code:await send(email,'signup')},null,409)
})

test('OTP is limited, scoped to recipient and purpose, expires and locks after five misses',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {auth,post,send,db}=await setup(t)
  const email='b@example.org', password=randomUUID()
  await post(auth+'otp',{email,purpose:'other'},null,400)
  await post(auth+'signup',{email,password},null,400)
  const code=await send(email,'signup')
  await post(auth+'otp',{email:email.toUpperCase(),purpose:'signup'},null,429)
  await post(auth+'signup',{email:'c@example.org',password,code},null,401)
  await post(auth+'verify',{email,code},null,401)
  const bad=code==='000000'?'000001':'000000'
  for(let i=0;i<5;i++)await post(auth+'signup',{email,password,code:bad},null,401)
  await post(auth+'signup',{email,password,code},null,401)
  t.mock.timers.tick(61000)
  const expired=await send(email,'signup')
  t.mock.timers.tick(600000)
  await post(auth+'signup',{email,password,code:expired},null,401)
  await post(auth+'verify',{email,code:await send(email,'login')},null,404)
  await post(auth+'reset',{email,password,code:await send(email,'reset')},null,404)
  assert.equal(db.prepare('select count(*) as n from users').get().n,0)
})

test('a mail outage cannot be used to register or expose a delivery error',async t=>{
  for(const sendCode of [null,async()=>{throw Error('private provider response')}]){
    const {auth,post}=await setup(t,sendCode)
    const email='a@example.org'
    assert.deepEqual(await post(auth+'otp',{email,purpose:'signup'},null,503),{})
    await post(auth+'signup',{email,code:'123456',password:randomUUID()},null,401)
  }
})

test('unverified legacy accounts require the original password',async t=>{
  const {auth,post,send,db}=await setup(t)
  const email='legacy@example.org',password=randomUUID()
  await post(auth+'signup',{email,password,code:await send(email,'signup')})
  db.exec('update users set verified=0')
  await post(auth+'verify',{email,code:await send(email,'login')},null,404)
  await post(auth+'reset',{email,password:randomUUID(),code:await send(email,'reset')},null,404)
  await post(auth+'token?grant_type=password',{email,password})
})
