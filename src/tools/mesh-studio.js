import { ModelViewerElement } from '@google/model-viewer/lib/model-viewer.js'
import { $scene, $needsRender, $renderer } from '@google/model-viewer/lib/model-viewer-base.js'
import { Color, PerspectiveCamera, Spherical, Vector3 } from 'three'
import { get, keys, set } from 'idb-keyval'
import { buildRelief, exportMesh } from './relief.js'
import { buildHull } from './mesh-hull.js'
import { loadImage, surface } from './references.js'
import { editHistory } from './edit-history.js'
import { archiveMesh, meshHistoryLimit, meshLayerId, reopenMesh } from './mesh-editor.js'
import { savePicture } from './file-import.js'
import { studioShortcuts } from './studio-shortcuts.js'
import { openScan } from './scan-editor.js'

const projectKey = 'mesh-project-v1'
const linked = (id) => 'mesh-layer-v1-' + id
// model-viewer 4.4.0 rebuilds its AR menu whenever a model turns, even when no
// AR session has a scene to hold it. All viewers share one AR renderer.
function quietAR(ar) {
  if (!ar || ar.quiet) return
  ar.quiet = true
  const update = ar.onUpdateScene
  ar.onUpdateScene = () => { if (ar.presentedScene) update() }
}
const origin = { eye: [0.75, -1.8, 5.65], target: [0, 0, 0] }
const settings = ['depth', 'material', 'meshTint', 'meshMatte', 'meshMetal', 'meshAngle',
  'meshCells', 'meshCutoff', 'meshCompare', 'toMesh']
const rebuild = ['glb', 'front', 'right', 'top', 'solid', 'meshCells', 'meshCutoff']

export const shapeControls = `
  <div><button id="meshUndo">Undo</button><button id="meshRedo">Redo</button>
    <button id="meshSave">Save project</button><button id="meshOpen" hidden><span id="meshResume">Reopen saved project</span></button></div>
  <p id="meshSaved" role="status" hidden></p>
  <label data-photo>Face limit<select id="meshCells"><option value="32">2,048</option><option value="64">8,192</option>
    <option value="128" selected>32,768</option><option value="192">73,728</option></select></label>
  <div data-photo><button id="meshFlat">Photo relief</button><button id="meshSolid">Solid outline</button>
    <button id="meshLetters">Extrude lettering</button></div>
  <details data-photo id="meshViews"><summary>Build from multiple views</summary>
    <p>Use the main picture as the front. Add a matching right side and optionally the top. Center your subject at the same scale against white or transparency. The outlines shape the volume and the front supplies its texture.</p>
    ${['right', 'top'].map((view) => '<div data-view="' + view + '"><img hidden alt="' + view + ' view"><button>Upload ' + view + '</button><button>Choose ' + view + '</button><button>Remove ' + view + '</button></div>').join('')}
  </details>
  <label data-photo>Ignore near-white<input type="range" min="0" max="160" value="20" id="meshCutoff"></label>
`
export const surfaceControls = `
  <label hidden id="partLabel">Material<select id="meshPart"></select></label>
  <label>Base color<input type="color" value="#ffffff" id="meshTint"></label>
  <label>Roughness<input type="range" min="0" max="100" value="73" id="meshMatte"></label>
  <label>Metallic<input type="range" min="0" max="100" value="0" id="meshMetal"></label>
  <label>Rotate model<input type="range" min="-180" max="180" value="0" id="meshAngle"></label>
`

// Convert the original OrbitControls camera to model-viewer's spherical coordinates.
function cameraPose({ eye = origin.eye, target = origin.target, camera, glb }) {
  if (camera) return camera
  if (glb) return { orbit: 'auto auto auto', target: 'auto auto auto', fov: 'auto' }
  const offset = new Vector3().fromArray(eye).sub(new Vector3().fromArray(target))
  const { theta, phi, radius } = new Spherical().setFromVector3(offset)
  return {
    orbit: theta + 'rad ' + phi + 'rad ' + radius + 'm',
    target: target.map((n) => n + 'm').join(' '), fov: '38deg',
  }
}

