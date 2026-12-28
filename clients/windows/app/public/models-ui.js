export async function openModelSettings({desktop,el,button,modal,field,toggle,hint,onSaved}){
  const {current,providers}=await desktop.config()
  const select=(label,items)=>{
    const wrap=el('label','',label),box=el('select')
    items.forEach(([value,title])=>box.add(new Option(title,value)))
    wrap.append(box)
    return [wrap,box]
  }
  const [providerLabel,provider]=select('服务商',[['','完全自定义']])
  const groups=new Map()
  providers.forEach(p=>{
    if(!groups.has(p.group)){
      const group=el('optgroup')
      group.label=p.group;provider.append(group);groups.set(p.group,group)
    }
    groups.get(p.group).append(new Option(p.name,p.name))
  })
  provider.value=current.provider
  const [protocolLabel,protocol]=select('接口协议',[['CHAT','OpenAI · Chat Completions'],['RESPONSES','OpenAI · Responses'],['CLAUDE','Anthropic · Messages'],['GEMINI','Google · Gemini']])
  protocol.value=current.protocol
  const [urlLabel,url]=field('接口地址',current.url,600)
  url.placeholder='https://api.example.com/v1'
  const [keyLabel,key]=field('API Key','',4096)
  key.type='password'
  key.autocomplete='off'
  key.placeholder=current.hasKey?'已保存，同一地址可留空沿用':'输入服务商提供的 Key'
  const [modelLabel,model]=field('聊天模型 ID',current.model,250)
  const [visionLabel,vision]=field('视觉模型 ID',current.vision,250)
  vision.placeholder='留空使用聊天模型'
  let exact=current.exact,reference=current.reference,opencode=current.opencode
  const exactBox=toggle('使用完整接口地址',exact,v=>exact=v)
  function choices(input,id,names){
    document.getElementById(id)?.remove()
    const list=el('datalist')
    list.id=id
    names.forEach(n=>list.append(new Option(n,n)))
    input.setAttribute('list',id)
    input.after(list)
  }
  function fill(replace){
    const entry=providers.find(p=>p.name===provider.value)
    choices(model,'chat-models',entry?.chat||[])
    choices(vision,'vision-models',entry?.vision||[])
    if(!replace)return
    protocol.value=entry?.protocol||'CHAT'
    url.value=entry?.url||''
    model.value=entry?.chat[0]||''
    vision.value=entry?.vision[0]===model.value?'':entry?.vision[0]||''
    key.value=''
    key.placeholder=current.hasKey&&url.value===current.url?'已保存，可留空沿用':'输入此接口的 Key'
    exact=false;exactBox.querySelector('input').checked=false
  }
  provider.onchange=()=>fill(true)
  const fields=()=>({provider:provider.value,protocol:protocol.value,url:url.value,key:key.value,
    model:model.value,vision:vision.value,exact,reference,opencode})
  let testing=false
  const report=el('p')
  report.setAttribute('role','status')
  async function test(image){
    if(testing)return
    testing=true
    const start=Date.now()
    report.textContent=image?'我试试看，图片能不能送过去。':'我先打个招呼，听听有没有回音。'
    try{
      const result=await desktop.probe(fields(),image)
      report.textContent=result.ok?(image?'这条看图的路通了。':'有回音了，我们可以聊天了。')+' · '+((Date.now()-start)/1000).toFixed(1)+' 秒':result.error
    }finally{testing=false}
  }
  const tests=el('div','line')
  tests.append(button('测试文字',()=>test(false)),button('测试看图',()=>test(true)))
  modal('AI 接口与模型',providerLabel,protocolLabel,urlLabel,keyLabel,modelLabel,visionLabel,exactBox,
    toggle('看屏时附带角色参考图',reference,v=>reference=v),
    toggle('向中转发送 OpenCode 会话 ID',opencode,v=>opencode=v),
    tests,report,button('保存接口',async()=>{
      if(testing)return hint('等我把这次连接试完，好吗？')
      const result=await desktop.saveConfig(fields())
      if(result.ok){key.value='';await onSaved();hint('记下了，下次我们就用这个接口聊。')}
      else hint(result.error)
    },'primary'),
    ...(current.hasKey?[button('断开接口并清除密钥',()=>{
      modal('清除已保存的 AI 接口？',button('确定，切回本地互动',async()=>{await desktop.disconnect();await onSaved()},'danger'),
        button('返回',()=>openModelSettings({desktop,el,button,modal,field,toggle,hint,onSaved})))
    },'danger')]:[]))
  document.querySelector('dialog').addEventListener('close',()=>{key.value='';if(testing)desktop.stopProbe()},{once:true})
  fill(false)
}
