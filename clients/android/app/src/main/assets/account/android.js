import {createSync} from './sync.js'
import {accountPanel} from './panel.js'
const store={
  read(){
    const data=JSON.parse(AccountStore.read())
    if(data.error)throw Error('本机记忆读取失败')
    return data
  },
  write(old,next){
    const result=AccountStore.write(old.revision,JSON.stringify(old.items),JSON.stringify(next))
    if(result<0)throw Error('本机保存失败')
    return result===1
  }
}
const account=accountPanel(createSync(store),store)
window.showAccount=()=>account.show(document.querySelector('#account'))
window.syncAccount=account.tick
window.showAccount()
window.syncAccount()
