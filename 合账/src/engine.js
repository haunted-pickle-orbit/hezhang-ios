// 仅传输固定版本的离线识别包。图片和识别结果不进入缓存。
;(() => {
  'use strict'
  const width = 393216 // 正好对应手机端的 524288 个 Base64 字符
  const name = 'hezhang-ocr-v1.zip'
  const damaged = '识别包不完整或版本不匹配。请重新下载或选择完整的 ' + name + '。'
  const cancelled = {}
  let queue = Promise.resolve()

  async function verify(bytes) {
    try {
      if (await window.LocalOCR.verify(bytes) === false) throw Error()
      return bytes
    } catch { throw Error(damaged) }
  }

  async function readFile(file, check) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('请选择离线识别包 ' + name + '。')
    if (file.size !== window.LocalOCR.size) throw Error('识别包大小不符。请选原始 ' + name + '，无需解压。')
    let data
    try { data = await file.arrayBuffer() }
    catch { throw Error('无法读取识别包。请先将文件下载到本机，再重新选择。') }
    check()
    return verify(new Uint8Array(data))
  }

  function encode(bytes) {
    let part = ''
    for (let i = 0; i < bytes.length; i += 8192)
      part += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return btoa(part)
  }

  function decode(text, output, start) {
    const size = Math.min(width, output.length - start)
    if (typeof text !== 'string' || text.length !== 4 * Math.ceil(size / 3)) throw Error(damaged)
    let part
    try { part = atob(text) } catch { throw Error(damaged) }
    if (part.length !== size) throw Error(damaged)
    for (let i = 0; i < size; i++) output[start + i] = part.charCodeAt(i)
  }

  async function phone(mode, file, check, progress, onTemporary) {
    const size = window.LocalOCR.size, count = Math.ceil(size / width)
    const writing = mode === 'file'
    const bytes = writing ? await readFile(file, check) : new Uint8Array(size)
    const post = (op, data) => window.BookStore.post(op, data)
    // 本机选包已在 readFile 校验。下载和缓存必须先拼完所有分片再校验。
    let active = false, verified = writing, temporary = false
    try {
      check()
      active = true
      if (writing) await post('ocrStart', count)
      else {
        const parts = await post('ocrOpen', mode)
        if (mode === 'cache' && parts === '') { active = false; return null }
        if (String(parts) !== String(count)) throw Error(damaged)
      }
      for (let i = 0; i < count; i++) {
        check()
        const start = i * width
        if (writing) await post('ocrAppend', encode(bytes.subarray(start, start + width)))
        else decode(await post('ocrPart', i), bytes, start)
        check()
        progress(i + 1, count)
      }
      check()
      if (!writing) {
        await verify(bytes)
        verified = true
      }
      check()
      temporary = await post('ocrFinish', true) === 'temporary'
      active = false
    } catch (err) {
      // 存不下供下次启动的副本，不影响当前这份已通过校验的 ZIP。
      // 读取、拼接、校验失败以及用户取消都不能走临时模式。
      if (!verified || err === cancelled) throw err
      temporary = true
    } finally {
      // 只有通过校验的完整包才可替换旧版。清理完成前不允许另一轮接管桥接。
      if (active) try { await post('ocrFinish', false) } catch {}
    }
    check()
    if (temporary) onTemporary()
    return bytes
  }

  // 桌面端独立数据库，不升级或修改账本数据库。
  function cache(bytes, check) {
    return new Promise((resolve, reject) => {
      const unavailable = '浏览器无法打开识别包缓存。请使用普通窗口并允许本机存储。'
      const failed = bytes ? '识别包未保存。请检查本机剩余空间和浏览器存储权限。'
        : '无法读取识别包缓存。请重新选择 ' + name + '。'
      let request, blocked = false
      try { request = indexedDB.open('hezhang-ocr-v1', 1) }
      catch { reject(Error(unavailable)); return }
      request.onupgradeneeded = () => request.result.createObjectStore('packs')
      request.onblocked = () => {
        blocked = true
        reject(Error('识别包缓存正在使用。请关闭其他合账窗口后重试。'))
      }
      request.onerror = () => reject(Error(unavailable))
      request.onsuccess = () => {
        const db = request.result
        try {
          if (blocked) return
          check()
          const tx = db.transaction('packs', bytes ? 'readwrite' : 'readonly')
          const store = tx.objectStore('packs')
          const op = bytes ? store.put(bytes, name) : store.get(name)
          op.onsuccess = () => {
            try { check() }
            catch (err) { tx.abort(); reject(err) }
          }
          tx.onabort = () => reject(Error(failed))
          tx.oncomplete = () => resolve(bytes || op.result)
        } catch (err) { reject(err === cancelled ? err : Error(failed)) }
        finally { db.close() } // 已启动的事务会在关闭前完成。
      }
    })
  }

  async function desktop(mode, file, check, progress) {
    if (mode === 'download') throw Error('电脑版请先将 ' + name + ' 保存到本机，再选择离线包。')
    const bytes = mode === 'file' ? await readFile(file, check) : null
    check()
    const result = await cache(bytes, check)
    check()
    if (result === undefined) return null
    if (!(result instanceof Uint8Array)) throw Error(damaged)
    if (!bytes) await verify(result)
    check()
    progress(1, 1)
    return result
  }

  function load(mode, file, stopped = () => false, progress = () => {}, onTemporary = () => {}) {
    const check = () => { if (stopped()) throw cancelled }
    const task = queue.then(async () => {
      try {
        check()
        if (!['cache', 'file', 'download'].includes(mode)) throw Error('请选择正确的识别包来源。')
        const result = await (window.onPhone ? phone : desktop)(mode, file, check, progress, onTemporary)
        check()
        return result
      } catch (err) {
        if (err === cancelled || stopped()) return null
        throw err
      }
    })
    // 不让失败或已取消的一轮阻塞后续重试，也不在队列中持有完整包。
    queue = task.then(() => {}, () => {})
    return task
  }
  window.ModelPack = Object.freeze({ load })
})()
