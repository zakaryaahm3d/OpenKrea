import { moveLayer } from './motion-rig.js'
import { rigPanel } from './motion-rig-panel.js'
import { motionSoundtrack } from './motion-soundtrack.js'
import { soundtrack, assignTracks } from './motion-audio-model.js'
import { update } from 'idb-keyval'
import { renderQueue, renderList } from './motion-render.js'
import { captureRender } from './motion-video.js'
import { openMotion } from './motion-canvas.js'
import { loadImage, surface } from './references.js'
import { fps, dimensions } from './shot-render.js'
import {
  curves,
  properties,
  ranges,
  recipes,
  createMotion,
  layer,
  maxPhotoLength,
  parseMotion,
} from './motion-engine.js'
import { templateLibrary } from './motion-templates.js'
import { studioShortcuts } from './studio-shortcuts.js'
import { saveMotionSession, restoreMotionSession } from './motion-session.js'
import { savePicture } from './file-import.js'
import { chooseProject, readProject, saveProject } from './saved-projects.js'
import './motion-studio.css'

const saved = 'motion-studio-v1'
const options = (items) => items.map((s) => '<option>' + s + '</option>').join('')
const percent = (value) => Math.round(value * 10) / 10
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
const maxBytes = 80000000

async function photo(src) {
  const image = await loadImage(src)
  // Noisy pictures and browsers that fall back to PNG can exceed the
  // project reader's limit. Keep the very same pixels on save and reopen.
  for (const edge of [1440, 1080, 800]) {
    const scale = Math.min(1, edge / Math.max(image.width, image.height))
    const canvas = surface(
      Math.max(1, Math.round(image.width * scale)),
      Math.max(1, Math.round(image.height * scale)),
    )
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    const encoded = canvas.toDataURL('image/webp', 0.91)
    if (encoded.startsWith('data:image/') && encoded.length < maxPhotoLength) return encoded
  }
  throw Error('Could not add this photo. Try a smaller picture.')
}