async function checkModel(file) {
  const header = new DataView(await file.slice(0, 20).arrayBuffer())
  if (header.byteLength !== 20 || header.getUint32(0) !== 0x676c5446 ||
    header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== file.size || header.getUint32(16) !== 0x4a534f4e)
    throw Error('Choose a GLB file exported as glTF 2.0.')
  const json = JSON.parse(await file.slice(20, 20 + header.getUint32(12, true)).text())
  if (!json.meshes?.some((mesh) => mesh.primitives?.some((p) => Number.isInteger(p.attributes?.POSITION))))
    throw Error('The model has no surfaces. Choose a different GLB file.')
  if ([...json.buffers || [], ...json.images || []].some((part) => part.uri && !part.uri.startsWith('data:')))
    throw Error('Export the GLB with all pictures and model data embedded, then open it again.')
  if (json.extensionsUsed?.some((name) => ['KHR_draco_mesh_compression', 'KHR_texture_basisu', 'EXT_meshopt_compression'].includes(name)))
    throw Error('Export this model without Draco, Meshopt or KTX2 compression to edit it offline.')
}

function localViewer(stage, file, signal) {
  const viewer = new ModelViewerElement()
  signal.throwIfAborted()
  quietAR(viewer[$renderer].arRenderer)
  // This studio does not offer AR, so leave out the viewer's hidden AR button and its placeholder link.
  viewer.shadowRoot.querySelector('#default-ar-button')?.remove()
  if (!viewer[$renderer].canRender) throw Error('Turn on hardware acceleration to open this model.')
  ModelViewerElement.modelCacheSize = 0
  ModelViewerElement.mapURLs((url) => {
    if (/^(blob:|data:)/.test(url)) return url
    throw Error('Only embedded model data is supported.')
  })
  viewer.loading = 'eager'
  viewer.touchAction = 'none'
  viewer.interactionPrompt = 'none'
  viewer.alt = file.name || 'Your 3D surface'
  viewer.maxFieldOfView = '75deg'
  viewer.minFieldOfView = '5deg'
  viewer.interpolationDecay = 55
  const url = URL.createObjectURL(file)
  return new Promise((resolve, reject) => {
    const listeners = new AbortController()
    const finish = (e) => {
      listeners.abort()
      signal.removeEventListener('abort', finish)
      URL.revokeObjectURL(url)
      if (e.type === 'load') resolve(viewer)
      else {
        viewer.remove()
        reject(Error('Could not display this model. Try a smaller GLB with embedded textures.'))
      }
    }
    for (const name of ['load', 'error']) viewer.addEventListener(name, finish, { signal: listeners.signal })
    signal.addEventListener('abort', finish, { once: true })
    stage.append(viewer)
    viewer.src = url
  })
}

const activeParts = (viewer) => viewer.model.materials.filter((part) => part.isActive && part.isLoaded)
const readParts = (viewer) => activeParts(viewer)
  .map(({ name, pbrMetallicRoughness: pbr }) => ({
    name, color: pbr.baseColorFactor.slice(), roughness: pbr.roughnessFactor, metalness: pbr.metallicFactor,
  }))

function setSurface(pbr, part) {
  pbr.setBaseColorFactor(part.color)
  if (Number.isFinite(part.metalness)) pbr.setMetallicFactor(part.metalness)
  if (Number.isFinite(part.roughness)) pbr.setRoughnessFactor(part.roughness)
}

