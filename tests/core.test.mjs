// Tests for the shared core (docs/core.js, copied to extension/core.js).
// Run: node --test tests/
// No dependencies: uses Node's built-in test runner, with small fakes for the browser APIs
// core.js touches (OffscreenCanvas for color names, Web Serial ports, fetch).
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATUSES, OUTAGE_CMD, MAX_NAME, isValidCmd, clip, parseCmd, mainColor, sanitizeChosen,
  resolveCommand, writeToPort, fromDark, fetchClaudeStatus, STATUS_URL,
} from '../docs/core.js';

// A canvas that resolves a few CSS color names the way a browser does:
// a known name changes fillStyle to its hex value, an unknown one leaves it unchanged.
const CSS_COLORS = { orange: '#ffa500', hotpink: '#ff69b4', teal: '#008080' };
globalThis.OffscreenCanvas = class {
  getContext() {
    let fill = '#000000';
    return {
      get fillStyle() { return fill; },
      set fillStyle(v) {
        if (/^#[0-9a-f]{6}$/i.test(v)) fill = v.toLowerCase();
        else if (CSS_COLORS[v]) fill = CSS_COLORS[v];
      },
    };
  }
};

describe('STATUSES', () => {
  test('every preset command is valid', () => {
    for (const s of STATUSES) assert.ok(isValidCmd(s.cmd), `${s.id}: ${s.cmd}`);
  });

  test('ids, keys and accepted words are unique', () => {
    const ids = STATUSES.map(s => s.id);
    const keys = STATUSES.map(s => s.key);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(keys).size, keys.length);
    const owner = new Map();
    for (const s of STATUSES) {
      for (const w of [s.id, s.name.toLowerCase(), ...s.also]) {
        assert.ok(!owner.has(w) || owner.get(w) === s.id, `"${w}" would match ${owner.get(w)} and ${s.id}`);
        owner.set(w, s.id);
      }
    }
  });

  test('the outage alert uses the police pattern', () => {
    assert.equal(OUTAGE_CMD, STATUSES.find(s => s.id === 'police').cmd);
  });
});

describe('isValidCmd', () => {
  test('accepts a solid color and a blink sequence', () => {
    assert.ok(isValidCmd('#00FF00'));
    assert.ok(isValidCmd('B#FF0000-0600#000000-0200'));
  });

  test('accepts up to 16 blink steps, not 17', () => {
    assert.ok(isValidCmd('B' + '#FF0000-0100'.repeat(16)));
    assert.ok(!isValidCmd('B' + '#FF0000-0100'.repeat(17)));
  });

  for (const bad of ['#00ff00', '#0F0', '00FF00', 'B', 'B#FF0000', 'B#FF0000-100',
    '#00FF00\n#FF0000', '#00FF00 ', ' #00FF00', '', 'dnd']) {
    test(`rejects ${JSON.stringify(bad)}`, () => assert.ok(!isValidCmd(bad)));
  }

  test('rejects anything that is not a string', () => {
    for (const v of [null, undefined, 0, {}, ['#00FF00']]) assert.ok(!isValidCmd(v));
  });
});

describe('parseCmd and mainColor', () => {
  test('a solid color is one step', () => {
    assert.deepEqual(parseCmd('#00FF00'), [{ color: '#00FF00', ms: 0 }]);
  });

  test('a blink sequence becomes timed steps', () => {
    assert.deepEqual(parseCmd('B#FF0000-0600#000000-0200'),
      [{ color: '#FF0000', ms: 600 }, { color: '#000000', ms: 200 }]);
  });

  test('very short steps are held for at least 20 ms', () => {
    assert.equal(parseCmd('B#FF0000-0005')[0].ms, 20);
  });

  test('mainColor is the first lit color', () => {
    assert.equal(mainColor('B#000000-0100#0000FF-0100'), '#0000FF');
    assert.equal(mainColor('#000000'), '#000000');
  });
});

