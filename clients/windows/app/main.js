'use strict'
const {app,BrowserWindow,Menu,Tray,ipcMain,protocol,net,screen,dialog,safeStorage,
  nativeImage,powerMonitor,globalShortcut,clipboard} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {createInterface} = require('node:readline')
const {pathToFileURL} = require('node:url')
const {lines,pick} = require('./conversation')
const model = require('./model')
const {version} = require('./data/version.json')
const providers = require('./data/providers.json')
const {describe} = require('./upstream')
const {selectPicture} = require('./share-picker')
const {followPetShape} = require('./pet-shape')

protocol.registerSchemesAsPrivileged([{scheme:'moon',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])
const origin = 'moon://app/'
const pub = path.join(__dirname,'public')
let chat,pet,tray,quitting=false,drag,active,probe,locked=false,capturing=false
let cfg = model.defaults()
const shortcuts=['Ctrl+Alt+S','Ctrl+Shift+F8','Ctrl+Alt+F9']
let shortcutActive=false
const passKeys=['Ctrl+Shift+F9','Ctrl+Alt+F10']
let passThrough=false,passKey
let watcher
let prefs = {floatTop:true,chatTop:false,size:220,visible:true,walk:false,shortcut:shortcuts[0]}
const loginOptions={path:process.execPath,args:[]}
function desktopSettings(){
  return {floatTop:prefs.floatTop,chatTop:prefs.chatTop,login:app.getLoginItemSettings(loginOptions).openAtLogin,shortcut:prefs.shortcut,shortcutActive,shortcuts}
}
function setLogin(value){
  app.setLoginItemSettings({...loginOptions,openAtLogin:value===true})
  return desktopSettings()
}
function registerCapture(key){
  if(!shortcuts.includes(key))return false
  return globalShortcut.register(key,()=>{if(!locked&&!capturing)chat.webContents.send('request-capture')})
}
function changeShortcut(key){
  if(key===prefs.shortcut&&shortcutActive)return desktopSettings()
  if(!registerCapture(key))return {error:'快捷键已被占用，请选择其他组合'}
  if(shortcutActive)globalShortcut.unregister(prefs.shortcut)
  prefs.shortcut=key
  shortcutActive=true
  savePet()
  return desktopSettings()
}
const file = name => path.join(app.getPath('userData'),name)
function atomicWrite(name,bytes) {
  const dest = file(name)
  fs.writeFileSync(dest+'.tmp',bytes)
  fs.renameSync(dest+'.tmp',dest)
}
function savePet(){ atomicWrite('pet.json',JSON.stringify(prefs)) }
function saveAI(next){
  atomicWrite('model.bin',safeStorage.encryptString(JSON.stringify(next)))
  cfg = next
}
function readSettings(){
  if (fs.existsSync(file('pet.json'))) {
    try { Object.assign(prefs,JSON.parse(fs.readFileSync(file('pet.json'),'utf8'))) } catch {}
  }
  if (fs.existsSync(file('model.bin'))) cfg = JSON.parse(safeStorage.decryptString(fs.readFileSync(file('model.bin'))))
}
function cleanConfig(c=cfg){
  const {key,session,backup,...fields}=c
  return {...fields,hasKey:!!key,backup:backup?cleanConfig(backup):null}
}
let fullBounds=null
let fullscreen=false,restoreTimer
function showPet(){
  if(quitting||locked||capturing||!prefs.visible||pet.isDestroyed())return
  if(drag){
    drag.restore=true
    return
  }
  if(pet.isMinimized())pet.restore()
  const {x,y}=pet.getBounds()
  const safe=position(x,y)
  if(safe.x!==x||safe.y!==y){
    move(safe.x,safe.y)
    savePet()
  }
  pet.showInactive()
  pet.setAlwaysOnTop(prefs.floatTop,'screen-saver')
  if(prefs.floatTop)pet.moveTop()
}
function restoreAfterSwitch(){
  clearTimeout(restoreTimer)
  restoreTimer=setTimeout(showPet,180)
}
function watchFullscreen(){
  watcher=spawn(path.join(__dirname,'WindowBounds.exe'),['--watch-fullscreen',String(process.pid)],
    {windowsHide:true,stdio:['pipe','pipe','ignore']})
  const events=createInterface({input:watcher.stdout})
  events.on('line',line=>{
    if(line.startsWith('released ')){
      const id=Number(line.slice(9))
      // Give the normal pointerup IPC priority over the native recovery path.
      setTimeout(()=>{
        if(drag?.id===id)endDrag(true)
      },100)
      return
    }
    if(line!=='fullscreen'&&line!=='returned')return
    fullscreen=line==='fullscreen'
    restoreAfterSwitch()
  })
  watcher.on('error',error=>console.warn('全屏窗口通知不可用',error.message))
  watcher.stdin.on('error',error=>console.warn('鼠标松开通知不可用',error.message))
  app.once('will-quit',()=>{
    clearTimeout(restoreTimer)
    watcher.stdin.end()
  })
}
function showChat(){
  if(fullBounds){
    chat.setMinimumSize(620,500)
    chat.setAlwaysOnTop(prefs.chatTop)
    chat.setBounds(fullBounds)
    fullBounds=null
    chat.webContents.send('window-mode',false)
  }
  if (!chat || chat.isDestroyed()) return
  if (chat.isMinimized()) chat.restore()
  chat.show()
  chat.focus()
  chat.webContents.send('focus-input')
}
function quickChat(activate=true){
  if(!fullBounds)fullBounds=chat.getBounds()
  const p=pet.getBounds(),area=screen.getDisplayMatching(p).workArea
  const width=Math.min(430,area.width),height=Math.min(400,area.height)
  const beside=p.x-width-8>=area.x?p.x-width-8:p.x+p.width+8
  const x=Math.max(area.x,Math.min(beside,area.x+area.width-width))
  const y=Math.max(area.y,Math.min(p.y+p.height-height,area.y+area.height-height))
  chat.setMinimumSize(320,260)
  if(!activate)chat.setFocusable(false)
  if(chat.isMinimized())chat.restore()
  chat.setBounds({x,y,width,height})
  chat.webContents.send('window-mode',true)
  if(activate){
    chat.setAlwaysOnTop(prefs.floatTop)
    chat.show();chat.focus();chat.webContents.send('focus-input')
  }else{
    showPet()
    chat.showInactive()
    chat.setAlwaysOnTop(prefs.floatTop,'screen-saver')
    chat.moveTop()
    chat.setFocusable(true)
  }
}
function petMode(){
  prefs.visible=true
  savePet()
  chat.hide()
  showPet()
}
function position(x,y,size=prefs.size){
  const display = Number.isFinite(x)&&Number.isFinite(y) ?
    screen.getDisplayNearestPoint({x:Math.round(x+size/2),y:Math.round(y+size/2)}) : screen.getPrimaryDisplay()
  const a=display.workArea
  const clamp = (p,start,end) => Math.round(Math.min(Math.max(start,p),Math.max(start,end)))
  return {width:size,height:size+52,x:clamp(x??a.x+a.width-size-30,a.x,a.x+a.width-size),
    y:clamp(y??a.y+a.height-size-82,a.y,a.y+a.height-size-52)}
}
function move(x,y,size=prefs.size){
  const bounds=position(x,y,size)
  pet.setBounds(bounds)
  Object.assign(prefs,{x:bounds.x,y:bounds.y,size})
}
function togglePet(){
  prefs.visible=!prefs.visible
  if(prefs.visible)showPet()
  else pet.hide()
  savePet()
}
function endDrag(interrupted=false){
  if(!drag)return
  const finished=drag
  drag=null
  if(interrupted&&!pet.isDestroyed())pet.webContents.send('cancel-drag',finished.id)
  if(finished.moved)savePet()
  if(finished.restore)showPet()
}
function setPassThrough(enabled){
  endDrag()
  passThrough=enabled
  pet.setIgnoreMouseEvents(enabled)
  pet.webContents.send('pass-through',enabled)
  const restore=passKey?'按 '+passKey:'右键托盘'
  tray.setToolTip(enabled?'哥伦比娅 · 鼠标已穿透，'+restore+' 恢复互动':'哥伦比娅 · 双击来找我聊天，右键打开菜单')
}
function setTop(key,value){
  if(!['floatTop','chatTop'].includes(key)||typeof value!=='boolean')throw Error('pin')
  const prior=prefs[key]
  prefs[key]=value
  try{savePet()}catch(e){prefs[key]=prior;throw e}
  pet.setAlwaysOnTop(prefs.floatTop)
  chat.setAlwaysOnTop(fullBounds?prefs.floatTop:prefs.chatTop)
  return prefs[key]
}
function menu(){
  return Menu.buildFromTemplate([
    {label:'打开聊天',click:showChat},
    {label:'分享屏幕'+(shortcutActive?'    '+prefs.shortcut:'…'),click:()=>chat.webContents.send('request-capture')},
    {label:'换个动作',click:()=>pet.webContents.send('touch')},
    {type:'separator'},
    {label:prefs.visible?'隐藏桌宠':'显示桌宠',click:togglePet},
    {label:'鼠标穿透'+(passKey?'    '+passKey:''),type:'checkbox',checked:passThrough,
      click:()=>setPassThrough(!passThrough)},
    {label:'找回桌宠',click:()=>{
      setPassThrough(false)
      const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      prefs.visible=true
      move(area.x+area.width-prefs.size-30,area.y+area.height-prefs.size-82)
      savePet();showPet()
    }},
    {label:'悬浮窗置顶（桌宠和快捷聊天）',type:'checkbox',checked:prefs.floatTop,click:item=>setTop('floatTop',item.checked)},
    {label:'主聊天窗口置顶',type:'checkbox',checked:prefs.chatTop,click:item=>setTop('chatTop',item.checked)},
    {label:'桌宠大小',submenu:[160,220,300].map((s,i)=>({label:['小','中','大'][i],type:'radio',checked:prefs.size===s,
      click:()=>{move(prefs.x,prefs.y,s);savePet()}}))},
    {label:'在桌面走动',type:'checkbox',checked:prefs.walk,click:item=>{prefs.walk=item.checked;savePet()}},
    ...(!app.isPackaged?[]:[{label:'登录 Windows 时启动',type:'checkbox',checked:desktopSettings().login,
      click:item=>setLogin(item.checked)}]),
    {type:'separator'},{label:'退出哥伦比娅',click:()=>app.quit()}
  ])
}
function secureWindow(options){
  const w = new BrowserWindow({...options,webPreferences:{preload:path.join(__dirname,'preload.js'),
    contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}})
  w.removeMenu()
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  w.webContents.on('will-navigate',(e,url)=>{if(url!==w.webContents.getURL())e.preventDefault()})
  w.webContents.on('will-attach-webview',e=>e.preventDefault())
  return w
}
function createWindows(){
  chat = secureWindow({width:1080,height:740,minWidth:620,minHeight:500,title:'哥伦比娅 · 月下私语',
    icon:path.join(pub,'assets/moon.png'),backgroundColor:'#101522',show:false})
  if(![160,220,300].includes(prefs.size)) prefs.size=220
  pet = secureWindow({...position(prefs.x,prefs.y),transparent:true,frame:false,hasShadow:false,
    resizable:false,focusable:false,skipTaskbar:true,alwaysOnTop:prefs.floatTop,show:false,fullscreenable:false})
  chat.setAlwaysOnTop(prefs.chatTop)
  chat.on('close',e=>{if(!quitting){e.preventDefault();chat.hide();showPet()}})
  chat.on('minimize',showPet)
  pet.once('ready-to-show',()=>{
    showPet()
    followPetShape(pet)
  })
  pet.on('hide',()=>{
    endDrag(true)
    if(!capturing&&prefs.visible&&!quitting)restoreAfterSwitch()
  })
  pet.on('minimize',restoreAfterSwitch)
  chat.loadURL(origin+'index.html')
  pet.loadURL(origin+'pet.html')
  tray=new Tray(nativeImage.createFromPath(path.join(pub,'assets/moon.png')).resize({width:32,height:32}))
  tray.setToolTip('哥伦比娅 · 双击来找我聊天，右键打开菜单')
  tray.on('double-click',showChat)
  tray.on('right-click',()=>tray.popUpContextMenu(menu()))
  screen.on('display-removed',restoreAfterSwitch)
  screen.on('display-metrics-changed',restoreAfterSwitch)
  let direction=1,steps=0
  setInterval(()=>{
    if(!prefs.walk||drag||locked||!pet.isVisible()||capturing) return
    if(!steps) {
      if(Math.random()>.035) return
      direction=Math.random()<.5?-1:1
      steps=30
      pet.webContents.send('motion','原地踏步')
    }
    const b=pet.getBounds(),target=position(b.x+direction*2,b.y)
    if(target.x===b.x||--steps===0){steps=0;savePet()}
    move(target.x,target.y)
  },160).unref()
}
const lan=require('./lan.cjs')
let change=0
let host,link={},pendingSync,lastSync=0,currentOwner,currentDevice
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const cryptoLan=require('node:crypto')
const label=k=>cryptoLan.createHash('sha256').update(k).digest('hex').slice(0,8)
const seen=new Map(),requests=new Set()
const paired=()=>[...new Set([link.code,...(link.peers||[])].filter(Boolean))]
const validInvite=()=>link.expires>Date.now()?link.invite:null
function persistLink(next){
 atomicWrite('lan.bin',safeStorage.encryptString(JSON.stringify(next)))
 link=next
}
function launchSync(){
 seen.clear();requests.clear()
 host?.close();host=null;lastSync=0
 pendingSync?.finish(null)
 const owner=currentOwner
 if(!owner||link.owner!==owner||link.device!==currentDevice||!link.enabled)return
 const current=host=lan.host(()=>[...paired(),validInvite()].filter(Boolean).map(k=>Buffer.from(k,'hex')),async(req,session)=>{
  if(current!==host||req.owner!==owner)throw Error('账号不一致')
  if(locked||chat.isDestroyed())return {owner,wait:true}
  const code=session.key.toString('hex')
  if(code===validInvite()){
   if(req.hello!==true||paired().length>=6)return {owner,wait:true}
   persistLink({...link,peers:[...(link.peers||[]),code],invite:null,expires:0})
  }
  if(!paired().includes(code))return {owner,wait:true}
  seen.set(code,Date.now())
  const manual=requests.has(code)
  if(req.hello)return {owner,go:manual||!!req.manual||!!(link.auto&&req.auto&&(req.dirty||session.change!==change)),manual,auto:!!link.auto}
  const snapshot=change, inventory=req.inventory===true
  if(!Array.isArray(req.rows)||pendingSync||!(manual||req.manual||link.auto&&req.auto))return {owner,wait:true}
  if(inventory&&(!Array.isArray(req.versions)||req.rows.length))throw Error('无效的索引')
  const id=require('node:crypto').randomUUID()
  const reply=await new Promise(resolve=>{
   const timer=setTimeout(()=>{if(pendingSync?.id===id){pendingSync=null;resolve(null)}},15000)
   pendingSync={id,owner,finish:rows=>{clearTimeout(timer);pendingSync=null;resolve(rows)}}
   chat.webContents.send('lan-merge',{id,owner,device:currentDevice,rows:req.rows})
  })
  if(current!==host||currentOwner!==owner)throw Error('连接已关闭')
  if(!reply||locked)return {owner,wait:true}
  if(inventory){
   const remote=new Map(req.versions)
   session.known=remote
   return {owner,versions:reply.map(x=>[x.id,x.v])}
  }
  const known=session.known||new Map()
  for(const x of req.rows)known.set(x.id,x.v)
  const rows=reply.filter(x=>known.get(x.id)!==x.v)
  session.known=new Map(reply.map(x=>[x.id,x.v]))
  session.change=snapshot;requests.delete(code);lastSync=Date.now()
  return {owner,rows}
 })
}
function manageSync(op,owner,device,id){
 if(op==='account'){
  if(!uuid.test(owner)||!uuid.test(device))owner=device=''
  if(currentOwner===owner&&currentDevice===device)return
  currentOwner=owner;currentDevice=device
  if(!owner||link.owner!==owner||link.device!==device){
   const clear=Object.keys(link).length>0
   link={}
   launchSync()
   if(clear)persistLink({})
  }else launchSync()
  return
 }
 if(!currentOwner||owner!==currentOwner||device!==currentDevice)return
 if(op==='pending')return !!host&&!locked&&!!pendingSync&&pendingSync.id===id
 if(op==='dirty'){change++;return}
 if(op==='before'){
  if(!host||!link.auto||host.status()!=='已连接')return
  change++
  const old=lastSync
  return new Promise(done=>{
   let count=0
   const timer=setInterval(()=>{if(++count>=12||lastSync!==old){clearInterval(timer);done()}},100)
  })
 }
 if(op==='now')for(const k of paired())requests.add(k)
 if(typeof op==='string'&&op.startsWith('remove:')){
  const keep=paired().filter(k=>label(k)!==op.slice(7))
  persistLink({...link,code:null,peers:keep});launchSync()
 }
 if(['enable','pause','forget','auto','hand'].includes(op)){
  const next=op==='forget'?{}:{...link,owner,device}
  if(op==='enable'){next.auto=link.auto??true;next.enabled=true}
  if(op==='pause'){next.enabled=false;next.invite=null}
  if(op==='auto'||op==='hand')next.auto=op==='auto'
  persistLink(next);launchSync()
 }
 const addresses=lan.ips().map(x=>x.address)
 let matrix,code=''
 if((op==='show'||op==='advanced')&&host&&paired().length<6){
  if(!validInvite())persistLink({...link,invite:cryptoLan.randomBytes(16).toString('hex'),expires:Date.now()+600000})
  code=validInvite()
  const QR=require('./qr'),q=new QR(0,1)
  q.addData(['MOON2','PC',code,addresses.slice(0,6).join(',')].join('|'));q.make();matrix=q.modules
 }
 return {matrix,code,addresses,enabled:!!host,paired:paired().length>0,auto:!!link.auto,
  peers:paired().map(k=>({id:label(k),online:Date.now()-(seen.get(k)||0)<15000})),
  status:host?.status()||'已关闭',lastSync,manual:requests.size>0}
}

function bind(name,windowType,handler){
  ipcMain.handle(name,(event,...args)=>{
    const win=windowType==='pet'?pet:chat
    const url=origin+(windowType==='pet'?'pet.html':'index.html')
    if(event.sender!==win?.webContents||event.senderFrame!==event.sender.mainFrame||event.senderFrame.url!==url) throw Error('无效的窗口')
    return handler(...args)
  })
}
async function capture(){
  if(capturing) return {error:'正在选择分享内容'}
  if(locked) return {error:'请先解锁桌面'}
  capturing=true
  const display=screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const hadChat=chat.isVisible()&&!chat.isMinimized()
  const showPreview=()=>{if(hadChat&&!fullBounds)showChat();else quickChat()}
  try{
    chat.hide();pet.hide()
    await new Promise(resolve=>setTimeout(resolve,250))
    const shot=await selectPicture(display,secureWindow,origin)
    if(!shot){
      if(hadChat)showPreview()
      return {canceled:true}
    }
    showPreview()
    return {...shot,returnToPet:!hadChat}
  }catch{
    if(hadChat)showPreview()
    return {error:'无法获取当前屏幕，请确认显示器可用后再试'}
  }finally{capturing=false;showPet()}
}
function handlers(){
  bind('status','chat',()=>({configured:!!cfg.key,version,profile:'desktop-local',blocked:false,
    welcome:pick(lines.welcome),touch:lines.touch,reminders:lines.reminders}))
  bind('config','chat',()=>({current:cleanConfig(),providers}))
  bind('save-config','chat',input=>{
    try{saveAI(model.routes(input,cfg));return {ok:true}}catch(e){return {error:e.message}}
  })
  bind('disconnect','chat',()=>{saveAI(model.defaults());return true})
  bind('new-session','chat',()=>{if(cfg.key)saveAI({...cfg,session:model.sessionId()})})
  bind('probe','chat',async(input,image)=>{
    if(probe)return {error:'连接测试进行中'}
    probe=new AbortController()
    try{
      const c=model.settings(input,input.probeBackup?(cfg.backup||model.defaults()):cfg)
      c.session=model.sessionId()
      const images=image?['data:image/png;base64,'+fs.readFileSync(path.join(pub,'assets/moon.png')).toString('base64')]:[]
      await model.request(c,'请简短回答。',image?'图片上有什么？':'请回复 OK。',images,AbortSignal.any([probe.signal,AbortSignal.timeout(65000)]))
      return {ok:true}
    }catch(e){return {error:e.detail||e.message}}finally{probe=null}
  })
  bind('stop-probe','chat',()=>probe?.abort())
  bind('reply','chat',async data=>{
    if(active)return {error:'请等上一句说完'}
    active=new AbortController()
    try {
      return {done:await model.reply(cfg,data,AbortSignal.any([active.signal,AbortSignal.timeout(data.images.length?360000:150000)]))}
    }catch(e){
      const error=describe(e)
      return {error:error.error,detail:error.detail.replace(/请联系站长|联系站长/g,'请').replace('本次拒绝不会触发本站封禁。','')}
    }finally{active=null}
  })
  bind('summary','chat',async ({rows,intimate,custom,auto,retry})=>{
    if(!cfg.key||!Array.isArray(rows)||!rows.length||rows.length>30)return ''
    try{
      return await model.summarize(cfg,rows,intimate===true,AbortSignal.timeout(65000),{custom,auto,retry})
    }catch{return ''}
  })
  bind('stop','chat',()=>active?.abort())
  bind('set-top','chat',data=>setTop(data.key,data.value))
  bind('pet-mode','chat',petMode)
  bind('capture','chat',capture)
  bind('hide-chat','chat',()=>chat.hide())
  bind('desktop-settings','chat',desktopSettings)
  bind('set-login','chat',setLogin)
  bind('shortcut','chat',changeShortcut)
  bind('copy-shot','chat',url=>{
    if(typeof url!=='string'||!url.startsWith('data:image/png;base64,'))return false
    const image=nativeImage.createFromDataURL(url)
    if(image.isEmpty())return false
    clipboard.writeImage(image)
    return true
  })
  bind('awake','chat',()=>!locked&&powerMonitor.getSystemIdleState(86400)!=='locked')
  bind('notice','chat',(text,backgroundOnly=false)=>{
    if(backgroundOnly&&chat.isVisible()&&chat.isFocused())return
    pet.webContents.send('speech',String(text).slice(0,180))
    if(!chat.isVisible()&&!pet.isVisible())tray.displayBalloon({title:'哥伦比娅',content:String(text).slice(0,120)})
  })
  bind('export','chat',async (text,kind)=>{
    const memory = kind === 'memory'
    const result=await dialog.showSaveDialog(chat,{title:memory?'导出长期记忆':'导出聊天日志',defaultPath:memory?'哥伦比娅-长期记忆.json':'哥伦比娅聊天日志.txt',filters:[{name:memory?'JSON':'文本文件',extensions:[memory?'json':'txt']}]})
    if(!result.canceled)await fs.promises.writeFile(result.filePath,(memory?'':'\uFEFF')+text,'utf8')
    return !result.canceled
  })
  bind('pet-chat','pet',()=>{if(!passThrough&&!drag&&!capturing)quickChat(!fullscreen)})
  bind('full-chat','chat',showChat)
  bind('pet-menu','pet',()=>menu().popup({window:pet}))
  bind('pet-touch','pet',()=>pick(lines.touch[0]))
  bind('drag-start','pet',(id,x,y,mouse)=>{
    if(passThrough||locked||capturing||!Number.isFinite(x)||!Number.isFinite(y))return
    if(!Number.isInteger(id)||id<1||id>0x7fffffff)return
    const b=pet.getBounds()
    drag={id,dx:x-b.x,dy:y-b.y,restore:drag?.restore}
    if(mouse&&watcher?.stdin.writable)watcher.stdin.write(id+'\n')
  })
  bind('drag-move','pet',(id,x,y)=>{
    if(!drag||id!==drag.id||!Number.isFinite(x)||!Number.isFinite(y))return
    move(x-drag.dx,y-drag.dy)
    drag.moved=true
  })
  bind('drag-end','pet',id=>{if(drag&&drag.id===id)endDrag()})
}
async function start(){
  readSettings()
  const pages = new Set(fs.readdirSync(pub,{recursive:true}).filter(p=>fs.statSync(path.join(pub,p)).isFile()).map(p=>p.replaceAll('\\','/')))
  protocol.handle('moon',async req=>{
    const url=new URL(req.url),rel=decodeURIComponent(url.pathname.slice(1))
    if(url.hostname!=='app'||!pages.has(rel)) return new Response(null,{status:404})
    const response=await net.fetch(pathToFileURL(path.join(pub,rel)).href)
    const headers=new Headers(response.headers)
    headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://120.48.112.243:27643 https://*.supabase.co https://geocoding-api.open-meteo.com https://api.open-meteo.com; object-src 'none'; frame-src 'none'; base-uri 'none'")
    return new Response(response.body,{headers})
  })
  powerMonitor.on('lock-screen',()=>{locked=true;endDrag(true)})
  powerMonitor.on('unlock-screen',()=>{locked=false;restoreAfterSwitch()})
  powerMonitor.on('resume',restoreAfterSwitch)
  handlers()
  bind('lan','chat',manageSync)
  bind('lan-result','chat',(id,owner,rows)=>{
    if(pendingSync?.id===id&&pendingSync.owner===owner&&currentOwner===owner)pendingSync.finish(rows)
  })
  try{if(fs.existsSync(file('lan.bin')))link=JSON.parse(safeStorage.decryptString(fs.readFileSync(file('lan.bin'))))}catch{}
  createWindows()
  watchFullscreen()
  if(!shortcuts.includes(prefs.shortcut))prefs.shortcut=shortcuts[0]
  shortcutActive=registerCapture(prefs.shortcut)
  passKey=passKeys.find(key=>globalShortcut.register(key,()=>setPassThrough(!passThrough)))
  app.once('will-quit',()=>globalShortcut.unregisterAll())
}
app.setName('哥伦比娅桌宠')
app.setAppUserModelId('cn.moon.pet.columbina.desktop')
if(!app.requestSingleInstanceLock())app.quit()
else {
  app.on('second-instance',showChat)
  app.on('before-quit',()=>{quitting=true})
  app.whenReady().then(start).catch(e=>{dialog.showErrorBox('哥伦比娅启动失败',e.message);app.quit()})
}