export async function openMeshStudio({
  $, screen, db, params, src, signal, assets, upload, save, allFiles, filesReady, storeFiles, go, place, toast, openAsset, sendPrompt,
}) {
  const host = screen.querySelector('.meshEntry')
  const stage = $('meshStage')
  const demo = stage.parentElement
  const info = $('meshInfo')
  const hint = $('meshExportHint').textContent
  const downloads = host.querySelectorAll('[data-export-mesh]')
  const fields = () => Object.fromEntries(settings.map((id) => [id, $(id).value]))
  const history = editHistory(meshHistoryLimit)
  let doc, model, viewer, preview, texture, layerId, cameraTimer
  let images = new Map()
  let materials = []
  let canView = true
  const camera = () => viewer ? {
    orbit: viewer.getCameraOrbit().toString(),
    target: viewer.getCameraTarget().toString(),
    fov: viewer.getFieldOfView() + 'deg',
  } : doc.camera
  const snapshot = () => ({ ...doc, ...fields(), camera: camera(), views: $('meshViews').open })
  const project = () => archiveMesh(history.snapshot(), snapshot())

  function unavailable() {
    canView = false
    demo.classList.add('flat')
    $('meshHint').textContent = 'This browser cannot show the 3D preview. You can still export the surface from the source image.'
    $('meshFormats').textContent = 'Turn on hardware acceleration to open models and 3D scans.'
    for (const id of ['meshLive', 'meshStill', 'meshPng', 'resetView', 'meshRotate', 'meshCompare', 'meshImport', 'meshSplat'])
      $(id).disabled = true
  }

  function compare() {
    const value = $('meshCompare').value
    $('meshBefore').style.clipPath = 'inset(0 ' + (100 - value) + '% 0 0)'
    demo.style.setProperty('--divider', value + '%')
  }

  function prompt() {
    const label = $('toMesh').value.trim()
      ? 'Open in Image'
      : !doc.glb && doc.paid && doc.picked ? 'Review TRELLIS · Paid' : 'Choose a photo'
    caption('meshSubmit', label)
  }

  // WebKit drops a click when the pressed button's text is replaced, even with
  // the same words, which is what leaving a field does to these buttons.
  function caption(id, text) {
    if ($(id).textContent !== text) $(id).textContent = text
  }

  function appearance(parts = doc.parts) {
    if (viewer) viewer.orientation = '0deg 0deg ' + $('meshAngle').value + 'deg'
    if (doc.glb) {
      parts.forEach((part, i) => setSurface(materials[i], part))
      return
    }
    const { mesh } = model
    model.update(+$('depth').value, $('material').value)
    mesh.material.color.set($('meshTint').value)
    mesh.material.roughness = +$('meshMatte').value / 100
    mesh.material.metalness = +$('meshMetal').value / 100
    mesh.rotation.y = +$('meshAngle').value * Math.PI / 180
    mesh.updateMatrixWorld()
    if (!viewer) return
    // model-viewer handles lighting, orbit, pan and capture. Its scene graph
    // API exposes materials but has no vertex or wireframe setters.
    for (const attr of ['position', 'normal']) {
      const target = preview.geometry.getAttribute(attr)
      target.array.set(mesh.geometry.getAttribute(attr).array)
      target.needsUpdate = true
    }
    preview.geometry.computeBoundingSphere()
    preview.scale.copy(mesh.scale)
    preview.material.wireframe = mesh.material.wireframe
    preview.material.map = mesh.material.map ? texture : null
    preview.material.needsUpdate = true
    setSurface(materials[0], {
      color: mesh.material.color.toArray(), metalness: mesh.material.metalness, roughness: mesh.material.roughness,
    })
    viewer[$needsRender]()
  }

  function sync() {
    const imported = !!doc.glb
    for (const node of host.querySelectorAll('[data-photo]')) node.hidden = imported
    $('partLabel').hidden = !imported
    $('shapeTitle').textContent = imported ? 'Edit the model' : 'Shape the surface'
    $('meshExportHint').textContent = imported ? 'Download the edited GLB with its textures, materials and rotation. Rotate the view to save a different picture.' : hint
    $('depth').min = doc.solid ? 1 : -100
    for (const id of settings) $(id).value = doc[id]
    if (imported) {
      $('meshPart').replaceChildren(...doc.parts.map(({ name }, i) => new Option(name || 'Material ' + (i + 1), i)))
      $('meshPart').value = doc.part
      const part = doc.parts[doc.part]
      $('meshTint').value = '#' + new Color().fromArray(part.color).getHexString()
      $('meshMatte').value = Math.round(part.roughness * 100)
      $('meshMetal').value = Math.round(part.metalness * 100)
    }
    for (const id of ['meshMetal', 'meshMatte']) {
      $(id).closest('label').hidden = imported && !Number.isFinite(doc.parts[doc.part].metalness)
    }
    $('meshBefore').src = doc.front
    $('meshViews').open = !!doc.views
    $('meshCutoff').disabled = !doc.solid
    $('meshSolid').setAttribute('aria-pressed', !!doc.solid && !doc.right)
    $('meshFlat').setAttribute('aria-pressed', !doc.solid)
    $('meshMode').textContent = imported ? 'GLB model' : doc.right ? 'Multi-view mesh' : doc.solid ? 'Solid outline' : '3D relief'
    for (const row of host.querySelectorAll('[data-view]')) {
      const key = row.dataset.view
      const [thumb, add, pick, remove] = row.children
      thumb.hidden = remove.hidden = !doc[key]
      if (doc[key]) thumb.src = doc[key]
      else thumb.removeAttribute('src')
      add.disabled = pick.disabled = key === 'top' && !doc.right
    }
    prompt()
    compare()
    const rotating = !!viewer && (imported || !!doc.orbiting)
    demo.classList.toggle('rotating', rotating)
    $('meshHandle').hidden = imported || !viewer
    $('meshRotate').setAttribute('aria-pressed', rotating)
    caption('meshHandle', rotating ? 'Compare' : $('meshMode').textContent + ' ↻')
    caption('meshRotate', rotating ? 'Compare original' : 'Rotate view')
    if (viewer) {
      const pose = cameraPose(doc)
      viewer.cameraControls = rotating
      if (!imported) {
        viewer.minCameraOrbit = 'auto auto 0.1m'
        viewer.maxCameraOrbit = 'auto auto 20m'
      }
      viewer.cameraTarget = pose.target
      viewer.cameraOrbit = pose.orbit
      // getFieldOfView reports the displayed angle. The setter expands it
      // again for wide models, so undo that adjustment on each restore.
      const { idealAspect, aspect } = viewer[$scene]
      const factor = Math.max(1, idealAspect / aspect)
      viewer.fieldOfView = pose.fov === 'auto' ? 'auto'
        : 360 / Math.PI * Math.atan(Math.tan(parseFloat(pose.fov) * Math.PI / 360) / factor) + 'deg'
      viewer.jumpCameraToGoal()
      $('meshHint').textContent = rotating
        ? 'Drag to rotate. Scroll or pinch to zoom. Use two fingers to pan.'
        : doc.paid ? 'This preview runs locally. TRELLIS uses only the front image and requires confirmation.'
          : 'Use the slider to compare. A prompt opens Image. After generating, choose 3D in Files.'
    }
    appearance()
    if (imported) info.textContent = doc.glb.name + ' · ' + doc.parts.length + ' materials'
    else {
      const image = images.get(doc.front)
      const count = model.mesh.geometry.index.count / 3
      info.textContent = count.toLocaleString('en-US') + ' triangles · ' + image.width + ' × ' + image.height + ' texture'
    }
    for (const button of downloads) {
      button.hidden = imported && button.dataset.exportMesh !== 'GLB'
      button.disabled = false
    }
  }

  function buttons() {
    $('meshUndo').disabled = !history.hasUndo()
    $('meshRedo').disabled = !history.hasRedo()
  }

  // An empty line keeps its height. Otherwise leaving a field moves the button
  // that is being pressed, and the click is lost.
  function savedNote(message) {
    if (message) $('meshSaved').hidden = false
    $('meshSaved').textContent = message || '\u00a0'
  }

  function remember(next) {
    doc = next
    history.push(doc)
    savedNote()
    buttons()
  }

  // Turning the model is its own step, even when the next edit or an undo
  // comes before the camera has settled.
  function keepView() {
    if (!cameraTimer) return
    clearTimeout(cameraTimer)
    cameraTimer = 0
    remember({ ...doc, camera: camera() })
  }

  function moved(event) {
    if (event.detail.source !== 'user-interaction' || event.target !== viewer || host.inert) return
    clearTimeout(cameraTimer)
    cameraTimer = setTimeout(() => {
      if (!signal.aborted && !host.inert) keepView()
    }, 200)
  }

  // Prepare a new viewer off the current model. Invalid imports leave the
  // previous project, its controls and its undo position intact.
  async function show(next, record = true) {
    if (signal.aborted) return false
    clearTimeout(cameraTimer)
    cameraTimer = 0
    host.inert = true
    let replacement, candidate
    try {
      if (!doc || rebuild.some((key) => next[key] !== doc[key])) {
        const loaded = new Map()
        let meshPreview
        if (next.glb) {
          if (!canView) throw Error('Turn on hardware acceleration to edit a saved model.')
          await checkModel(next.glb)
          candidate = await localViewer(stage, next.glb, signal)
          const parts = next.parts || readParts(candidate)
          if (!parts.length || parts.length !== activeParts(candidate).length)
            throw Error('This model has no editable materials. Try another GLB.')
          next = { ...next, parts, part: next.part ?? 0 }
        } else {
          for (const source of new Set([next.front, next.right, next.top].filter(Boolean))) {
            loaded.set(source, images.get(source) || await loadImage(source))
            signal.throwIfAborted()
          }
          const cells = +next.meshCells
          const front = loaded.get(next.front)
          replacement = next.solid
            ? buildHull(front, loaded.get(next.right), loaded.get(next.top), 2 * cells * cells, +next.meshCutoff)
            : buildRelief(front, cells)
          if (canView) {
            try {
              // Start with the texture available even if this revision uses clay.
              replacement.update(+next.depth, 'Textured')
              candidate = await localViewer(stage, await exportMesh(replacement.mesh, 'GLB'), signal)
              candidate[$scene].models[0].traverse((node) => {
                if (node.isMesh) meshPreview = node
              })
              if (!meshPreview || !activeParts(candidate).length) throw Error('Preview unavailable.')
            } catch {
              signal.throwIfAborted()
              candidate?.remove()
              candidate = null
              unavailable()
            }
          }
        }
        signal.throwIfAborted()
        viewer?.remove()
        model?.dispose()
        images = loaded
        viewer = candidate
        model = replacement
        materials = viewer ? activeParts(viewer).map((part) => part.pbrMetallicRoughness) : []
        preview = meshPreview
        texture = preview?.material.map
        viewer?.addEventListener('camera-change', moved)
      }
      doc = next
      sync()
      if (record) remember(doc)
      return true
    } catch (error) {
      if (candidate !== viewer) candidate?.remove()
      if (replacement !== model) replacement?.dispose()
      if (!signal.aborted) {
        if (doc) sync()
        info.textContent = error.name === 'Error' ? error.message : 'Choose a readable picture or GLB model and try again.'
      }
      return false
    } finally {
      host.inert = false
    }
  }

  signal.addEventListener('abort', () => {
    clearTimeout(cameraTimer)
    viewer?.remove()
    model?.dispose()
  }, { once: true })

  const defaults = { ...origin, ...fields(), ...src, views: false }
  async function restore(value, paid, layer = value.layerId) {
    const stack = reopenMesh(value, { ...defaults, paid })
    if (!await show(stack.states[stack.index], false) || signal.aborted) return false
    stack.states[stack.index] = doc
    history.resume(stack)
    // A saved project replaces the original layer link. Older saves have none.
    layerId = meshLayerId(layer)
    $('meshLive').textContent = layerId ? 'Update Realtime layer' : 'Send to Realtime'
    buttons()
    return true
  }
  host.inert = true
  try {
    const saved = await keys(db)
    if (signal.aborted) return
    $('meshOpen').hidden = !saved.includes(projectKey)
    const key = meshLayerId(params.get('layer'))
    if (key) {
      const linkedDoc = await get(linked(key), db)
      if ((!linkedDoc || !await restore(linkedDoc, false, key)) && !signal.aborted)
        toast('Could not reopen this layer. Choose its source picture again.')
    }
  } catch {
    if (!signal.aborted) toast('Saved projects are unavailable. You can still download your work.')
  }
  if (!layerId) await show(defaults)
  if (signal.aborted || !doc) return

  const edit = (patch) => {
    keepView()
    return show({ ...snapshot(), ...patch })
  }
  const front = (source) => edit({
    ...(doc.glb ? { ...defaults, camera: null, orbiting: false } : {}),
    glb: null, parts: null, part: 0, front: source, picked: true, right: null, top: null, solid: false,
  })
  const solid = (patch) => edit({
    solid: true, depth: Math.max(1, +$('depth').value) || 45, orbiting: true, ...patch,
  })

  const undo = $('meshUndo')
  const redo = $('meshRedo')
  const saveProject = $('meshSave')
  studioShortcuts({ signal, undo, redo, save: saveProject })
  async function travel(action, reverse) {
    keepView()
    history[action]()
    if (!await show(history.current(), false)) history[reverse]()
    if (signal.aborted) return
    savedNote()
    buttons()
  }
  undo.onclick = () => travel('undo', 'redo')
  redo.onclick = () => travel('redo', 'undo')
  saveProject.onclick = async () => {
    keepView()
    host.inert = true
    try {
      await set(projectKey, { ...project(), layerId }, db)
      if (!signal.aborted) {
        $('meshOpen').hidden = false
        savedNote('Edits saved in this browser.')
        info.textContent = 'Project saved in this browser.'
      }
    } catch {
      toast('Could not save the project. Download your model or free some browser storage.')
    } finally {
      host.inert = false
    }
  }
  $('meshOpen').onclick = async () => {
    host.inert = true
    try {
      if (!await restore(await get(projectKey, db), doc.paid)) return
      savedNote('Project and controls restored.')
      info.textContent = 'Saved project restored. ' + info.textContent
    } catch {
      if (!signal.aborted) toast('Could not read the project. Open the source pictures again.')
    } finally {
      host.inert = false
    }
  }

  function changePart(id) {
    const part = { ...doc.parts[doc.part] }
    if (id === 'meshTint') part.color = [...new Color($(id).value).toArray(), part.color[3]]
    if (id === 'meshMatte') part.roughness = +$(id).value / 100
    if (id === 'meshMetal') part.metalness = +$(id).value / 100
    return doc.parts.with(doc.part, part)
  }
  $('meshPart').onchange = () => edit({ part: +$('meshPart').value })
  for (const id of settings) {
    const change = () => doc.glb && ['meshTint', 'meshMatte', 'meshMetal'].includes(id)
    if (id === 'toMesh') $(id).oninput = prompt
    else if (id === 'meshCompare') $(id).oninput = compare
    else if (!rebuild.includes(id)) $(id).oninput = () => appearance(change() ? changePart(id) : doc.parts)
    $(id).onchange = () => edit(change() ? { parts: changePart(id) } : {})
  }
  $('meshImport').onclick = () => $('meshFile').click()
  $('meshFile').onchange = async (event) => {
    const [glb] = event.target.files
    event.target.value = ''
    if (glb && await show({ ...defaults, glb, picked: false, orbiting: true })) {
      demo.scrollIntoView({ block: 'center' })
    }
  }
  $('meshSplat').onclick = () => openScan({ host, db, signal })
  $('meshUpload').onclick = () => upload(front)
  $('meshPick').onclick = () => assets(front)
  $('meshSubmit').onclick = () => {
    const text = $('toMesh').value.trim()
    if (text) sendPrompt(text)
    else if (!doc.glb && doc.paid && doc.picked) $('trellis').click()
    else upload(front)
  }
  $('trellis').onclick = () => openAsset('mesh', doc.front)
  $('meshFlat').onclick = () => edit({ solid: false, right: null, top: null })
  $('meshSolid').onclick = () => solid({ right: null, top: null })
  $('meshLetters').onclick = () => {
    const text = $('toMesh').value.trim()
    if (!text || text.length > 16) return toast('Type 1–16 characters in the words field above.')
    const canvas = surface(1024, 400)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#3951a8'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '800 300px "Inter Variable", sans-serif'
    ctx.fillText(text, 512, 200, 950)
    solid({ front: canvas.toDataURL(), right: null, top: null, picked: true, meshCutoff: '20' })
  }
  for (const row of host.querySelectorAll('[data-view]')) {
    const key = row.dataset.view
    const [, add, pick, remove] = row.children
    const attach = (source) => solid({ [key]: source })
    add.onclick = () => upload(attach)
    pick.onclick = () => assets(attach)
    remove.onclick = () => solid({ [key]: null, top: null })
  }

  $('meshHandle').onclick = () => edit({ orbiting: !doc.orbiting })
  $('meshRotate').onclick = () => {
    $('meshHandle').click()
    demo.scrollIntoView({ block: 'center' })
  }
  $('resetView').onclick = () => edit({ ...origin, camera: null })

  async function capture(action) {
    host.inert = true
    try {
      // model-viewer pauses offscreen scenes. Bring it back before taking a
      // frame, including when a phone user is at the bottom of the controls.
      // Its own visibility flag follows a scroll later, so check the position too.
      const box = viewer.getBoundingClientRect()
      if (!viewer.modelIsVisible || box.bottom <= 0 || box.top >= innerHeight)
        demo.scrollIntoView({ block: 'center', behavior: 'instant' })
      let drawn = false
      for (const end = performance.now() + 2000; !drawn && performance.now() < end;) {
        const visible = viewer.modelIsVisible
        await viewer.updateComplete
        viewer[$needsRender]()
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        signal.throwIfAborted()
        drawn = visible && viewer.modelIsVisible
      }
      if (!drawn) throw Error('Scroll to the model and try saving the view again.')
      const image = viewer.toDataURL('image/png')
      if (action === 'file') {
        await savePicture({ allFiles, filesReady, storeFiles }, image, '3D view')
        if (!signal.aborted) go('files')
      } else if (action === 'png') {
        const file = await (await fetch(image)).blob()
        if (!signal.aborted) save(file, 'view.png')
      } else {
        const key = crypto.randomUUID()
        await set(linked(key), project(), db)
        if (!signal.aborted) await place(image, key, layerId)
        if (!signal.aborted) go('realtime')
      }
    } catch (error) {
      if (!signal.aborted) toast(error.name === 'Error' ? error.message : 'Could not save this view. Free some browser storage and try again.')
    } finally {
      host.inert = false
    }
  }
  $('meshStill').onclick = () => capture('file')
  $('meshPng').onclick = () => capture('png')
  $('meshLive').onclick = () => capture('live')

  function exportCamera() {
    const pose = cameraPose(snapshot())
    const target = new Vector3().fromArray(pose.target.split(' ').map(parseFloat))
    const [theta, phi, radius] = pose.orbit.split(' ').map(parseFloat)
    const lens = new PerspectiveCamera(parseFloat(pose.fov), 1, 0.01, 100)
    lens.name = 'Relief view'
    lens.position.setFromSphericalCoords(radius, phi, theta).add(target)
    lens.lookAt(target)
    lens.updateMatrixWorld()
    return lens
  }

  async function download(format) {
    if (doc.glb) {
      await viewer.updateComplete
      return viewer.exportScene({ binary: true, includeCustomExtensions: true })
    }
    return exportMesh(model.mesh, format, exportCamera())
  }

  for (const button of downloads) {
    button.onclick = async () => {
      host.inert = true
      try {
        const format = button.dataset.exportMesh
        const file = await download(format)
        const name = doc.glb ? 'edited-model' : doc.solid ? 'mesh' : 'relief'
        if (!signal.aborted) save(file, name + '.' + format.toLowerCase())
      } catch {
        if (!signal.aborted) toast('Could not export the model. Try a smaller model or a lower face limit.')
      } finally {
        host.inert = false
      }
    }
  }
}
