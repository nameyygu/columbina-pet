'use strict'
const fs = require('node:fs')
const {promisify} = require('node:util')
const https = require('node:https')
const {DatabaseSync} = require('node:sqlite')
const {randomBytes,randomUUID,randomInt,createHash,createHmac,scrypt,timingSafeEqual} = require('node:crypto')
const {createMemoryStore} = require('./memory')

const minute = 60000
const secret = () => randomBytes(32).toString('base64url')
const digest = text => createHash('sha256').update(text).digest('hex')
const fail = status => {throw Object.assign(Error('Request rejected'),{status})}

const derive = promisify(scrypt)

function createHandler(db,sendCode) {
  let active=0
  async function passwordHash(password,salt){
    if(active>=2)fail(429)
    active++
    try{
      return await derive(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024})
    }finally{active--}
  }
  const sync = createMemoryStore(db)
  db.exec(`
    create table if not exists users(id text primary key,email text unique not null,salt blob not null,verifier blob not null);
    create table if not exists sessions(
      refresh text primary key,access text unique not null,owner text not null references users(id),
      expires integer not null,refresh_until integer not null);
    create table if not exists quotas(name text primary key,hits integer not null,until integer not null);
  `)
  const query = sql => db.prepare(sql)
  // Password-only accounts must not be recoverable by an unverified address.
  if(!query('pragma table_info(users)').all().some(c=>c.name==='verified'))
    db.exec('alter table users add column verified integer not null default 0')
  function limit(name,max,window) {
    const now = Date.now()
    const row = query('select hits,until from quotas where name=?').get(name)
    if(row && row.until>now){
      if(row.hits>=max)fail(429)
      query('update quotas set hits=hits+1 where name=?').run(name)
    } else {
      query('insert or replace into quotas values(?,1,?)').run(name,now+window)
    }
  }
  function account(email) {
    if(typeof email!=='string'||email.length>254||!/^[-a-z0-9._+%]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email))fail(400)
    return email.toLowerCase()
  }
  const purposes=['signup','login','reset']
  const codes=new Map()
  function clearCodes(email){
    for(const purpose of purposes)codes.delete(purpose+':'+digest(email))
  }
  const otpKey=randomBytes(32)
  const codeHash=(key,code)=>createHmac('sha256',otpKey).update(key+'\0'+code).digest()
  let sending=0
  async function issue(email,purpose,ip){
    if(!purposes.includes(purpose))fail(400)
    if(!sendCode)fail(503)
    if(sending>=4)fail(429)
    const key=purpose+':'+digest(email)
    limit('send:ip:'+ip,24,60*minute)
    limit('send:cooldown:'+key,1,minute)
    limit('send:email:'+digest(email),8,60*minute)
    limit('send:hour',80,60*minute)
    limit('send:day',250,24*60*minute)
    const code=String(randomInt(1000000)).padStart(6,'0')
    const entry={hash:codeHash(key,code),expires:Date.now()+10*minute,remaining:5}
    codes.set(key,entry)
    sending++
    try{
      await sendCode({email,purpose,code})
    }catch{
      if(codes.get(key)===entry)codes.delete(key)
      fail(503)
    }finally{sending--}
    return {}
  }
  function consume(email,purpose,code,ip){
    limit('verify:'+ip,50,10*minute)
    if(typeof code!=='string'||!/^\d{6}$/.test(code))fail(400)
    const key=purpose+':'+digest(email)
    const entry=codes.get(key)
    if(!entry||entry.expires<=Date.now())fail(401)
    if(!timingSafeEqual(entry.hash,codeHash(key,code))){
      if(--entry.remaining===0)codes.delete(key)
      fail(401)
    }
    codes.delete(key)
  }
  function checkedPassword(password){
    if(typeof password!=='string'||!password.trim()||!password.isWellFormed())fail(400)
    const length=Array.from(password).length
    if(length<8||length>128)fail(400)
    return password
  }
  function verifiedUser(email){
    const user=query('select id,email from users where email=? and verified=1').get(email)
    if(!user)fail(404)
    return user
  }
  function session(user,refresh=secret()) {
    const access=secret(), now=Date.now()
    query('insert or replace into sessions values(?,?,?,?,?)')
      .run(digest(refresh),digest(access),user.id,now+60*minute,now+90*24*60*minute)
    return {user,access_token:access,refresh_token:refresh,expires_in:3600}
  }
  function owner(req) {
    const bearer = req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)
    if(!bearer)fail(401)
    const row=query('select owner,access from sessions where access=? and expires>?').get(digest(bearer[1]),Date.now())
    if(!row)fail(401)
    return row
  }
  let nextCleanup=0
  async function route(req,body) {
    const ip=req.socket.remoteAddress
    const now=Date.now()
    if(now>=nextCleanup){
      for(const [key,value] of codes)if(value.expires<=now)codes.delete(key)
      query('delete from quotas where until<=?').run(now)
      query('delete from sessions where refresh_until<=?').run(now)
      nextCleanup=now+minute
    }
    if(req.url==='/auth/v1/otp')return issue(account(body.email),body.purpose,ip)
    if(req.url==='/auth/v1/verify'){
      const email=account(body.email)
      consume(email,'login',body.code,ip)
      return session(verifiedUser(email))
    }
    if(req.url==='/auth/v1/signup'||req.url==='/auth/v1/reset'){
      const signup=req.url==='/auth/v1/signup'
      const email=account(body.email),password=checkedPassword(body.password)
      if(active>=2)fail(429)
      consume(email,signup?'signup':'reset',body.code,ip)
      const salt=randomBytes(16)
      const verifier=await passwordHash(password,salt)
      if(signup){
        const id=randomUUID()
        const created=query('insert or ignore into users(id,email,salt,verifier,verified) values(?,?,?,?,1)').run(id,email,salt,verifier)
        if(!created.changes)fail(409)
        clearCodes(email)
        return session({id,email})
      }
      const {id}=verifiedUser(email)
      db.exec('begin immediate')
      try{
        query('update users set salt=?,verifier=? where id=?').run(salt,verifier,id)
        query('delete from sessions where owner=?').run(id)
        query('delete from quotas where name=?').run('attempt:'+digest(email))
        db.exec('commit')
      }catch(error){
        if(db.isTransaction)db.exec('rollback')
        throw error
      }
      clearCodes(email)
      return {}
    }
    if(req.url==='/auth/v1/token?grant_type=password'){
      const email=account(body.email),password=checkedPassword(body.password)
      limit('login:'+ip,40,10*minute)
      limit('attempt:'+digest(email),15,10*minute)
      const user=query('select id,salt,verifier from users where email=?').get(email)
      const verifier=await passwordHash(password,user?.salt??randomBytes(16))
      if(!user||!timingSafeEqual(user.verifier,verifier)||
        !query('select 1 from users where id=? and salt=?').get(user.id,user.salt))fail(401)
      query('delete from quotas where name=?').run('attempt:'+digest(email))
      return session({id:user.id,email})
    }
    if(req.url==='/auth/v1/token?grant_type=refresh_token'){
      if(typeof body.refresh_token!=='string')fail(401)
      const user=query('select id,email from users join sessions on users.id=sessions.owner where refresh=? and refresh_until>?')
        .get(digest(body.refresh_token),now)
      if(!user)fail(401)
      return session(user,body.refresh_token)
    }
    const actor=owner(req)
    if(req.url==='/auth/v1/logout?scope=local'){
      query('delete from sessions where access=?').run(actor.access)
      return {}
    }
    if(req.url!=='/rest/v1/rpc/pet_memory')fail(404)
    limit('sync:'+actor.owner,120,minute)
    return sync(actor.owner,body)
  }
  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, apikey')
    res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS')
    res.setHeader('Access-Control-Max-Age','600')
    try{
      if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
      if(req.method==='GET'&&req.url==='/health'){
        res.end(JSON.stringify({ok:true}));return
      }
      if(req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json')fail(400)
      const memory=req.url==='/rest/v1/rpc/pet_memory'
      if(memory)owner(req)
      if(!memory&&!req.url.startsWith('/auth/v1/'))fail(404)
      const maxBytes=memory?10000000:4096
      if(Number(req.headers['content-length'])>maxBytes)fail(413)
      const chunks=[]
      let size=0
      for await(const chunk of req.iterator({destroyOnReturn:false})){
        size+=chunk.length
        if(size>maxBytes)fail(413)
        chunks.push(chunk)
      }
      let body
      try{body=JSON.parse(Buffer.concat(chunks))}catch{fail(400)}
      if(!body||typeof body!=='object'||Array.isArray(body))fail(400)
      res.end(JSON.stringify(await route(req,body)))
    }catch(error){
      if(!req.complete)req.resume()
      res.statusCode=Number.isInteger(error.status)?error.status:500
      res.end('{}')
    }
  }
}
module.exports={createHandler}

if(require.main===module){
  process.umask(0o077)
  const tls=()=>({
    key:fs.readFileSync('/etc/columbina-web/privkey.pem'),
    cert:fs.readFileSync('/etc/columbina-web/fullchain.pem'),minVersion:'TLSv1.2'
  })
  const db=new DatabaseSync('accounts.sqlite')
  db.exec('pragma journal_mode=WAL; pragma busy_timeout=5000; pragma foreign_keys=ON')
  const {createMailer}=require('./outlook')
  const server=https.createServer({...tls(),requestTimeout:30000,headersTimeout:10000},createHandler(db,createMailer()))
  let certificate=fs.statSync('/etc/columbina-web/fullchain.pem').mtimeMs
  setInterval(()=>{
    try{
      const latest=fs.statSync('/etc/columbina-web/fullchain.pem').mtimeMs
      if(latest!==certificate){
        server.setSecureContext(tls())
        certificate=latest
      }
    }catch{console.error('Certificate reload failed')}
  },60000).unref()
  process.on('SIGHUP',()=>{
    try{server.setSecureContext(tls())}catch{console.error('Certificate reload failed')}
  })
  server.listen(Number(process.env.PORT||27643),'0.0.0.0')
}
