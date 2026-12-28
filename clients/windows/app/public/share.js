'use strict'
const api=window.sharePicker
const get=id=>document.getElementById(id)
const frame=get('frame'),canvas=get('marks'),box=get('box'),bar=get('tools'),tip=get('tip')
let windows=[],selection=null,drag=null,tool='',strokes=[],sending=false,label=''
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const point=e=>({x:clamp(e.clientX,0,innerWidth),y:clamp(e.clientY,0,innerHeight)})
const bounds=(a,b)=>({l:Math.min(a.x,b.x),t:Math.min(a.y,b.y),r:Math.max(a.x,b.x),b:Math.max(a.y,b.y)})
const inside=(p,r)=>r&&p.x>=r.l&&p.x<=r.r&&p.y>=r.t&&p.y<=r.b
const sx=()=>frame.naturalWidth/innerWidth,sy=()=>frame.naturalHeight/innerHeight
const ix=x=>Math.round(x*sx()),iy=y=>Math.round(y*sy())
function snapped(p){
  const w=windows.find(w=>p.x>=w.left*innerWidth&&p.x<w.right*innerWidth&&p.y>=w.top*innerHeight&&p.y<w.bottom*innerHeight)
  return w?{l:Math.max(0,w.left*innerWidth),t:Math.max(0,w.top*innerHeight),
    r:Math.min(innerWidth,w.right*innerWidth),b:Math.min(innerHeight,w.bottom*innerHeight),name:w.name}:
    {l:0,t:0,r:innerWidth,b:innerHeight,name:'整个屏幕'}
}
const handles=[['nw',0,0],['n',.5,0],['ne',1,0],['e',1,.5],['se',1,1],['s',.5,1],['sw',0,1],['w',0,.5]]
const grips=handles.map(([,x,y])=>{
  const g=document.createElement('i');g.className='grip';g.style.left=x*100+'%';g.style.top=y*100+'%';box.append(g);return g
})
function hitHandle(p){
  if(!selection)return ''
  const {l,t,r,b}=selection
  return handles.find(([,x,y])=>Math.abs(p.x-l-x*(r-l))<7&&Math.abs(p.y-t-y*(b-t))<7)?.[0]||''
}
function show(r,selected){
  box.hidden=false
  Object.assign(box.style,{left:r.l+'px',top:r.t+'px',width:r.r-r.l+'px',height:r.b-r.t+'px'})
  get('size').textContent=(r.name?r.name+' · ':'')+(ix(r.r)-ix(r.l))+' × '+(iy(r.b)-iy(r.t))
  grips.forEach(g=>g.hidden=!selected)
  bar.hidden=!selected||!!drag
  tip.hidden=selected||!!drag
  if(!bar.hidden){
    bar.style.left=clamp(r.r-bar.offsetWidth,4,Math.max(4,innerWidth-bar.offsetWidth-4))+'px'
    const below=r.b+8
    bar.style.top=(below+bar.offsetHeight<=innerHeight?below:clamp(r.t-bar.offsetHeight-8,4,innerHeight-bar.offsetHeight-4))+'px'
  }
}
function draw(ctx,s){
  const [a,b]=s.points
  ctx.beginPath();ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.lineWidth=3;ctx.lineCap='round';ctx.lineJoin='round'
  if(s.type==='rect'){ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);return}
  ctx.moveTo(a.x,a.y)
  for(const p of s.points.slice(1))ctx.lineTo(p.x,p.y)
  ctx.stroke()
  if(s.type==='arrow'){
    const angle=Math.atan2(b.y-a.y,b.x-a.x),n=Math.min(15,Math.hypot(b.x-a.x,b.y-a.y)/2)
    ctx.beginPath();ctx.moveTo(b.x,b.y)
    for(const delta of [-.5,.5])ctx.lineTo(b.x-n*Math.cos(angle+delta),b.y-n*Math.sin(angle+delta))
    ctx.closePath();ctx.fill()
  }
}
function paint(){
  const ctx=canvas.getContext('2d')
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height)
  if(!selection)return
  const {l,t,r,b}=selection
  ctx.save();ctx.scale(sx(),sy());ctx.beginPath();ctx.rect(l,t,r-l,b-t);ctx.clip()
  strokes.forEach(s=>draw(ctx,s));ctx.restore()
  get('undo').disabled=!strokes.length
}
function setTool(next){
  tool=tool===next?'':next
  document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(tool===b.dataset.tool)))
}
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>setTool(b.dataset.tool)
function undo(){strokes.pop();paint()}
get('undo').onclick=undo
get('cancel').onclick=()=>api.cancel()
get('copy').onclick=()=>finish('copy')
get('send').onclick=()=>finish('share')
async function finish(action){
  if(!selection||sending||drag)return
  sending=true
  try{
    const {l,t,r,b}=selection,x=ix(l),y=iy(t)
    const out=document.createElement('canvas')
    out.width=ix(r)-x;out.height=iy(b)-y
    const ctx=out.getContext('2d')
    ctx.drawImage(frame,x,y,out.width,out.height,0,0,out.width,out.height)
    ctx.drawImage(canvas,x,y,out.width,out.height,0,0,out.width,out.height)
    await api.finish(action,out.toDataURL(),label||'所选区域')
  }catch{sending=false;tip.textContent='图片处理失败，请重新确认选区';tip.hidden=false}
}
frame.onpointerdown=e=>{
  if(e.button!==0||!frame.naturalWidth||sending)return
  const p=point(e),edge=hitHandle(p)
  frame.setPointerCapture(e.pointerId)
  drag={a:p,initial:selection&&{...selection},edge,kind:edge?'resize':inside(p,selection)?(tool?'draw':'move'):'new'}
  if(drag.kind==='draw')strokes.push({type:tool,color:get('color').value,points:[p,p]})
  if(drag.kind==='new'){selection=null;strokes=[];label='';paint()}
  bar.hidden=true;tip.hidden=true
}
frame.onpointermove=e=>{
  const p=point(e)
  if(!drag){
    if(!selection)show(snapped(p),false)
    const edge=hitHandle(p)
    frame.style.cursor=edge?edge+'-resize':inside(p,selection)&&!tool?'move':'crosshair'
    return
  }
  const a=drag.a,initial=drag.initial,edge=drag.edge
  const dx=p.x-a.x,dy=p.y-a.y
  if(drag.kind==='new'){
    if(Math.max(Math.abs(dx),Math.abs(dy))<3&&!selection)return
    selection=bounds(a,p)
  }else if(drag.kind==='resize'){
    selection={...initial}
    if(edge.includes('w'))selection.l=clamp(p.x,0,initial.r-2)
    if(edge.includes('e'))selection.r=clamp(p.x,initial.l+2,innerWidth)
    if(edge.includes('n'))selection.t=clamp(p.y,0,initial.b-2)
    if(edge.includes('s'))selection.b=clamp(p.y,initial.t+2,innerHeight)
    if(dx||dy)label=''
  }else if(drag.kind==='move'){
    const x=clamp(dx,-initial.l,innerWidth-initial.r),y=clamp(dy,-initial.t,innerHeight-initial.b)
    const shiftX=initial.l+x-selection.l,shiftY=initial.t+y-selection.t
    selection={l:initial.l+x,r:initial.r+x,t:initial.t+y,b:initial.b+y}
    for(const s of strokes)s.points=s.points.map(q=>({x:q.x+shiftX,y:q.y+shiftY}))
    if(x||y)label=''
  }else{
    const s=strokes.at(-1)
    if(s.type==='pen')s.points.push(p)
    else s.points[1]=p
  }
  paint();show(selection,true)
}
frame.onpointerup=e=>{
  if(!drag)return
  const p=point(e)
  if(drag.kind==='new'){
    const r=bounds(drag.a,p)
    if(r.r-r.l<3&&r.b-r.t<3){selection=snapped(p);label=selection.name}
    else selection=r.r-r.l>=2&&r.b-r.t>=2?r:null
  }
  drag=null;paint()
  if(selection)show(selection,true)
  else show(snapped(p),false)
}
frame.onlostpointercapture=()=>{if(drag){drag=null;if(selection)show(selection,true)}}
frame.ondblclick=e=>{if(!tool&&inside(point(e),selection))finish('copy')}
document.oncontextmenu=e=>{e.preventDefault();api.cancel()}
document.onkeydown=e=>{
  if(e.key==='Enter'||(e.ctrlKey&&e.key.toLowerCase()==='c')){e.preventDefault();finish('copy')}
  if(e.ctrlKey&&e.key.toLowerCase()==='z'){e.preventDefault();undo()}
}
api.frame().then(async data=>{
  windows=data.rects;frame.src=data.image;await frame.decode()
  canvas.width=frame.naturalWidth;canvas.height=frame.naturalHeight
  if(data.cursor)show(snapped(data.cursor),false)
}).catch(()=>{tip.textContent='无法读取画面，请按 Esc 重试'})
