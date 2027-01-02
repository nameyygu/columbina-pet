'use strict'
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { local, prompt, unpack, named } = require('./conversation')
const { checked } = require('./upstream')

const suffix = {CHAT:'/chat/completions', RESPONSES:'/responses', CLAUDE:'/messages', GEMINI:'/models/{model}:generateContent'}
const sessionId = () => 'ses_' + randomUUID().replaceAll('-', '')
const defaults = () => ({provider:'',url:'',protocol:'CHAT',model:'',vision:'',key:'',exact:false,
  opencode:false,reference:true,session:sessionId()})

function settings(input, old) {
  const next = defaults()
  for (const name of ['provider','url','protocol','model','vision','key']) next[name] = String(input[name] || '').trim()
  for (const name of ['exact','opencode','reference']) next[name] = !!input[name]
  if (!Object.hasOwn(suffix,next.protocol) || !next.model) throw Error('请填写聊天模型并选择协议')
  next.url = next.url.replace(/\/+$/, '')
  if (!next.key && next.url === old.url) next.key = old.key
  if (!next.key) throw Error('请输入此接口的 API Key')
  if (next.url === old.url && next.key === old.key) next.session = old.session
  endpoint(next, next.model)
  if (next.vision) endpoint(next, next.vision)
  return next
}

