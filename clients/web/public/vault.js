// Store only encrypted snapshots and a non-exportable browser key.
const request = req=>new Promise((ok,fail)=>{
  req.onsuccess=()=>ok(req.result)
  req.onerror=()=>fail(req.error)
})
function finished(tx){
  return new Promise((ok,fail)=>{
    tx.oncomplete=ok
    tx.onabort=()=>fail(tx.error)
  })
}
export async function openVault(profile){
  const req=indexedDB.open('moon-chat',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('vault')
  const db=await request(req)
  const store=mode=>db.transaction('vault',mode).objectStore('vault')
  const candidate=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const os=store('readwrite')
  const key=await request(os.get('key'))||candidate
  if(key===candidate)os.put(key,'key')
  const encoder=new TextEncoder()
  const aad=encoder.encode(profile)
  const cipher=iv=>({name:'AES-GCM',iv,additionalData:aad})
  let queue=Promise.resolve(),seen=null
  return {
    async read(){
      const record=await request(store('readonly').get('state'))
      seen=record?.revision??null
      if(!record)return null
      if(record.profile!==profile){
        // A new cookie starts a fresh history and must not inherit the previous visitor's state.
        return null
      }
      const clear=await crypto.subtle.decrypt(cipher(record.iv),key,record.data)
      return JSON.parse(new TextDecoder().decode(clear))
    },
    write(value,slot='state'){
      if(slot!=='state'&&slot!=='preLan')throw Error('slot')
      const bytes=encoder.encode(JSON.stringify(value))
      const next=queue.then(async()=>{
        const iv=crypto.getRandomValues(new Uint8Array(12))
        const data=await crypto.subtle.encrypt(cipher(iv),key,bytes)
        const target=store('readwrite')
        if(slot==='preLan'){
          if(value===null)target.delete(slot)
          else target.put({iv,data,profile},slot)
          await finished(target.transaction)
          return
        }
        const current=await request(target.get('state'))
        if((current?.revision??null)!==seen)throw Error('本机数据已在其他窗口更新，请刷新')
        const revision=crypto.randomUUID()
        target.put({iv,data,profile,revision},'state')
        await finished(target.transaction)
        seen=revision
      })
      queue=next.catch(()=>{})
      return next
    }
  }
}
