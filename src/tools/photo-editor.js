import { studioShortcuts } from './studio-shortcuts.js'
import { savePicture } from './file-import.js'
import { photoLayers } from './photo-layers.js'
import { imagineShortcut } from './hosted-images.js'
import { palette } from './color-samples.js'
import { surface, loadImage, openImageGuides } from './references.js'
import { colorPreview, editLayer, frameKey, framePicture, fillFrame } from './edit-render.js'
import { photos } from '../photos.js'
import { chooseProject, listProjects, readProject, saveProject } from './saved-projects.js'
import './photo-editor.css'

const slider = (id, label, initial, min = 0, max = 100) =>
  `<div class="photoSlider"><label for="${id}">${label}</label><button data-zero="${id}" aria-label="Reset ${label}" title="Reset ${label}">↶</button><input id="${id}" aria-label="${label}" type="range" min="${min}" max="${max}" value="${initial}" data-edit><output for="${id}"></output></div>`
const paint = (id, label, color) =>
  `<label>${label}<input id="${id}" type="color" value="${color}" data-edit></label>`
const lights = (id, label) => `<section class="lamp" data-lamp="${id}">
 <button data-place="${id}" aria-pressed="false">Place ${label.toLowerCase()} on image</button>
 ${paint(id + 'Color', label + ' color', id === 'key' ? '#ffe2b6' : '#609cff')}
 ${slider(id + 'Power', label + ' intensity', 0, -100, 100)}
 ${slider(id + 'Radius', 'Spread', 42, 5, 150)}
 ${slider(id + 'X', 'Across', id === 'key' ? 25 : 75)}
 ${slider(id + 'Y', 'Down', 35)}
 </section>`
const storage = 'photo-editor-project-v1'

