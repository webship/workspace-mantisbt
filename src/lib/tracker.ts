/**
 * MantisBT, as a provider of the tracker family (@webship.co/workspace-tracker): the issues of a MantisBT project,
 * over its REST API (/api/rest/) as a person, with that person's API token (the Authorization header), in a header
 * file, never on a command line. The builder's tool makes the token with MantisBT's own code in the web container
 * (--connect <login>); on your own MantisBT, My Account → API Tokens.
 *
 * A scope is a project, by its name ("Webship site"); an item is an issue, by its number ("12"), which is the same on
 * the whole site: MantisBT shows it as "0000012".
 *
 * Reads: the open issues (MantisBT's own: neither resolved nor closed), mine (assigned to the account), assigned to
 * someone, and a search; one issue with its notes. MantisBT has no sprint: no iteration view. An issue's state is its
 * status (new, feedback, acknowledged, confirmed, assigned, resolved, closed by default).
 *
 * Each author's standing is their access level in the project: a manager or an administrator is an owner of it, a
 * developer or an updater a member; a reporter or a viewer, who may be anyone who reports, is outside, so the base
 * keeps their issues analyze-only unless a person confirms by name. Each note's author is read on their own. The last
 * editor is the person of the newest note of the issue when it is not the reporter.
 *
 * Writes, which the base offers only with writes on, each after a person's click: a note, a status (with its
 * resolution when it is resolved or closed), tags as labels, an assignee, and a new issue. MantisBT keeps the text of
 * a note as it is written. MantisBT is not a forge: the pull request of the work is opened from the project's forge
 * menu. A MantisBT API token is 32 characters of letters, digits, "-" and "_"; the base refuses that shape, and the
 * provider's own token, in whatever is about to be posted.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PluginApi } from '@webship.co/workspace-plugin-api';
import type { Person, TrackerItem, TrackerItemFull, TrackerProvider, TrackerScope, WriteResult } from '@webship.co/workspace-tracker';

/** An issue: its number, with or without MantisBT's leading zeros or "#". */
export const ITEM_RE = /^#?0*([1-9][0-9]{0,9})$/;
/** A project's name, as a scope. */
const NAME_RE = /^[^\u0000-\u001f\u007f]{1,128}$/;
/** What a MantisBT API token looks like: 32 characters of letters, digits, "-" and "_". */
export const TOKEN_RE = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])/;
/** How long the account, a project and its people are kept before they are asked again. */
const KEEP_MS = 5 * 60 * 1000;
/** The access levels MantisBT gives issues to by default (handle_bug_threshold: a developer and above). */
const HANDLERS = new Set(['developer', 'manager', 'administrator']);
/** MantisBT's statuses, in the order of its workflow (status_enum_string by default). */
const STATUSES = ['new', 'feedback', 'acknowledged', 'confirmed', 'assigned', 'resolved', 'closed'];
/** The statuses an open issue is not in: MantisBT's resolved and closed. */
const DONE = new Set(['resolved', 'closed']);

const configured = (v: unknown) => { const s = String(v == null ? '' : v).trim(); return s && s !== 'CHANGE_ME' ? s : ''; };

/** A person of a project: the name they are shown by, their username, and their access level in it. */
export interface Member { name: string; username: string; access: string }

/** An access level in the project, as the base reads an author's standing. */
export function accessAssociation(level: unknown): Person['association'] {
  const l = String(level || '').toLowerCase();
  if (l === 'manager' || l === 'administrator') return 'owner';
  if (l === 'developer' || l === 'updater') return 'member';
  if (l === 'reporter' || l === 'viewer') return 'outside';
  return 'unknown';
}

/** How an issue's status reads: resolved or closed is done; new open; anything between, work going on. */
export function stateClassOf(status: unknown): TrackerItem['stateClass'] {
  const s = String(status || '').toLowerCase();
  if (!s) return undefined;
  if (DONE.has(s)) return 'done';
  return s === 'new' ? 'open' : 'doing';
}

/** A time of MantisBT's REST API (ISO 8601 with an offset), as UTC ISO time. */
export function isoOf(when: unknown): string | undefined {
  const t = Date.parse(String(when || ''));
  return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.000Z$/, 'Z') : undefined;
}

