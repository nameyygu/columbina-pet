'use strict'

const {authorize} = require('./outlook')

async function main() {
  const [clientId, email, dir] = process.argv.slice(2)
  if (!clientId || !email) throw Error('用法：node authorize.js <公开客户端 ID> <预期的 Outlook 主邮箱> [存储目录]')
  process.umask(0o077)
  await authorize({
    clientId, email, dir,
    showCode(code) {
      console.log('请在自己的浏览器打开 https://microsoft.com/devicelogin 并输入以下一次性设备码。')
      console.log(code)
      console.log('请选择预期的个人主邮箱，核对应用名称和发信权限后确认。')
    }
  })
  console.log('已核对微软账号并保存邮箱授权。')
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