export async function photoEditor(context) {
  const {
    screen, $, assets, upload, signal, src, openAsset, openTool, routeData,
    runner, go, place, save, toast, db, label, ...library
  } = context
  const project = routeData?.project
  const original = project?.source || src || photos[5]
  const example = project?.example ?? (!src && photos.includes(original))
  const image = await loadImage(original)
  let img = image
  const projectId = routeData?.projectId || crypto.randomUUID()
  const stored = await listProjects(db, storage).catch(() => {
    if (!signal.aborted) toast('Saved edits are unavailable. Check browser storage.')
    return []
  })
  if (signal.aborted) return
  screen.innerHTML = `<div class="editDesk photoLab" aria-busy="true" inert>
    <section class="photoStage">
      <div class="row">
        <button id="uploadPhoto">Upload</button><button id="savedAsset">Select asset</button>
        <button id="resumePhoto" ${stored.length ? '' : 'hidden'}>Resume edits</button>
        <small id="resolutionInfo"></small>
      </div>
      <div class="row photoModes" role="group" aria-label="Editing stage">
        <button id="photoLayers">Layers</button><button id="photoFinish">Finishing</button>
        <small id="photoModeHint" role="status">Opening the layer editor…</small>
      </div>
      <div id="picture">
        <iframe id="layerDesk" title="Edit picture layers" allow="fullscreen; clipboard-read; clipboard-write; camera"></iframe>
        <canvas id="result" aria-label="Editable preview"></canvas><canvas id="before" aria-hidden="true"></canvas>
      </div>
      <div class="row photoCompare">
        <button id="photoUndo">Undo</button><button id="photoRedo">Redo</button>
        <label>Compare<input type="range" id="compare" value="0" aria-label="Compare with source"></label>
        <button id="resetPhoto">Reset</button>
      </div>
    </section>
    <section class="properties photoPanel">
      <div class="row"><h2>Edit</h2><span class="space"></span><button id="savePhoto" class="primary">Save edits</button></div>
      <p>Paint, add text and arrange layers, then adjust the whole picture.</p>
      <div class="row"><button id="keep">Save to Files</button><button id="exportArt">Download PNG</button></div>
      <small id="editStatus" role="status">Save edits to reopen all layers. Save to Files makes a picture.</small>
      <label>Crop<select id="aspect" data-edit>${['Original', '1:1', '4:5', '3:2', '2:3', '9:16', '16:9'].map((v) => '<option>' + v + '</option>').join('')}</select></label>
      <details id="adjustments" open><summary>Adjustments</summary>
        ${slider('light', 'Brightness', 100, 20, 180)}${slider('contrast', 'Contrast', 100, 20, 180)}
        ${slider('color', 'Saturation', 100, 0, 200)}${slider('temperature', 'Temperature', 0, -100, 100)}
        ${slider('hue', 'Hue', 0, -180, 180)}
        <button id="resetColors">Reset adjustments</button>
      </details>
      <details id="expandPanel"><summary>Crop and extend</summary>
        ${slider('zoom', 'Zoom', 100, 100, 300)}${slider('pan', 'Horizontal focus', 50)}${slider('rise', 'Vertical focus', 50)}
        <p>Extend edges by a percentage of the crop. Use the mirror preview as it is, or generate a new border below.</p>
        ${['left', 'right', 'top', 'bottom'].map((id) => slider(id, id[0].toUpperCase() + id.slice(1), 0)).join('')}
      </details>
      <details id="lighting"><summary>Lights</summary><p>Select a light and drag on the picture. Negative intensity darkens the area.</p>
        ${lights('key', 'Key')}${lights('fill', 'Fill')}
      </details>
      <details id="cameraPanel"><summary>Camera framing</summary>
        <p>Change the perspective of the flat image. Empty corners stay transparent.</p>
        ${slider('turn', 'Turn', 0, -60, 60)}${slider('tilt', 'Tilt', 0, -60, 60)}${slider('roll', 'Roll', 0, -45, 45)}
      </details>
      <details id="palettePanel"><summary>Color palette</summary>
        <div id="sampledColors"></div>
        <button id="samplePalette">Sample another picture</button>
        ${paint('tone', 'Tint', '#8796ce')}${slider('photoMix', 'Tint mix', 0)}
      </details>
      <details id="photoAI"><summary>Redraw locally</summary>
        <p id="redrawHint"></p>
        <textarea id="editPrompt" aria-label="Edit instruction" placeholder="Describe the new content" maxlength="1900" data-edit></textarea>
        ${slider('editStrength', 'Strength', 70, 5, 100)}
        <button id="redrawPhoto">Redraw</button>
        <button id="cancelPhoto" hidden>Stop</button>
      </details>
      <div class="row" id="photoLinks"><button id="send">Send to Realtime</button>
        <button id="photoRegions">Move objects · paid fal</button></div>
    </section>
  </div>`
  const desk = screen.querySelector('.photoLab'),
    canvas = $('result'),
    before = $('before'),
    status = $('editStatus')
  const imagine = imagineShortcut({ openTool, toast, signal }, 'edit', 'Edit with ImagineArt', () => output(() => ({
    source: canvas, prompt: $('editPrompt').value.trim(),
  })))
  screen.querySelector('.photoPanel > .row').after(imagine.row)
  const fields = [...screen.querySelectorAll('[data-edit]')]
  const values = () =>
    Object.fromEntries(fields.map((el) => [el.id, el.type === 'range' ? +el.value : el.value]))
  const initial = values()
  let layer, key, frame, lastKey, active, selected, pointer, editor
  let editingLayers = project ? project.stage === 'layers' : !routeData?.firstProject
  let needsComposite = true
  let swatches = project?.swatches || palette(img)
  const layers = surface(1, 1)
  function write(input) {
    for (const el of fields) if (input[el.id] !== undefined) el.value = input[el.id]
  }
  function samples() {
    $('sampledColors').replaceChildren(
      ...swatches.map((color) => {
        const button = document.createElement('button')
        button.title = 'Tint ' + color
        button.style.background = color
        button.onclick = () => {
          $('tone').value = color
          if (+$('photoMix').value === 0) $('photoMix').value = '60'
          revise()
        }
        return button
      }),
    )
  }
  const snapshot = () => ({ fields: values(), layer, key, swatches })
  let revisions = [snapshot()],
    index = 0
  if (project) {
    // Earlier saves held one frame. Decode each distinct redraw once, even if
    // many revisions adjust the same layer.
    const images = new Map()
    const saved = project.revisions || [
      { ...project, fields: { ...project.fields, editPrompt: project.prompt || '' } },
    ]
    revisions = await Promise.all(
      saved.map(async ({ fields, layer, swatches }) => {
        const source = layer?.src ?? layer
        if (source && !images.has(source)) images.set(source, loadImage(source))
        const controls = { ...initial, ...fields }
        return { fields: controls, layer: await images.get(source), key: frameKey(controls), swatches: swatches || palette(image) }
      }),
    )
    if (signal.aborted) return
    index = Math.max(0, Math.min(project.index ?? 0, revisions.length - 1))
    ;({ layer, key, swatches } = revisions[index])
    write(revisions[index].fields)
    if (project.panels)
      for (const panel of screen.querySelectorAll('.photoPanel details'))
        panel.open = project.panels.includes(panel.id)
    $('compare').value = project.compare ?? 0
  }
  function historyButtons() {
    $('photoUndo').disabled = editingLayers ? !editor?.canUndo() : index === 0
    $('photoRedo').disabled = editingLayers ? !editor?.canRedo() : index === revisions.length - 1
  }
  function readLayers() {
    if (!editor || !needsComposite) return
    const next = editor.composite()
    // A redraw belongs to the pixels it was based on. A new underlying
    // picture must never be obscured by an old generated replacement.
    if (img !== image && revisions.some((entry) => entry.layer) &&
        (next.width !== img.width || next.height !== img.height || next.toDataURL() !== img.toDataURL())) {
      layer = undefined
      for (const entry of revisions) entry.layer = undefined
      status.textContent = 'Layers changed. Redraw again to use the new picture.'
    }
    img = next
    needsComposite = false
    lastKey = undefined
  }
  function stage(layers) {
    if (active || !editor) return
    editingLayers = layers
    desk.dataset.stage = layers ? 'layers' : 'finish'
    $('photoLayers').setAttribute('aria-pressed', String(layers))
    $('photoFinish').setAttribute('aria-pressed', String(!layers))
    $('photoModeHint').textContent = layers
      ? 'Edit layers here. Finishing shows the final picture.'
      : 'Finishing applies to the whole picture.'
    if (layers) editor.focus()
    else {
      readLayers()
      // A tool such as Text can still be committing when the user clicks outside the frame.
      editor.commit().then(() => {
        if (!signal.aborted && !editingLayers && needsComposite) {
          readLayers()
          preview()
        }
      }).catch((error) => {
        if (!signal.aborted && !editingLayers) {
          stage(true)
          toast(error.message)
        }
      })
    }
    preview()
  }
  function finish() {
    if (editingLayers) stage(false)
  }
  $('photoLayers').onclick = () => stage(true)
  $('photoFinish').onclick = finish
  // Keep the guided first project and keyboard edits on the same path as
  // pointer edits, including when a control is changed programmatically.
  for (const event of ['input', 'change', 'click']) {
    desk.addEventListener(event, (e) => {
      if (e.target.closest('[data-edit], [data-zero], #compare, #resetPhoto, #resetColors, .photoPanel details')) finish()
    }, true)
  }
  function redrawLabel() {
    const setup = runner.mode() !== 'comfyui'
    $('redrawHint').textContent =
      (setup ? 'Connect a local model first. ' : '') +
      (frame.expanded
        ? 'Redraw the added border. The inner crop stays protected.'
        : 'Use the current picture as a reference. The entire photo can change.')
    const label = setup ? 'Set up local redraw' : frame.expanded ? 'Generate border' : 'Redraw picture'
    // WebKit drops a click when the pressed button's text is replaced, even with
    // the same words, which is what leaving the instruction field does.
    if ($('redrawPhoto').textContent !== label) $('redrawPhoto').textContent = label
  }
  window.addEventListener('enginechange', redrawLabel, { signal })
  function preview() {
    const p = values(),
      geometry = frameKey(p)
    if (geometry !== lastKey) {
      lastKey = geometry
      frame = framePicture(img, p)
      before.width = frame.canvas.width
      before.height = frame.canvas.height
      before.getContext('2d').drawImage(frame.canvas, 0, 0)
    }
    // Moving a crop slider back to its starting point should bring the
    // redraw back too. Only a committed framing change drops the layer.
    const showLayer = layer && key === geometry
    if (showLayer) fillFrame(frame, layers, layer)
    colorPreview(showLayer ? layers : frame.canvas, canvas, p)
    for (const field of fields)
      if (field.type === 'range') field.nextElementSibling.value = field.value
    $('resolutionInfo').textContent =
      (example ? 'Example · ' : '') + canvas.width + ' × ' + canvas.height
    redrawLabel()
    historyButtons()
  }
  function revise() {
    if (active) return
    preview()
    if (key !== lastKey) layer = undefined
    const next = snapshot(),
      previous = revisions[index]
    if (
      previous.layer === next.layer &&
      previous.swatches === next.swatches &&
      JSON.stringify(previous.fields) === JSON.stringify(next.fields)
    )
      return
    revisions.splice(index + 1)
    revisions.push(next)
    if (revisions.length > 16) revisions.shift()
    index = revisions.length - 1
    historyButtons()
  }
  function restore(i) {
    if (i < 0 || i >= revisions.length || active) return
    index = i
    const item = revisions[i]
    layer = item.layer
    key = item.key
    swatches = item.swatches
    write(item.fields)
    samples()
    preview()
  }
  $('photoUndo').onclick = () => editingLayers ? editor.undo() : restore(index - 1)
  $('photoRedo').onclick = () => editingLayers ? editor.redo() : restore(index + 1)
  studioShortcuts({ signal, undo: $('photoUndo'), redo: $('photoRedo'), save: $('savePhoto') })
  for (const reset of screen.querySelectorAll('[data-zero]')) {
    const id = reset.dataset.zero
    reset.onclick = () => {
      $(id).value = initial[id]
      revise()
    }
  }
  $('resetColors').onclick = () => {
    const { light, contrast, color, temperature, hue } = initial
    write({ light, contrast, color, temperature, hue })
    revise()
  }
  $('resetPhoto').onclick = () => {
    write(initial)
    layer = undefined
    swatches = palette(img)
    samples()
    revise()
  }
  for (const field of fields) {
    if (field.id !== 'editPrompt') field.oninput = preview
    field.onchange = revise
  }
  $('compare').oninput = () => {
    before.style.clipPath = 'inset(0 ' + (100 - +$('compare').value) + '% 0 0)'
  }
  $('compare').oninput()
  function activate(id) {
    selected = id
    canvas.classList.toggle('placing', !!selected)
    for (const button of screen.querySelectorAll('[data-place]'))
      button.setAttribute('aria-pressed', String(button.dataset.place === id))
  }
  for (const button of screen.querySelectorAll('[data-place]'))
    button.onclick = () => activate(selected === button.dataset.place ? null : button.dataset.place)
  if (project?.selected && $('lighting').open) activate(project.selected)
  $('lighting').ontoggle = () => {
    if (!$('lighting').open) activate(null)
  }
  function drag(e) {
    if (!selected || e.pointerId !== pointer) return
    const box = canvas.getBoundingClientRect(),
      scale = Math.min(box.width / canvas.width, box.height / canvas.height)
    const pos = (v, center, size) => Math.round(50 + (100 * (v - center)) / (size * scale))
    $(selected + 'X').value = pos(e.clientX, box.x + box.width / 2, canvas.width)
    $(selected + 'Y').value = pos(e.clientY, box.y + box.height / 2, canvas.height)
    if (+$(selected + 'Power').value === 0) $(selected + 'Power').value = '60'
    preview()
  }
  canvas.onpointerdown = (e) => {
    if (!selected || active || pointer !== undefined) return
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    drag(e)
  }
  canvas.onpointermove = drag
  canvas.onlostpointercapture = () => {
    pointer = undefined
    revise()
  }
  $('samplePalette').onclick = () =>
    assets(async (url) => {
      try {
        const other = await loadImage(url)
        if (signal.aborted) return
        swatches = palette(other)
        samples()
        revise()
      } catch {
        toast('Choose another picture.')
      }
    })
  $('cancelPhoto').onclick = () => active?.abort()
  $('redrawPhoto').onclick = async () => {
    if (active) return
    try {
      await editor.commit()
      if (signal.aborted || active || editingLayers) return
      readLayers()
      preview()
    } catch (error) {
      if (!signal.aborted) toast(error.message)
      return
    }
    if (runner.mode() !== 'comfyui') return runner.pair('comfyui')
    const prompt = $('editPrompt').value.trim()
    if (!prompt) return (status.textContent = 'Describe the new content first.')
    active = new AbortController()
    const abort = AbortSignal.any([signal, active.signal])
    const controls = [
      ...screen.querySelectorAll('.photoLab :is(input,select,button,textarea)'),
    ].filter((el) => el !== $('cancelPhoto') && !el.disabled)
    controls.forEach((el) => (el.disabled = true))
    $('cancelPhoto').hidden = false
    status.textContent = 'Rendering on the local computer…'
    try {
      const result = await editLayer(
        runner,
        frame,
        frame.expanded ? frame.canvas : canvas,
        prompt,
        +$('editStrength').value,
        abort,
      )
      if (!frame.expanded) {
        const { light, contrast, color, temperature, hue, photoMix, keyPower, fillPower } = initial
        write({ light, contrast, color, temperature, hue, photoMix, keyPower, fillPower })
      }
      layer = result
      key = lastKey
      status.textContent = 'Redraw ready. Changing the frame clears this layer. Use Undo to return.'
    } catch (e) {
      if (!signal.aborted)
        status.textContent = abort.aborted
          ? 'Stopped. The local service may finish in the background.'
          : e.message
    } finally {
      active = undefined
      if (!signal.aborted) {
        controls.forEach((el) => (el.disabled = false))
        $('cancelPhoto').hidden = true
        revise()
      }
    }
  }
  // Save, download and all handoffs share one committed rendering. Never
  // capture the viewport, comparison slider or an in-progress text overlay.
  async function output(action, fromFrame = false) {
    if (desk.inert || active) {
      if (fromFrame) throw Error('Wait for the current edit to finish.')
      return
    }
    desk.inert = true
    desk.setAttribute('aria-busy', 'true')
    try {
      await editor.commit(fromFrame)
      readLayers()
      revise()
      return await action()
    } catch (error) {
      if (signal.aborted) return
      status.textContent = error.message || 'Could not finish the picture. Try a smaller image.'
      if (fromFrame) throw error
      toast(status.textContent)
    } finally {
      if (!signal.aborted) {
        desk.inert = false
        desk.removeAttribute('aria-busy')
      }
    }
  }
  function saveEdits(fromFrame = false) {
    return output(async () => {
      const { document, view, saved } = await editor.snapshot()
      signal.throwIfAborted()
      // IndexedDB preserves shared object references. Store a redraw once
      // even when several consecutive adjustments use the same full image.
      const images = new Map()
      const latest = {
        source: original,
        example,
        document,
        view,
        stage: editingLayers ? 'layers' : 'finish',
        index,
        revisions: revisions.map(({ fields, swatches, layer }) => {
          if (layer && !images.has(layer.src)) images.set(layer.src, { src: layer.src })
          return { fields, swatches, layer: images.get(layer?.src) }
        }),
        compare: $('compare').value,
        selected,
        panels: Array.from(screen.querySelectorAll('.photoPanel details[open]'), (panel) => panel.id),
      }
      try {
        await saveProject(db, storage, { id: projectId, name: 'Photo edit', canvas }, latest)
      } catch {
        throw Error('Could not save edits. Free up browser storage or export a copy.')
      }
      if (!signal.aborted) {
        saved()
        $('resumePhoto').hidden = false
        status.textContent = 'Edits saved in this browser. Resume edits restores all layers.'
        toast('Edits saved.')
      }
    }, fromFrame)
  }
  $('savePhoto').onclick = () => saveEdits()
  $('resumePhoto').onclick = () =>
    chooseProject({
      screen,
      signal,
      db,
      tool: storage,
      title: 'Saved photo edits',
      open: async (id) => {
        const project = await readProject(db, storage, id)
        if (!signal.aborted) openTool('edit', { project, projectId: id })
      },
      note: toast,
    }).catch((error) => {
      if (!signal.aborted) toast(error.message)
    })
  $('savedAsset').onclick = () => assets((url) => openAsset('edit', url))
  $('uploadPhoto').onclick = () => upload((url) => openAsset('edit', url))
  $('photoRegions').onclick = () => output(() => openImageGuides(context, {
    kind: 'layout', refs: [canvas.toDataURL()], prompt: $('editPrompt').value,
  }))
  $('exportArt').onclick = () => output(async () => {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw Error('Could not export the picture. Try a smaller size.')
    if (!signal.aborted) await save(blob, 'edit.png')
  })
  $('keep').onclick = () => output(async () => {
    await savePicture(library, canvas, 'Edit · ' + new Date().toLocaleTimeString())
    if (!signal.aborted) go('files')
  })
  $('send').onclick = () => output(async () => {
    await place(canvas.toDataURL())
    if (!signal.aborted) go('realtime')
  })
  for (const tool of ['retouch', 'image', 'enhancer', 'animate']) {
    const button = document.createElement('button')
    button.textContent = tool === 'image' ? 'Make variations' : label(tool)
    button.onclick = () => output(() => openAsset(tool, canvas.toDataURL()))
    $('photoLinks').append(button)
  }
  samples()
  try {
    editor = await photoLayers($('layerDesk'), {
      image, signal, document: project?.document, view: project?.view, save: saveEdits,
      changed() {
        needsComposite = true
        historyButtons()
        if (!editingLayers && !desk.inert) {
          readLayers()
          preview()
        }
      },
    })
    if (signal.aborted) return
    if (project) status.textContent = 'Saved controls restored. You can keep editing.'
    readLayers()
    desk.inert = false
    desk.removeAttribute('aria-busy')
    stage(editingLayers)
  } catch (error) {
    if (signal.aborted) return
    const message = document.createElement('p')
    message.textContent = error.message || 'Could not open the picture. Try another file.'
    const retry = document.createElement('button')
    retry.textContent = 'Try again'
    retry.onclick = () => project ? openTool('edit', { project, projectId }) : openAsset('edit', original)
    const pick = document.createElement('button')
    pick.textContent = 'Choose another picture'
    pick.onclick = $('uploadPhoto').onclick
    desk.replaceChildren(message, retry, pick)
    desk.inert = false
    desk.removeAttribute('aria-busy')
    throw error
  }
}
