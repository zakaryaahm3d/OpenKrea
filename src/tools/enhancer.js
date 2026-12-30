import { tilePlan } from '../local/vendor/enhancer/tiles.js'
import { loadImage, surface } from './references.js'
import { detailLayer, tiledDetails, matchColors } from './enhance-detail.js'
import { outputSize, creativePrompt, renderEnhancement } from './enhance-render.js'
import { storeVersion, showHistory, restoreImage } from './enhance-history.js'
import { compareSlider } from '../local/vendor/enhancer/compare.js'
import { enhanceView } from './enhance-view.js'
import { saveView } from './save-view.js'
import { imagineShortcut } from './hosted-images.js'
import './enhance.css'

export async function startEnhancer(ctx, example) {
  const { screen, openAsset, signal } = ctx
  const intro = screen.querySelector('.enhance-photo')
  const imagine = imagineShortcut(ctx, 'upscale', 'Upscale with ImagineArt')
  intro.querySelector(':scope > small').after(imagine.row)
  const menu = screen.querySelector('.videoModels')
  const paid = document.createElement('button')
  paid.textContent = 'ImagineArt · Image Enhance · Paid key'
  paid.onclick = () => {
    menu.close()
    imagine.button.click()
  }
  menu.querySelector('.row').after(paid)
  intro.insertAdjacentHTML('beforeend',
    '<button id="tryEnhance">Try example</button><button id="resumeEnhance" hidden>Saved edits</button>')
  intro.querySelector('#tryEnhance').onclick = () => openAsset('enhancer', example)
  const saved = document.createElement('dialog')
  saved.className = 'enhanceSaved'
  saved.innerHTML = '<div class="row"><h2>Saved enhancements</h2><button>Close</button></div><div class="enhanceHistory"></div>'
  saved.querySelector('button').onclick = () => saved.close()
  screen.append(saved)
  await showHistory(ctx, saved.lastElementChild)
  if (signal.aborted) return
  const resume = intro.querySelector('#resumeEnhance')
  resume.hidden = !saved.lastElementChild.childElementCount
  resume.onclick = () => saved.showModal()
  saved.onclose = () => { resume.hidden = !saved.lastElementChild.childElementCount }
}

