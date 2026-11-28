import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';

import { accessAssociation, isoOf, itemOf, ITEM_RE, lastNoteAuthorOf, mantisbtTracker, nameOf, saidOf, stateClassOf, TOKEN_RE } from '../src/lib/tracker';

// Recorded from a MantisBT 2.29.0 site the plugin's builder made (--install --add-users --sample-content), read through
// its REST API as the account developer (tools/mb-record-fixtures.py in the trackers round), the site's address made
// https://mantisbt.test, the addresses example ones and the token taken out. Webship site (project 1): manager (user 2),
// developer (3), updater (4), reporter (5) and viewer (6) on their access levels, and the administrator (1). The REST
// API gives an account its own real name only: the others by their usernames. #1, #2 and #5 are open, #3 is resolved
// and #4 closed.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const FIX = path.join(PKG, 'tests', 'fixtures', 'tracker');
const fixture = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, `${f}.json`), 'utf8'));
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

// 32 characters of letters, digits, "-" and "_", as MantisBT makes its API tokens.
const TOKEN = 'Ab1-_'.repeat(6) + 'x9';
const SETTINGS = { url: 'https://mantisbt.test', username: 'developer', token: TOKEN, default_scope: 'Webship site' };
const SCOPE = { id: 'Webship site', name: 'Webship site', web: 'https://mantisbt.test/view_all_bug_page.php' };
const REST = 'https://mantisbt.test/api/rest/';

/** What a curl call asked: its method, its route, its body, and its headers file. */
function readCurl(args: string[]) {
  const header = args[args.indexOf('-H') + 1] || '';
  const data = args.indexOf('--data-binary');
  const url = args[args.length - 1];
  return {
    args, url,
    method: args[args.indexOf('-X') + 1],
    route: url.startsWith(REST) ? url.slice(REST.length) : url,
    body: data >= 0 ? JSON.parse(fs.readFileSync(args[data + 1].slice(1), 'utf8')) : undefined,
    headers: header.startsWith('@') ? fs.readFileSync(header.slice(1), 'utf8') : '',
  };
}
type Call = ReturnType<typeof readCurl>;

/** The answer the recorded site gives to a call: [status, body]. */
function recorded(c: Call): [number, unknown] {
  const r = c.route.split('?')[0];
  if (c.method === 'GET') {
    if (r === 'users/me') return [200, fixture('me')];
    if (r === 'projects') return [200, fixture('projects')];
    if (r === 'projects/1/users') return [200, fixture('project-users')];
    if (r === 'issues') return [200, fixture('issues-open')];
    const m = /^issues\/(\d+)$/.exec(r);
    if (m) return Number(m[1]) >= 1 && Number(m[1]) <= 5 ? [200, fixture(`issue-${m[1]}`)] : [404, fixture('issue-404')];
  }
  if (c.method === 'POST' && /^issues\/\d+\/notes$/.test(r)) return [201, { note: { id: 7 } }];
  if (c.method === 'PATCH' && /^issues\/\d+$/.test(r)) return [200, { issues: [{ id: Number(r.split('/')[1]) }] }];
  if (c.method === 'POST' && /^issues\/\d+\/tags$/.test(r)) return [201, {}];
  if (c.method === 'DELETE' && /^issues\/\d+\/tags\/\d+$/.test(r)) return [200, {}];
  if (c.method === 'POST' && r === 'issues') return [201, { issue: { id: 9 } }];
  return [404, { message: `no route ${c.method} ${r}` }];
}

/** A provider over the recordings, with what each call asked. */
function provider(settings: Record<string, unknown> = SETTINGS, answer: (c: Call) => [number, unknown] = recorded) {
  const calls: Call[] = [];
  const api: any = {
    name: 'mantisbt',
    settings: { read: () => settings, file: 'core/config/plugin.mantisbt.settings.yml' },
    lib: {
      run: async (cmd: string, args: string[]) => {
        assert.strictEqual(cmd, 'curl');
        const c = readCurl(args);
        calls.push(c);
        const [status, body] = answer(c);
        return { ok: true, code: 0, stdout: `${typeof body === 'string' ? body : JSON.stringify(body)}\n${status}`, stderr: '' };
      },
      cliError: (s: string) => s,
    },
  };
  return { p: mantisbtTracker(api), calls };
}

