const fs=require('node:fs')
const path=require('node:path')
const {parseEnv}=require('node:util')
const {execFileSync}=require('node:child_process')

// Windows uses DPAPI in CurrentUser scope when no encryption key is supplied.
function windows(command,interactive=false){
  const host=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  return execFileSync(host,['-NoProfile','-Command',"$ErrorActionPreference='Stop'; "+command],{
    cwd:__dirname,env:{...process.env,PSModulePath:path.join(path.dirname(host),'Modules')},encoding:'utf8',windowsHide:!interactive,
    stdio:interactive?'inherit':['ignore','pipe','ignore'],timeout:interactive?0:15000
  })
}
const decrypt="$cipher=(Get-Content -LiteralPath 'runtime/api.dpapi' -Raw).Trim(); $key=ConvertTo-SecureString -String $cipher; [Console]::Out.Write([PSCredential]::new('local',$key).GetNetworkCredential().Password)"
function settings(){
  const file=path.join(__dirname,'.env')
  const config=fs.existsSync(file)?parseEnv(fs.readFileSync(file,'utf8')):{}
  if(config.USE_OPENAI_ENV==='1'){
    if(config.OPENAI_API_KEY||!config.OPENAI_BASE_URL)throw Error('环境变量模式需指定上游地址，并留空配置文件中的 Key。')
    config.OPENAI_API_KEY=process.env.OPENAI_API_KEY?.trim()
    if(!config.OPENAI_API_KEY)throw Error('未找到 OPENAI_API_KEY，请从正确的 Windows 用户环境启动。')
    return config
  }
  if(process.platform==='win32'&&fs.existsSync(path.join(__dirname,'runtime','api.dpapi'))){
    if(config.OPENAI_API_KEY)throw Error('检测到两份密钥，请清空 .env 中的 OPENAI_API_KEY 后重启。')
    try{
      config.OPENAI_API_KEY=windows(decrypt).trim()
      if(!config.OPENAI_API_KEY)throw Error()
    }catch{throw Error('Windows 密钥读取失败，请用原 Windows 用户重新保存。')}
  }
  return config
}
module.exports=settings
if(require.main===module){
  if(process.argv[2]==='--test'){
    const result=windows("$value=[Guid]::NewGuid().ToString(); $secret=ConvertTo-SecureString -String $value -AsPlainText -Force; $key=ConvertTo-SecureString -String (ConvertFrom-SecureString -SecureString $secret); if([PSCredential]::new('local',$key).GetNetworkCredential().Password -ceq $value){Write-Output 'DPAPI OK'}")
    if(result.trim()!=='DPAPI OK')throw Error('DPAPI test failed')
    console.log('DPAPI OK')
  }else{
    fs.mkdirSync(path.join(__dirname,'runtime'),{recursive:true})
    windows("$key=Read-Host 'OpenAI API Key (input hidden)' -AsSecureString; if(!$key.Length){throw 'Empty key. Nothing changed.'}; $cipher=ConvertFrom-SecureString -SecureString $key; Set-Content -LiteralPath 'runtime/api.dpapi' -Value $cipher -Encoding ASCII",true)
    console.log('Saved for this Windows user. Leave OPENAI_API_KEY empty. Restart the local website.')
  }
}
