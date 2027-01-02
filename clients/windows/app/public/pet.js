'use strict'
const pet=window.companion,doll=document.querySelector('#doll'),img=doll.firstElementChild,bubble=document.querySelector('#bubble')
const pick=values=>values[Math.floor(Math.random()*values.length)]
const idle=['待机呼吸','待机摇摆','晃脚待机','左右张望','打瞌睡']
const actions=['点击回应','开心跳跃','被吓一跳','歪头','轻轻点头','旋转展示','害羞低头','碎碎念-转个圈','抖一抖']
let motionTimer,speechTimer,clickTimer,start,dragged=false,sequence=0
function motion(name,delay=4800){
  clearTimeout(motionTimer)
  img.src='assets/anim/'+name+'.webp'
  motionTimer=setTimeout(()=>motion(pick(idle),22000),delay)
}
function say(text){
  bubble.hidden=false
  bubble.textContent=text
  clearTimeout(speechTimer)
  speechTimer=setTimeout(()=>{bubble.hidden=true},12000)
}
async function touch(){motion(pick(actions));say(await pet.touch())}
function cancelDrag(){
  clearTimeout(clickTimer)
  if(!start)return
  const {id}=start
  start=null
  if(doll.hasPointerCapture(id))doll.releasePointerCapture(id)
  if(dragged)motion('原地蹲下')
  dragged=true
}
pet.onCancelDrag(gesture=>{
  if(gesture===start?.gesture)cancelDrag()
})
pet.onPassThrough(enabled=>{
  if(enabled)cancelDrag()
  document.body.style.opacity=enabled?'0.4':''
})
doll.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  cancelDrag()
  start={id:e.pointerId,gesture:++sequence,x:e.screenX,y:e.screenY}
  dragged=false
  doll.setPointerCapture(e.pointerId)
  pet.start(start.gesture,e.screenX,e.screenY,e.pointerType==='mouse')
}
function track(e){
  if(start?.id!==e.pointerId)return
  if(e.type==='pointermove'&&!(e.buttons&1)){
    pet.end(start.gesture)
    cancelDrag()
    return
  }
  if(!dragged){
    if(Math.hypot(e.screenX-start.x,e.screenY-start.y)<5)return
    dragged=true;clearTimeout(clickTimer);motion('被拎起悬空',60000)
  }
  pet.move(start.gesture,e.screenX,e.screenY)
}
doll.onpointermove=track
function finish(e){
  if(start?.id!==e.pointerId)return
  if(e.type==='pointerup')track(e)
  else dragged=true
  pet.end(start.gesture)
  start=null
  if(dragged)motion('原地蹲下')
}
doll.onpointerup=doll.onpointercancel=doll.onlostpointercapture=finish
doll.onclick=e=>{
  if(dragged)return
  clearTimeout(clickTimer)
  if(e.detail>1)touch()
  else clickTimer=setTimeout(()=>pet.chat(),340)
}
bubble.onclick=()=>pet.chat()
document.oncontextmenu=e=>{e.preventDefault();pet.menu()}
pet.onTouch(touch)
pet.onMotion(motion)
pet.onSpeech(say)
motion('待机呼吸',22000)
