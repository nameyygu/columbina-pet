'use strict'
// Local operator command only. Never register this as an HTTP route.
const {probe}=require('./conversation')
const {describe}=require('./upstream')
async function main(){
  const config=require('./settings')()
  if(!config.OPENAI_API_KEY||!config.OPENAI_MODEL){
    console.log('未配置模型或密钥，未发送请求。')
    return
  }
  const image=process.argv.includes('--image')
  const start=Date.now()
  try{
    await probe(config,image)
    console.log((image?'图片请求收到文字回复，未验证识图准确性':'文字连接成功')+' · '+(Date.now()-start)+' 毫秒')
  }catch(e){
    const problem=describe(e)
    console.error(problem.error,problem.detail)
    process.exitCode=1
  }
}
main()