test('access levels, statuses, times, names and numbers, as MantisBT gives them', () => {
  assert.deepStrictEqual(['manager', 'administrator', 'developer', 'updater', 'reporter', 'viewer', '', null].map(accessAssociation),
    ['owner', 'owner', 'member', 'member', 'outside', 'outside', 'unknown', 'unknown'], 'a reporter or a viewer may be anyone who reports');
  assert.deepStrictEqual(['new', 'feedback', 'acknowledged', 'confirmed', 'assigned', 'resolved', 'closed', ''].map(stateClassOf),
    ['open', 'doing', 'doing', 'doing', 'doing', 'done', 'done', undefined]);
  assert.strictEqual(isoOf('2026-11-28T12:35:20+00:00'), '2026-11-28T12:35:20Z');
  assert.strictEqual(isoOf('2026-11-28T14:35:20+02:00'), '2026-11-28T12:35:20Z', 'an offset, as UTC');
  assert.strictEqual(isoOf(''), undefined);
  for (const id of ['#12', '12', '0000012', '#0000012']) assert.strictEqual(ITEM_RE.exec(id)?.[1], '12', id);
  for (const id of ['0', '0000000', 'WEB-12', '#', '12a', '-1']) assert.strictEqual(ITEM_RE.test(id), false, id);
  assert.ok(TOKEN_RE.test(TOKEN), 'a MantisBT API token');
  assert.ok(TOKEN_RE.test(`token: ${TOKEN}\n`), 'in a line of text');
  assert.strictEqual(TOKEN_RE.test('0123456789abcdef0123456789abcdef01234567'), false, 'a commit is no token');
  assert.strictEqual(TOKEN_RE.test('f'.repeat(64)), false, 'a SHA-256 is no token');
  assert.strictEqual(saidOf(fixture('issue-404')), 'Issue #999 not found: Issue 999 not found.');
  assert.strictEqual(saidOf(null), '');
  assert.strictEqual(nameOf({ id: 5, name: 'reporter' }), 'reporter', 'the username, when the API gives no real name');
  assert.strictEqual(nameOf(fixture('me')), 'Developer Test');
});

test('the last editor is the newest note of the issue that is not its reporter\'s', () => {
  const login = fixture('issue-1').issues[0];
  assert.strictEqual(lastNoteAuthorOf(login).name, 'developer', 'the developer\'s note on the reporter\'s issue');
  assert.strictEqual(lastNoteAuthorOf(fixture('issue-2').issues[0]), null, 'an issue without notes');
  const fixed = fixture('issue-3').issues[0];
  assert.strictEqual(lastNoteAuthorOf(fixed).name, 'developer', 'the reporter\'s own note does not count');
  const later = { ...login, notes: [...login.notes, { id: 9, reporter: { id: 2, name: 'manager' }, text: 'x', created_at: '2026-11-29T00:00:00+00:00' }] };
  assert.strictEqual(lastNoteAuthorOf(later).name, 'manager', 'the newest first');
});

test('the provider: ready, its scope, its capabilities and the address of an issue', async () => {
  const { p } = provider();
  assert.strictEqual(p.ready(), '');
  assert.match(provider({ username: 'developer', token: TOKEN }).p.ready(), /no MantisBT address/);
  assert.match(provider({ url: 'https://mantisbt.test', username: 'developer', token: 'CHANGE_ME' }).p.ready(), /no API token/);
  assert.deepStrictEqual(p.parseScope('Webship site'), SCOPE);
  assert.strictEqual(p.parseScope('bad\u0007name'), null);
  assert.deepStrictEqual(p.capabilities, { views: ['open', 'mine', 'assigned', 'query'], comment: true, worklog: false, transition: true, labels: true, assign: true, create: true, request: 'none' });
  assert.strictEqual(p.urlOf(SCOPE, '#0000012'), 'https://mantisbt.test/view.php?id=12');
  assert.deepStrictEqual(await p.scopes!(), [{ id: 'Webship site', name: 'Webship site', web: 'https://mantisbt.test/set_project.php?project_id=1' }]);
  assert.strictEqual(await p.account!(), 'Developer Test');
});

