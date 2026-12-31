import { data } from '../../src/data/index.ts';
import { Game, newGame } from '../../src/engine/index.ts';
import { addItem, addXp, restore } from '../../src/engine/rules.ts';

/** Skip the opening scene. Start in the field or at a real encounter's intro. */
export function lotusState({ level = 1, gear, hp, mp, bag, encounter, item } = {}) {
  const state = newGame(data, 1);
  state.queue = encounter ? [{ t: 'battle', encounter }] : [];
  addXp(data, state, data.levels[level - 1]);
  state.party[0].gear = { ...gear };
  restore(data, state);
  if (hp !== undefined) state.party[0].hp = hp;
  if (mp !== undefined) state.party[0].mp = mp;
  if (bag) state.bag = { ...bag };
  if (item) addItem(state, item, 1);
  return state;
}

export function lotusGame(options) {
  return new Game(data, { state: lotusState(options) });
}
