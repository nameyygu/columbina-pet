'use strict'
const {desktopCapturer,ipcMain,screen,clipboard,nativeImage}=require('electron')
const execFile=require('node:util').promisify(require('node:child_process').execFile)
const path=require('node:path')

async function windowBounds(){
  try{
    const {stdout}=await execFile(path.join(__dirname,'WindowBounds.exe'),[],{windowsHide:true,timeout:2500})
    return JSON.parse(stdout)
  }catch{return []}
}

async function selectPicture(display,createWindow,origin){
  const size={width:Math.round(display.size.width*display.scaleFactor),height:Math.round(display.size.height*display.scaleFactor)}
  const [sources,windows]=await Promise.all([
    desktopCapturer.getSources({types:['screen'],thumbnailSize:size,fetchWindowIcons:false}),windowBounds()])
  const target=sources.find(s=>s.display_id===String(display.id))||(sources.length===1?sources[0]:null)
  if(!target||target.thumbnail.isEmpty())throw Error('无法读取所选显示器')
  const area=screen.dipToScreenRect(null,display.bounds)
  const rects=windows.map(w=>({name:w.name,left:(w.x-area.x)/area.width,top:(w.y-area.y)/area.height,
    right:(w.x+w.width-area.x)/area.width,bottom:(w.y+w.height-area.y)/area.height}))
    .filter(w=>w.left<1&&w.top<1&&w.right>0&&w.bottom>0)
  const picker=createWindow({...display.bounds,frame:false,show:false,skipTaskbar:true,resizable:false,
    movable:false,backgroundColor:'#101522',alwaysOnTop:true,title:'分享屏幕'})
  picker.setBounds(display.bounds)
  picker.setAlwaysOnTop(true,'screen-saver')
  const url=origin+'share.html'
  const channels=[]
  return new Promise((resolve,reject)=>{
    let finished=false
    const removed=(_,d)=>{if(d.id===display.id)finish(null)}
    const timer=setTimeout(()=>finish(null),180000)
    function finish(result,error){
      if(finished)return
      finished=true
      clearTimeout(timer)
      for(const name of channels)ipcMain.removeHandler(name)
      screen.removeListener('display-removed',removed)
      if(!picker.isDestroyed())picker.destroy()
      if(error)reject(error)
      else resolve(result)
    }
    screen.on('display-removed',removed)
    picker.once('closed',()=>finish(null))
    picker.webContents.once('render-process-gone',()=>finish(null))
    picker.webContents.on('before-input-event',(event,input)=>{
      if(input.type==='keyDown'&&input.key==='Escape'){event.preventDefault();finish(null)}
    })
    function handle(name,fn){
      channels.push(name)
      ipcMain.handle(name,(event,...args)=>{
        if(finished||event.sender!==picker.webContents||event.senderFrame!==event.sender.mainFrame||event.senderFrame.url!==url)throw Error('无效的截图窗口')
        return fn(...args)
      })
    }
    handle('share-frame',()=>{
      const p=screen.getCursorScreenPoint()
      return {image:target.thumbnail.toDataURL(),rects,cursor:{x:p.x-display.bounds.x,y:p.y-display.bounds.y}}
    })
    handle('share-cancel',()=>finish(null))
    handle('share-finish',(action,image,label)=>{
      if(typeof image!=='string'||!image.startsWith('data:image/png;base64,'))throw Error('无法读取选区')
      if(action==='copy'){
        const result=nativeImage.createFromDataURL(image)
        if(result.isEmpty())throw Error('无法复制选区')
        clipboard.writeImage(result);finish(null)
      }else if(action==='share')finish({url:image,label:typeof label==='string'?label.slice(0,120):'所选区域'})
    })
    picker.loadURL(url).then(()=>{if(!finished){picker.show();picker.focus()}}).catch(e=>finish(null,e))
  })
}
module.exports={selectPicture}
