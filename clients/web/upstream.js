'use strict'
// Return only locally defined descriptions. Provider errors can echo prompts, images and credentials.
class ModelError extends Error{
  constructor(summary,detail,status){
    super(summary)
    this.detail=(status?'HTTP '+status+' · ':'')+detail
  }
}
const blocked=/^(content_filter(ed)?|refus(al|ed)|blocked|safety|prohibited_content|image_safety|responsible_ai_policy_violation|response\.refusal\.(delta|done))$/i
function refusal(part){
  if(!part||typeof part!=='object')return false
  if(part.blocked===true||part.refusal===true||typeof part.refusal==='string'&&part.refusal.trim())return true
  return [part.type,part.status,part.finish_reason,part.stop_reason,part.reason].some(s=>typeof s==='string'&&blocked.test(s))
}
function checked(event,status){
  const item=event?.response||event
  const error=item?.error||event?.error
  const parts=[event,item,error,item?.incomplete_details,event?.part,event?.item]
  for(const c of item?.choices||[])parts.push(c,c.message,c.delta)
  for(const out of item?.output||[])parts.push(out)
  const policy=/content[_ ](?:policy|filter)|safety[_ ](?:policy|filter)|moderation_blocked|prohibited_content|内容安全|违规内容|内容审核|拒绝了请求/i
  if(parts.some(p=>refusal(p)||Array.isArray(p?.content)&&p.content.some(refusal))||
    error&&policy.test([error.code,error.message,error.type,typeof error==='string'?error:''].join(' '))){
    throw Object.assign(new ModelError('上游拒绝了这次请求。','模型服务未接受输入或回复。请换个话题或更换图片。本次拒绝不会触发本站封禁。',status),{policy:true})
  }
  if(status===401||status===403)throw new ModelError('模型服务未授权。','请联系站长检查接口凭据和模型权限。',status)
  if(status===429)throw new ModelError('模型服务暂时繁忙。','上游请求频率或额度受限，请稍后再试。',status)
  if(status===413)throw new ModelError('图片或消息过大。','请减小图片尺寸，或分批发送。',status)
  if([400,404,422].includes(status))throw new ModelError('模型服务无法处理请求。','请检查所选模型是否支持当前消息类型，或联系站长确认接口配置。',status)
  if(status>=300||error||['error','response.failed','response.incomplete'].includes(event?.type)||['failed','incomplete'].includes(item?.status))
    throw new ModelError('模型服务未完成回复。','请稍后重试，或缩短本次消息。',status)
}
function describe(error){
  if(error instanceof ModelError)return {error:error.message,detail:error.detail}
  if(error?.name==='TimeoutError')return {error:'等待回复超时。',detail:'请稍后重试，或减少一次发送的图片数量。'}
  return {error:'没有收到完整回复。',detail:'请稍后重试，或联系站长检查模型连接。'}
}
module.exports={checked,describe}
