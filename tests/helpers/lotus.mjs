import { data } from '../../src/data/index.ts';
import { Game, newGame } from '../../src/engine/index.ts';

/** Skip the opening scene. Start in the field or at a real encounter's intro. */
export function lotusState({ hp, mp, bag, encounter, item } = {}) {
  const state = newGame(data, 1);
  state.queue = encounter ? [{ t: 'battle', encounter }] : [];
  if (hp !== undefined) state.party[0].hp = hp;
  if (mp !== undefined) state.party[0].mp = mp;
  if (bag) state.bag = { ...bag };
  if (item) state.bag[item] = (state.bag[item] ?? 0) + 1;
  return state;
}

export function lotusGame(options) {
  return new Game(data, { state: lotusState(options) });
}
