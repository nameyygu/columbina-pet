'use strict'

const {spawn}=require('node:child_process')
const path=require('node:path')

function sendQQ(message){
  return new Promise((resolve,reject)=>{
    const child=spawn('/usr/bin/python3',['-I','-B',path.join(__dirname,'qq.py')],{
      stdio:['pipe','ignore','ignore'],timeout:15000
    })
    const failed=()=>reject(Error('邮件服务暂时不可用'))
    child.on('error',failed)
    child.stdin.on('error',failed)
    child.on('close',status=>status===0?resolve():failed())
    child.stdin.end(JSON.stringify(message))
  })
}

function createMailer(provider=process.env.MAIL_PROVIDER){
  if(provider==='qq')return sendQQ
  if(!provider||provider==='outlook')return require('./outlook').createMailer()
  throw Error('Unsupported email provider')
}

module.exports={createMailer}
