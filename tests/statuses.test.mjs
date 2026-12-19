// Tests for your own statuses, their order and their keys (docs/statuses.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareWord,
  listStatuses, saveStatus, removeStatus, setKey, setOrder, resetBuiltIns, nameProblem, wordProblem, toWord, findOwn, freeKey, isOwnCmd,
} from '../docs/statuses.js';
import { STATUSES, resolveCommand } from '../docs/core.js';

const ids = saved => listStatuses(saved).map(s => s.id);
const key = (saved, id) => listStatuses(saved).find(s => s.id === id).key;
const add = (saved, name, extra = {}) => saveStatus(saved, { name, cmd: '#123456', ...extra });

test('without anything saved, or with junk saved, the built-in statuses are unchanged', () => {
  const was = STATUSES.map(s => [s.id, s.key]);
  const bad = { mine: [null, { id: 'dnd', name: 'x', cmd: '#FF0000' }, { id: 'my-00000000', name: 'x', cmd: 'P' }], order: [{}, 'nope'], keys: { nope: '1' } };
  for (const junk of [null, undefined, 5, 'x', [], { mine: 3, order: 'a', keys: 4 }, bad]) {
    assert.deepEqual(listStatuses(junk).map(s => [s.id, s.key]), was);
  }
});
test('a new status goes before Off, keeps its key and survives saving', () => {
  const { saved, id } = add(null, '  Deep   work ', { key: '9' });
  const back = JSON.parse(JSON.stringify(saved));
  assert.deepEqual(ids(back).slice(-2), [id, 'off']);
  const s = listStatuses(back).find(x => x.id === id);
  assert.equal(s.name, 'Deep work');
  assert.equal(s.key, '9');
  assert.equal(freeKey(null), '9');
  assert.equal(freeKey(back), '');
});
test('names must be new, short and not empty', () => {
  const { saved, id } = add(null, 'Deep work');
  for (const bad of ['', '  ', '-', 'DND', 'do-not-disturb', 'brb', 'deep_work', 'x'.repeat(25)]) assert.ok(nameProblem(saved, bad), bad);
  assert.equal(nameProblem(saved, 'DEEP WORK', id), null);      // renaming itself
  assert.equal(nameProblem(saved, 'Writing'), null);
  assert.throws(() => add(saved, 'deep work'), /already/);
});
test('links find your statuses however they are typed', () => {
  const { saved, id } = add(null, 'Deep work');
  for (const t of ['deep work', 'Deep-Work', '/deep_work', ' DEEP  WORK ']) assert.equal(findOwn(saved, t).id, id);
  for (const t of ['', 'deep', null, 'dnd']) assert.equal(findOwn(saved, t), null);
});
test('a command opens the status, and so does its name', () => {
  const { saved, id } = add(null, 'Recording a video', { word: '/OnAir' });
  const back = JSON.parse(JSON.stringify(saved));
  assert.equal(listStatuses(back).find(s => s.id === id).word, 'onair');
  for (const t of ['onair', '/onair', 'ONAIR', 'recording-a-video']) assert.equal(findOwn(back, t).id, id);
  assert.equal(findOwn(add(null, 'Writing').saved, ''), null);        // no command doesn't match an empty one
});
test('a command is one word that nothing else uses', () => {
  assert.equal(toWord(' /On  air! '), 'on-air');
  assert.equal(toWord('a/b.c'), 'abc');
  const { saved, id } = add(null, 'Recording', { word: 'onair' });
  for (const bad of ['dnd', '/brb', 'OnAir', 'recording', '!!', 'x'.repeat(25)]) assert.ok(wordProblem(saved, bad), bad);
  for (const ok of ['', null, 'live']) assert.equal(wordProblem(saved, ok), null);
  assert.equal(wordProblem(saved, 'onair', id), null);
  assert.equal(wordProblem(saved, 'recording', id), null);            // the same as its own name
  assert.ok(nameProblem(saved, 'OnAir'));                             // a name can't take a command either
  // A clash that was saved somehow loses the command, not the status.
  const ids2 = ['my-00000001', 'my-00000002'];
  const clash = listStatuses({ mine: ids2.map((x, i) => ({ id: x, name: `S${i}`, word: 'live', cmd: '#123456' })) }).filter(s => s.own);
  assert.deepEqual(clash.map(s => s.word), ['live', '']);
});
test('a key belongs to one status, and taking it leaves the other without one', () => {
  let saved = setKey(null, 'away', '1');
  assert.equal(key(saved, 'away'), '1');
  assert.equal(key(saved, 'dnd'), '');
  saved = setKey(saved, 'away', '');
  assert.equal(key(saved, 'away'), '');
  const twice = listStatuses({ keys: { dnd: 'q', busy: 'q', away: '!' } });
  assert.deepEqual(twice.filter(s => s.key === 'q').map(s => s.id), ['dnd']);
  // A key you chose beats a built-in one.
  assert.equal(key({ keys: { off: '1' } }, 'off'), '1');
  assert.equal(key({ keys: { off: '1' } }, 'dnd'), '');
});
test('the order is yours, and nothing can go missing from it', () => {
  const saved = setOrder(null, ['off', 'busy', 'off', 'nope']);
  assert.deepEqual(ids(saved).slice(0, 2), ['off', 'busy']);
  assert.deepEqual([...ids(saved)].sort(), STATUSES.map(s => s.id).sort());
});
test('resetting brings back the built-in order and keys, and keeps yours', () => {
  const { saved, id } = add(setKey(null, 'away', '1'), 'Deep work', { key: 'f' });
  const back = resetBuiltIns(setOrder(saved, ['off', id]));
  assert.deepEqual(ids(back), [...STATUSES.slice(0, -1).map(s => s.id), id, 'off']);
  for (const s of STATUSES) assert.equal(key(back, s.id), s.key);
  assert.equal(key(back, id), 'f');
});
test('editing keeps the place; deleting removes it and frees its key', () => {
  const { saved, id } = add(null, 'Deep work', { key: '9' });
  const first = setOrder(saved, [id, ...STATUSES.map(s => s.id)]);
  const edited = saveStatus(first, { id, name: 'Focus', cmd: 'B#00FF66-0600#000000-0200', key: 'f' }).saved;
  assert.equal(ids(edited)[0], id);
  assert.equal(listStatuses(edited)[0].name, 'Focus');
  const gone = removeStatus(edited, id);
  assert.ok(!ids(gone).includes(id));
  assert.equal(freeKey(gone), '9');
  assert.throws(() => saveStatus(gone, { id, name: 'Focus', cmd: '#123456' }), /deleted/);
});
test('only one solid or blinking color can be saved', () => {
  for (const ok of ['#123456', 'B#123456-0600#000000-0200']) assert.ok(isOwnCmd(ok));
  for (const bad of ['#000000', 'B#000000-0600#000000-0200', 'P', 'B#FF0000-0001#000000-0001', '#12345', '', null, 'B#FF0000-0600#000000-0200\nP']) {
    assert.ok(!isOwnCmd(bad), String(bad));
  }
});

test('a shared link works for other people', () => {
  for (const s of STATUSES) assert.equal(resolveCommand(shareWord(s)).id, s.id);
  assert.equal(resolveCommand(shareWord({ id: 'my-12345678', name: 'On air', cmd: '#FF8800' })).cmd, '#FF8800');
  assert.equal(shareWord({ id: 'my-12345678', name: 'On air', cmd: 'B#FF8800-0600#000000-0200' }), null);
});