describe('clip', () => {
  test('leaves short text alone and shortens long text with an ellipsis', () => {
    assert.equal(clip('abc', 5), 'abc');
    assert.equal(clip('abcdef', 5), 'abcd…');
  });
});

describe('sanitizeChosen', () => {
  test('a preset is rebuilt from the preset list, ignoring saved name and command', () => {
    const dnd = STATUSES.find(s => s.id === 'dnd');
    assert.deepEqual(sanitizeChosen({ id: 'dnd', name: 'hacked', cmd: '#FFFFFF' }),
      { id: 'dnd', name: dnd.name, cmd: dnd.cmd });
  });

  test('a custom solid color is kept', () => {
    assert.deepEqual(sanitizeChosen({ id: 'custom', name: 'Custom teal', cmd: '#008080' }),
      { id: 'custom', name: 'Custom teal', cmd: '#008080' });
  });

  test('a custom color gets a name if it has none, and a long name is shortened', () => {
    assert.equal(sanitizeChosen({ id: 'custom', cmd: '#008080' }).name, 'Custom #008080');
    assert.equal(sanitizeChosen({ id: 'custom', name: 'x'.repeat(200), cmd: '#008080' }).name.length, MAX_NAME);
  });

  test('a custom blink sequence or bad command is rejected', () => {
    assert.equal(sanitizeChosen({ id: 'custom', cmd: 'B#FF0000-0100' }), null);
    assert.equal(sanitizeChosen({ id: 'custom', cmd: 'red' }), null);
  });

  test('garbage is rejected', () => {
    for (const v of [null, undefined, 'dnd', 42, {}, { id: 'nope' }]) assert.equal(sanitizeChosen(v), null);
  });
});

describe('resolveCommand', () => {
  const cmdOf = id => STATUSES.find(s => s.id === id).cmd;

  test('status ids, names and extra words', () => {
    assert.equal(resolveCommand('dnd').id, 'dnd');
    assert.equal(resolveCommand('Do not disturb').id, 'dnd');
    assert.equal(resolveCommand('busy').cmd, '#FF0000');
    assert.equal(resolveCommand('offline').id, 'off');
    assert.equal(resolveCommand('be right back').id, 'away');
    assert.equal(resolveCommand('afk').id, 'away');
    assert.equal(resolveCommand('mtg').cmd, cmdOf('meeting'));
    assert.equal(resolveCommand('rainbow').id, 'party');
  });

  test('ignores case, extra spaces, dashes and underscores', () => {
    for (const t of ['  DND ', 'do-not-disturb', 'do_not_disturb', 'Do   Not  Disturb']) {
      assert.equal(resolveCommand(t)?.id, 'dnd', t);
    }
  });

  test('a leading slash, as in chat apps', () => {
    for (const [t, id] of [['/available', 'available'], ['/busy', 'busy'], ['/dnd', 'dnd'], ['/brb', 'away'],
      ['/away', 'away'], ['/offline', 'off'], [' / DND', 'dnd'], ['/orange', 'custom']]) {
      assert.equal(resolveCommand(t)?.id, id, t);
    }
    for (const t of ['/', '//dnd', '/dnd/x']) assert.equal(resolveCommand(t), null, t);
  });

  test('hex codes, 6 or 3 digits, with or without #', () => {
    assert.deepEqual(resolveCommand('ff8800'), { id: 'custom', name: 'Custom #FF8800', cmd: '#FF8800' });
    assert.equal(resolveCommand('#f80').cmd, '#FF8800');
  });

  test('CSS color names, including ones written with a space', () => {
    assert.equal(resolveCommand('orange').cmd, '#FFA500');
    assert.equal(resolveCommand('hot pink').cmd, '#FF69B4');
  });

  test('unknown text resolves to nothing', () => {
    for (const t of ['', '   ', 'notacolor', 'ab', '#12345', 'drop table', '<script>']) {
      assert.equal(resolveCommand(t), null, t);
    }
    assert.equal(resolveCommand(null), null);
  });

  test('only the first 64 characters are looked at', () => {
    assert.equal(resolveCommand('dnd' + ' '.repeat(70) + 'x')?.id, 'dnd');
  });

  test('everything it returns is a valid light command', () => {
    for (const t of ['dnd', 'away', 'off', 'police', 'ff8800', 'f80', 'teal']) {
      assert.ok(isValidCmd(resolveCommand(t).cmd), t);
    }
  });
});

