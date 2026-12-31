const backdrops: Record<string, string> = {
  opening: 'opening', temptation: 'temptation', ending: 'ending',
  arrival: 'opening', dream_nest: 'temptation', sail_home: 'ending',
  cove: 'cove', meadow: 'meadow', grove: 'grove', boathouse: 'boathouse',
}

export function getBattleBackdrop(asset: string) {
  const name = asset.replace(/^backdrop\./, '')
  if (!Object.hasOwn(backdrops, name)) throw Error('Missing Lotus backdrop: ' + asset)
  return import.meta.env.BASE_URL + 'lotus-' + backdrops[name] + '.png'
}
