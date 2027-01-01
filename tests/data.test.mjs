import test from 'node:test'
import assert from 'node:assert/strict'
import { data } from '../src/data/index.ts'

function collectSteps(steps, out = []) {
  for (const step of steps) {
    out.push(step)
    if (step.t === 'choice') {
      for (const opt of step.options) collectSteps(opt.steps, out)
    } else if (step.t === 'if') {
      collectSteps(step.then, out)
      if (step.else) collectSteps(step.else, out)
    }
  }
  return out
}

function allSteps() {
  const steps = []
  if (data.start.steps) collectSteps(data.start.steps, steps)
  for (const scene of Object.values(data.scenes)) collectSteps(scene, steps)
  for (const map of Object.values(data.maps)) {
    for (const ent of map.entities) {
      for (const b of ent.use ?? []) collectSteps(b.steps, steps)
      for (const b of ent.touch ?? []) collectSteps(b.steps, steps)
    }
  }
  return steps
}

function isTileWalkable(map, x, y) {
  if (y < 0 || y >= map.tiles.length) return false
  const row = map.tiles[y]
  if (x < 0 || x >= row.length) return false
  const tile = map.legend[row[x]]
  return Boolean(tile && !tile.solid)
}

function entityCovers(ent, x, y) {
  const w = ent.w ?? 1
  const h = ent.h ?? 1
  return x >= ent.x && x < ent.x + w && y >= ent.y && y < ent.y + h
}

function isEntityActive(ent, flags) {
  const w = ent.when
  if (!w) return true
  if (w.flags?.some(f => !flags.has(f))) return false
  if (w.notFlags?.some(f => flags.has(f))) return false
  return true
}

function isEntitySolid(ent) {
  if (ent.solid !== undefined) return ent.solid
  return Boolean(ent.asset && !ent.touch)
}

function bfsReachable(map, startX, startY, flags) {
  const solidAt = (x, y) => {
    if (!isTileWalkable(map, x, y)) return true
    for (const ent of map.entities) {
      if (!isEntityActive(ent, flags)) continue
      if (isEntitySolid(ent) && entityCovers(ent, x, y)) return true
    }
    return false
  }
  assert.equal(solidAt(startX, startY), false, `Start tile (${startX},${startY}) on ${map.name} must be walkable`)
  const seen = new Set([`${startX},${startY}`])
  const queue = [[startX, startY]]
  while (queue.length) {
    const [x, y] = queue.shift()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx
      const ny = y + dy
      const key = `${nx},${ny}`
      if (seen.has(key) || solidAt(nx, ny)) continue
      seen.add(key)
      queue.push([nx, ny])
    }
  }
  return seen
}

function hasAdjacentReachable(ent, reachable) {
  const w = ent.w ?? 1
  const h = ent.h ?? 1
  for (let y = ent.y; y < ent.y + h; y++) {
    for (let x = ent.x; x < ent.x + w; x++) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (reachable.has(`${x + dx},${y + dy}`)) return true
      }
    }
  }
  return false
}