// A Web Serial port that records what was written and can fail the first few opens.
function fakePort({ failOpens = 0 } = {}) {
  const port = {
    writable: null, written: [], opens: 0, closes: 0,
    async open({ baudRate }) {
      port.opens++;
      assert.equal(baudRate, 9600);
      if (port.opens <= failOpens) throw new Error('port busy');
      port.writable = {
        getWriter: () => ({
          write: async bytes => { port.written.push(new TextDecoder().decode(bytes)); },
          releaseLock() {},
        }),
      };
    },
    async close() { port.closes++; port.writable = null; },
  };
  return port;
}

describe('writeToPort', () => {
  test('writes the command with a newline, then closes the port', async () => {
    const port = fakePort();
    await writeToPort(port, '#00FF00');
    assert.deepEqual(port.written, ['#00FF00\n']);
    assert.equal(port.writable, null);
    assert.equal(port.closes, 1);
  });

  test('refuses an invalid command without touching the port', async () => {
    const port = fakePort();
    await assert.rejects(writeToPort(port, '#00FF00\n#FF0000'), /invalid command/);
    assert.equal(port.opens, 0);
  });

  test('needs a port', async () => {
    await assert.rejects(writeToPort(null, '#00FF00'), /connect the light/);
  });

  test('retries when the port is busy', async () => {
    const port = fakePort({ failOpens: 1 });
    await writeToPort(port, '#00FF00');
    assert.equal(port.opens, 2);
    assert.deepEqual(port.written, ['#00FF00\n']);
  });

  test('gives up after the last attempt', async () => {
    const port = fakePort({ failOpens: 5 });
    await assert.rejects(writeToPort(port, '#00FF00', { attempts: 2 }), /port busy/);
    assert.equal(port.opens, 2);
  });
});

test('a jammed light that never finishes writing or closing gives up once, with an error', async () => {
  let opens = 0;
  const never = new Promise(() => {});
  const port = { writable: null, async open() { opens++; this.writable = { getWriter: () => ({ write: () => never, releaseLock() {} }) }; }, close: () => never };
  await assert.rejects(writeToPort(port, '#FF0000', { timeoutMs: 20 }), /timed out/);
  assert.equal(opens, 1);
});

// A light that answers "G" with each of these colors in turn, then keeps repeating the last.
function answeringPort(colors) {
  const port = fakePort();
  const open = port.open;
  port.open = async o => {
    await open(o);
    let push;
    port.readable = new ReadableStream({ start(c) { push = t => c.enqueue(new TextEncoder().encode(t)); } });
    const { getWriter } = port.writable;
    port.writable.getWriter = () => {
      const w = getWriter();
      return { ...w, write: async b => {
        await w.write(b);
        if (colors && port.written.at(-1) === 'G\n') {
          const c = colors.length > 1 ? colors.shift() : colors[0];
          push('G\n('); push(`${c})\n\r`);          // answers can arrive in pieces
        }
      } };
    };
  };
  const close = port.close;
  port.close = async () => { assert.equal(port.readable.locked, false); await close(); };
  return port;
}

