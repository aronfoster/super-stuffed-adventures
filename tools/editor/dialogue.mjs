import cast from '../../src/data/characters.json' with { type: 'json' }

export const CHARACTERS = cast.characters
export const TEXT_LIMITS = { say: 140, choice: 140, option: 60, note: 140 }

// ---------------------------------------------------------------- pure data helpers

export function formatTitle(id) {
  if (!id || typeof id !== 'string') return 'Untitled'
  const words = id.replace(/^(scene_|npc_|prop_)/, '').split(/[_\-\s]+/).filter(Boolean)
  return words.length ? words.map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : id
}

export const isValidSpeaker = (who, characters = CHARACTERS) =>
  who === undefined || who === '' || Object.hasOwn(characters, who)

export const speakerName = (who, characters = CHARACTERS) =>
  !who ? 'Narration' : Object.hasOwn(characters, who) ? characters[who].name : `Unknown (${who})`

export function checkLineText(text, kind = 'say') {
  const limit = TEXT_LIMITS[kind] ?? TEXT_LIMITS.say
  const value = typeof text === 'string' ? text : ''
  const issues = []
  if (!value.trim()) issues.push('empty')
  if (value.length > limit) issues.push('length')
  if (value.includes('\n')) issues.push('newline')
  if (value.includes('—')) issues.push('emdash')
  return { length: value.length, limit, issues }
}

export function describeCondition(when) {
  if (!when || typeof when !== 'object') return ''
  const parts = []
  if (when.flags?.length) parts.push(`has ${when.flags.map(formatTitle).join(' + ')}`)
  if (when.notFlags?.length) parts.push(`before ${when.notFlags.map(formatTitle).join(' / ')}`)
  if (when.quest) {
    parts.push(
      when.quest.stage !== undefined
        ? `quest "${formatTitle(when.quest.id)}" step ${when.quest.stage + 1}`
        : `quest "${formatTitle(when.quest.id)}"`,
    )
  }
  if (when.questDone !== undefined) parts.push(`quest "${formatTitle(when.questDone)}" done`)
  if (when.item) parts.push(`has ${formatTitle(when.item.id)}${when.item.count > 1 ? ` x${when.item.count}` : ''}`)
  if (when.gold !== undefined) parts.push(`${when.gold}+ coins`)
  return parts.join(' · ')
}

export function describeLogicStep(step) {
  switch (step?.t) {
    case 'pause': return ['Pause', 'Dramatic pause']
    case 'backdrop': return ['Backdrop', step.asset ? `Show ${step.asset}` : 'Clear art']
    case 'flag': return ['Flag', `${step.off ? 'Clear' : 'Set'} "${step.flag}"${step.autosave ? ' (autosave)' : ''}`]
    case 'give': return ['Give', `${formatTitle(step.item)} x${step.count ?? 1}`]
    case 'take': return ['Take', `${formatTitle(step.item)} x${step.count ?? 1}`]
    case 'gold': return ['Coins', `${step.amount >= 0 ? '+' : ''}${step.amount}`]
    case 'quest': return ['Quest', formatTitle(step.id)]
    case 'travel': return ['Travel', step.to ? `${formatTitle(step.to.map)} (${step.to.x}, ${step.to.y})` : 'Room']
    case 'rest': return ['Rest', step.cost ? `Heal (${step.cost} coins)` : 'Free heal & safe spot']
    case 'safe': return ['Safe spot', 'Update checkpoint']
    case 'shop': return ['Shop', step.shop]
    case 'battle': return ['Battle', step.encounter]
    case 'card': return ['Card', `${step.card?.kind ?? 'popup'} (engine)`]
    case 'run': return ['Run scene', formatTitle(step.scene)]
    default: return [String(step?.t || 'Step'), 'Preserved engine step']
  }
}

// ---------------------------------------------------------------- path resolution & mutations

export function resolveStepList(data, listPath) {
  const root = listPath?.root
  if (!data || !root) return null
  let list = root.kind === 'scene'
    ? data.story?.scenes?.[root.sceneId]
    : data.maps?.[root.roomId]?.entities?.find(e => e.id === root.entityId)?.[root.trigger]?.[root.branchIndex]?.steps
  if (!Array.isArray(list)) return null

  for (const seg of listPath.trail ?? []) {
    const step = list[seg.stepIndex]
    if (!step) return null
    if (seg.kind === 'option') list = step.t === 'choice' ? step.options?.[seg.optionIndex]?.steps : null
    else if (seg.kind === 'then') list = step.t === 'if' ? step.then : null
    else if (seg.kind === 'else') list = step.t === 'if' ? step.else : null
    else return null
    if (!Array.isArray(list)) return null
  }
  return list
}

export function resolveStep(data, stepPath) {
  const list = resolveStepList(data, stepPath?.listPath)
  return list && Number.isInteger(stepPath.stepIndex) ? (list[stepPath.stepIndex] ?? null) : null
}

