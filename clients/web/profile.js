const fs = require('node:fs')
const path = require('node:path')
function load() {
  const local = path.join(__dirname, 'config/profile.json')
  const fallback = path.join(__dirname, 'data/profile.json')
  return JSON.parse(fs.readFileSync(fs.existsSync(local) ? local : fallback, 'utf8'))
}
module.exports = {load}