export async function enhancer(ctx, src) {
  const { screen, $, signal, routeData, toast, assets, upload, openAsset, runner, db } = ctx
  const project = routeData?.project
  const image = await loadImage(src)
  let layers = {}
  if (project) {
    const ai = await restoreImage(project.ai)
    const generated = await restoreImage(project.generated)
    layers = {
      ai, generated, grid: project.grid,
      matched: generated && matchColors(generated, image),
      scene: project.scene && await loadImage(project.scene),
    }
  }
  if (signal.aborted) return
  screen.innerHTML = enhanceView(ctx.badge, ctx.label)
  const canvas = $('result'), before = $('before'), status = $('enhanceStatus')
  const edit = screen.querySelector('.properties fieldset')
  const shelf = screen.querySelector('.enhanceHistory')
  const scale = $('scale'), model = $('enhanceModel')
  const imagine = imagineShortcut(ctx, 'upscale', 'Upscale original with ImagineArt', () => ({
    source: src,
    scale: ['2×', '4×', '8×'].includes(scale.value) ? scale.value.slice(0, -1) : undefined,
  }))
  screen.querySelector('.properties h2').after(imagine.row)
  const detail = $('enhanceDetail'), detailInfo = $('detailInfo')
  // WebKit drops a click when the pressed button's text is replaced, even with
  // the same words, which is what leaving the detail prompt does.
  const caption = (button, text) => {
    if (button.textContent !== text) button.textContent = text
  }
  const stop = $('stopEnhance')
  const change = (next) => { if (!signal.aborted) openAsset('enhancer', next) }
  $('change').onclick = () => assets(change)
  $('uploadPhoto').onclick = () => upload(change)
  const base = outputSize(image, 'Fit')
  before.width = base.width
  before.height = base.height
  before.getContext('2d').drawImage(image, 0, 0, base.width, base.height)
  for (const item of scale.options) item.disabled = !outputSize(image, item.value)
  if (!outputSize(image, 1)) scale.add(new Option('Fit', 'Fit'))
  if (!outputSize(image, 2)) scale.value = outputSize(image, 1) ? '1×' : 'Fit'
  $('creativeDetail').open = routeData?.mode === 'details'
  const compare = compareSlider(ctx)
  const viewport = $('enhanceViewport')
  const fields = [...edit.querySelectorAll('input,select,textarea')]
  const value = (el) => el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value
  const write = (el, v) => {
    if (v === undefined) return
    if (el.type === 'checkbox') el.checked = v
    else el.value = v
  }
  const settings = () => Object.fromEntries(fields.map((el) => [el.id, value(el)]))
  const view = ['enhanceView', 'actualSize', 'compare', 'showSeams'].map($)
  const panels = [...edit.querySelectorAll('details')]
  if (project) {
    for (const el of fields) write(el, project.fields[el.id])
    for (const el of view) write(el, project.view[el.id])
    for (const el of panels) el.open = project.view[el.id]
    status.textContent = 'Edits restored. Changes here leave the saved version intact.'
  }

  let active, pending = project?.pending, jobVersion = pending && routeData.id
  const revisions = [{ fields: settings(), layers }]
  let index = 0
  const ready = () => model.value === 'fal' ? runner.hostedReady('fal') : runner.mode() === 'comfyui'
  function controls() {
    const paid = model.value === 'fal'
    const allowed = ['1×', '2×', '4×'].includes(scale.value) && outputSize(image, 1)
    const tiled = model.value === 'tiles'
    const size = outputSize(image, scale.value)
    const count = tiled && ready() ? tilePlan(size.width, size.height, runner.localSize()).tiles.length : 0
    $('enhanceCost').textContent = paid
      ? pending ? 'A paid job is linked. Check it without starting another charge.'
        : !allowed ? 'Choose 1×, 2× or 4× for Clarity.'
        : 'Paid fal key · The original and prompt leave this device after review. Billed by megapixel.'
      : ready() ? tiled
        ? count + ' overlapping tile' + (count === 1 ? '' : 's') + ' · One local pass per tile.'
        : 'One local pass · The generated layer is resized to the output size.'
        : 'Connect the local app and choose an image model first.'
    caption(detail, !ready() ? paid ? 'Set up fal key' : 'Set up local model'
      : paid ? pending ? 'Check paid job' : 'Review paid enhancement' : 'Generate details')
    detail.disabled = paid && !pending && ready() && !allowed
    $('claritySettings').hidden = !paid
    $('clearDetail').hidden = !layers.generated
    $('detailColor').disabled = $('resemblance').disabled = !layers.generated
    $('sceneControls').hidden = !layers.scene
    if (layers.scene) $('scenePreview').src = layers.scene.src
    else $('scenePreview').removeAttribute('src')
    const canDouble = Math.max(image.width, image.height) <= 2048
    $('superResolution').disabled = !canDouble || !!pending
    caption($('superResolution'), layers.ai ? 'Use conventional resize' : 'AI upscale 2×')
    $('aiInfo').textContent = layers.ai ? 'UpscalerJS · RDN 2×'
      : canDouble ? 'Free · Runs here in your browser.' : 'Use a source up to 2,048 px per side for AI 2×.'
    scale.disabled = !!layers.ai || !!pending
    model.disabled = !!pending
    imagine.button.disabled = !!active || !!pending
    for (const id of ['detailPrompt', 'scene', 'likeness', 'denoiseDetail']) $(id).disabled = !!pending
    stop.hidden = active ? !!active.finishing : !pending
    stop.textContent = pending || (active && paid && active.paid) ? 'Request fal cancellation' : 'Stop'
    $('undoEnhance').disabled = !!active || !!pending || !index
    $('redoEnhance').disabled = !!active || !!pending || index === revisions.length - 1
  }

  function guides() {
    const grid = layers.grid, split = $('enhanceView').value === 'Side by side'
    const lines = $('tileGuides')
    const available = grid && grid.xs.length + grid.ys.length > 0
    $('seamToggle').hidden = !available
    lines.replaceChildren()
    if (available && $('showSeams').checked && $('enhanceView').value !== 'Original') {
      for (const x of grid.xs) {
        const line = document.createElement('i')
        line.style.cssText = 'top:0;bottom:0;border-left-width:1px;left:' + 100 * x / layers.generated.width + '%'
        lines.append(line)
      }
      for (const y of grid.ys) {
        const line = document.createElement('i')
        line.style.cssText = 'left:0;right:0;border-top-width:1px;top:' + 100 * y / layers.generated.height + '%'
        lines.append(line)
      }
    }
    const face = $('faceGuide')
    face.hidden = !$('facePanel').open
    const amount = Math.min(canvas.width, canvas.height) * +$('faceSize').value
    face.style.left = (split ? 50 + $('faceX').value / 2 : $('faceX').value) + '%'
    face.style.top = $('faceY').value + '%'
    face.style.width = amount / canvas.width / (split ? 2 : 1) + '%'
    face.style.height = amount * 1.25 / canvas.height + '%'
  }
  function draw() {
    const values = settings()
    renderEnhancement(canvas, image, values, layers)
    $('resolutionInfo').textContent = canvas.width + ' × ' + canvas.height
    for (const el of fields) if (el.type === 'range') el.nextElementSibling.value = el.value
    compare()
    guides()
    controls()
  }
  function commit() {
    const fields = settings(), last = revisions[index]
    if (layers !== last.layers || JSON.stringify(fields) !== JSON.stringify(last.fields)) {
      revisions.splice(index + 1)
      revisions.push({ fields, layers })
      // A 16 MP generated + color-matched pair can occupy 128 MB. Bound
      // references to prior full-resolution layers as well as edit count.
      const unique = new Set()
      let pixels = 0
      for (let i = revisions.length - 1; i >= 0; i--) {
        for (const name of ['ai', 'generated', 'matched', 'scene']) {
          const item = revisions[i].layers[name]
          if (!item || unique.has(item)) continue
          unique.add(item)
          pixels += item.width * item.height
        }
        if (i < revisions.length - 2 && (pixels > 48_000_000 || revisions.length - i > 20)) {
          revisions.splice(0, i + 1)
          break
        }
      }
      index = revisions.length - 1
    }
    controls()
  }
  function restore(next) {
    if (active || pending || !revisions[next]) return
    index = next
    layers = revisions[index].layers
    for (const el of fields) write(el, revisions[index].fields[el.id])
    detailInfo.textContent = layers.generated ? 'Detail layer restored.' : ''
    draw()
  }
  edit.oninput = (e) => {
    if (['enhanceModel', 'scene', 'detailPrompt', 'likeness', 'denoiseDetail'].includes(e.target.id)) {
      if (e.target.type === 'range') e.target.nextElementSibling.value = e.target.value
      controls()
    } else draw()
  }
  edit.onchange = commit
  $('undoEnhance').onclick = () => restore(index - 1)
  $('redoEnhance').onclick = () => restore(index + 1)
  $('facePanel').ontoggle = () => { if (!signal.aborted) guides() }
  $('showSeams').oninput = guides
  $('enhanceView').addEventListener('input', guides)
  window.addEventListener('enginechange', controls, { signal })
  window.addEventListener('keydown', (event) => {
    if (!event.ctrlKey && !event.metaKey || event.key.toLowerCase() !== 'z' ||
        event.target.matches('textarea,input') || document.querySelector('dialog[open]')) return
    event.preventDefault()
    restore(index + (event.shiftKey ? 1 : -1))
  }, { signal })
  const changeLayers = (changes) => {
    layers = { ...layers, ...changes }
    draw()
    commit()
  }
  $('clearDetail').onclick = () => {
    changeLayers({ generated: null, grid: null, matched: null })
    detailInfo.textContent = 'Detail layer removed.'
  }
  $('sceneSource').onclick = () => assets(async (url) => {
    try {
      const scene = await loadImage(url)
      if (!signal.aborted && !active) changeLayers({ scene })
    } catch { toast('Choose another reference photo.') }
  })
  $('removeScene').onclick = () => changeLayers({ scene: null })

  async function snapshot(title, id) {
    const version = await storeVersion(db, canvas, title, {
      source: src, fields: settings(), pending,
      scroll: { left: viewport.scrollLeft, top: viewport.scrollTop },
      view: Object.fromEntries([...view.map((el) => [el.id, value(el)]), ...panels.map((el) => [el.id, el.open])]),
    }, layers, id)
    if (!signal.aborted) await showHistory(ctx, shelf)
    return version
  }
  $('saveEnhance').onclick = async () => {
    $('saveEnhance').disabled = true
    try {
      await snapshot('Saved edit')
      status.textContent = 'Saved on this device. Reopen from Saved edits.'
    } catch { status.textContent = 'Could not save this edit. Download the PNG and free browser space.' }
    finally { if (!signal.aborted) $('saveEnhance').disabled = false }
  }
  saveView(ctx, $('keep'), canvas, () => 'Enhanced · ' + canvas.width + ' × ' + canvas.height)
  $('exportArt').onclick = () => canvas.toBlob((blob) =>
    blob ? ctx.save(blob, 'enhanced.png') : toast('Choose a smaller size and download again.'))
  $('send').onclick = () => {
    ctx.go('realtime')
    ctx.place(canvas.toDataURL())
  }

  async function run(title, action, paid = false) {
    if (active || signal.aborted) return
    const controller = new AbortController()
    const job = AbortSignal.any([signal, controller.signal])
    active = { controller, paid }
    edit.disabled = true
    shelf.inert = true
    const buttons = [...screen.querySelectorAll('.enhanceToolbar button')]
    for (const btn of buttons) btn.disabled = true
    controls()
    status.textContent = title + '…'
    try {
      const changes = await action(job)
      job.throwIfAborted()
      active.finishing = true
      if (changes.ai) scale.value = '2×'
      changeLayers(changes)
      if (changes.generated)
        detailInfo.textContent = 'Detail layer · ' + changes.generated.width + ' × ' +
          changes.generated.height + ' px. Adjust resemblance to bring back the original.'
      status.textContent = title + ' ready.'
      try {
        await snapshot(title, paid ? jobVersion : undefined)
        if (paid) jobVersion = undefined
      } catch { status.textContent += ' Could not save history. Download the PNG before leaving.' }
    } catch (error) {
      if (signal.aborted) return
      status.textContent = job.aborted
        ? paid ? 'Check cancellation in your fal history.' : 'Stopped. A local pass already started may finish on this computer.'
        : (error.message || 'Could not finish the image.') + (paid ? ' Check fal history before retrying.' : '')
    } finally {
      if (!signal.aborted) {
        edit.disabled = false
        shelf.inert = false
        for (const btn of buttons) btn.disabled = false
        active = undefined
        controls()
      }
    }
  }
  $('superResolution').onclick = () => {
    if (layers.ai) return changeLayers({ ai: null })
    run('AI upscale', async (job) => {
      const { upscale } = await import('./upscale.js')
      job.throwIfAborted()
      return { ai: await upscale(image, job, (n) => {
        if (!job.aborted) status.textContent = 'Upscaling · ' + n + '%'
      }) }
    })
  }

  // Bind each paid session to the same paired runner that the user approved.
  // Reopening a saved handle asks for pairing again when necessary.
  let sendPaid
  const media = (action, data = {}) => sendPaid({ kind: 'enhance', action, ...data })
  async function cancelPaid() {
    const requestId = pending
    if (!requestId) return
    try {
      await media('cancel', { requestId })
      pending = undefined
      await snapshot('Cancellation requested', jobVersion)
      jobVersion = undefined
      status.textContent = 'Cancellation requested. Check your fal history.'
    } catch {
      status.textContent = 'Check your fal history. The job may still be running.'
    }
    if (!signal.aborted) controls()
  }
  stop.onclick = () => {
    if (pending && !runner.hostedReady('fal')) return runner.pair('fal')
    if (active) {
      active.controller.abort()
      status.textContent = 'Stopping…'
      if (pending && !active.cancelling) active.cancelling = cancelPaid()
    } else if (pending) {
      sendPaid = runner.graphSession()
      cancelPaid()
    }
  }
  async function paidLayer(job, data) {
    if (!pending) {
      const result = await media('submit', data)
      pending = result.requestId
      try {
        jobVersion = await snapshot('Check fal job')
      } catch { toast('Could not save job details. Check fal history if you leave.') }
    }
    try {
      while (!job.aborted) {
        const result = await media('status', { requestId: pending })
        job.throwIfAborted()
        if (result.status === 'COMPLETED') {
          const generated = await loadImage(result.image)
          job.throwIfAborted()
          pending = undefined
          return generated
        }
        if (!['IN_QUEUE', 'IN_PROGRESS'].includes(result.status)) throw Error('Check this job with fal.')
        status.textContent = result.status === 'IN_QUEUE' ? 'Queued at fal…' : 'Enhancing at fal…'
        await new Promise((resolve) => setTimeout(resolve, 2500))
      }
      job.throwIfAborted()
    } finally {
      if (job.aborted && !signal.aborted) await (active.cancelling || cancelPaid())
    }
  }
  detail.onclick = () => {
    const paid = model.value === 'fal'
    if (!ready()) return runner.pair(paid ? 'fal' : 'comfyui')
    const opts = settings()
    const prompt = creativePrompt(opts), strength = opts.denoiseDetail / 100
    const size = outputSize(image, scale.value)
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1
    let data
    if (paid && !pending) {
      const input = surface(image.width, image.height)
      input.getContext('2d').drawImage(image, 0, 0)
      const source = input.toDataURL()
      if (source.length > 15_000_000) return toast('Use a smaller image for a paid enhancement.')
      if (!confirm('Send this original and prompt to fal for one paid Clarity job?\n' +
          size.width + ' × ' + size.height + ' · Provider rates apply.\n\n' + prompt)) return
      data = { source, prompt, strength, factor: parseInt(opts.scale), likeness: opts.likeness / 100, confirmed: true }
    }
    if (paid) sendPaid = runner.graphSession()
    detailInfo.textContent = ''
    const tiled = model.value === 'tiles'
    run(paid ? 'Clarity' : tiled ? 'Tiled details' : 'Local details', async (job) => {
      const result = tiled
        ? await tiledDetails(runner, image, size, { prompt, strength, seed }, job,
          (i, count) => { status.textContent = 'Generating tile ' + i + ' of ' + count })
        : { layer: paid ? await paidLayer(job, data) : await detailLayer(runner, image, prompt, strength, job, seed) }
      job.throwIfAborted()
      return { generated: result.layer, grid: result.grid, matched: matchColors(result.layer, image) }
    }, paid)
  }
  draw()
  await showHistory(ctx, shelf)
  if (signal.aborted) return
  compare()
  if (project?.scroll) viewport.scrollTo(project.scroll)
  if (routeData?.mode === 'rdn') $('superResolution').click()
}
