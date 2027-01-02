import {project} from './sync.js'
import defaults from './project.js'

function node(tag,text=''){
  const el=document.createElement(tag)
  el.textContent=text
  return el
}
function problem(error){
  if(error.name==='AbortError')return '连接超时，请稍后重试。'
  if(error instanceof TypeError)return '暂时无法连接同步服务，请检查网络。'
  return error.message||'请求失败，请稍后重试。'
}

export function accountPanel(engine,store){
  const cooldowns=new Map()
  let syncError='',refresh
  async function syncNow(){
    try{
      await engine.tick()
      syncError=''
    }catch(error){
      syncError=problem(error)
    }
  }
  async function tick(){
    if(engine.busy())return
    await syncNow()
    refresh?.()
  }

  function show(root){
    const panel=node('div')
    root.replaceChildren(panel)
    let email='',preview=null,step='home',notice,timer
    const note=text=>panel.append(node('p',text))
    function inform(text,error=false){
      notice.className=error?'warnText':''
      notice.setAttribute('role',error?'alert':'status')
      notice.textContent=text
      notice.hidden=!text
    }
    function action(text,fn,style='',progress='',retry){
      const button=node('button',text)
      button.className=style
      button.type='button'
      button.onclick=async()=>{
        const controls=panel.querySelectorAll('button,input')
        clearTimeout(timer)
        if(progress)button.textContent=progress
        try{
          const result=fn()
          for(const control of controls)control.disabled=true
          const success=await result
          draw()
          if(typeof success==='string')inform(success)
        }catch(error){
          if(retry){
            for(const control of controls)control.disabled=false
            button.textContent=text
            retry()
            inform(problem(error),true)
            return
          }
          if(step==='replace')step='choose'
          if(error.reauth&&preview){preview=null;step='home'}
          draw(problem(error))
        }
      }
      panel.append(button)
    }
    function field(label,value,type,complete){
      const wrapper=node('label',label),input=node('input')
      input.type=type
      input.value=value
      input.autocomplete=complete
      input.autocapitalize='none'
      input.spellcheck=false
      wrapper.append(input)
      panel.append(wrapper)
      return input
    }
    function authForm(account){
      const signup=step==='signup',reset=step==='reset',byCode=step==='login'
      const legacy=!!account?.key
      const source=account||defaults
      const config=()=>project(source.url,source.key)
      if(reset)note('重置密码后，所有设备都需要重新登录。')
      else if(!account)note('登录后可跨设备同步长期记忆，已有记忆由你选择是否上传。')
      const mail=field('邮箱',account?.email||email,'email','username')
      mail.placeholder='请输入邮箱地址'
      mail.readOnly=!!account
      const password=byCode?null:field(reset?'新密码':'密码','','password',signup||reset?'new-password':'current-password')
      if(password)password.placeholder='8 至 128 个字符'
      function address(){
        email=mail.value.trim()
        if(!email||!mail.validity.valid)throw Error('请输入有效的邮箱地址。')
      }
      let code,countdown
      if(byCode||signup||reset){
        code=field('验证码','','text','one-time-code')
        code.placeholder=legacy?'请输入邮件中的验证码':'6 位数字'
        code.inputMode='numeric'
        code.maxLength=legacy?10:6
        const send=node('button','发送验证码')
        send.type='button'
        send.className='item'
        panel.append(send)
        const key=()=>step+':'+mail.value.trim().toLowerCase()
        countdown=()=>{
          clearTimeout(timer)
          const left=Math.ceil(((cooldowns.get(key())||0)-Date.now())/1000)
          send.disabled=left>0
          send.textContent=left>0?left+' 秒后可重发':'发送验证码'
          if(left>0&&send.isConnected)timer=setTimeout(countdown,1000)
        }
        mail.oninput=()=>{code.value='';inform('');countdown()}
        send.onclick=async()=>{
          const controls=panel.querySelectorAll('input,button')
          try{
            address()
            for(const control of controls)control.disabled=true
            send.textContent='发送中…'
            await engine.send(config(),email,step)
            cooldowns.set(key(),Date.now()+60000)
            inform(legacy?'请查收邮箱验证码。':'验证码已发送，10 分钟内有效。收件箱里没找到时，请检查垃圾邮件。')
          }catch(error){
            if(error.status===429)cooldowns.set(key(),Date.now()+60000)
            inform(problem(error),true)
          }finally{
            for(const control of controls)control.disabled=false
            countdown()
          }
        }
        countdown()
      }
      const inputs=[mail,password,code].filter(input=>input&&!input.readOnly)
      inputs.forEach((input,i)=>{
        const next=inputs[i+1]
        input.enterKeyHint=next?'next':'go'
        input.onkeydown=e=>{
          if(e.key!=='Enter'||e.isComposing)return
          e.preventDefault()
          if(next)next.focus()
          else panel.querySelector('.primary')?.click()
        }
      })
      action(signup?'注册并登录':reset?'重置密码':'登录',async()=>{
        address()
        if(password){
          const length=Array.from(password.value).length
          if(length<8||length>128||!password.value.trim())throw Error('密码应为 8 至 128 个字符，不能全为空格。')
        }
        const token=code?.value.trim()
        if(code&&!(legacy?/^\d{6,10}$/:/^\d{6}$/).test(token))throw Error('请填写邮件中的数字验证码。')
        if(reset){
          await engine.reset(config(),email,password.value,token)
          syncError=''
          step=account?'password':'home'
          return '密码已重置，请重新登录。'
        }
        if(signup)preview=await engine.signup(config(),email,password.value,token)
        else if(byCode)preview=await engine.verify(config(),email,token)
        else preview=await engine.password(config(),email,password.value)
        syncError=''
        step=preview?'choose':'home'
      },'primary',signup?'正在注册…':reset?'正在重置…':'正在登录…',()=>countdown?.())
      const links=node('div')
      links.className='line'
      function link(label,mode){
        const button=node('button',label)
        button.type='button'
        button.onclick=()=>{email=mail.value.trim();step=mode;draw()}
        links.append(button)
      }
      if(!legacy){
        if(signup||reset)link('返回登录','password')
        else{
          link(byCode?'密码登录':'验证码登录',byCode?'password':'login')
          if(!account)link('新用户注册','signup')
          if(!byCode)link('忘记密码','reset')
        }
        panel.append(links)
      }
      if(account)action('取消',()=>{step='home'})
    }
    async function join(merge){
      await engine.join(preview,merge)
      preview=null
      syncError=''
      step='home'
    }
    async function logout(keep){
      await engine.logout(keep)
      email=''
      preview=null
      syncError=''
      step='home'
    }
    function draw(message=''){
      clearTimeout(timer)
      panel.replaceChildren()
      notice=node('p')
      panel.append(notice)
      let account
      try{account=store.read().account}
      catch(error){inform(problem(error),true);return}
      if(account&&step==='home'&&!message)message=syncError
      inform(message,!!message)
      if(account&&step==='logout'){
        note('退出后将停止同步。请选择要留在本机的长期记忆。')
        if(account.key)note('迁移到新账号时，请先同步并保留当前记忆，再注册新账号并选择合并。')
        action('退出并保留当前记忆',()=>logout(true),'primary')
        action('退出并恢复登录前的记忆',()=>logout(false),'item')
        action('取消',()=>{step='home'})
        return
      }
      if(account&&['password','login','reset'].includes(step))return authForm(account)
      if(account){
        step='home'
        preview=null
        panel.append(node('strong',account.email))
        note(account.last?'上次同步 '+new Date(account.last).toLocaleString():'等待首次同步')
        if(account.pending)note('有本机修改等待同步。')
        if(account.refresh)action('立即同步',syncNow,'primary','同步中…')
        if(message||!account.refresh)action('重新登录',()=>{step=account.key?'login':'password'},'item')
        action('退出账号',()=>{step='logout'})
        return
      }
      if(preview){
        const local=Object.keys(preview.local).length,cloud=Object.keys(preview.cloud.items).length
        note(email)
        panel.append(node('strong','本机 '+local+' 条 · 云端 '+cloud+' 条'))
        if(step==='replace'){
          note('本机长期记忆将被替换。其他设备的记忆会保留。')
          action(cloud?'确认用云端 '+cloud+' 条覆盖本机':'确认清空本机 '+local+' 条并使用空账号',
            ()=>join(false),'item danger','正在同步…')
          action('返回',()=>{step='choose'})
        }else{
          note('请选择如何处理本机已有的长期记忆。合并时，相同内容只保留一条。')
          action('合并本机记忆到云端',()=>join(true),'primary','正在合并…')
          action('用云端记忆覆盖本机',()=>{step='replace'},'item')
          action('取消登录',()=>{engine.cancel(preview);preview=null;step='home'})
        }
        return
      }
      authForm(null)
    }
    refresh=()=>{if(panel.isConnected&&step==='home'&&!panel.querySelector('input'))draw()}
    draw()
  }
  return {show,tick}
}
