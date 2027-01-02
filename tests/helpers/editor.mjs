import { addRoom, createDocument, exitSpots } from '../../tools/editor/document.mjs'

/** A connected legacy room with painted clover, an automatic east exit and a sign on the bottom edge. */
export function withTestField(texts) {
  const doc = createDocument(texts)
  const from = 'harbor_cove'
  const { x, y } = exitSpots(doc.live, from)[0]
  const id = addRoom(doc.live, { name: 'Zz Field', width: 24, height: 16, tileset: 'meadow', fill: ',', from, x, y })
  const field = doc.live.maps[id]
  delete field.tileset
  delete field.decor
  field.tiles[3] = ',;p'.padEnd(24, ',')
  Object.assign(field.entities[0], { id: 'exit_zz_east', x: 22, y: 6, w: 2, h: 3 })
  field.entities.push({ id: 'zz_sign', name: 'Sign', asset: 'prop.sign', x: 5, y: 15 })
  return { id, texts: { ...texts, maps: doc.serialize('maps').text } }
}
