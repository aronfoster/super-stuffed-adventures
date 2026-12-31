import { data } from '../../src/data/index.ts';
import { Game, newGame } from '../../src/engine/index.ts';

/** Skip the opening scene. Start in the field or at a real encounter's intro. */
export function lotusGame({ hp, mp, bag, encounter } = {}) {
  const state = newGame(data, 1);
  state.queue = encounter ? [{ t: 'battle', encounter }] : [];
  if (hp !== undefined) state.party[0].hp = hp;
  if (mp !== undefined) state.party[0].mp = mp;
  if (bag) state.bag = bag;
  return new Game(data, { state });
}