export function updateStepText(data, stepPath, text) {
  const step = resolveStep(data, stepPath)
  if (!step) return false
  if (step.t === 'say' || step.t === 'choice') {
    if (step.text === text) return false
    step.text = text
    return true
  }
  if (step.t === 'card' && step.card?.kind === 'note') {
    if (step.card.text === text) return false
    step.card.text = text
    return true
  }
  return false
}

export function updateStepSpeaker(data, stepPath, who) {
  const step = resolveStep(data, stepPath)
  if (!step || (step.t !== 'say' && step.t !== 'choice')) return false
  const next = who ? String(who) : undefined
  if (step.who === next) return false
  if (next === undefined) delete step.who
  else step.who = next
  return true
}

export function updateChoiceOption(data, stepPath, optionIndex, text) {
  const step = resolveStep(data, stepPath)
  const opt = step?.t === 'choice' ? step.options?.[optionIndex] : null
  if (!opt || opt.text === text) return false
  opt.text = text
  return true
}

export function insertSayStep(data, listPath, { index, who = '', text = '' } = {}) {
  const list = resolveStepList(data, listPath)
  if (!list) return -1
  const at = index == null ? list.length : Math.max(0, Math.min(list.length, index))
  list.splice(at, 0, who ? { t: 'say', who: String(who), text: String(text) } : { t: 'say', text: String(text) })
  return at
}

export function removeSayStep(data, stepPath) {
  const list = resolveStepList(data, stepPath?.listPath)
  const i = stepPath?.stepIndex
  if (!list || i < 0 || i >= list.length || list[i]?.t !== 'say') return false
  list.splice(i, 1)
  return true
}

export function moveSayStep(data, stepPath, delta) {
  if (delta !== -1 && delta !== 1) return false
  const list = resolveStepList(data, stepPath?.listPath)
  const i = stepPath?.stepIndex
  const j = i + delta
  if (!list || i < 0 || j < 0 || i >= list.length || j >= list.length) return false
  if (list[i]?.t !== 'say' || list[j]?.t !== 'say') return false
  ;[list[i], list[j]] = [list[j], list[i]]
  return true
}

// ---------------------------------------------------------------- extraction & search