test('data structure and all cross-references are valid', () => {
  assert.equal(data.version, 1)
  assert.ok(data.title.length > 0)
  assert.equal(data.levels[0], 0)
  for (let i = 1; i < data.levels.length; i++) {
    assert.ok(data.levels[i] > data.levels[i - 1], `levels[${i}] must strictly increase`)
  }

  // Start state
  assert.ok(data.maps[data.start.at.map], 'start map exists')
  assert.ok(isTileWalkable(data.maps[data.start.at.map], data.start.at.x, data.start.at.y), 'start tile is walkable')
  assert.deepEqual(data.start.party, ['baba'])
  for (const id of data.start.party) {
    assert.ok(data.heroes[id], `start hero ${id} exists`)
    assert.ok(data.characters[id], `start character ${id} exists`)
  }
  for (const [itemId, count] of Object.entries(data.start.items ?? {})) {
    assert.ok(data.items[itemId], `start item ${itemId} exists`)
    assert.ok(count > 0)
  }

  // Heroes & skills
  for (const [id, hero] of Object.entries(data.heroes)) {
    assert.ok(data.characters[id], `hero ${id} exists in characters`)
    for (const s of hero.skills) {
      assert.ok(data.skills[s.skill], `hero ${id} skill ${s.skill} exists`)
      assert.ok(s.level >= 1 && s.level <= data.levels.length)
    }
  }

  // Shops
  for (const [shopId, shop] of Object.entries(data.shops)) {
    assert.ok(shop.stock.length > 0, `shop ${shopId} has stock`)
    for (const itemId of shop.stock) {
      const item = data.items[itemId]
      assert.ok(item, `shop ${shopId} item ${itemId} exists`)
      assert.equal(typeof item.price, 'number', `shop item ${itemId} has a price`)
    }
  }

  // Enemies & encounters
  for (const [enemyId, enemy] of Object.entries(data.enemies)) {
    for (const drop of enemy.drops ?? []) {
      assert.ok(data.items[drop.item], `enemy ${enemyId} drop ${drop.item} exists`)
      assert.ok(drop.chance > 0 && drop.chance <= 1)
    }
    for (const rule of enemy.ai ?? []) {
      if (rule.act === 'skill') {
        assert.ok(rule.skill && data.skills[rule.skill], `enemy ${enemyId} skill ${rule.skill} exists`)
      }
    }
  }
  for (const [encId, enc] of Object.entries(data.encounters)) {
    assert.ok(enc.enemies.length > 0, `encounter ${encId} has enemies`)
    for (const enemyId of enc.enemies) {
      assert.ok(data.enemies[enemyId], `encounter ${encId} enemy ${enemyId} exists`)
    }
  }

  // Globally unique entity ids + valid tiles/legends/wild zones
  const entityIds = new Set()
  for (const [mapId, map] of Object.entries(data.maps)) {
    assert.ok(map.tiles.length > 0, `map ${mapId} has rows`)
    const width = map.tiles[0].length
    assert.ok(width > 0)
    for (let y = 0; y < map.tiles.length; y++) {
      const row = map.tiles[y]
      assert.equal(row.length, width, `map ${mapId} row ${y} length mismatch (${row.length} !== ${width})`)
      for (let x = 0; x < row.length; x++) {
        const ch = row[x]
        const tile = map.legend[ch]
        assert.ok(tile, `map ${mapId} char '${ch}' at (${x},${y}) missing from legend`)
        if (!tile.solid && map.wild?.length) {
          const road = ['tile.path', 'tile.bridge', 'tile.dock', 'tile.marble'].includes(tile.asset)
          assert.equal(tile.rate ?? 1, road ? 0.5 : 1, `${mapId} ${tile.asset}`)
        }
      }
    }
    if (map.wild?.length) {
      for (const zone of map.wild) {
        assert.ok(zone.when, `map ${mapId} wild zone must have a condition`)
        assert.ok(zone.encounters.length > 0)
        for (const encId of zone.encounters) {
          assert.ok(data.encounters[encId], `wild encounter ${encId} exists`)
        }
      }
    }
    for (const ent of map.entities) {
      assert.ok(!entityIds.has(ent.id), `duplicate entity id ${ent.id}`)
      entityIds.add(ent.id)
      const w = ent.w ?? 1
      const h = ent.h ?? 1
      assert.ok(ent.x >= 0 && ent.x + w <= width, `entity ${ent.id} x in bounds`)
      assert.ok(ent.y >= 0 && ent.y + h <= map.tiles.length, `entity ${ent.id} y in bounds`)
      if (ent.chest) {
        for (const itemId of Object.keys(ent.chest.items ?? {})) {
          assert.ok(data.items[itemId], `chest ${ent.id} item ${itemId} exists`)
        }
      }
    }
  }

  // Quests
  for (const [questId, quest] of Object.entries(data.quests)) {
    assert.ok(quest.stages.length > 0, `quest ${questId} has stages`)
    for (const stage of quest.stages) {
      assert.ok(stage.text.trim().length > 0)
      const g = stage.goal
      if (g.kind === 'talk') assert.ok(entityIds.has(g.entity), `quest talk entity ${g.entity} exists`)
      if (g.kind === 'deliver') {
        assert.ok(entityIds.has(g.entity), `quest deliver entity ${g.entity} exists`)
        assert.ok(data.items[g.item], `quest deliver item ${g.item} exists`)
      }
      if (g.kind === 'find') assert.ok(data.items[g.item], `quest find item ${g.item} exists`)
      if (g.kind === 'reach') assert.ok(data.maps[g.map], `quest reach map ${g.map} exists`)
      if (g.kind === 'battle') assert.ok(data.encounters[g.encounter], `quest battle ${g.encounter} exists`)
    }
    for (const itemId of Object.keys(quest.reward?.items ?? {})) {
      assert.ok(data.items[itemId], `quest reward item ${itemId} exists`)
    }
  }

  // All script steps
  for (const step of allSteps()) {
    if (step.t === 'say') {
      if (step.who) assert.ok(data.characters[step.who], `speaker ${step.who} exists`)
      assert.ok(step.text.trim().length > 0 && step.text.length <= 160, `say text concise: "${step.text}"`)
    } else if (step.t === 'choice') {
      if (step.who) assert.ok(data.characters[step.who], `choice speaker ${step.who} exists`)
      assert.ok(step.options.length >= 2)
    } else if (step.t === 'shop') {
      assert.ok(data.shops[step.shop], `shop ${step.shop} exists`)
    } else if (step.t === 'battle') {
      assert.ok(data.encounters[step.encounter], `battle ${step.encounter} exists`)
    } else if (step.t === 'give' || step.t === 'take') {
      assert.ok(data.items[step.item], `step item ${step.item} exists`)
    } else if (step.t === 'quest') {
      assert.ok(data.quests[step.id], `quest ${step.id} exists`)
    } else if (step.t === 'travel') {
      const targetMap = data.maps[step.to.map]
      assert.ok(targetMap, `travel map ${step.to.map} exists`)
      assert.ok(isTileWalkable(targetMap, step.to.x, step.to.y), `travel target (${step.to.x},${step.to.y}) on ${step.to.map} is walkable`)
    } else if (step.t === 'run') {
      assert.ok(data.scenes[step.scene], `scene ${step.scene} exists`)
    }
  }
})

