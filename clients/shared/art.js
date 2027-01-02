'use strict'
const fs = require('node:fs')
const path = require('node:path')
const demo = path.join(__dirname, 'art')
const assets = path.join(__dirname, '../android/app/src/main/assets')
const motions = require('./art/motions.json')
const faces = require(path.join(assets, 'faces.json'))

function copy(source, target) {
  fs.mkdirSync(path.dirname(target), {recursive: true})
  fs.copyFileSync(source, target)
}

// An optional original Android main/ directory provides art for personal builds.
function stageArt(target, icon, reference) {
  const pack = process.env.COLUMBINA_ART
  const source = (relative, fallback) => pack ? path.resolve(pack, relative) : path.join(demo, fallback)
  for (const motion of motions) {
    const file = 'anim/' + motion + '.webp'
    copy(source('assets/' + file, 'idle.webp'), path.join(target, file))
  }
  faces.forEach((_, index) => {
    const file = 'faces/' + index + '.webp'
    copy(source('assets/' + file, 'face.webp'), path.join(target, file))
  })
  copy(source('res/drawable/moon.png', 'moon.png'), icon)
  const ref = pack && path.resolve(pack, 'assets/self_identity/参考图/桌宠立绘参考.png')
  if (ref && fs.existsSync(ref)) copy(ref, reference)
  else fs.rmSync(reference, {force: true})
}

module.exports = {stageArt}
if (require.main === module) {
  const out = path.join(__dirname, '../android/app/build/generated/companion')
  const account = path.join(out, 'assets/account')
  for (const file of ['sync.js','panel.js','project.js']) {
    copy(path.join(__dirname,'../web/public/account',file),path.join(account,file))
  }
  require('./content').stageContent(path.join(out,'assets'), process.env.COLUMBINA_CONTENT)
  stageArt(path.join(out, 'assets'), path.join(out, 'res/drawable/moon.png'),
    path.join(out, 'assets/self_identity/参考图/桌宠立绘参考.png'))
}