function endpoint(cfg, model) {
  let target = cfg.url
  if (cfg.protocol === 'GEMINI') {
    model = model.replace(/^models\//,'')
    if (!/^[\w.-]+$/.test(model)) throw Error('请检查 Gemini 模型 ID')
  }
  if (!cfg.exact && !target.endsWith(suffix[cfg.protocol]) && !(cfg.protocol === 'GEMINI' && target.endsWith(':generateContent'))) target += suffix[cfg.protocol]
  let url
  try { url = new URL(target.replace('{model}',model)) } catch { throw Error('请检查接口地址') }
  const loopback = ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    /[\\\s?#]/.test(target) || url.username || url.password) throw Error('请填写无参数的 HTTPS 接口地址，本机接口也可用 HTTP')
  return url
}

function imagePart(format, url) {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(url)
  if (!match) throw Error('图片格式不正确')
  const [,mime,data] = match
  if (format === 'GEMINI') return {inlineData:{mimeType:mime,data}}
  if (format === 'CLAUDE') return {type:'image',source:{type:'base64',media_type:mime,data}}
  if (format === 'RESPONSES') return {type:'input_image',image_url:url}
  return {type:'image_url',image_url:{url,detail:'high'}}
}

function routes(input, old) {
  const next=settings(input,old)
  if(input.backup?.url?.trim()){
    next.backup=settings({...input.backup,protocol:next.protocol,exact:next.exact},old.backup||defaults())
    next.autoBackup=input.autoBackup===true
    next.preferB=input.preferB===true
  } else if(input.preferB || input.autoBackup || input.backup?.key) throw Error('请填写线路 B 地址')
  return next
}

const cooldown=new WeakMap()
async function request(cfg, system, text, images, signal) {
  if(cfg.preferB && !cfg.backup) throw Error('线路 B 配置不完整')
  const main=cfg.preferB?cfg.backup:cfg
  if(!cfg.autoBackup || !cfg.backup) return single(main,system,text,images,signal)
  const spare=cfg.backup
  const reversed=Date.now()<(cooldown.get(spare)||0)
  const alternate=cfg.preferB?cfg:spare
  const first=reversed?alternate:main
  const timer=AbortSignal.timeout(images.length?120000:45000)
  try {
    return await single(first,system,text,images,signal?AbortSignal.any([signal,timer]):timer)
  } catch(e) {
    const network=['ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']
    if(signal?.aborted || e.policy || !(timer.aborted || e.transient || network.includes(e.cause?.code))) throw e
    cooldown.delete(spare)
    const result=await single(reversed?main:alternate,system,text,images,signal)
    if(!reversed)cooldown.set(spare,Date.now()+120000)
    return result
  }
}

async function single(cfg, system, text, images, signal) {
  const format = cfg.protocol
  const model = (images.length && cfg.vision) || cfg.model
  const url = endpoint(cfg, model)
  const headers = {'Content-Type':'application/json','User-Agent':'Columbina-Windows/'+require('./data/version.json').version}
  if (url.hostname === 'opencode.ai' || cfg.opencode) headers['x-opencode-session'] = cfg.session
  const parts = images.map(img => imagePart(format,img))
  const messages = [{role:'user',content:[{type:format === 'RESPONSES'?'input_text':'text',text},...parts]}]
  let body
  if (format === 'GEMINI') {
    headers['x-goog-api-key'] = cfg.key
    body = {systemInstruction:{parts:[{text:system}]},contents:[{role:'user',parts:[{text},...parts]}]}
  } else if (format === 'CLAUDE') {
    headers['x-api-key'] = cfg.key
    headers['anthropic-version'] = '2023-06-01'
    body = {model,system,messages,max_tokens:4096}
  } else {
    headers.Authorization = 'Bearer ' + cfg.key
    body = format === 'RESPONSES' ? {model,instructions:system,input:messages,store:false} :
      {model,messages:[{role:'system',content:system},...messages]}
    if (!images.length && format === 'CHAT') messages[0].content = text
  }
  const send = () => fetch(url,{method:'POST',redirect:'error',signal,headers,body:JSON.stringify(body)})
  let response = await send()
  let data = await response.json().catch(e=>{if(e instanceof SyntaxError)return null;throw e})
  if (format === 'CHAT' && images.length && [400,422].includes(response.status) &&
      /(?:unsupported|not supported|unknown|invalid|not permitted|不支持).{0,80}detail|detail.{0,80}(?:unsupported|not supported|unknown|invalid|not permitted|不支持)/i.test(data?.error?.message || '')) {
    for (const part of parts) delete part.image_url.detail
    response = await send()
    data = await response.json().catch(e=>{if(e instanceof SyntaxError)return null;throw e})
  }
  try { checked(data,response.status) } catch(e) {
    e.transient=[408,429].includes(response.status)||response.status>=500
    throw e
  }
  const blocks = list => (list || []).filter(p => !p.thought && typeof p.text === 'string').map(p=>p.text).join('\n')
  let raw
  if (format === 'CLAUDE') raw = blocks(data?.content)
  else if (format === 'GEMINI') raw = blocks(data?.candidates?.[0]?.content?.parts)
  else if (format === 'RESPONSES') raw = blocks(data?.output?.flatMap(o=>o.content || []))
  else raw = data?.choices?.[0]?.message?.content
  if (typeof raw !== 'string' || !raw.trim()) throw Error('接口没有返回文字，请检查模型和协议')
  return raw
}

async function reply(cfg, data, signal) {
  if (!cfg.key) {
    if (data.images.length) throw Error('请在设置中接入支持图片的模型')
    return unpack(local(data),data)
  }
  let {system,user,storyUsed} = prompt(data)
  const images = [...data.images]
  if (data.screen && images.length === 1) {
    system += '\n对方主动分享了一张电脑截图。以画面内容和随图问题为主，注意发言人和引用关系。'
    if (cfg.reference && fs.existsSync(path.join(__dirname,'data/reference.png'))) {
      images.unshift('data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'data/reference.png')).toString('base64'))
      user += '\n第一张图是你的外观参考，第二张才是对方分享的屏幕。'
    }
  }
  const transport = data.intimate && cfg.session ? {...cfg,session:cfg.session+'-intimate'} : cfg
  const raw = await request(transport,system,user,images,signal)
  return unpack(raw,data,storyUsed)
}
async function summarize(cfg,rows,intimate,signal,options={}){
  const source=rows.filter(m=>typeof m.text==='string'&&!/密码|私钥|令牌|密钥|验证码|身份证|银行卡|api.?key|bearer |sk-|\d{11}/i.test(m.text)).map(m=>({来源:m.kind==="her"?"哥伦比娅":options.custom?"旅行者":"空",内容:m.text.slice(0,1500),选中:!!m.selected}))
  if(!source.some(m=>m.选中)||source.filter(m=>m.选中).length!==rows.filter(m=>m.selected).length)return ''
  const profile=require('./data/dialog-rules.json')
  const system=profile.memoSUMMARY+(options.auto?profile.memoAUTO:options.retry?profile.memoRETRY:'')
  const raw=await request({...cfg,session:sessionId()},system,JSON.stringify(source),[],signal)
  const result=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\x60{3}$/gi,''))
  if(typeof result.memory!=='string'||!result.memory.trim())return ''
  const main=result.memory.trim(),next=typeof result.followup==='string'?result.followup.trim():''
  const s=named(main+(!next||main.includes(next)?'':(/[。！？；]$/.test(main)?'':'。')+next),options.custom)
  return typeof s==='string'&&s.length<=400&&!/密码|私钥|令牌|密钥|验证码|身份证|银行卡|api.?key|bearer |sk-|\d{11}|^(无|null)$/i.test(s)?s.trim():''
}
module.exports = {routes,summarize,defaults,settings,reply,request,sessionId}