function walkSteps(steps, listPath, characters, context, items, sceneRefs) {
  if (!Array.isArray(steps)) return
  steps.forEach((step, stepIndex) => {
    if (!step || typeof step !== 'object') return
    const stepPath = { listPath, stepIndex }
    if (step.t === 'say') {
      items.push({ kind: 'say', stepPath, who: step.who ?? '', speaker: speakerName(step.who, characters), text: step.text ?? '', context })
    } else if (step.t === 'choice') {
      const options = (step.options ?? []).map(o => o?.text ?? '')
      items.push({ kind: 'choice', stepPath, who: step.who ?? '', speaker: speakerName(step.who, characters), text: step.text ?? '', options, context })
      ;(step.options ?? []).forEach((opt, optionIndex) => {
        const sub = { root: listPath.root, trail: [...(listPath.trail ?? []), { kind: 'option', stepIndex, optionIndex }] }
        walkSteps(opt?.steps, sub, characters, [...context, `Choice: "${opt?.text || `#${optionIndex + 1}`}"`], items, sceneRefs)
      })
    } else if (step.t === 'if') {
      const cond = describeCondition(step.when) || 'condition'
      walkSteps(step.then, { root: listPath.root, trail: [...(listPath.trail ?? []), { kind: 'then', stepIndex }] }, characters, [...context, `If ${cond}`], items, sceneRefs)
      if (Array.isArray(step.else)) {
        walkSteps(step.else, { root: listPath.root, trail: [...(listPath.trail ?? []), { kind: 'else', stepIndex }] }, characters, [...context, `Else (${cond})`], items, sceneRefs)
      }
    } else if (step.t === 'card' && step.card?.kind === 'note') {
      items.push({ kind: 'note', stepPath, who: '', speaker: 'Note', text: step.card.text ?? '', context })
    } else if (step.t === 'pause') {
      items.push({ kind: 'pause', stepPath, who: '', speaker: 'Pause', text: 'Dramatic pause', context })
    } else if (step.t === 'run' && typeof step.scene === 'string') {
      sceneRefs.add(step.scene)
    }
  })
}

function summarize(items, sceneRefs, extra) {
  let sayCount = 0
  let choiceCount = 0
  let firstSnippet = ''
  const chunks = [...extra]
  for (const item of items) {
    if (item.kind === 'pause') continue
    if (item.kind === 'say') sayCount++
    if (item.kind === 'choice') choiceCount++
    if (!firstSnippet && item.text) firstSnippet = item.text
    chunks.push(item.text, item.speaker, item.who, ...(item.options ?? []))
  }
  for (const ref of sceneRefs) chunks.push(ref, formatTitle(ref))
  return { sayCount, choiceCount, firstSnippet, sceneRefs: [...sceneRefs], searchText: chunks.filter(Boolean).join('\n').toLowerCase() }
}

export function extractDialogueIndex({ maps = {}, story = {}, roomId = '', characters = CHARACTERS } = {}) {
  const callers = Object.create(null)
  const addCaller = (sceneId, caller) => {
    const list = (callers[sceneId] ??= [])
    if (!list.some(c => c.key === caller.key)) list.push(caller)
  }
  const roomEntries = []
  const otherRoomEntries = []

  for (const [id, map] of Object.entries(maps ?? {})) {
    const roomName = map?.name || formatTitle(id)
    for (const ent of map?.entities ?? []) {
      const branches = []
      const items = []
      const sceneRefs = new Set()
      const extra = [ent.name || formatTitle(ent.id), ent.id, roomName, describeCondition(ent.when)]
      for (const trigger of ['use', 'touch']) {
        ;(ent[trigger] ?? []).forEach((branch, branchIndex) => {
          if (!branch || !Array.isArray(branch.steps)) return
          const listPath = { root: { kind: 'entity', roomId: id, entityId: ent.id, trigger, branchIndex }, trail: [] }
          const bItems = []
          const bRefs = new Set()
          const cond = describeCondition(branch.when)
          walkSteps(branch.steps, listPath, characters, [cond ? `${trigger === 'touch' ? 'Walk-on' : 'Tap'} (${cond})` : trigger === 'touch' ? 'Walk-on' : 'Tap'], bItems, bRefs)
          if (trigger === 'touch' && !bItems.length && !bRefs.size) return
          if (branch.when) extra.push(cond, JSON.stringify(branch.when))
          bRefs.forEach(s => sceneRefs.add(s))
          branches.push({ trigger, branchIndex, when: branch.when, listPath })
          items.push(...bItems)
        })
      }
      if (!branches.length) continue
      const title = ent.name || formatTitle(ent.id)
      const entry = {
        key: `entity:${id}:${ent.id}`, kind: 'entity', roomId: id, roomName, entityId: ent.id, title,
        subtitle: ent.id, when: ent.when ?? null, branches, items, ...summarize(items, sceneRefs, extra),
      }
      for (const s of sceneRefs) addCaller(s, { key: entry.key, kind: 'entity', roomId: id, roomName, entityId: ent.id, label: title })
      ;(id === roomId ? roomEntries : otherRoomEntries).push(entry)
    }
  }

  for (const [sceneId, steps] of Object.entries(story?.scenes ?? {})) {
    const refs = new Set()
    walkSteps(steps, { root: { kind: 'scene', sceneId }, trail: [] }, characters, [], [], refs)
    for (const s of refs) addCaller(s, { key: `scene:${sceneId}`, kind: 'scene', sceneId, label: formatTitle(sceneId) })
  }

  const sceneEntries = Object.entries(story?.scenes ?? {}).map(([sceneId, steps]) => {
    const listPath = { root: { kind: 'scene', sceneId }, trail: [] }
    const items = []
    const sceneRefs = new Set()
    walkSteps(steps, listPath, characters, [], items, sceneRefs)
    const usedBy = callers[sceneId] ?? []
    const title = formatTitle(sceneId)
    return {
      key: `scene:${sceneId}`, kind: 'scene', sceneId, title, subtitle: sceneId, listPath, items,
      callers: usedBy, usedInCurrentRoom: usedBy.some(c => c.kind === 'entity' && c.roomId === roomId),
      ...summarize(items, sceneRefs, [title, sceneId, ...usedBy.map(c => `${c.label} ${c.roomName ?? ''}`)]),
    }
  })

  return { roomId, roomName: maps?.[roomId]?.name || formatTitle(roomId), roomEntries, sceneEntries, otherRoomEntries }
}

export function searchDialogueIndex(index, rawQuery) {
  const query = String(rawQuery ?? '').trim().toLowerCase()
  if (!query) return { query: '', roomEntries: index.roomEntries, sceneEntries: index.sceneEntries, otherRoomEntries: [] }
  const tokens = query.split(/\s+/).filter(Boolean)
  const filter = list => list.filter(e => tokens.every(t => e.searchText.includes(t))).map(e => {
    const hit = e.items.find(i => i.kind !== 'pause' && tokens.every(t => [i.text, i.speaker, i.who, ...(i.options ?? [])].join(' ').toLowerCase().includes(t)))
    return { ...e, matchedSnippet: hit?.text || hit?.options?.[0] || e.firstSnippet }
  })
  return { query, roomEntries: filter(index.roomEntries), sceneEntries: filter(index.sceneEntries), otherRoomEntries: filter(index.otherRoomEntries) }
}

// ---------------------------------------------------------------- mounted tab UI

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'value' || k === 'hidden' || k === 'disabled') el[k] = v
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const child of children) {
    if (child !== false && child !== null && child !== undefined) {
      el.append(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child)
    }
  }
  return el
}