test('map graph, exits, chests, NPCs, and progression gates are reachable', () => {
  // Phase 1: early game (before grove_opened / briar_cleared)
  const earlyFlags = new Set(['ship_damaged'])
  const visitedMaps = new Set()
  const queue = [{ map: data.start.at.map, x: data.start.at.x, y: data.start.at.y }]
  const reachableByMap = new Map()

  while (queue.length) {
    const { map: mapId, x, y } = queue.shift()
    const map = data.maps[mapId]
    const seen = bfsReachable(map, x, y, earlyFlags)
    if (!reachableByMap.has(mapId)) reachableByMap.set(mapId, new Set())
    const combined = reachableByMap.get(mapId)
    for (const k of seen) combined.add(k)
    visitedMaps.add(mapId)

    for (const ent of map.entities) {
      if (!isEntityActive(ent, earlyFlags) || !ent.touch) continue
      const w = ent.w ?? 1
      const h = ent.h ?? 1
      let canTouch = false
      for (let ty = ent.y; ty < ent.y + h; ty++) {
        for (let tx = ent.x; tx < ent.x + w; tx++) {
          if (seen.has(`${tx},${ty}`)) canTouch = true
        }
      }
      if (!canTouch) continue
      for (const b of ent.touch) {
        for (const s of collectSteps(b.steps)) {
          if (s.t === 'travel' && !visitedMaps.has(s.to.map)) {
            queue.push({ map: s.to.map, x: s.to.x, y: s.to.y })
          }
        }
      }
    }
  }

  // All 5 maps must be reachable
  assert.deepEqual(
    [...visitedMaps].sort(),
    Object.keys(data.maps).sort(),
    'every map is reachable from start'
  )

  // Before briar_cleared, the big screen must NOT be reachable across the sealed bridge
  const groveEarly = reachableByMap.get('lotus_grove')
  const bossEnt = data.maps.lotus_grove.entities.find(e => e.id === 'prop_lotus_heart')
  assert.equal(hasAdjacentReachable(bossEnt, groveEarly), false, 'boss must stay gated before briar_cleared')

  // After briar_cleared, EVERY entity in lotus_grove (boss, chests, Elder Calla, south exit) is reachable
  const lateFlags = new Set(['ship_damaged', 'met_nori', 'learned_truth', 'bee_rescued', 'playground_ready', 'grove_opened', 'lotus_refused', 'briar_cleared'])
  const groveLate = bfsReachable(data.maps.lotus_grove, 11, 20, lateFlags)
  for (const ent of data.maps.lotus_grove.entities) {
    if (!isEntityActive(ent, lateFlags)) continue
    if (ent.touch) {
      assert.ok(groveLate.has(`${ent.x},${ent.y}`), `grove exit ${ent.id} reachable`)
    } else {
      assert.ok(hasAdjacentReachable(ent, groveLate), `grove entity ${ent.id} reachable after briar_cleared`)
    }
  }

  // Every active interactive entity on the other 4 maps is reachable
  for (const mapId of ['harbor_cove', 'lotus_village', 'teahouse_interior', 'sunlit_meadow']) {
    const map = data.maps[mapId]
    const seen = reachableByMap.get(mapId)
    for (const ent of map.entities) {
      if (!isEntityActive(ent, earlyFlags)) continue
      if (ent.touch) {
        assert.ok(seen.has(`${ent.x},${ent.y}`), `exit ${ent.id} on ${mapId} is reachable`)
      } else {
        assert.ok(hasAdjacentReachable(ent, seen), `entity ${ent.id} on ${mapId} has reachable adjacent tile`)
      }
    }
  }

  // Post-victory cove friends & boat are reachable without blocking each other
  const victoryFlags = new Set([...lateFlags, 'lotus_defeated'])
  const coveVictory = bfsReachable(data.maps.harbor_cove, 12, 1, victoryFlags)
  for (const id of ['npc_beebee_cove', 'npc_dragon_cove', 'prop_boat']) {
    const ent = data.maps.harbor_cove.entities.find(e => e.id === id)
    assert.ok(hasAdjacentReachable(ent, coveVictory), `victory entity ${id} on harbor_cove is reachable`)
  }
})