/** The name a person is shown by: their real name, else their username. */
export function nameOf(u: any): string {
  return String(u && (u.real_name || u.name) || '');
}

/** An issue of the API, as the base reads an item. */
export function itemOf(i: any, base: string): TrackerItem {
  const status = String(i && i.status && i.status.name || '');
  const handler = i && i.handler ? nameOf(i.handler) : '';
  return {
    id: String(i.id),
    title: String(i.summary || ''),
    url: `${base}/view.php?id=${i.id}`,
    state: status,
    stateClass: stateClassOf(status),
    assignees: handler ? [handler] : [],
    labels: (Array.isArray(i.tags) ? i.tags : []).map((t: any) => String(t && t.name || '')).filter(Boolean).sort(),
    ...(i.category && i.category.name ? { column: String(i.category.name) } : {}),
    updated: isoOf(i.updated_at),
  };
}

/** What an answer of MantisBT says went wrong, in one line. */
export function saidOf(data: any): string {
  if (!data || typeof data !== 'object') return '';
  const message = typeof data.message === 'string' ? data.message : '';
  const more = typeof data.localized === 'string' ? data.localized : '';
  return [message, more && more !== message ? more : ''].filter(Boolean).join(': ').slice(0, 300);
}

/** The newest note of an issue that is not its reporter's: who last worked on it, as far as the notes say. */
export function lastNoteAuthorOf(issue: any): any | null {
  const reporter = String(issue && issue.reporter && issue.reporter.id || '');
  const notes = (Array.isArray(issue && issue.notes) ? issue.notes : []).slice()
    .sort((a: any, b: any) => (Date.parse(String(b.created_at || '')) || 0) - (Date.parse(String(a.created_at || '')) || 0));
  const n = notes.find((x: any) => x && x.reporter && String(x.reporter.id || '') !== reporter);
  return n ? n.reporter : null;
}

