/**
 * MantisBT for Webship Workspace: a platform plugin and a provider of the tracker family.
 *
 * What the package carries is placed by the installer from the manifest: the builder and the tool in the sites
 * folders, their functions and argparse under core/scripts/plugins/mantisbt/ (with the PHP script the builder runs with
 * MantisBT's own code in the web container, on its commands, and the first feature of a site), and its AI items (ai/ in
 * this package) in the folder of their kind.
 *
 * What register() adds: the issues of a MantisBT as work items (@webship.co/workspace-tracker): the MANTISBT menu on
 * the project rows of sites and code folders that work against a MantisBT project, the list, one issue, analyze, do
 * the work with the workspace's AI CLI on a branch, and, with writes on, a note, a status, tags, an assignee and a new
 * issue, each a person's click after a preview. And what the assistant is told.
 *
 * Everything the dashboard is asked for goes through `api`; this package requires nothing from the dashboard's own
 * files, so it can be installed from npm and removed without a trace.
 */

import type { PluginApi } from '@webship.co/workspace-plugin-api';
import { registerTracker } from '@webship.co/workspace-tracker';

import { mantisbtTracker } from './lib/tracker';

export { mantisbtTracker };

/** The plugin's name: a site is a php project in containers that the plugin claims, and the core's tools call its functions under it. */
export const PLATFORM = 'mantisbt';

/** The commands the installer places in every sites folder. */
export const COMMANDS = ['cmd-mantisbt-project.sh', 'cmd-tools-mantisbt-cli.sh'];

/** The agents the installer places in the AI Agents folder. */
export const AGENTS = ['mantisbt-site-builder', 'mantisbt-tester', 'mantisbt-issue-worker'];

/** The skill the installer places in the AI Skills folder (a folder each, with its SKILL.md). */
export const SKILLS = ['mantisbt-scenarios'];

/** The slash command the installer places in the AI Commands folder. */
export const AI_COMMANDS = ['mantisbt-test'];

/** The prompts the installer places in the AI Prompts folder: each a whole launch command for a new session. */
export const PROMPTS = ['mantisbt-build-and-test', 'mantisbt-issue-to-branch'];

/** What the assistant is told about MantisBT sites in this workspace (the issues are told by the tracker). */
export function assistantContext(): string {
  return [
    'MantisBT (a plugin, @webship.co/workspace-mantisbt), the open-source issue tracker: a site is built with',
    '`bash cmd-mantisbt-project.sh <name> --install --add-users --sample-content` from a sites folder (dev, test, sandboxes, demos):',
    'MantisBT\'s release tarball (2.29.0 by default, `--release`; from mantis-stable on SourceForge, its SHA-256 checked) on the Workspace\'s php stack (Apache, PHP 8.3, MariaDB 11.4),',
    'on DDEV at https://<name>.ddev.site, or with `--runtime docker`, `podman` or `kubernetes` at the address the runtime gives it.',
    'It is installed the way MantisBT\'s own CI installs it (a POST to admin/install.php), and its admin/ folder is removed after. Its attachments live in its database.',
    'The builder asks for 768 MB of free memory before it starts. MantisBT\'s core only: no plugin of its own is installed.',
    '`--install` puts the workspace account in the place of the administrator MantisBT\'s installer starts with (administrator, password root), so no default password is left, turns sign-up off, and makes the project Webship site (categories Interface and Back end, versions 1.0 released and 1.1);',
    '`--add-users` adds the default accounts, one on each access level below the administrator\'s (manager, developer, updater, reporter, viewer), each @example.org (MantisBT refuses example.com, one of its disposable domains) and a member of Webship site at that level, logging in with its username;',
    '`--sample-content` adds five issues at several points of the workflow (assigned, acknowledged, resolved and fixed in 1.0, closed, new), with notes, an attachment, a relationship and tags.',
    '`bash cmd-tools-mantisbt-cli.sh <name>` says what the site is, its counts and its accounts;',
    '`--sample-content` adds the sample content later, `--tidy` removes the issues a stopped test run left ("Webship test …") and the tags a test made that no issue has, `--add-users` gives the default accounts back their values (unlocked: MantisBT locks an account after 5 failed logins) and `--cancel-users` keeps them from logging in,',
    'and `--connect <login>` points the dashboard\'s MantisBT at the site as that account (a new API token in the plugin\'s settings, never shown, in the place of its earlier one).',
    'On MantisBT\'s default access levels a viewer reads only, a reporter reports and adds notes, an updater edits issues, a developer is given issues and changes their status, a manager manages the project; MantisBT has no sprint.',
    '`bash cmd-tools-testing.sh <name>` sets up webship-js with the MantisBT step pack; `--run` runs the suite.',
    `For MantisBT sites hand over to the agent \`${AGENTS[0]}\`, for testing one to \`${AGENTS[1]}\`, for working an issue to \`${AGENTS[2]}\`.`,
    `The plugin also places the skill ${SKILLS.map((a) => `\`${a}\``).join(', ')} (the step pack's phrases, by area) in ai-skills/,`,
    `the command ${AI_COMMANDS.map((a) => `\`/${a} <site>\``).join(', ')} in ai-commands/ and the prompts ${PROMPTS.map((a) => `\`${a}\``).join(' and ')} in ai-prompts/.`,
    'Never run MantisBT\'s tools on the host for a project; removing the project removes its database and its files too.',
  ].join(' ');
}

export function register(api: PluginApi): void {
  registerTracker(api, mantisbtTracker(api));
  if (typeof api.addAssistantContext === 'function') api.addAssistantContext(assistantContext);
}
