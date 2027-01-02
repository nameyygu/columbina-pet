'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {EventEmitter}=require('node:events')
const {followPetShape}=require('./app/pet-shape')

test('动画的透明洞能点穿，重复帧和空帧不会重置窗口区域',()=>{
  const pet=new EventEmitter(),shapes=[]
  let paint
  pet.getContentSize=()=>[8,4]
  pet.isDestroyed=()=>false
  pet.isVisible=()=>true
  pet.setShape=rects=>shapes.push(rects)
  pet.webContents={
    invalidate(){},
    beginFrameSubscription(dirtyOnly,callback){
      assert.equal(dirtyOnly,false)
      paint=alphas=>callback({
        isEmpty:()=>false,
        resize({width,height}){
          assert.deepEqual([width,height],[4,2])
          return {toBitmap:()=>Buffer.from(alphas.flatMap(a=>[0,0,0,a]))}
        }
      })
    }
  }
  followPetShape(pet)
  const frame=[0,0,0,0,255,0,255,255]
  paint(frame)
  paint(frame)
  paint(Array(8).fill(0))
  assert.deepEqual(shapes,[[{x:0,y:2,width:2,height:2},{x:4,y:2,width:4,height:2}]])
  paint([0,255,255,0,0,0,0,0])
  assert.deepEqual(shapes[1],[{x:2,y:0,width:4,height:2}])
  pet.emit('show')
  paint([0,255,255,0,0,0,0,0])
  assert.deepEqual(shapes[2],shapes[1])
})

function renderer(){
  const calls=[],style={}
  const doll={firstElementChild:{},setPointerCapture(){},hasPointerCapture:()=>false}
  const companion={
    onCancelDrag:fn=>{doll.cancel=fn},onPassThrough:fn=>{doll.pass=fn},
    onTouch(){},onMotion(){},onSpeech(){},
    start:id=>calls.push(['start',id]),move:(...args)=>calls.push(['move',...args]),
    end:id=>calls.push(['end',id]),chat:()=>calls.push(['chat'])
  }
  const timers=new Set()
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'app/public/pet.js'),'utf8'),{
    window:{companion},document:{body:{style},querySelector:id=>id==='#doll'?doll:{}},
    setTimeout:fn=>{timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn)
  })
  const pointer=(type,x,buttons=1)=>doll['on'+type]({type,pointerId:1,isPrimary:true,
    pointerType:'mouse',screenX:x,screenY:20,button:0,buttons})
  const flush=()=>Array.from(timers).forEach(fn=>fn())
  return {doll,pointer,calls,style,flush}
}

test('漏掉松手后可重新拖动，迟来的取消不打断新手势，快速松手取最终位置',()=>{
  const {doll,pointer,calls,flush}=renderer()
  pointer('pointerdown',10)
  pointer('pointerdown',12)
  doll.cancel(1)
  pointer('pointerup',612,0)
  doll.onclick({detail:1})
  flush()
  assert.deepEqual(calls,[['start',1],['start',2],['move',2,612,20],['end',2]])
})

test('穿透会取消待处理的单击，恢复后能正常拖动和单击',()=>{
  const {doll,pointer,calls,style,flush}=renderer()
  function click(){
    pointer('pointerdown',10)
    pointer('pointerup',10,0)
    doll.onclick({detail:1})
  }
  click()
  doll.pass(true)
  assert.ok(Number(style.opacity)>0&&Number(style.opacity)<1)
  flush()
  assert.deepEqual(calls,[['start',1],['end',1]])
  doll.pass(false)
  assert.equal(style.opacity,'')
  pointer('pointerdown',10)
  pointer('pointermove',30)
  pointer('pointermove',60,0)
  click()
  flush()
  assert.deepEqual(calls.slice(2),[['start',2],['move',2,30,20],['end',2],['start',3],['end',3],['chat']])
})