/** `options.entityId` opens that object in the current room, if it has anything to say. */
export function mount(root, api, { entityId } = {}) {
  let index = null
  let selectedRef = entityId ? { kind: 'entity', roomId: api.get().roomId, entityId } : null
  let activePreviewKey = null
  let searchQuery = ''
  let lastRoomId = null

  root.textContent = ''
  const searchInput = h('input', {
    type: 'search', 'data-dialogue-search': 'true', placeholder: 'Search lines, speakers, scenes...', 'aria-label': 'Search dialogue',
    oninput: () => {
      index = extractDialogueIndex(api.get())
      searchQuery = searchInput.value
      clearBtn.hidden = !searchQuery
      renderNav()
    },
  })
  const clearBtn = h('button', {
    type: 'button', class: 'dlg-mini', hidden: true,
    onclick: () => { searchQuery = ''; searchInput.value = ''; clearBtn.hidden = true; renderNav(); searchInput.focus() },
  }, 'Clear')

  const navList = h('div', { class: 'dlg-nav-scroll' })
  const navPane = h('aside', { class: 'dlg-nav', 'aria-label': 'Dialogue navigator' },
    h('div', { class: 'dlg-search-bar' }, searchInput, clearBtn), navList)
  const editorPane = h('section', { class: 'dlg-editor', 'aria-label': 'Dialogue editor' })
  const previewPane = h('aside', { class: 'dlg-preview-pane', 'aria-label': 'Dialogue preview' })
  root.append(h('div', { class: 'dlg-tab', 'data-dialogue-root': 'true' }, navPane, editorPane, previewPane))

  const findSelected = () => !index || !selectedRef ? null
    : selectedRef.kind === 'scene'
      ? index.sceneEntries.find(e => e.sceneId === selectedRef.sceneId) ?? null
      : index.roomEntries.find(e => e.roomId === selectedRef.roomId && e.entityId === selectedRef.entityId) ?? null

  function selectEntry(entry) {
    selectedRef = !entry ? null : entry.kind === 'scene'
      ? { kind: 'scene', sceneId: entry.sceneId }
      : { kind: 'entity', roomId: entry.roomId, entityId: entry.entityId }
    const first = entry?.items.find(i => i.kind !== 'pause') ?? entry?.items[0] ?? null
    activePreviewKey = first ? JSON.stringify(first.stepPath) : null
    renderNav()
    renderEditor()
    renderPreview()
  }

  function openTarget(target) {
    if (target.kind === 'scene') {
      const entry = index.sceneEntries.find(e => e.sceneId === target.sceneId)
      if (entry) selectEntry(entry)
      else api.message(`Scene "${target.sceneId}" was not found.`)
      return
    }
    selectedRef = { kind: 'entity', roomId: target.roomId, entityId: target.entityId }
    if (target.roomId !== index.roomId) return api.selectRoom(target.roomId)
    const entry = index.roomEntries.find(e => e.entityId === target.entityId)
    if (entry) selectEntry(entry)
  }

  function syncAll(preserveSelection = true, focusPath = null) {
    const state = api.get()
    const roomChanged = lastRoomId !== null && state.roomId !== lastRoomId
    lastRoomId = state.roomId
    index = extractDialogueIndex(state)

    let current = preserveSelection ? findSelected() : null
    if (!current && roomChanged && selectedRef?.kind === 'entity') current = index.roomEntries[0] ?? index.sceneEntries[0] ?? null
    if (!current) current = index.roomEntries[0] ?? index.sceneEntries[0] ?? null
    selectedRef = !current ? null : current.kind === 'scene'
      ? { kind: 'scene', sceneId: current.sceneId }
      : { kind: 'entity', roomId: current.roomId, entityId: current.entityId }

    if (focusPath) activePreviewKey = JSON.stringify(focusPath)
    else if (!current?.items.some(i => JSON.stringify(i.stepPath) === activePreviewKey)) {
      const first = current?.items.find(i => i.kind !== 'pause') ?? current?.items[0] ?? null
      activePreviewKey = first ? JSON.stringify(first.stepPath) : null
    }

    const navY = navList.scrollTop
    const editY = editorPane.scrollTop
    renderNav()
    renderEditor()
    renderPreview()
    navList.scrollTop = navY
    editorPane.scrollTop = editY

    if (focusPath) {
      const targetKey = JSON.stringify(focusPath)
      const card = [...editorPane.querySelectorAll('[data-step-path]')].find(el => el.dataset.stepPath === targetKey)
      card?.querySelector('textarea[data-dialogue-field="text"]')?.focus()
      card?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  function speakerSelect(currentWho, ariaLabel, attr, onChange) {
    const sel = h('select', { 'aria-label': ariaLabel, [attr]: attr === 'data-dialogue-field' ? 'who' : 'true', onchange: () => onChange(sel.value) },
      h('option', { value: '' }, 'Narration (no speaker)'),
      ...Object.entries(CHARACTERS).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, c]) => h('option', { value: id }, c.name)))
    if (currentWho && !Object.hasOwn(CHARACTERS, currentWho)) sel.append(h('option', { value: currentWho }, `Unknown: ${currentWho}`))
    sel.value = currentWho || ''
    return sel
  }

  function setPreview(stepPath, force = false) {
    const next = JSON.stringify(stepPath)
    if (activePreviewKey === next && !force) return
    activePreviewKey = next
    for (const el of editorPane.querySelectorAll('[data-step-path]')) el.classList.toggle('is-previewing', el.dataset.stepPath === next)
    renderPreview()
  }

  /** Typing leaves the field itself alone, so the caret, scrolling and undo step carry on. */
  function typed(label, change, stepPath) {
    api.edit(label, change)
    index = extractDialogueIndex(api.get())
    renderNav()
    setPreview(stepPath, true)
  }

  function counter(text, kind) {
    const badge = h('span', { class: 'dlg-count' })
    const sync = value => {
      const q = checkLineText(value, kind)
      badge.textContent = `${q.length}/${q.limit}`
      badge.classList.toggle('is-warn', q.issues.length > 0)
    }
    sync(text)
    return { badge, sync }
  }

  function renderNav() {
    const savedY = navList.scrollTop
    navList.textContent = ''
    const filtered = searchDialogueIndex(index, searchQuery)
    const selected = findSelected()

    const addSection = (key, title, entries, emptyText, otherRoom = false) => {
      const sec = h('div', { class: 'dlg-nav-section', 'data-dialogue-section': key },
        h('div', { class: 'dlg-nav-head' }, h('span', {}, title), h('span', { class: 'dlg-count' }, entries.length)))
      if (!entries.length) {
        sec.append(h('p', { class: 'dlg-meta' }, emptyText))
      } else {
        for (const e of entries) {
          const active = selected?.key === e.key
          const meta = [
            e.sayCount && `${e.sayCount} ${e.sayCount === 1 ? 'line' : 'lines'}`,
            e.choiceCount && `${e.choiceCount} ${e.choiceCount === 1 ? 'choice' : 'choices'}`,
            !e.sayCount && !e.choiceCount && e.sceneRefs.length && `Runs ${e.sceneRefs.map(formatTitle).join(', ')}`,
          ].filter(Boolean).join(' · ') || 'No lines yet'
          const snippet = e.matchedSnippet ?? e.firstSnippet
          sec.append(h('button', {
            type: 'button', class: `dlg-nav-item${active ? ' is-selected' : ''}`,
            'data-dialogue-entry': e.key, 'aria-current': active ? 'true' : null,
            onclick: () => otherRoom ? openTarget(e) : selectEntry(e),
          },
            h('div', { class: 'dlg-row' },
              h('strong', {}, e.title),
              otherRoom ? h('span', { class: 'dlg-pill' }, e.roomName)
                : e.kind === 'scene' && e.usedInCurrentRoom ? h('span', { class: 'dlg-pill dlg-pill-sea' }, 'Used here') : null),
            h('span', { class: 'dlg-meta' }, meta),
            snippet && h('span', { class: 'dlg-snippet' }, snippet)))
        }
      }
      navList.append(sec)
    }

    addSection('room', `This room: ${index.roomName}`, filtered.roomEntries, filtered.query ? 'No matches in this room.' : 'No dialogue in this room yet.')
    addSection('scenes', 'Shared scenes', filtered.sceneEntries, filtered.query ? 'No matching shared scenes.' : 'No shared scenes.')
    if (filtered.query && filtered.otherRoomEntries.length) addSection('other-rooms', 'Other rooms', filtered.otherRoomEntries, '', true)
    navList.scrollTop = savedY
  }

  function renderSteps(steps, listPath, fallbackWho = '', depth = 0) {
    const wrap = h('div', { class: `dlg-steps${depth ? ' is-nested' : ''}` })
    if (!steps.length) wrap.append(h('p', { class: 'dlg-meta' }, 'No dialogue lines here yet.'))

    steps.forEach((step, stepIndex) => {
      if (!step || typeof step !== 'object') return
      const stepPath = { listPath, stepIndex }
      const pKey = JSON.stringify(stepPath)
      const active = pKey === activePreviewKey

      const addAfterBtn = who => h('button', {
        type: 'button', class: 'dlg-mini', 'data-dialogue-action': 'insert-after',
        onclick: e => {
          e.stopPropagation()
          let at = -1
          api.edit('Insert dialogue line', live => { at = insertSayStep(live, listPath, { index: stepIndex + 1, who, text: '' }) })
          if (at >= 0) syncAll(true, { listPath, stepIndex: at })
        },
      }, '+ After')

      if (step.t === 'say') {
        const c = counter(step.text ?? '', 'say')
        const sel = speakerSelect(step.who ?? '', `Speaker for line ${stepIndex + 1}`, 'data-dialogue-field', who => {
          api.edit('Change speaker', live => updateStepSpeaker(live, stepPath, who))
          syncAll(true, stepPath)
        })
        const area = h('textarea', {
          rows: '2', value: step.text ?? '', 'data-dialogue-field': 'text',
          'aria-label': `Dialogue text for line ${stepIndex + 1}`, placeholder: 'Write what they say...',
          onfocus: () => setPreview(stepPath),
          oninput: () => {
            c.sync(area.value)
            typed('Edit dialogue line', live => updateStepText(live, stepPath, area.value), stepPath)
          },
        })
        const canUp = stepIndex > 0 && steps[stepIndex - 1]?.t === 'say'
        const canDown = stepIndex < steps.length - 1 && steps[stepIndex + 1]?.t === 'say'
        const moveBtn = (delta, label, action) => h('button', {
          type: 'button', class: 'dlg-mini', 'data-dialogue-action': action, 'aria-label': delta < 0 ? 'Move line up' : 'Move line down',
          onclick: e => {
            e.stopPropagation()
            api.edit(delta < 0 ? 'Move line up' : 'Move line down', live => moveSayStep(live, stepPath, delta))
            syncAll(true, { listPath, stepIndex: stepIndex + delta })
          },
        }, label)

        wrap.append(h('article', {
          class: `dlg-card${active ? ' is-previewing' : ''}`, 'data-step-path': pKey, 'data-step-type': 'say',
          onclick: e => { e.stopPropagation(); setPreview(stepPath) },
        },
          h('div', { class: 'dlg-card-head' },
            h('span', { class: 'dlg-pill' }, `Line ${stepIndex + 1}`),
            sel, c.badge,
            h('div', { class: 'dlg-actions' },
              canUp && moveBtn(-1, '↑', 'move-up'),
              canDown && moveBtn(1, '↓', 'move-down'),
              addAfterBtn(sel.value),
              h('button', {
                type: 'button', class: 'dlg-mini dlg-danger', 'data-dialogue-action': 'delete-say',
                onclick: e => {
                  e.stopPropagation()
                  api.edit('Remove dialogue line', live => removeSayStep(live, stepPath))
                  api.message('Removed line. Undo brings it back.')
                  syncAll(true)
                },
              }, 'Remove'))),
          area))
      } else if (step.t === 'choice') {
        const c = counter(step.text ?? '', 'choice')
        const sel = speakerSelect(step.who ?? '', `Speaker for choice ${stepIndex + 1}`, 'data-dialogue-field', who => {
          api.edit('Change choice speaker', live => updateStepSpeaker(live, stepPath, who))
          syncAll(true, stepPath)
        })
        const area = h('textarea', {
          rows: '2', value: step.text ?? '', 'data-dialogue-field': 'text',
          'aria-label': `Choice prompt for step ${stepIndex + 1}`, placeholder: 'Question above choices...',
          onfocus: () => setPreview(stepPath),
          oninput: () => {
            c.sync(area.value)
            typed('Edit choice prompt', live => updateStepText(live, stepPath, area.value), stepPath)
          },
        })
        const optNodes = (step.options ?? []).map((opt, optionIndex) => {
          const oc = counter(opt?.text ?? '', 'option')
          const input = h('input', {
            type: 'text', value: opt?.text ?? '', 'data-dialogue-field': 'option-text',
            'aria-label': `Choice option ${optionIndex + 1} label`,
            onfocus: () => setPreview(stepPath),
            oninput: () => {
              oc.sync(input.value)
              typed('Edit choice answer', live => updateChoiceOption(live, stepPath, optionIndex, input.value), stepPath)
            },
          })
          const subPath = { root: listPath.root, trail: [...(listPath.trail ?? []), { kind: 'option', stepIndex, optionIndex }] }
          return h('div', { class: 'dlg-option' },
            h('div', { class: 'dlg-card-head' }, h('span', { class: 'dlg-pill dlg-pill-sea' }, `Choice ${optionIndex + 1}`), input, oc.badge),
            renderSteps(opt?.steps ?? [], subPath, step.who || fallbackWho, depth + 1))
        })
        wrap.append(h('article', {
          class: `dlg-card${active ? ' is-previewing' : ''}`, 'data-step-path': pKey, 'data-step-type': 'choice',
          onclick: e => { e.stopPropagation(); setPreview(stepPath) },
        },
          h('div', { class: 'dlg-card-head' },
            h('span', { class: 'dlg-pill dlg-pill-sea' }, `Choice · Step ${stepIndex + 1}`),
            sel, c.badge, h('div', { class: 'dlg-actions' }, addAfterBtn(step.who || fallbackWho))),
          area, ...optNodes))
      } else if (step.t === 'if') {
        const cond = describeCondition(step.when) || 'condition met'
        const thenPath = { root: listPath.root, trail: [...(listPath.trail ?? []), { kind: 'then', stepIndex }] }
        const elsePath = Array.isArray(step.else) ? { root: listPath.root, trail: [...(listPath.trail ?? []), { kind: 'else', stepIndex }] } : null
        wrap.append(h('div', { class: 'dlg-card dlg-if', 'data-step-path': pKey, 'data-step-type': 'if' },
          h('div', { class: 'dlg-card-head' }, h('span', { class: 'dlg-pill' }, 'Condition (preserved)'), h('strong', {}, `If ${cond}`)),
          h('div', { class: 'dlg-branch-sub' }, h('span', { class: 'dlg-meta' }, 'Then:'), renderSteps(step.then ?? [], thenPath, fallbackWho, depth + 1)),
          elsePath && h('div', { class: 'dlg-branch-sub' }, h('span', { class: 'dlg-meta' }, 'Otherwise:'), renderSteps(step.else, elsePath, fallbackWho, depth + 1))))
      } else if (step.t === 'card' && step.card?.kind === 'note') {
        const c = counter(step.card.text ?? '', 'note')
        const area = h('textarea', {
          rows: '2', value: step.card.text ?? '', 'data-dialogue-field': 'card-text',
          'aria-label': `Story note for step ${stepIndex + 1}`,
          onfocus: () => setPreview(stepPath),
          oninput: () => {
            c.sync(area.value)
            typed('Edit note card', live => updateStepText(live, stepPath, area.value), stepPath)
          },
        })
        wrap.append(h('article', {
          class: `dlg-card${active ? ' is-previewing' : ''}`, 'data-step-path': pKey, 'data-step-type': 'card',
          onclick: e => { e.stopPropagation(); setPreview(stepPath) },
        }, h('div', { class: 'dlg-card-head' }, h('span', { class: 'dlg-pill' }, `Note · Step ${stepIndex + 1}`), c.badge), area))
      } else if (step.t === 'run') {
        const exists = index.sceneEntries.some(s => s.sceneId === step.scene)
        wrap.append(h('div', { class: 'dlg-logic', 'data-step-path': pKey, 'data-step-type': 'run' },
          h('span', { class: 'dlg-pill' }, 'Runs scene'),
          h('span', { class: 'dlg-logic-text' }, `${formatTitle(step.scene)} (${step.scene})`),
          exists
            ? h('button', { type: 'button', class: 'dlg-mini', 'data-dialogue-action': 'open-scene', onclick: () => openTarget({ kind: 'scene', sceneId: step.scene }) }, 'Open scene →')
            : h('span', { class: 'dlg-meta' }, 'Missing scene')))
      } else {
        const [tag, detail] = describeLogicStep(step)
        wrap.append(h('div', {
          class: `dlg-logic${active ? ' is-previewing' : ''}`, 'data-step-path': pKey, 'data-step-type': String(step.t || 'step'),
          onclick: step.t === 'pause' ? e => { e.stopPropagation(); setPreview(stepPath) } : null,
        }, h('span', { class: 'dlg-pill' }, tag), h('span', { class: 'dlg-logic-text' }, detail), h('span', { class: 'dlg-meta' }, 'Preserved')))
      }
    })

    const lastWho = [...steps].reverse().find(s => (s?.t === 'say' || s?.t === 'choice') && isValidSpeaker(s.who) && s.who)?.who ?? fallbackWho
    const addSel = speakerSelect(lastWho, 'Speaker for new line', 'data-dialogue-add-who', () => {})
    wrap.append(h('div', { class: 'dlg-add-bar' },
      h('label', { class: 'dlg-row' }, h('span', { class: 'dlg-meta' }, 'New line as'), addSel),
      h('button', {
        type: 'button', class: 'primary dlg-mini', 'data-dialogue-action': 'add-line',
        onclick: () => {
          let at = -1
          api.edit('Add dialogue line', live => { at = insertSayStep(live, listPath, { who: addSel.value, text: '' }) })
          if (at >= 0) syncAll(true, { listPath, stepIndex: at })
        },
      }, '+ Add line')))
    return wrap
  }

  function renderEditor() {
    editorPane.textContent = ''
    const entry = findSelected()
    if (!entry) return editorPane.append(h('p', { class: 'dlg-empty' }, 'Pick a character, sign, or shared scene on the left.'))
    const live = api.get()
    const head = h('header', { class: 'dlg-editor-head' },
      h('div', { class: 'dlg-row' },
        h('span', { class: `dlg-pill${entry.kind === 'entity' ? ' dlg-pill-sea' : ''}` }, entry.kind === 'entity' ? 'Room interaction' : 'Shared scene'),
        h('h2', {}, entry.title),
        h('code', { class: 'dlg-code' }, entry.subtitle)))

    if (entry.kind === 'entity') {
      head.append(h('p', { class: 'dlg-meta' }, [`Room: ${entry.roomName}`, entry.when && `Appears when: ${describeCondition(entry.when)}`].filter(Boolean).join(' · ')))
    } else {
      head.append(h('div', { class: 'dlg-row' },
        h('span', { class: 'dlg-meta' }, 'Used by:'),
        ...(entry.callers.length
          ? entry.callers.map(c => h('button', { type: 'button', class: 'dlg-mini', onclick: () => openTarget(c) },
            c.kind === 'scene' ? `Scene: ${c.label}` : `${c.label} (${c.roomName})`))
          : [h('span', { class: 'dlg-meta' }, 'Not referenced by a room entity yet')])))
    }
    editorPane.append(head)

    if (entry.kind === 'entity') {
      const ent = live.maps[entry.roomId]?.entities.find(e => e.id === entry.entityId)
      const guess = [ent?.id?.replace(/^npc_/, ''), ent?.asset, ent?.asset?.replace(/_screen$/, '')].find(id => id && Object.hasOwn(CHARACTERS, id)) ?? ''
      for (const b of entry.branches) {
        const cond = describeCondition(b.when)
        editorPane.append(h('section', { class: 'dlg-branch' },
          h('div', { class: 'dlg-row' },
            h('strong', {}, `${b.trigger === 'touch' ? 'When walked onto' : 'When tapped'} · Branch ${b.branchIndex + 1}`),
            h('span', { class: `dlg-pill${cond ? '' : ' dlg-pill-sea'}` }, cond ? `When: ${cond}` : 'Default')),
          renderSteps(resolveStepList(live, b.listPath) ?? [], b.listPath, guess)))
      }
    } else {
      editorPane.append(h('section', { class: 'dlg-branch' }, renderSteps(resolveStepList(live, entry.listPath) ?? [], entry.listPath)))
    }
  }

  function renderPreview() {
    previewPane.textContent = ''
    const entry = findSelected()
    const items = entry?.items ?? []
    let idx = items.findIndex(i => JSON.stringify(i.stepPath) === activePreviewKey)
    if (idx < 0 && items.length) { idx = 0; activePreviewKey = JSON.stringify(items[0].stepPath) }
    const item = idx >= 0 ? items[idx] : null
    const step = item ? resolveStep(api.get(), item.stepPath) : null
    const go = n => n >= 0 && n < items.length && setPreview(items[n].stepPath)

    const head = h('div', { class: 'dlg-row' },
      h('h3', {}, 'In-game preview'),
      items.length > 0 && h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'dlg-mini', disabled: idx <= 0, 'aria-label': 'Previous line', onclick: () => go(idx - 1) }, '‹'),
        h('span', { class: 'dlg-meta' }, `${idx + 1}/${items.length}`),
        h('button', { type: 'button', class: 'dlg-mini', disabled: idx >= items.length - 1, 'aria-label': 'Next line', onclick: () => go(idx + 1) }, '›')))

    const stage = h('div', { class: 'dlg-stage', 'data-dialogue-preview': 'true' })
    if (!item || !step) {
      stage.append(h('div', { class: 'dlg-box' },
        h('p', { class: 'dlg-meta' }, entry?.sceneRefs?.length ? `Runs "${formatTitle(entry.sceneRefs[0])}". Open that scene to preview.` : 'Select or add a line to preview.')))
    } else if (item.kind === 'pause') {
      stage.append(h('div', { class: 'dlg-box is-center' },
        h('span', { class: 'dlg-meta' }, 'Dramatic pause'),
        h('button', { type: 'button', class: 'primary dlg-mini', onclick: () => go(idx + 1) }, 'Go on ▾')))
    } else if (item.kind === 'note') {
      stage.append(h('div', { class: 'dlg-box is-center' },
        h('span', { class: 'dlg-pill dlg-pill-sea' }, 'Note'),
        h('p', {}, step.card?.text || '(Empty note)'),
        h('button', { type: 'button', class: 'primary dlg-mini', onclick: () => go(idx + 1) }, 'Next ▾')))
    } else {
      const name = step.who ? speakerName(step.who) : ''
      const box = h('div', { class: 'dlg-box' },
        name && h('div', { class: 'dlg-nameplate' }, name),
        h('p', {}, step.text || '(Write a line to preview it...)'))
      if (step.t === 'choice') {
        box.append(h('div', { class: 'dlg-choices' },
          ...(step.options ?? []).map((opt, oi) => h('button', {
            type: 'button', class: 'dlg-mini',
            onclick: () => {
              // Everything inside this answer has a path that starts this way.
              const { root, trail = [] } = item.stepPath.listPath
              const inside = JSON.stringify({ root, trail: [...trail, { kind: 'option', stepIndex: item.stepPath.stepIndex, optionIndex: oi }] }).slice(0, -2)
              const target = items.find(i => JSON.stringify(i.stepPath.listPath).startsWith(inside))
              if (target) setPreview(target.stepPath)
            },
          }, opt?.text || `Option ${oi + 1}`))))
      } else {
        box.append(h('div', { class: 'dlg-actions' }, h('button', { type: 'button', class: 'primary dlg-mini', onclick: () => go(idx + 1) }, 'Next ▾')))
      }
      stage.append(box)
    }

    previewPane.append(head, stage)
    if (item?.context?.length) previewPane.append(h('p', { class: 'dlg-meta' }, `Context: ${item.context.join(' › ')}`))
    previewPane.append(h('p', { class: 'dlg-meta' }, 'V1 preview: on-screen text only.'))
  }

  syncAll()
  if (entityId) navList.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })

  return {
    refresh() { syncAll(true) },
    destroy() { root.textContent = '' },
  }
}
