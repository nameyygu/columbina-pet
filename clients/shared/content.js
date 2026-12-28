'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {readIndex,body} = require('../web/story')
const {stage} = require('./persona')

// Only indexed JSON cards may enter the generated app, never unrelated local files.
function stageContent(target, source) {
  fs.mkdirSync(target, {recursive:true})
  const cards = source ? readIndex(source).cards : new Map()
  for (const id of cards.keys()) body(source, id)
  const dest = path.join(target, 'story')
  const directory = path.join(dest, 'cards')
  if (fs.existsSync(directory)) {
    for (const file of fs.readdirSync(directory)) {
      if (file.endsWith('.json') && !cards.has(file.slice(0,-5))) fs.unlinkSync(path.join(directory,file))
    }
  }
  if (source) {
    fs.mkdirSync(directory, {recursive:true})
    for (const id of cards.keys()) {
      const file = id + '.json'
      fs.copyFileSync(path.join(source, 'story/cards',file), path.join(directory,file))
    }
    fs.copyFileSync(path.join(source,'story/index.json'),path.join(dest,'index.json'))
  } else fs.rmSync(path.join(dest,'index.json'),{force:true})
  stage(path.join(target,'profile.json'))
  return cards.size
}
module.exports = {stageContent}