test('the views: open (neither resolved nor closed), mine, assigned and a search; an issue\'s state is its status', async () => {
  const { p, calls } = provider();
  const open = await p.list(SCOPE, { view: 'open', limit: 20 });
  assert.deepStrictEqual(open.map((i) => `${i.id} ${i.state} ${i.stateClass}`), ['1 assigned doing', '2 acknowledged doing', '5 new open']);
  assert.deepStrictEqual(open.find((i) => i.id === '1'), {
    id: '1', title: 'The login page does not keep the username', url: 'https://mantisbt.test/view.php?id=1',
    state: 'assigned', stateClass: 'doing', assignees: ['Developer Test'], labels: ['login'], column: 'Interface', updated: '2026-11-28T12:35:20Z',
  });
  assert.deepStrictEqual((await p.list(SCOPE, { view: 'mine', limit: 20 })).map((i) => i.id), ['1'], 'developer has the login page; #3 is resolved');
  for (const who of ['developer', 'Developer Test', 'me']) {
    assert.deepStrictEqual((await p.list(SCOPE, { view: 'assigned', who, limit: 20 })).map((i) => i.id), ['1'], who);
  }
  assert.deepStrictEqual(await p.list(SCOPE, { view: 'assigned', limit: 20 }), []);
  await assert.rejects(p.list(SCOPE, { view: 'assigned', who: 'nobody', limit: 20 }), /nobody is not someone Webship site has/);
  assert.deepStrictEqual((await p.list(SCOPE, { view: 'query', text: 'CSV EXPORT', limit: 20 })).map((i) => i.id), ['2'], 'the summary and the description');
  assert.strictEqual((await p.list(SCOPE, { view: 'open', limit: 1 })).length, 1, 'the limit');
  assert.ok(calls.filter((c) => c.route.startsWith('issues?')).every((c) => /^issues\?project_id=1&page_size=\d+&page=1$/.test(c.route)), 'the project\'s issues');
  // The token travels in a header file, never on curl's command line.
  assert.ok(calls.every((c) => c.headers.includes(`Authorization: ${TOKEN}\n`) && !c.args.join(' ').includes(TOKEN)));
  assert.ok(calls.every((c) => c.url.startsWith(REST)));
});

