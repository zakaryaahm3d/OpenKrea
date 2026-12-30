import { audioLane } from './motion-audio.js'
import { soundtrack, assignTracks, maxTracks } from './motion-audio-model.js'
import { mixer } from './motion-mixer.js'
import { wav } from './wave-file.js'

export function motionSoundtrack({ host, project, remember, refresh, ...editor }) {
  host.innerHTML = '<div class="laneToolbar soundTabs"></div><div class="soundLane"></div>'
  const tabs = host.firstElementChild
  const render = mixer()
  let selected = 0
  const tracks = () => soundtrack(project())
  const mixed = () => render(tracks(), project().seconds)
  const lane = audioLane({
    ...editor,
    host: host.lastElementChild,
    commit(track, target) {
      const list = tracks()
      remember(target)
      if (track) list[selected] = track
      else list.splice(selected, 1)
      selected = Math.max(0, Math.min(selected, list.length - 1))
      assignTracks(project(), list)
      refresh()
    },
  })
  const download = host.querySelector('[data-audio-wav]')
  tabs.after(download)
  download.onclick = () => {
    const buffer = mixed()
    editor.save(wav(buffer, 0, buffer.duration, 1, false), 'motion-mix.wav')
  }
  function select(index) {
    editor.stop()
    selected = index
    sync()
  }
  function sync() {
    const list = tracks()
    const current = Math.max(0, list.length - 1)
    selected = Math.min(selected, list.length, maxTracks - 1)
    // Tabs are reused. Leaving a field runs this while one may be under the
    // pointer, and a replaced button loses the click.
    const count = Math.max(1, list.length)
    const adding = list.length > 0 && list.length < maxTracks
    while (tabs.children.length > count + adding) tabs.lastChild.remove()
    while (tabs.children.length < count + adding) tabs.append(document.createElement('button'))
    const caption = (button, text) => {
      if (button.textContent !== text) button.textContent = text
    }
    for (let i = 0; i < count; i++) {
      const tab = tabs.children[i]
      caption(tab, 'Track ' + (i + 1))
      tab.title = list[i]?.name || 'Choose audio or record a take'
      tab.setAttribute('aria-pressed', selected === i)
      tab.onclick = () => select(i)
    }
    if (adding) {
      const add = tabs.children[count]
      add.removeAttribute('title')
      add.removeAttribute('aria-pressed')
      caption(add, selected > current ? 'Cancel new track' : '+ Track')
      add.onclick = () => select(selected > current ? current : list.length)
    }
    download.hidden = !list.length
    lane.sync(list[selected], project().seconds)
    host.querySelector('.laneToolbar b').textContent = 'Track ' + (selected + 1)
    if (!list[selected]) host.querySelector('.laneTitle').textContent = 'Up to 45 s per track'
  }
  return {
    ...lane,
    sync,
    mixed,
    select,
    selected: () => selected,
    play: (from) => lane.play(from, mixed()),
    attach(file, name) {
      if (tracks().length >= maxTracks)
        return editor.note('All tracks are in use. Remove one to add audio.')
      select(tracks().length)
      return lane.attach(file, name)
    },
  }
}
