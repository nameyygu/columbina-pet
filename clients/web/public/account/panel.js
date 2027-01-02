import {project} from './sync.js'
import defaults from './project.js'

function node(tag,text=''){
  const el=document.createElement(tag)
  el.textContent=text
  return el
}
export function accountPanel(root,engine,store){
  let preview=null,config,email='',step='email'
  const previous=store.read().account
  let url=previous?.url||defaults.url||'',key=previous?.key||defaults.key||''
  function draw(message=''){
    root.replaceChildren()
    const account=store.read().account
    function note(text){root.append(node('p',text))}
    function field(label,value,type='text'){
      const wrapper=node('label',label),input=node('input')
      input.type=type;input.value=value
      wrapper.append(input);root.append(wrapper)
      return input
    }
    function action(text,fn){
      const btn=node('button',text)
      btn.className='item'
      btn.onclick=async()=>{
        for(const b of root.querySelectorAll('button,input'))b.disabled=true
        try{await fn();draw()}catch(e){draw(e.message||'请求失败，请重试')}
      }
      root.append(btn)
    }
    if(message){const alert=node('p',message);alert.setAttribute('role','alert');root.append(alert)}
    if(account&&step!=='reauth'&&step!=='code'){
      note(account.email)
      note(account.last?'上次同步：'+new Date(account.last).toLocaleString():'等待首次同步')
      note('长期记忆和置顶状态会在此账号的设备间同步。离线修改会在下次连接时提交。')
      action('立即同步',()=>engine.tick())
      action('重新验证邮箱',()=>{email=account.email;step='reauth'})
      if(step==='logout'){
        note('退出会停止同步。选择这台设备离线时使用的记忆。')
        action('退出并保留当前记忆',async()=>{await engine.logout(true);preview=null;step='email'})
        action('退出并恢复登录前的记忆',async()=>{await engine.logout(false);preview=null;step='email'})
        action('取消',()=>{step='email'})
      }else action('退出账号',()=>{step='logout'})
      return
    }
    if(preview){
      const local=Object.keys(preview.local).length,cloud=Object.keys(preview.cloud.items).length
      note(email+' · 本机 '+local+' 条，云端 '+cloud+' 条')
      if(step==='replace'){
        note('本机当前记忆将被替换。其他设备的记忆不受影响。')
        action(cloud?'确认用云端 '+cloud+' 条覆盖本机':'确认清空本机 '+local+' 条并使用空账号',()=>engine.join(preview,false))
        action('返回',()=>{step='choose'})
      }else{
        action('合并本机记忆到云端',()=>engine.join(preview,true))
        action('用云端记忆覆盖本机',()=>{step='replace'})
        action('取消登录',()=>{preview=null;step='email'})
      }
      return
    }
    if(step==='code'){
      note('输入发送到 '+email+' 的邮箱验证码。')
      const code=field('验证码','','text')
      code.autocomplete='one-time-code';code.inputMode='numeric'
      action('验证',async()=>{
        if(!/^\d{6,10}$/.test(code.value.trim()))throw Error('请输入邮件中的数字验证码')
        preview=await engine.verify(config,email,code.value.trim());step=preview?'choose':'email'
      })
      action('返回',()=>{step=account?'reauth':'email'})
      return
    }
    note(account?'重新验证后继续同步本机待提交的修改。':'不登录时仅使用本机记忆。登录后可选择是否上传本机已有的长期记忆。')
    let address,publishable
    if(!account&&!defaults.url){
      address=field('同步服务地址',url,'url');address.placeholder='https://项目编号.supabase.co'
      publishable=field('项目公开密钥',key);publishable.placeholder='sb_publishable_…'
    }
    const mail=field('邮箱',account?.email||email,'email')
    mail.autocomplete='email';mail.readOnly=!!account
    action('发送验证码',async()=>{
      url=address?.value||url;key=publishable?.value||key
      config=project(url,key);email=mail.value.trim()
      if(!email||!mail.validity.valid)throw Error('请输入有效邮箱')
      await engine.send(config,email);step='code'
    })
    if(account)action('返回',()=>{step='email'})
  }
  draw()
}
