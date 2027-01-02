'use strict'
const tcp=require('node:net'), udp=require('node:dgram'), os=require('node:os')
const crypto=require('node:crypto')
const port=38471, max=16*1024*1024
const privateIP=ip=>tcp.isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
const ips=()=>Object.values(os.networkInterfaces()).flat().filter(x=>!x.internal&&privateIP(x.address))
function seal(key,aad,obj){
 const iv=crypto.randomBytes(12), c=crypto.createCipheriv('aes-128-gcm',key,iv)
 c.setAAD(Buffer.from(aad))
 return Buffer.concat([iv,c.update(JSON.stringify(obj)),c.final(),c.getAuthTag()])
}
function open(key,aad,b){
 const c=crypto.createDecipheriv('aes-128-gcm',key,b.subarray(0,12))
 c.setAAD(Buffer.from(aad));c.setAuthTag(b.subarray(-16))
 return JSON.parse(Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString())
}
function host(key,exchange,local=false){
 const clients=new Set()
 const keys=()=>typeof key==='function'?key():[key]
 const discovery=udp.createSocket('udp4')
 discovery.on('error',()=>{})
 discovery.on('message',(data,r)=>{
  if(!privateIP(r.address)||data.length!==22)return
  for(const k of keys()){
   const tag='Moon2:'+crypto.createHash('sha256').update(k.toString('hex')).digest('hex').slice(0,16)
   if(data.toString()===tag){discovery.send(tag,r.port,r.address,()=>{});break}
  }
 })
 if(!local)discovery.bind(port+1)
 let problem='',online=0
 const server=tcp.createServer(socket=>{
  if(!local&&!privateIP(socket.remoteAddress)||clients.size>=6)return socket.destroy()
  clients.add(socket)
  socket.on('close',()=>clients.delete(socket))
  socket.on('error',()=>socket.destroy())
  socket.setTimeout(30000,()=>socket.destroy())
  let challenge,seq=0,parts=[],size=0,len=0,waiting=false
  const session={}
  function next(){
   challenge=crypto.randomBytes(24).toString('hex')
   socket.write(challenge)
  }
  next()
  socket.on('data',async chunk=>{
   try{
    if(waiting)throw Error()
    parts.push(chunk);size+=chunk.length
    if(!len&&size>=4)len=Buffer.concat(parts,4).readUInt32BE()
    if(size>max+4||len>max)throw Error()
    if(!len||size<len+4)return
    if(size!==len+4)throw Error()
    waiting=true
    const frame=Buffer.concat(parts).subarray(4)
    let req
    for(const k of keys()){
     if(session.key&&!session.key.equals(k))continue
     try{req=open(k,'phone:'+challenge,frame);session.key=k;break}catch{}
    }
    if(!req)throw Error()
    if(!/^[0-9a-f]{32}$/.test(req.nonce))throw Error()
    online=Date.now()
    const result=await exchange(req,session,seq++)
    const out=seal(session.key,'pc:'+challenge+req.nonce,result)
    if(out.length>max)throw Error()
    const header=Buffer.alloc(4);header.writeUInt32BE(out.length)
    socket.write(header);socket.write(out)
    parts=[];size=len=0;waiting=false
    next()
   }catch{socket.destroy()}
  })
 })
 server.on('error',()=>problem='端口不可用')
 server.listen(port,local?'127.0.0.1':'0.0.0.0')
 const beacon=udp.createSocket('udp4')
 beacon.on('error',()=>{})
 if(!local)beacon.bind(0,()=>beacon.setBroadcast(true))
 const timer=setInterval(()=>{
  if(local||!server.listening)return
  for(const x of ips()){
   const mask=x.netmask.split('.')
   const dest=x.address.split('.').map((v,i)=>Number(v)|(255-Number(mask[i]))).join('.')
   beacon.send('MoonLAN1',port,dest,()=>{})
  }
 },2500)
 return {server,status:()=>problem||(Date.now()-online<15000?'已连接':'等待手机连接'),close(){
  try{discovery.close()}catch{};clearInterval(timer);for(const c of clients)c.destroy()
  server.close();try{beacon.close()}catch{}
 }}
}
module.exports={host,ips}
