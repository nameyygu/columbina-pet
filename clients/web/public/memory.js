const format = 'columbina.memory'
const maxBytes = 4_000_000

function checked(items) {
  if (!Array.isArray(items)) throw Error('记忆列表格式错误')
  return items.map(item => {
    if (typeof item?.text !== 'string' || !item.text.trim() || item.text.length > 400 ||
        typeof item.pin !== 'boolean') throw Error('文件中含有无效的记忆')
    return {text: item.text, pin: item.pin}
  })
}

export function encodeMemory(items) {
  const json = JSON.stringify({format, version: 1, items: checked(items)})
  if (new Blob([json]).size > maxBytes) throw Error('记忆文件超过 4 MB')
  return json
}

export function decodeMemory(text) {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (data?.format !== format || ![1,2].includes(data.version) ||
      (data.version === 2 && !Array.isArray(data.intimate))) throw Error('无法识别记忆文件版本')
  return checked(data.items)
}

export function mergeMemory(current, incoming) {
  const pins = new Map()
  for (const {text, pin} of incoming) pins.set(text, pin || pins.get(text) === true)
  const existing = new Set(current.map(item => item.text))
  const result = current.map(item => pins.get(item.text) && !item.pin ? {...item, pin: true} : item)
  for (const [text, pin] of pins) if (!existing.has(text)) result.push({text, pin})
  return result
}

export function pickMemory(onRead, onError) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return
    try {
      if (file.size > maxBytes) throw Error('记忆文件超过 4 MB')
      onRead(decodeMemory(await file.text()))
    } catch (error) {
      onError(error instanceof SyntaxError ? '文件不是有效的 JSON' : error.message)
    }
  }
  input.click()
}

export async function downloadMemory(items) {
  const text = encodeMemory(items)
  if (window.desktop) return window.desktop.exportText(text, 'memory')
  const link = document.createElement('a')
  link.download = '哥伦比娅-长期记忆.json'
  link.href = URL.createObjectURL(new Blob([text], {type: 'application/json'}))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