export async function motionStudio({
  screen,
  signal,
  src,
  routeData,
  runner,
  state,
  db,
  assets,
  upload,
  filesReady,
  storeFiles,
  allFiles,
  save,
  openVideo,
  go,
}) {
  screen.innerHTML = `<div class="motionStudio">
    <div class="motionTools">
      <button data-back aria-label="Back to Motion">←</button><strong>Motion Studio</strong>
      <input aria-label="Motion name" maxlength="60">
      <button data-undo>Undo</button><button data-redo>Redo</button>
      <button data-save>Save project</button><button data-open>Open saved</button>
      <button data-library>Templates</button><button data-import>Import</button><input type="file" hidden accept=".json" data-file>
      <button data-export class="primary">Export ↗</button>
    </div>
    <small>Animate photos, shapes and titles on a timeline, then export a video with your own sound.</small>
    <div class="motionWork">
      <div class="motionMain">
        <div class="motionPresets"><small>Templates</small>${recipes.map((name) => '<button>' + name + '</button>').join('')}</div>
        <div class="motionStage"><canvas aria-label="Motion canvas"></canvas>
          <div class="motionZoom"><button aria-label="Zoom out">−</button><button aria-label="Fit canvas">100%</button><button aria-label="Zoom in">+</button></div>
        </div>
        <div class="motionTransport">
          <button data-play>Play</button><output></output>
          <input aria-label="Playhead" type="range" min="0" max="1000" step="1">
          <button data-key>+ Key</button><button data-unkey>Remove key</button>
        </div>
        <div class="motionTracks" aria-label="Layer timeline"></div>
        <section class="motionAudio" aria-label="Soundtrack"></section>
        <div class="motionActions"><button data-text>+ Text</button><button data-circle>+ Circle</button><button data-bar>+ Bar</button><button data-asset>+ Asset</button><button data-upload>Upload photo</button></div>
      </div>
      <section class="motionProps">
        <h3>Layer</h3>
        <label data-word>Text<input aria-label="Layer text" maxlength="80"></label>
        <label data-ink>Color<input aria-label="Layer color" type="color"></label>
        <button data-replace>Replace photo</button>
        <label>Easing<select aria-label="Easing">${options(Object.keys(curves))}</select></label>
        ${Object.entries(properties)
          .map(
            ([id, [name, min, max]]) =>
              '<label class="motionRange">' +
              name +
              '<input type="range" aria-label="' +
              name +
              '" data-prop="' +
              id +
              '" min="' +
              min +
              '" max="' +
              max +
              '"><output></output></label>',
          )
          .join('')}
        <small>Drag a layer or change a slider to set a key here. Easing applies until the next key.</small>
        <div class="motionActions"><button data-lower>Lower</button><button data-raise>Raise</button><button data-delete>Delete</button></div>
        <details class="motionRig"></details>
        <h3>Canvas</h3>
        <label>Aspect<select aria-label="Motion aspect">${options(ranges)}</select></label>
        <label>Seconds<select aria-label="Seconds">${options(Array.from({ length: 12 }, (_, i) => i + 1))}</select></label>
        <label>Background<input type="color" aria-label="Background"></label>
        <button data-still>Save frame to Files</button>
      </section>
    </div>
    <div class="motionFoot"><span role="status"></span><button hidden data-cancel>Cancel render</button>
      <div hidden class="motionReady"><button data-download>Download</button><button data-store>Save video</button><button data-edit>Edit clip</button></div>
    </div>
    <details class="motionQueue" hidden open>
      <summary>Render queue</summary>
      <p>Jobs run one at a time. You can keep editing. Download or save your results before leaving this tool.</p>
      <button>Cancel all</button>
      <section></section>
    </details>
    <dialog class="motionExport" aria-label="Motion export">
      <div class="row"><h2>Export motion</h2><span class="space"></span><button data-close aria-label="Close export">×</button></div>
      <label>Format<select aria-label="Video format"><option value="webm">WebM</option><option value="mp4">MP4</option></select></label>
      <label>Resolution<select aria-label="Export resolution">${options([360, 720, 1080])}</select></label>
      <label data-audio-option hidden>Include audio<input data-include-audio type="checkbox" checked></label>
      <label>Motion<select aria-label="Frame interpolation">
        <option value="0">Local · 24 fps</option>
        <option value="1">AI · 12 to 24 fps · Paid</option>
        <option value="2">AI · 8 to 24 fps · Paid</option>
        <option value="3">AI · 6 to 24 fps · Paid</option>
      </select></label>
      <p data-info hidden>RIFE creates the in-between frames. Requires your fal key. Review the silent video and current rate before upload. Sound stays here. Use clips under 12 MB.</p>
      <small data-codecs>24 fps · Silent video · Codec support varies by browser.</small>
      <button class="primary" data-render>Render video</button>
      <button data-png>Download frame PNG</button><button data-zip>Keyframe PNGs (ZIP)</button>
      <button data-json>Export keyframes (JSON)</button>
      <small>JSON includes all recordings, uploaded photos and layer text. Review your project before sharing.</small>
    </dialog>
  </div>`
  const $ = (s) => screen.querySelector(s)
  const btn = (id) => $('[data-' + id + ']')
  const field = (name) => $('[aria-label="' + name + '"]')
  const canvas = $('canvas'),
    dialog = $('dialog'),
    seek = field('Playhead')
  const note = (message) => {
    if (!signal.aborted) $('[role=status]').textContent = message
  }
  const busy = (value) => {
    $('.motionWork').inert = $('.motionTools').inert = value
  }
  let data,
    images = new Map(),
    index = 0,
    time = 0,
    zoom = 100,
    raf,
    scene,
    poses,
    version = 0,
    result,
    exportOptions,
    drag,
    editing
  const audio = motionSoundtrack({
    host: $('.motionAudio'),
    signal,
    stop: () => {
      stop()
      editing = null
    },
    save,
    note,
    task,
    seek: (value) => {
      stop()
      editing = null
      position(value)
      controls()
    },
    project: () => data,
    remember,
    refresh,
  })
  const rig = rigPanel({
    host: $('.motionRig'), project: () => data, selected: () => index,
    remember, refresh, task, note,
  })
  const history = [],
    redo = []
  const active = () => data.layers[index]
  const repaint = () => {
    poses = scene.frame(time)
  }
  const clock = (t) => scene.secondsAt(t).toFixed(2) + 's'
  // WebKit drops a click when the pressed button's text is replaced, even with
  // the same words.
  function caption(button, text) {
    if (button.textContent !== text) button.textContent = text
  }
  function stop() {
    audio.pause()
    cancelAnimationFrame(raf)
    raf = 0
    caption(btn('play'), 'Play')
  }
  function invalidate() {
    version++
    result = null
    $('.motionReady').hidden = true
    note(canvas.width + ' × ' + canvas.height + ' · ' + data.seconds + ' seconds · ' + fps + ' fps')
  }
  function readExportOptions() {
    return {
      format: field('Video format').value,
      includeAudio: btn('include-audio').checked,
      interpolation: field('Frame interpolation').value,
    }
  }
  function workspace() {
    return {
      index,
      time,
      zoom,
      track: audio.selected(),
      rig: $('.motionRig').open,
      physics: rig.settings(),
      scroll: $('.motionTracks').scrollTop,
      ...exportOptions,
    }
  }
  function project() {
    return { ...data, editor: workspace() }
  }
  function resume(view = {}) {
    index = Number.isInteger(view?.index) && view.index >= 0 && view.index < data.layers.length
      ? view.index
      : data.layers.length - 1
    time = Number.isInteger(view?.time) ? clamp(view.time, 0, 1000) : 0
    zoom = [50, 75, 100, 125, 150, 175, 200].includes(view?.zoom) ? view.zoom : 100
    // The next empty slot is also selectable while adding a new track.
    audio.select(Number.isInteger(view?.track) && view.track >= 0 && view.track <= soundtrack(data).length
      ? view.track : 0)
    field('Video format').value = view?.format === 'mp4' ? 'mp4' : 'webm'
    btn('include-audio').checked = view?.includeAudio !== false
    $('.motionRig').open = view?.rig === true
    rig.restore(view?.physics)
    field('Frame interpolation').value = ['1', '2', '3'].includes(view?.interpolation)
      ? view.interpolation
      : '0'
    exportOptions = readExportOptions()
    editing = null
    refresh()
    $('.motionTracks').scrollTop = Number.isFinite(view?.scroll) ? view.scroll : 0
  }
  function snapshot() {
    return {
      data: {
        ...data,
        layers: data.layers.map((l) => ({ ...l, keys: l.keys.map((k) => ({ ...k })) })),
      },
      workspace: workspace(),
      // Undo can step back over an opened project. Save must follow it.
      projectId: state.projectId,
    }
  }
  function remember(target) {
    stop()
    if (!target || target !== editing) {
      history.push(snapshot())
      if (history.length > 24) history.shift()
      redo.length = 0
    }
    editing = target
    invalidate()
    btn('undo').disabled = !history.length
    btn('redo').disabled = !redo.length
  }
  function size() {
    const [w, h] = dimensions(data.ratio, data.edge)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    canvas.style.transform = 'scale(' + zoom / 100 + ')'
    caption(field('Fit canvas'), zoom + '%')
    field('Zoom in').disabled = zoom >= 200
    field('Zoom out').disabled = zoom <= 50
  }
  function position(t) {
    time = clamp(Math.round(t), 0, 1000)
    seek.value = time
    audio.position(time)
    $('.motionTransport output').textContent = clock(time)
    $('.motionTracks').style.setProperty('--time', time / 10 + '%')
    repaint()
  }
  function controls() {
    rig.update()
    const item = active(),
      at = poses[index]
    field('Layer text').value = item.text
    field('Layer color').value = item.color
    btn('word').hidden = item.type !== 'Text'
    btn('ink').hidden = item.type === 'Photo'
    btn('replace').hidden = item.type !== 'Photo'
    field('Easing').value = at.ease
    for (const [id, [, , , unit]] of Object.entries(properties)) {
      const el = $('[data-prop=' + id + ']')
      el.value = at[id]
      el.nextElementSibling.textContent = percent(at[id]) + unit
    }
    const exists = item.keys.some((k) => k.t === time)
    btn('key').disabled = exists || item.keys.length >= 24
    btn('unkey').disabled = !exists || item.keys.length === 1
    btn('lower').disabled = index === 0
    btn('raise').disabled = index === data.layers.length - 1
    btn('delete').disabled = data.layers.length === 1
    for (const id of ['text', 'bar', 'circle', 'upload', 'asset'])
      btn(id).disabled = data.layers.length >= 8
    for (const key of screen.querySelectorAll('[data-keytime]'))
      key.setAttribute('aria-pressed', +key.dataset.keytime === time)
  }
  // Rows and keys are reused. Leaving a field redraws the timeline while one of
  // its buttons may be under the pointer, and a replaced button loses the click.
  function timeline() {
    const tracks = $('.motionTracks')
    while (tracks.children.length > data.layers.length) tracks.lastChild.remove()
    for (let i = data.layers.length - 1, n = 0; i >= 0; i--, n++) {
      const l = data.layers[i]
      let row = tracks.children[n]
      if (!row) {
        row = document.createElement('div')
        row.className = 'motionTrack'
        row.innerHTML = '<button></button><div></div>'
        tracks.append(row)
      }
      const select = row.firstChild
      const name = i + 1 + ' · ' + (l.text || l.type)
      if (select.textContent !== name) select.textContent = name
      select.setAttribute('aria-pressed', i === index)
      select.onclick = () => {
        stop()
        index = i
        editing = null
        timeline()
        controls()
      }
      const lane = row.lastChild
      lane.onclick = (e) => {
        stop()
        index = i
        editing = null
        const rect = lane.getBoundingClientRect()
        const marker = e.target.closest('[data-keytime]')
        position(marker ? +marker.dataset.keytime : ((e.clientX - rect.left) * 1000) / rect.width)
        timeline()
        controls()
      }
      const points = new Map([...lane.children].map((point) => [+point.dataset.keytime, point]))
      const kept = scene.markers(i).map((t) => {
        const point = points.get(t) || document.createElement('button')
        points.delete(t)
        point.dataset.keytime = t
        point.style.left = t / 10 + '%'
        point.title = 'Layer ' + (i + 1) + ' at ' + clock(t)
        point.setAttribute('aria-label', point.title)
        return point
      })
      for (const point of points.values()) point.remove()
      kept.forEach((point, k) => {
        if (lane.children[k] !== point) lane.insertBefore(point, lane.children[k] || null)
      })
    }
  }
  function refresh() {
    size()
    for (const src of images.keys())
      if (!data.layers.some((layer) => layer.src === src)) images.delete(src)
    scene?.close()
    scene = openMotion(canvas, data, images)
    assignTracks(data, soundtrack(data).map((track) =>
      track.offset > data.seconds - 0.01 ? { ...track, offset: data.seconds - 0.01 } : track,
    ))
    audio.sync()
    field('Motion name').value = data.name
    field('Seconds').value = data.seconds
    field('Motion aspect').value = data.ratio
    field('Background').value = data.background
    field('Export resolution').value = data.edge
    btn('undo').disabled = !history.length
    btn('redo').disabled = !redo.length
    position(time)
    timeline()
    controls()
    invalidate()
    state.project = data
  }
  // A template, preset or imported file starts a new project beside the saved ones.
  async function install(value, id = crypto.randomUUID()) {
    const next = parseMotion(value)
    await document.fonts.load('800 40px "Inter Variable"')
    signal.throwIfAborted()
    const cache = new Map()
    for (const l of next.layers)
      if (l.src && !cache.has(l.src)) {
        cache.set(l.src, images.get(l.src) || (await loadImage(l.src)))
        signal.throwIfAborted()
      }
    if (data) remember()
    data = next
    images = cache
    state.projectId = id
    resume(value.editor || value.workspace)
  }
  async function task(fn) {
    busy(true)
    stop()
    try {
      await fn()
    } catch (e) {
      note(e.message)
    } finally {
      if (!signal.aborted) busy(false)
    }
  }
  function changeKey(changes, target) {
    const l = active()
    const exists = l.keys.some((k) => k.t === time)
    if (!exists && l.keys.length >= 24) {
      controls()
      return note('Up to 24 keys per layer. Remove one first.')
    }
    remember(target)
    scene.setKey(index, changes)
    if (!exists) timeline()
    repaint()
    controls()
  }
  for (const el of screen.querySelectorAll('[data-prop]'))
    el.oninput = () => changeKey({ [el.dataset.prop]: +el.value }, el)
  screen.addEventListener('change', () => (editing = null), { signal })
  field('Easing').onchange = (e) => changeKey({ ease: e.target.value })
  btn('key').onclick = () => changeKey({})
  btn('unkey').onclick = () => {
    remember()
    scene.removeKey(index)
    timeline()
    repaint()
    controls()
  }
  for (const [name, key] of [
    ['Layer text', 'text'],
    ['Layer color', 'color'],
    ['Background', 'background'],
    ['Motion name', 'name'],
  ]) {
    const control = field(name)
    control.oninput = () => {
      remember(control)
      const obj = key === 'text' || key === 'color' ? active() : data
      obj[key] = control.value
      timeline()
      repaint()
    }
  }
  for (const [name, key] of [
    ['Motion aspect', 'ratio'],
    ['Seconds', 'seconds'],
    ['Export resolution', 'edge'],
  ]) {
    const control = field(name)
    control.onchange = () => {
      remember()
      data[key] = key === 'ratio' ? control.value : +control.value
      refresh()
    }
  }
  for (const [action, step] of [
    ['lower', -1],
    ['raise', 1],
    ['delete', 0],
  ])
    btn(action).onclick = () => {
      remember()
      index = moveLayer(data.layers, index, step)
      refresh()
    }
  function append(item) {
    if (data.layers.length >= 8) return note('Up to 8 layers.')
    remember()
    data.layers.push(item)
    index = data.layers.length - 1
    refresh()
    if (item.type === 'Text') field('Layer text').select()
  }
  for (const type of ['Text', 'Circle', 'Bar'])
    btn(type.toLowerCase()).onclick = () => append(layer(type))
  function addPhoto(url, replace = false) {
    if (signal.aborted) return
    task(async () => {
      const source = await photo(url)
      const img = await loadImage(source)
      signal.throwIfAborted()
      images.set(source, img)
      if (replace) {
        remember()
        active().src = source
        refresh()
      } else
        append(layer('Photo', { src: source, keys: [{ ...layer('Photo').keys[0], scale: 53 }] }))
    })
  }
  btn('asset').onclick = () => {
    stop()
    assets((url) => addPhoto(url))
  }
  btn('upload').onclick = () => {
    stop()
    upload((url) => addPhoto(url))
  }
  btn('replace').onclick = () => {
    stop()
    assets((url) => addPhoto(url, true))
  }
  for (const b of screen.querySelectorAll('.motionPresets button'))
    b.onclick = () => task(() => install(createMotion(b.textContent)))
  function travel(from, to) {
    stop()
    const prev = from.at(-1)
    if (!prev) return
    task(async () => {
      const next = snapshot()
      const picture = new Map()
      for (const l of prev.data.layers)
        if (l.src) picture.set(l.src, images.get(l.src) || (await loadImage(l.src)))
      signal.throwIfAborted()
      images = picture
      from.pop()
      to.push(next)
      data = prev.data
      state.projectId = prev.projectId ?? state.projectId
      resume(prev.workspace)
    })
  }
  btn('undo').onclick = () => travel(history, redo)
  btn('redo').onclick = () => travel(redo, history)
  studioShortcuts({
    signal,
    undo: btn('undo'),
    redo: btn('redo'),
    save: btn('save'),
    play: btn('play'),
  })
  seek.oninput = () => {
    stop()
    editing = null
    position(+seek.value)
    controls()
  }
  btn('play').onclick = async () => {
    if (raf) {
      stop()
      controls()
      return
    }
    editing = null
    const from = scene.secondsAt(time >= 1000 ? 0 : time)
    const start = performance.now()
    let clock = () => from + (performance.now() - start) / 1000
    if (data.audio) {
      try {
        clock = await audio.play(from)
      } catch {
        return note('Audio playback unavailable. Check browser permissions.')
      }
      if (!clock || signal.aborted) return
    }
    btn('play').textContent = 'Pause'
    function frame() {
      position(scene.ticksAt(clock()))
      controls()
      if (time < 1000) raf = requestAnimationFrame(frame)
      else stop()
    }
    raf = requestAnimationFrame(frame)
  }
  for (const [label, step] of [
    ['Zoom out', -25],
    ['Fit canvas', 0],
    ['Zoom in', 25],
  ])
    field(label).onclick = () => {
      zoom = step ? zoom + step : 100
      size()
    }
  function coords(e) {
    const r = canvas.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  canvas.onpointerdown = (e) => {
    if (drag || e.button !== 0) return
    stop()
    const [u, v] = coords(e)
    const hit = scene.pick(u * canvas.width, v * canvas.height)
    if (!hit) return
    index = hit.index
    drag = { u, v, at: poses[index], id: e.pointerId, delta: hit.delta }
    canvas.setPointerCapture(e.pointerId)
    timeline()
    controls()
  }
  canvas.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return
    const [u, v] = coords(e)
    const [dx, dy] = drag.delta(u - drag.u, v - drag.v)
    const x = clamp(percent(drag.at.x + dx * 100), -50, 150)
    const y = clamp(percent(drag.at.y + dy * 100), -50, 150)
    changeKey({ x, y }, drag)
  }
  canvas.onlostpointercapture = () => {
    drag = null
    editing = null
  }
  templateLibrary({ screen, db, save, signal, current: () => data, install, stop, task, note })
  btn('back').onclick = () => go('motion')
  btn('save').onclick = () =>
    task(async () => {
      editing = null
      const row = { id: state.projectId, name: data.name, canvas }
      await saveProject(db, saved, row, saveMotionSession(project(), history, redo)).catch(() => {
        throw Error('Could not save the project. Free storage or export the keyframes as JSON.')
      })
      note('Project saved in this browser.')
    })
  async function reopen(id) {
    const value = await readProject(db, saved, id)
    await install(value, id)
    restoreMotionSession(value, history, redo)
    btn('undo').disabled = !history.length
    btn('redo').disabled = !redo.length
  }
  btn('open').onclick = () =>
    task(() =>
      chooseProject({
        screen,
        signal,
        db,
        tool: saved,
        title: 'Saved Motion projects',
        open: (id) => task(() => reopen(id)),
        note,
      }),
    )
  btn('import').onclick = () => btn('file').click()
  btn('file').onchange = () => {
    const file = btn('file').files[0]
    btn('file').value = ''
    if (!file) return
    task(async () => {
      if (file.size > maxBytes) throw Error('Use a project under 80 MB.')
      const source = await file.text()
      signal.throwIfAborted()
      await install(JSON.parse(source))
    })
  }
  const stem = () => data.name.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'OpenKrea Motion'
  btn('still').onclick = () => {
    stop()
    task(async () => {
      await savePicture({ filesReady, storeFiles, allFiles }, canvas, stem() + ' · ' + clock(time))
      note('Frame saved in Files.')
    })
  }
  const interpolation = field('Frame interpolation')
  function codecs() {
    const paid = +interpolation.value > 0
    btn('info').hidden = !paid
    btn('render').textContent = paid
      ? (runner.hostedReady('fal') ? 'Prepare paid preview' : 'Set up fal')
      : 'Render video'
    const codec = field('Video format').value === 'webm' ? 'Opus' : 'AAC'
    btn('codecs').textContent =
      '24 fps · ' +
      (data.audio && btn('include-audio').checked ? codec + ' audio' : 'Silent video') +
      ' · Codec support varies by browser.'
  }
  interpolation.onchange = field('Video format').onchange = btn('include-audio').onchange = () => {
    // The DOM already holds the new option. Record the previous choices
    // and retire the old quick download, keeping its file in the queue.
    remember()
    exportOptions = readExportOptions()
    codecs()
  }
  btn('export').onclick = () => {
    stop()
    btn('audio-option').hidden = !data.audio
    codecs()
    dialog.showModal()
  }
  btn('close').onclick = () => dialog.close()
  btn('json').onclick = () => {
    dialog.close()
    const file = new Blob([JSON.stringify(project())], { type: 'application/json' })
    if (file.size > maxBytes) return note('Project exceeds 80 MB. Remove a photo or sound before sharing.')
    save(file, stem() + '.json')
  }
  btn('png').onclick = () => {
    dialog.close()
    const name = stem() + '.png'
    canvas.toBlob((blob) => save(blob, name))
  }
  const showQueue = renderList($('.motionQueue'), { save, store, edit: openVideo })
  const queue = renderQueue(signal, (job, jobs) => {
    showQueue(jobs)
    if (!job && result && !jobs.some((entry) => entry.result === result)) {
      result = null
      $('.motionReady').hidden = true
      note('Render removed from this queue.')
    }
    const active = jobs.find((entry) => entry.state === 'running')
    btn('cancel').hidden = !active
    btn('cancel').onclick = () => active?.cancel()
    if (job?.state === 'ready') {
      job.result.name = job.name
      if (job.result.clip && job.version === version) {
        result = job.result
        $('.motionReady').hidden = false
        btn('store').disabled = false
      }
      if (!job.result.clip) save(job.result.blob, job.name)
    }
    if (job?.version === version) note(job.detail)
  })
  function render(zip) {
    dialog.close()
    const frames = zip ? 0 : +interpolation.value
    if (frames && !runner.hostedReady('fal')) return runner.pair('fal')
    const format = zip ? 'zip' : field('Video format').value
    try {
      const run = captureRender({
        data: snapshot().data, images, format, frames, runner,
        audio: !zip && data.audio && btn('include-audio').checked ? audio.mixed() : undefined,
      })
      invalidate()
      $('.motionQueue').open = true
      queue.add(stem() + '.' + format, run, version)
    } catch (error) {
      note(error.message)
    }
  }
  btn('zip').onclick = () => render(true)
  btn('render').onclick = () => render(false)
  btn('download').onclick = () => save(result.blob, result.name)
  btn('edit').onclick = () => openVideo(result.blob)
  btn('store').onclick = () => store(result, btn('store'))
  async function store(clip, trigger) {
    if (clip.stored || clip.saving) return
    trigger.disabled = true
    clip.saving = true
    try {
      const { id, name, blob } = clip
      await update('video-library-v1', (list = []) =>
        [{ id, name, blob, created: Date.now() }, ...list.filter((item) => item.id !== id)], db)
      clip.stored = true
      if (!signal.aborted) {
        if (result === clip) btn('store').disabled = true
        showQueue(queue.jobs)
        note('Saved in Files → Videos.')
      }
    } catch {
      trigger.disabled = false
      note('Could not save. Download the clip instead.')
    } finally {
      clip.saving = false
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      if (data && $('.motionTracks')) state.project = saveMotionSession(project(), history, redo)
      cancelAnimationFrame(raf)
      scene?.close()
    },
    { once: true },
  )
  await task(async () => {
    const source = src || routeData?.image
    const initial = source
      ? createMotion(recipes[0], await photo(source))
      : routeData?.template || state.project || createMotion()
    if (routeData?.image) {
      initial.layers[3].text = routeData.headline
      initial.layers[3].color = routeData.color
      initial.layers[2].text = routeData.tagline
      initial.seconds = routeData.seconds
    }
    signal.throwIfAborted()
    await install(initial, initial === state.project ? state.projectId : undefined)
    if (initial.history) {
      restoreMotionSession(initial, history, redo)
      btn('undo').disabled = !history.length
      btn('redo').disabled = !redo.length
    }
  })
  if (!signal.aborted && routeData?.audio && data)
    await audio.attach(routeData.audio, 'Audio selection')
}
