import {createSync,memoryMap} from './sync.js'
import {accountPanel} from './panel.js'

export function browserAccount(getState,save,changed){
  const store={
    read(){
      const state=getState()
      return {items:memoryMap(state.memory),account:state.account||null}
    },
    async write(old,next){
      const state=getState()
      if((state.account||null)!==old.account||JSON.stringify(memoryMap(state.memory))!==JSON.stringify(old.items))return false
      const previous=state.memory,byText=new Map(previous.map(m=>[m.text,m]))
      const memory=Object.entries(next.items).map(([text,pin])=>{
        const m=byText.get(text)
        return m?.pin===pin?m:{text,pin}
      })
      state.account=next.account
      state.memory=memory
      try{await save()}catch(error){
        state.account=old.account
        if(state.memory===memory)state.memory=previous
        throw error
      }
      changed()
      return true
    }
  }
  const engine=createSync(store)
  const tick=()=>{
    if(getState().account&&!document.hidden)engine.tick().catch(()=>{})
  }
  window.addEventListener('online',tick)
  document.addEventListener('visibilitychange',tick)
  setInterval(tick,20000)
  tick()
  return root=>accountPanel(root,engine,store)
}