describe('finishing a blink', () => {
  const DND = STATUSES.find(s => s.id === 'dnd').cmd;

  test('a blink can start from its dark step', () => {
    assert.equal(fromDark(DND), 'B#000000-0200#FF0000-0600');
    assert.equal(fromDark('#FF0000'), null);
    assert.equal(fromDark(STATUSES.find(s => s.id === 'party').cmd), null);
    for (const s of STATUSES) if (fromDark(s.cmd)) assert.ok(isValidCmd(fromDark(s.cmd)));
  });

  test('waits until the blink is dark, then writes', async () => {
    const port = answeringPort(['ff,0,0', '80,0,0', '0,0,0']);
    assert.equal(await writeToPort(port, '#00FF00', { from: DND }), true);
    assert.deepEqual(port.written, ['G\n', 'G\n', 'G\n', '#00FF00\n']);
    assert.equal(port.closes, 1);
  });

  test('a new blink then fades in from dark', async () => {
    const port = answeringPort(['0,0,0']);
    await writeToPort(port, 'B#FF6600-0600#000000-0200', { from: DND });
    assert.equal(port.written.at(-1), 'B#000000-0200#FF6600-0600\n');
  });

  test("doesn't wait when the light was solid, or shows something else now", async () => {
    const solid = answeringPort(['ff,0,0']);
    await writeToPort(solid, '#00FF00', { from: '#FF0000' });
    assert.deepEqual(solid.written, ['#00FF00\n']);
    const other = answeringPort(['0,0,ff']);
    await writeToPort(other, '#00FF00', { from: DND });
    assert.deepEqual(other.written, ['G\n', '#00FF00\n']);
  });

  test('still changes the light if it never answers or never goes dark', async () => {
    for (const colors of [null, ['ff,0,0']]) {
      const port = answeringPort(colors);
      assert.equal(await writeToPort(port, '#00FF00', { from: DND }), true);
      assert.equal(port.written.at(-1), '#00FF00\n');
    }
  });

  test('is dropped if a newer change came in while it waited', async () => {
    const port = answeringPort(['0,0,0']);
    assert.equal(await writeToPort(port, '#00FF00', { from: DND, wanted: () => false }), false);
    assert.deepEqual(port.written, ['G\n']);
    assert.equal(port.closes, 1);
  });
});

describe('fetchClaudeStatus', () => {
  const realFetch = globalThis.fetch;
  let calls;
  const respond = (body, { ok = true, status = 200 } = {}) => {
    globalThis.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return { ok, status, json: async () => body };
    };
  };
  beforeEach(() => { calls = []; });
  afterEach(() => { globalThis.fetch = realFetch; });

  const summary = (compStatus, indicator = 'none') => ({
    status: { indicator, description: 'All Systems Operational' },
    components: [{ name: 'Claude Code', status: compStatus }, { name: 'Other', status: 'major_outage' }],
  });

  test('no outage while Claude Code is operational, even if another component is down', async () => {
    respond(summary('operational'));
    assert.deepEqual(await fetchClaudeStatus(), { outage: false, description: 'All Systems Operational' });
  });

  test('a partial or major Claude Code outage counts', async () => {
    for (const s of ['partial_outage', 'major_outage']) {
      respond(summary(s));
      assert.equal((await fetchClaudeStatus()).outage, true, s);
    }
  });

  test('a major or critical overall indicator counts', async () => {
    respond(summary('operational', 'critical'));
    assert.equal((await fetchClaudeStatus()).outage, true);
  });

  test('sends no cookies or referrer', async () => {
    respond(summary('operational'));
    await fetchClaudeStatus();
    assert.equal(calls[0].url, STATUS_URL);
    assert.equal(calls[0].opts.credentials, 'omit');
    assert.equal(calls[0].opts.referrerPolicy, 'no-referrer');
  });

  test('an HTTP error is reported', async () => {
    respond({}, { ok: false, status: 503 });
    await assert.rejects(fetchClaudeStatus(), /HTTP 503/);
  });

  test('odd responses do not crash it', async () => {
    respond({ status: 'nope', components: 'nope' });
    assert.deepEqual(await fetchClaudeStatus(), { outage: false, description: 'unknown status' });
  });
});