test('V1 gameplay requirements are covered by game data', () => {
  const mainQuest = data.quests.lotus_island
  const goalKinds = new Set(mainQuest.stages.map(s => s.goal.kind))
  assert.deepEqual(goalKinds, new Set(['reach', 'talk', 'find', 'deliver', 'flag', 'battle']))
  assert.equal(mainQuest.stages.length, 12)
  assert.equal(data.title, 'The Island of Lotus Eaters')
  assert.doesNotMatch(JSON.stringify(data), /cocomelon|roblox|whale|towel|patchwork.star|Island of One More/i)

  // Enterable indoor map
  assert.ok(Object.values(data.maps).some(m => m.indoor), 'includes at least one indoor map')

  // Camera scroll size on outdoor maps (> 20x11 viewport)
  for (const [id, map] of Object.entries(data.maps)) {
    if (!map.indoor) {
      assert.ok(map.tiles[0].length > 20 && map.tiles.length > 12, `outdoor map ${id} allows camera travel`)
    }
  }

  // Equipment slots, consumables, solo revive, sellable item
  const slots = new Set(Object.values(data.items).map(i => i.gear?.slot).filter(Boolean))
  assert.deepEqual([...slots].sort(), ['charm', 'hat', 'tool'])
  assert.ok(Object.values(data.items).some(i => i.use?.revive), 'has solo revive item')
  assert.ok(Object.values(data.items).some(i => i.use?.hp), 'has HP healing item')
  assert.ok(Object.values(data.items).some(i => i.use?.mp), 'has MP restore item')
  assert.ok(Object.values(data.items).some(i => i.sell), 'has dedicated sellable treasure')

  // Rest step, practice encounter, story encounter, boss encounter
  assert.ok(allSteps().some(s => s.t === 'rest'), 'has rest spot')
  assert.ok(Object.values(data.encounters).some(e => e.practice), 'has friendly practice encounter')
  assert.ok(data.encounters.story_clinging_briar && data.encounters.boss_great_lotus)
})

test('UI text budgets, plain punctuation, portraits, and exit_ IDs are satisfied', () => {
  const checkPlain = (str, label, maxLen) => {
    assert.ok(str.trim().length > 0, `${label} non-empty`)
    assert.ok(!str.includes('—'), `${label} has no em dash: "${str}"`)
    assert.ok(!str.includes('\n'), `${label} has no line breaks: "${str}"`)
    if (maxLen) assert.ok(str.length <= maxLen, `${label} (${str.length} > ${maxLen}): "${str}"`)
  }

  for (const [id, c] of Object.entries(data.characters)) {
    checkPlain(c.name, `character ${id}.name`, 18)
    assert.ok(c.portrait, `character ${id} has portrait`)
    if (c.description) checkPlain(c.description, `character ${id}.description`, 100)
  }
  for (const [id, s] of Object.entries(data.skills)) {
    checkPlain(s.name, `skill ${id}.name`, 16)
    checkPlain(s.description, `skill ${id}.description`, 70)
  }
  for (const [id, i] of Object.entries(data.items)) {
    checkPlain(i.name, `item ${id}.name`, 18)
    checkPlain(i.description, `item ${id}.description`, 70)
  }
  for (const [id, e] of Object.entries(data.enemies)) {
    checkPlain(e.name, `enemy ${id}.name`, 18)
  }
  for (const [id, shop] of Object.entries(data.shops)) {
    checkPlain(shop.name, `shop ${id}.name`, 18)
  }
  for (const [id, q] of Object.entries(data.quests)) {
    checkPlain(q.name, `quest ${id}.name`, 32)
    checkPlain(q.description, `quest ${id}.description`, 100)
    q.stages.forEach((st, idx) => checkPlain(st.text, `quest ${id}.stage[${idx}]`, 60))
  }
  for (const [id, m] of Object.entries(data.maps)) {
    checkPlain(m.name, `map ${id}.name`, 24)
    for (const ent of m.entities) {
      if (ent.name) checkPlain(ent.name, `entity ${ent.id}.name`, 18)
      if (!ent.asset && ent.touch) {
        assert.ok(ent.id.startsWith('exit_'), `invisible exit ${ent.id} starts with exit_`)
      }
    }
  }
  for (const step of allSteps()) {
    if (step.t === 'say') checkPlain(step.text, 'say.text', 140)
    if (step.t === 'choice') {
      checkPlain(step.text, 'choice.text', 140)
      for (const opt of step.options) checkPlain(opt.text, 'choice.option', 60)
    }
    if (step.t === 'card' && step.card.kind === 'note') checkPlain(step.card.text, 'card.note', 140)
  }
})