test('one issue: its reporter and each note\'s author by their access level in the project; the last editor from its notes', async () => {
  const { p } = provider();
  const login = await p.get(SCOPE, '#1');
  assert.deepStrictEqual(login.author, { name: 'reporter', association: 'outside' }, 'a reporter of the project');
  assert.deepStrictEqual(login.lastEditor, { name: 'Developer Test', association: 'member' });
  assert.strictEqual(login.body, 'After a wrong password the username field is empty again.');
  assert.deepStrictEqual(login.labels, ['login']);
  assert.deepStrictEqual(login.comments.map((c) => [c.author, c.body, c.at]), [[{ name: 'Developer Test', association: 'member' }, 'Reproduced: the redirect clears the field.', '2026-11-28T12:35:20Z']]);
  assert.deepStrictEqual((await p.get(SCOPE, '2')).author, { name: 'updater', association: 'member' });
  const fixed = await p.get(SCOPE, '0000003');
  assert.deepStrictEqual([fixed.state, fixed.stateClass, fixed.column], ['resolved', 'done', 'Back end']);
  assert.deepStrictEqual(fixed.comments.map((c) => `${c.author.name} (${c.author.association})`), ['Developer Test (member)', 'reporter (outside)']);
  await assert.rejects(p.get(SCOPE, '9'), /#9 is not an issue of Webship site that the account can open/);
  await assert.rejects(p.get(SCOPE, 'WEB-1'), /not an issue: WEB-1/);
  const elsewhere = provider(SETTINGS, (c) => (c.route === 'issues/1' ? [200, { issues: [{ ...fixture('issue-1').issues[0], project: { id: 7, name: 'Other' } }] }] : recorded(c))).p;
  await assert.rejects(elsewhere.get(SCOPE, '1'), /#1 is not an issue of Webship site/);
  // Someone the project has as a viewer now is outside.
  const viewer = { id: 10, name: 'viewer', label: 'viewer' };
  const demoted = provider(SETTINGS, (c) => (c.route.startsWith('projects/1/users')
    ? [200, { users: fixture('project-users').users.map((u: any) => (u.id === 3 ? { ...u, access_level: viewer } : u)) }] : recorded(c))).p;
  assert.deepStrictEqual((await demoted.get(SCOPE, '1')).lastEditor, { name: 'Developer Test', association: 'outside' });
});

test('the writes: a note, a status, tags, an assignee and a new issue, as the person', async () => {
  const { p, calls } = provider();
  const last = (method: string, route: RegExp) => calls.filter((c) => c.method === method && route.test(c.route)).pop()!;
  assert.deepStrictEqual(await p.comment!(SCOPE, '#1', 'Fixed in `login.php` <b>now</b>'), { ok: true, error: '', url: 'https://mantisbt.test/view.php?id=1', result: { note: { id: 7 } } });
  assert.deepStrictEqual(last('POST', /^issues\/1\/notes$/).body, { text: 'Fixed in `login.php` <b>now</b>', view_state: { name: 'public' } }, 'the text as it is written');
  assert.deepStrictEqual((await p.transitions!(SCOPE, '1')).map((t) => `${t.id}=${t.name}`),
    ['status:new=new', 'status:feedback=feedback', 'status:acknowledged=acknowledged', 'status:confirmed=confirmed', 'status:resolved=resolved (fixed)', 'status:closed=closed (fixed)'], 'every status but its own');
  assert.strictEqual((await p.transition!(SCOPE, '1', 'status:resolved')).ok, true);
  assert.deepStrictEqual(last('PATCH', /^issues\/1$/).body, { status: { name: 'resolved' }, resolution: { name: 'fixed' } }, 'MantisBT merges the body into the issue: its fields at the top');
  assert.strictEqual((await p.transition!(SCOPE, '1', 'status:confirmed')).ok, true);
  assert.deepStrictEqual(last('PATCH', /^issues\/1$/).body, { status: { name: 'confirmed' } });
  assert.match((await p.transition!(SCOPE, '1', 'column:2')).error, /not a status of MantisBT: column:2/);
  assert.match((await p.transition!(SCOPE, '1', 'status:done')).error, /not a status of MantisBT: status:done/, 'a status MantisBT has not, refused before it is asked');
  assert.strictEqual((await p.labels!(SCOPE, '1', ['docs', 'LOGIN'], [])).ok, true);
  assert.deepStrictEqual(last('POST', /^issues\/1\/tags$/).body, { tags: [{ name: 'docs' }] }, 'a tag the issue has, whatever its case, is not added again');
  assert.strictEqual((await p.labels!(SCOPE, '1', [], ['login'])).ok, true);
  const tag = fixture('issue-1').issues[0].tags[0].id;
  assert.ok(last('DELETE', new RegExp(`^issues/1/tags/${tag}$`)), 'a tag taken off by its id');
  assert.strictEqual((await p.assign!(SCOPE, '2', 'me')).ok, true);
  assert.deepStrictEqual(last('PATCH', /^issues\/2$/).body, { handler: { name: 'developer' } });
  assert.strictEqual((await p.assign!(SCOPE, '2', 'manager')).ok, true);
  assert.deepStrictEqual(last('PATCH', /^issues\/2$/).body, { handler: { name: 'manager' } });
  for (const [who, said] of [['updater', 'an updater'], ['reporter', 'a reporter'], ['viewer', 'a viewer']]) {
    assert.match((await p.assign!(SCOPE, '2', who)).error, new RegExp(`${who} is ${said} of Webship site: MantisBT gives issues to its developers and above`));
  }
  assert.match((await p.assign!(SCOPE, '2', 'stranger')).error, /stranger is not someone Webship site has/);
  assert.deepStrictEqual(await p.create!(SCOPE, { title: 'Webship test new', body: 'A new one' }), { ok: true, error: '', url: 'https://mantisbt.test/view.php?id=9', id: '9' });
  assert.deepStrictEqual(last('POST', /^issues$/).body, { summary: 'Webship test new', description: 'A new one', project: { id: 1 }, category: { name: 'General' } });
  // A refusal of MantisBT's is said as it gave it.
  const refused = provider(SETTINGS, (c) => (c.method === 'POST' && /notes$/.test(c.route) ? [403, { message: 'Access denied', code: 13 }] : recorded(c))).p;
  assert.match((await refused.comment!(SCOPE, '1', 'x')).error, /MantisBT refused POST issues\/1\/notes to this account \(403\): Access denied/);
  const expired = provider(SETTINGS, () => [401, { message: 'API token not found' }]).p;
  await assert.rejects(expired.list(SCOPE, { view: 'open', limit: 5 }), /MantisBT refused the token \(401\): connect again/);
  assert.ok(calls.every((c) => !c.args.join(' ').includes(TOKEN)), 'the token never on a command line');
});

test('an item of the list is built from an issue of the API', () => {
  const item = itemOf({ id: 8, summary: 'T', status: { name: 'confirmed' }, handler: { id: 9, name: 'someone' }, tags: [{ name: 'b' }, { name: 'a' }], category: { name: 'General' }, updated_at: '' }, 'https://mantisbt.test');
  assert.deepStrictEqual(item, { id: '8', title: 'T', url: 'https://mantisbt.test/view.php?id=8', state: 'confirmed', stateClass: 'doing', assignees: ['someone'], labels: ['a', 'b'], column: 'General', updated: undefined });
});
