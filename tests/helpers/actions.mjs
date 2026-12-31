import assert from 'node:assert/strict';

export function ok(game, action) {
  const events = game.dispatch(action);
  assert.equal(events.find((e) => e.t === 'rejected')?.reason, undefined, JSON.stringify(action));
  return events;
}

export function refused(game, action) {
  const before = structuredClone(game.state);
  assert.deepEqual(game.dispatch(action).map((e) => e.t), ['rejected']);
  assert.deepEqual(game.state, before);
}