export function mantisbtTracker(api: PluginApi): TrackerProvider {
  const lib = api.lib;
  const settings = () => api.settings.read() || {};
  const base = () => configured(settings().url).replace(/\/+$/, '');
  const username = () => configured(settings().username);
  const token = () => configured(settings().token);

  // Who is asking: the site, the account and its token, so that what is kept follows a change of any of them.
  const asker = () => crypto.createHash('sha1').update(`${base()}\n${username()}\n${token()}`).digest('hex').slice(0, 12);

  /** One call of the REST API: the token and the body in files only this user reads, removed after. */
  async function rest(method: string, route: string, body?: unknown): Promise<any> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-mantisbt-'));
    try {
      const h = path.join(dir, 'headers');
      fs.writeFileSync(h, `Authorization: ${token()}\nAccept: application/json\nContent-Type: application/json\n`, { mode: 0o600 });
      const args = ['-sS', '-m', '30', '-X', method, '-w', '\n%{http_code}', '-H', `@${h}`];
      if (body !== undefined) {
        const b = path.join(dir, 'body.json');
        fs.writeFileSync(b, JSON.stringify(body), { mode: 0o600 });
        args.push('--data-binary', `@${b}`);
      }
      args.push(`${base()}/api/rest/${route}`);
      const r = await lib.run('curl', args, process.env.HOME || '/', { timeoutMs: 40 * 1000, env: process.env });
      const out = String(r.stdout || '');
      const at = out.lastIndexOf('\n');
      const status = Number(out.slice(at + 1)) || 0;
      if (!status) throw new Error(lib.cliError(String(r.stderr || 'curl did not answer')));
      let data: any = null;
      const text = at >= 0 ? out.slice(0, at) : out;
      try { data = text.trim() ? JSON.parse(text) : {}; } catch (_) { data = null; }
      if (status === 401) throw new Error(`MantisBT refused the token (${status}): connect again with the site's tool (--connect <login>)`);
      if (status === 403) throw new Error(`MantisBT refused ${method} ${route.split('?')[0]} to this account (${status})${saidOf(data) ? `: ${saidOf(data)}` : ''}`);
      if (status === 404) throw new Error(`MantisBT has no ${route.split('?')[0]} (${status})${saidOf(data) ? `: ${saidOf(data)}` : ''}`);
      if (status < 200 || status >= 300 || data === null) throw new Error(`MantisBT answered ${status}${saidOf(data) ? `: ${saidOf(data)}` : ''}`);
      return data;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // What is kept for five minutes: the token's own account, a project and its people with their access levels.
  const kept = new Map<string, { at: number; value: unknown }>();
  async function keep<T>(what: string, make: () => Promise<T>): Promise<T> {
    const key = `${asker()}:${what}`;
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as T;
    const value = await make();
    kept.set(key, { at: Date.now(), value });
    return value;
  }

  const me = () => keep('me', async () => {
    const u = await rest('GET', 'users/me');
    return { id: String(u && u.id || ''), username: String(u && u.name || ''), name: nameOf(u) };
  });
  async function projectOf(scope: TrackerScope): Promise<{ id: string; name: string }> {
    return keep(`project:${scope.id}`, async () => {
      const data = await rest('GET', 'projects');
      const all = (Array.isArray(data && data.projects) ? data.projects : []);
      const flat: any[] = [];
      const walk = (ps: any[]) => ps.forEach((p) => { flat.push(p); if (Array.isArray(p.subProjects)) walk(p.subProjects); });
      walk(all);
      const hit = flat.find((p) => String(p.name) === scope.id);
      if (!hit) throw new Error(`no project "${scope.id}" the account of the token can open`);
      return { id: String(hit.id), name: String(hit.name) };
    });
  }
  /** The people of the project with their access levels in it: by id. */
  const peopleOf = (scope: TrackerScope) => keep(`people:${scope.id}`, async () => {
    const project = await projectOf(scope);
    const data = await rest('GET', `projects/${project.id}/users?page_size=500`).catch(() => ({ users: [] }));
    const rows = Array.isArray(data && data.users) ? data.users : [];
    return new Map<string, Member>(rows.map((u: any) => [String(u.id), { name: nameOf(u), username: String(u.name || ''), access: String(u.access_level && u.access_level.name || '') }] as [string, Member]));
  });
  async function personOf(scope: TrackerScope, u: any): Promise<Person> {
    const id = String(u && u.id || '');
    if (!id) return { name: 'unknown', association: 'unknown' };
    const people = await peopleOf(scope);
    const p = people.get(id);
    return { name: (p && p.name) || nameOf(u) || `#${id}`, association: accessAssociation(p && p.access) };
  }

  /** The issue behind an id of the scope (its project checked), as the API gives it, with its notes and tags. */
  async function issueIn(scope: TrackerScope, id: string): Promise<any> {
    const m = ITEM_RE.exec(String(id || '').trim());
    if (!m) throw new Error(`not an issue: ${id}`);
    const project = await projectOf(scope);
    const data = await rest('GET', `issues/${m[1]}`).catch((e: Error) => {
      if (/\((403|404)\)/.test(String(e.message))) throw new Error(`#${m[1]} is not an issue of ${scope.id} that the account can open`);
      throw e;
    });
    const i = Array.isArray(data && data.issues) ? data.issues[0] : null;
    if (!i || String(i.project && i.project.id) !== project.id) throw new Error(`#${m[1]} is not an issue of ${scope.id}`);
    return i;
  }
  const issueUrl = (id: string) => `${base()}/view.php?id=${String(id).replace(/^#?0*/, '')}`;
  const failed = (e: unknown): WriteResult => ({ ok: false, error: String((e as Error).message || e) });
  async function write(method: string, route: string, body: unknown, url: string): Promise<WriteResult & { result?: any }> {
    try { return { ok: true, error: '', url, result: await rest(method, route, body) }; } catch (e) { return failed(e); }
  }

  /** The issues of the project MantisBT lists (the newest updated first), those not resolved or closed, kept by a test. */
  async function listOf(scope: TrackerScope, extra: string, keepIt: (i: any) => boolean, limit: number): Promise<TrackerItem[]> {
    const project = await projectOf(scope);
    const data = await rest('GET', `issues?project_id=${project.id}&page_size=${Math.min(250, limit * 4 + 20)}&page=1${extra}`);
    return (Array.isArray(data && data.issues) ? data.issues : [])
      .filter((i: any) => i && i.id && !DONE.has(String(i.status && i.status.name || '').toLowerCase()) && keepIt(i))
      .slice(0, limit).map((i: any) => itemOf(i, base()));
  }

  return {
    id: api.name,
    title: 'MantisBT',
    label: 'MANTISBT',
    noun: { one: 'issue', many: 'issues' },
    capabilities: {
      views: ['open', 'mine', 'assigned', 'query'],
      comment: true, worklog: false, transition: true, labels: true, assign: true, create: true,
      request: 'none',
    },
    idPattern: ITEM_RE,
    tokenVariables: ['MANTISBT_TOKEN', 'MANTISBT_API_TOKEN'],
    secret: () => token(),
    tokenShapes: [['a MantisBT API token', TOKEN_RE]],
    ready: () => (!base() ? `no MantisBT address in ${api.settings.file} (url)`
      : !token() ? `no API token in ${api.settings.file} (token)` : ''),
    // A workspace project has no MantisBT project of its own: it remembers one, or the default is used.
    scopeOf: () => null,
    parseScope: (text) => {
      const t = String(text || '').trim();
      return NAME_RE.test(t) && base() ? { id: t, name: t, web: `${base()}/view_all_bug_page.php` } : null;
    },
    urlOf: (_scope, id) => issueUrl(id),
    account: async () => { try { return (await me()).name; } catch (_) { return ''; } },
    // The projects the token's account can open.
    scopes: async () => {
      const data = await rest('GET', 'projects');
      const flat: any[] = [];
      const walk = (ps: any[]) => ps.forEach((p) => { flat.push(p); if (Array.isArray(p.subProjects)) walk(p.subProjects); });
      walk(Array.isArray(data && data.projects) ? data.projects : []);
      return flat.filter((p) => NAME_RE.test(String(p.name))).map((p) => ({ id: String(p.name), name: String(p.name), web: `${base()}/set_project.php?project_id=${p.id}` }));
    },

    list: async (scope, q) => {
      const limit = Math.max(1, Math.min(q.limit, 100));
      if (q.view === 'mine') { const mine = (await me()).id; return listOf(scope, '', (i) => String(i.handler && i.handler.id || '') === mine, limit); }
      if (q.view === 'assigned') {
        if (!q.who) return [];
        const w = q.who.trim().toLowerCase();
        const people = await peopleOf(scope);
        const uid = w === 'me' ? (await me()).id
          : ([...people.entries()].find(([id, p]) => id === w.replace(/^#/, '') || p.username.toLowerCase() === w || p.name.toLowerCase() === w) || [''])[0];
        if (!uid) throw new Error(`${q.who} is not someone ${scope.id} has`);
        return listOf(scope, '', (i) => String(i.handler && i.handler.id || '') === uid, limit);
      }
      if (q.view === 'query') {
        const words = String(q.text || '').trim().toLowerCase();
        return listOf(scope, '', (i) => `${i.summary || ''}\n${i.description || ''}`.toLowerCase().includes(words), limit);
      }
      return listOf(scope, '', () => true, limit);
    },

    get: async (scope, id) => {
      const i = await issueIn(scope, id);
      const author = await personOf(scope, i.reporter);
      const last = lastNoteAuthorOf(i);
      const lastEditor = last ? await personOf(scope, last) : undefined;
      const comments = [];
      for (const n of (Array.isArray(i.notes) ? i.notes : []).slice().sort((a: any, b: any) => (Date.parse(String(a.created_at || '')) || 0) - (Date.parse(String(b.created_at || '')) || 0))) {
        const body = String(n.text || '').trim();
        if (body) comments.push({ author: await personOf(scope, n.reporter), body, at: isoOf(n.created_at) || '' });
      }
      const text = [String(i.description || ''), i.steps_to_reproduce ? `Steps to reproduce:\n${i.steps_to_reproduce}` : '', i.additional_information ? `Additional information:\n${i.additional_information}` : '']
        .filter(Boolean).join('\n\n');
      const full: TrackerItemFull = { ...itemOf(i, base()), body: text, author, ...(lastEditor ? { lastEditor } : {}), comments };
      return full;
    },

    comment: async (scope, id, markdown) => {
      try {
        const i = await issueIn(scope, id);
        return await write('POST', `issues/${i.id}/notes`, { text: String(markdown || ''), view_state: { name: 'public' } }, issueUrl(String(i.id)));
      } catch (e) { return failed(e); }
    },
    transitions: async (scope, id) => {
      const i = await issueIn(scope, id);
      const now = String(i.status && i.status.name || '').toLowerCase();
      const statuses = STATUSES;
      return statuses.filter((s) => s !== now).map((s) => ({ id: `status:${s}`, name: s === 'resolved' ? 'resolved (fixed)' : s === 'closed' ? 'closed (fixed)' : s }));
    },
    transition: async (scope, id, to) => {
      try {
        const i = await issueIn(scope, id);
        const m = /^status:([a-z]+)$/.exec(String(to));
        if (!m || !STATUSES.includes(m[1])) return { ok: false, error: `not a status of MantisBT: ${to}` };
        // MantisBT merges the body into the issue: its fields at the top, as the issue has them.
        const body: Record<string, unknown> = { status: { name: m[1] } };
        if (m[1] === 'resolved' || m[1] === 'closed') body.resolution = { name: 'fixed' };
        return await write('PATCH', `issues/${i.id}`, body, issueUrl(String(i.id)));
      } catch (e) { return failed(e); }
    },
    labels: async (scope, id, add, remove) => {
      try {
        const i = await issueIn(scope, id);
        const url = issueUrl(String(i.id));
        const tags = (Array.isArray(i.tags) ? i.tags : []) as any[];
        const gone = new Set(remove.map((r) => r.trim().toLowerCase()));
        for (const t of tags.filter((t) => gone.has(String(t.name || '').toLowerCase()))) {
          const r = await write('DELETE', `issues/${i.id}/tags/${t.id}`, undefined, url);
          if (!r.ok) return r;
        }
        const added = add.map((a) => a.trim()).filter((a) => a && !tags.some((t) => String(t.name || '').toLowerCase() === a.toLowerCase()));
        if (added.length) return await write('POST', `issues/${i.id}/tags`, { tags: added.map((name) => ({ name })) }, url);
        return { ok: true, error: '', url };
      } catch (e) { return failed(e); }
    },
    assign: async (scope, id, who) => {
      try {
        const i = await issueIn(scope, id);
        const w = who.trim().toLowerCase();
        const people = await peopleOf(scope);
        let name = '';
        if (w === 'me') name = (await me()).username;
        else {
          const found = [...people.values()].find((p) => p.username.toLowerCase() === w || p.name.toLowerCase() === w);
          if (!found) throw new Error(`${who} is not someone ${scope.id} has`);
          // MantisBT gives issues to its developers and above (handle_bug_threshold): not to an updater, a reporter or a viewer.
          const level = found.access || 'person';
          if (!HANDLERS.has(found.access.toLowerCase())) throw new Error(`${who} is ${/^[aeiou]/i.test(level) ? 'an' : 'a'} ${level} of ${scope.id}: MantisBT gives issues to its developers and above`);
          name = found.username;
        }
        return await write('PATCH', `issues/${i.id}`, { handler: { name } }, issueUrl(String(i.id)));
      } catch (e) { return failed(e); }
    },
    create: async (scope, item) => {
      try {
        const project = await projectOf(scope);
        const r = await write('POST', 'issues', { summary: String(item.title || ''), description: String(item.body || item.title || ''), project: { id: Number(project.id) }, category: { name: 'General' } }, '');
        if (!r.ok) return r;
        const iid = r.result && r.result.issue && r.result.issue.id ? String(r.result.issue.id) : '';
        return iid ? { ok: true, error: '', url: issueUrl(iid), id: iid } : { ok: false, error: 'MantisBT made no issue (its answer had no issue number)' };
      } catch (e) { return failed(e); }
    },
  };
}
