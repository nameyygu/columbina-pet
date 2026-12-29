function confirmMode(enabled) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    const title = document.createElement('h2')
    title.textContent = enabled ? '关闭亲密回应？' : '开启亲密回应？'
    const description = document.createElement('p')
    description.textContent = enabled ? '已保存的亲密消息会隐藏。' :
      '仅限成年人。仅用于双方自愿、非露骨的文字对话。消息会发给所选 AI，并可出现在本机记录或导出日志中。'
    const cancel = document.createElement('button')
    cancel.textContent = '取消'
    cancel.onclick = () => dialog.close()
    const accept = document.createElement('button')
    accept.textContent = enabled ? '关闭' : '我已满 18 岁，开启'
    accept.onclick = () => dialog.close('accept')
    dialog.append(title, description, cancel, accept)
    document.body.append(dialog)
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'accept')
    }
    dialog.showModal()
  })
}

export function bindRelationship(label, state, save, render, hint, isBusy) {
  // Keep the existing label and input. Only the final two glyphs receive clicks.
  const prefix = label.firstChild
  const target = document.createElement('span')
  target.textContent = '关系'
  prefix.textContent = '称呼与'
  prefix.after(target)
  target.className = 'relationship-word'
  let taps = 0
  target.onclick = async event => {
    event.preventDefault()
    if (++taps < 5) return
    taps = 0
    if (isBusy()) return hint('请等待当前回复')
    const wasEnabled = state.intimate === true
    if (!await confirmMode(wasEnabled)) return
    if (isBusy()) return hint('请等待当前回复')
    state.intimate = !wasEnabled
    try {
      await save()
      render()
    } catch {
      state.intimate = wasEnabled
      hint('设置保存失败')
    }
  }
}
