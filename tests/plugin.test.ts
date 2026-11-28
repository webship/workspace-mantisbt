import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';

import { assistantContext, PLATFORM, COMMANDS, AGENTS, SKILLS, AI_COMMANDS, PROMPTS } from '../src/index';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const manifest = pkg.workspacePlugin;
const FUN = read('scripts/functions/fun-mantisbt.sh');
const SITE = read('scripts/mantisbt-site.php');
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

/** A function of the builder's functions file, as written. */
const fn = (name: string) => FUN.slice(FUN.indexOf(`function ${name}()`), FUN.indexOf('\n}\n', FUN.indexOf(`function ${name}()`)) + 2);
/** A function of the site script, as written. */
const php = (name: string) => {
  const start = SITE.indexOf(`function ${name}(`);
  assert.ok(start > 0, `the site script has ${name}()`);
  return SITE.slice(start, SITE.indexOf('\n}\n', start) + 2);
};

test('the manifest names the platform, and every file it names ships', () => {
  assert.strictEqual(manifest.name, PLATFORM);
  const named = [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, ...manifest.scripts.machine,
    ...manifest.ai.agents, ...manifest.ai.skills, ...manifest.ai.commands, ...manifest.ai.prompts, ...manifest.features, manifest.settingsTemplate, manifest.labels];
  for (const f of named) assert.ok(fs.existsSync(path.join(PKG, f)), `${f} is in the package`);
  for (const f of named) assert.ok(pkg.files.includes(f.split('/')[0]), `${f} is published with the package`);
  assert.deepStrictEqual(manifest.commands.files.map((f: string) => path.basename(f)), COMMANDS);
  assert.deepStrictEqual(manifest.ai.agents.map((f: string) => path.basename(f, '.md')), AGENTS);
  assert.deepStrictEqual(manifest.ai.skills.map((f: string) => path.basename(f)), SKILLS);
  assert.deepStrictEqual(manifest.ai.commands.map((f: string) => path.basename(f, '.md')), AI_COMMANDS);
  assert.deepStrictEqual(manifest.ai.prompts.map((f: string) => path.basename(f, '.md')), PROMPTS);
  assert.deepStrictEqual(manifest.commands.types, ['sites'], 'the commands go to sites folders only');
  assert.deepStrictEqual(manifest.typeActions, { mantisbt: ['sites', 'code'] }, 'the MANTISBT menu on the rows of sites and code folders');
  const names = manifest.scripts.machine.map((f: string) => path.basename(f));
  assert.strictEqual(new Set(names).size, names.length, 'the machine files have names of their own');
  assert.deepStrictEqual(names, ['mantisbt-site.php', 'site.feature']);
  assert.deepStrictEqual(manifest.features, ['features/mantisbt.feature', 'features/mantisbt-runtimes.feature']);
  assert.strictEqual(manifest.featuresSite, 'cmd-mantisbt-project.sh ci-mantisbt --install --add-users --sample-content --runtime docker', 'CI builds a site on Docker Compose for the features');
  assert.deepStrictEqual(pkg.dependencies, { '@webship.co/workspace-tracker': '^1.0.2' });
  assert.ok(manifest.summary.length <= 110, 'the catalogue line shows at most 110 characters');
});

test('every command finds the workspace by itself, names its folder, and sources its args from where the installer puts them', () => {
  for (const f of manifest.commands.files) {
    const src = read(f);
    assert.match(src, /^#!\/usr\/bin\/env bash/, `${f} is a bash script`);
    assert.match(src, /WORKSPACE_SCRIPTS="\$\{WORKSPACE_SCRIPTS:-\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/core\/scripts" && pwd\)\}"/, `${f} locates the tooling from its own path`);
    assert.match(src, /workspace\.__WORKSPACE__\.settings\.yml/, `${f} loads the settings of the folder it is installed into`);
    assert.match(src, /source \$\{WORKSPACE_SCRIPTS\}\/plugins\/mantisbt\/args\/arg-[a-z-]+\.sh \|\| exit 1 ;/, `${f} reads its arguments from the plugin's args`);
    const last = src.trim().split('\n').pop() as string;
    assert.match(FUN, new RegExp(`^function ${last.replace(/ ;$/, '')}\\(\\)`, 'm'), `${f} ends by calling a function the plugin defines`);
  }
  assert.match(read('commands/cmd-mantisbt-project.sh'), /^# workspace-name: MantisBT \(issue tracker\)$/m, 'the builder carries the name the Build list shows');
  assert.doesNotMatch(read('commands/cmd-tools-mantisbt-cli.sh'), /^# workspace-name:/m, 'a tool is not a builder');
});

test('every shell script parses', () => {
  for (const f of [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args]) {
    const r = spawnSync('bash', ['-n', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
});

const PHP = spawnSync('php', ['--version'], { encoding: 'utf8' }).status === 0;

test('the site script is PHP that parses', { skip: PHP ? false : 'no php on this machine (the workspace runs PHP in containers only); the CI runner has one' }, () => {
  const r = spawnSync('php', ['-l', path.join(PKG, 'scripts/mantisbt-site.php')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});

test('the site script runs on MantisBT\'s own code in the web container, and each verb does what it says', () => {
  assert.match(SITE, /^\$g_bypass_headers = 1;\nrequire_once\( \( getenv\( 'MANTISBT_ROOT' \) \?: '\/var\/www\/html\/web' \) \. '\/core\.php' \);$/m, 'MantisBT\'s own bootstrap, then its APIs');
  assert.match(SITE, /^\$t_input = stream_get_contents\( STDIN \);$/m, 'what it reads comes on its input');
  for (const verb of ['admin', 'project', 'accounts', 'token', 'sample', 'cancel', 'counts', 'list', 'tidy']) {
    assert.match(SITE, new RegExp(`^\\tcase '${verb}': `, 'm'), `the site script answers ${verb}`);
  }
  assert.match(php('admin'), /\$t_id = site_admin_id\(\);/, 'the administrator the installer made');
  assert.match(php('admin'), /user_set_password\( \$t_id, \$p_in\['password'\], true \);/, 'its password, though MantisBT protects the account');
  const accounts = php('accounts');
  assert.match(accounts, /user_create\( \$t_account\['name'\], \$t_account\['password'\], site_mail\( \$t_account\['email'\], \$t_account\['name'\] \), \$t_level,/, 'MantisBT\'s own account, its password hashed by MantisBT');
  assert.match(accounts, /user_set_field\( \$t_id, 'enabled', 1 \);/, 'an account that is there is enabled again');
  assert.match(accounts, /user_reset_failed_login_count_to_zero\( \$t_id \);/, 'and unlocked: a new password does not unlock an account MantisBT locked');
  assert.match(accounts, /project_add_user\( \$t_project_id, \$t_id, \$t_level \);/, 'a member of the project at its level');
  assert.match(php('site_mail'), /email_is_valid\( \$p_email \) && !email_is_disposable\( \$p_email \)/, 'an address MantisBT refuses becomes <name>@example.org');
  const token = php('token');
  assert.ok(token.indexOf('api_token_revoke(') > 0 && token.indexOf('api_token_revoke(') < token.indexOf('api_token_create('), 'a token of the same name goes first');
  const sample = php('sample');
  for (const command of ['IssueAddCommand', 'IssueNoteAddCommand', 'IssueFileAddCommand', 'IssueRelationshipAddCommand']) assert.ok(sample.includes(`new ${command}(`), `MantisBT's ${command}`);
  assert.match(sample, /The sample issues are there already\./, 'once');
  assert.match(php('cancel'), /user_set_field\( \$t_id, 'enabled', 0 \);/, 'a cancelled account cannot log in; its work stays');
  const tidy = php('tidy');
  assert.match(tidy, /'SELECT id, summary FROM \{bug\} WHERE summary LIKE ' \. db_param\(\) \. ' ORDER BY id', array\( 'Webship test%' \)/, 'only the issues of a test run');
  assert.match(tidy, /bug_delete\( \(int\)\$t_row\['id'\] \);/, 'MantisBT\'s own removal: the notes, files, relationships and history go with the issue');
  assert.match(tidy, /LEFT JOIN \{bug_tag\} b ON b\.tag_id = t\.id WHERE b\.tag_id IS NULL AND/, 'a tag only when no issue has it');
  assert.match(tidy, /array\( 'webship-test%', 'Webship test%' \)/, 'and only a tag a test made');
  assert.match(php('counts'), /'tags' => 'tag', 'issue_tags' => 'bug_tag'/, 'the site\'s tags and the issues\' tags, apart');
});

test('the release tarball: downloaded with retries, its SHA-256 checked before anything is unpacked', () => {
  assert.match(FUN, /^readonly MANTISBT_DEFAULT_RELEASE='2\.29\.0';$/m);
  assert.match(FUN, /^readonly MANTISBT_DEFAULT_SHA256='[0-9a-f]{64}';$/m);
  assert.match(FUN, /^readonly MANTISBT_DOWNLOADS='https:\/\/sourceforge\.net\/projects\/mantisbt\/files\/mantis-stable';$/m);
  const download = fn('mantisbt_download');
  assert.match(download, /curl -sSL --retry 5 --retry-all-errors --connect-timeout 20 -o "\$\{folder\}\/\$\{tarball\}" "\$\{MANTISBT_DOWNLOADS\}\/\$\{release\}\/\$\{tarball\}\/download"/);
  const check = download.indexOf('sha256sum -c --quiet -');
  const unpack = download.indexOf('tar -xzf');
  assert.ok(check > 0 && unpack > check, 'the digest is checked before the tarball is unpacked');
  assert.match(download.slice(check, unpack), /rm -f "\$\{folder\}\/\$\{tarball\}" ;\n\s+return 1 ;/, 'a tarball that is not the one its digest says is removed, and nothing is unpacked');
  assert.match(download, /\$\{MANTISBT_DOWNLOADS\}\/\$\{release\}\/\$\{tarball\}\.digests\/download/, 'another release\'s digest comes from the .digests file beside its tarball');
  assert.match(download, /\[0-9a-f\]\\\\\{64\\\\\}/, 'its SHA-256 line');
  const r = spawnSync('bash', ['-c', `source "${path.join(PKG, 'scripts/functions/fun-mantisbt.sh')}" && echo "$MANTISBT_DEFAULT_SHA256"`], { encoding: 'utf8' });
  assert.match(r.stdout.trim(), /^[0-9a-f]{64}$/);
});

test('MantisBT\'s own installer, then its admin/ folder removed: gone after the install, and nothing brings it back', () => {
  const run = (answer: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mantisbt-install-'));
    made.push(dir);
    fs.mkdirSync(path.join(dir, 'web', 'admin'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'web', 'config'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'web', 'admin', 'install.php'), '<?php\n');
    fs.writeFileSync(path.join(dir, 'web', 'config', 'config_inc.php'), "<?php\n$g_hostname = 'db';\n");
    const script = [
      `source "${path.join(PKG, 'scripts/functions/fun-mantisbt.sh')}"`,
      // MantisBT's installer in the web container, as it answers; what it was asked is kept.
      `mantisbt_exec() { printf '%s' "$1" > asked.txt ; echo '${answer}' ; }`,
      'mantisbt_install https://site.test/ ; echo "install: $?"',
      '[ -e web/admin ] && echo "admin/: there" || echo "admin/: gone"',
      // The tool brings the site's copy of the plugin's script up to date; admin/ stays gone.
      'mkdir -p mantisbt && WORKSPACE_SCRIPTS="$PWD/none" mantisbt_refresh_files "$PWD"',
      '[ -e web/admin ] && echo "after the tool: there" || echo "after the tool: gone"',
    ].join('\n');
    const r = spawnSync('bash', ['-c', script], { cwd: dir, encoding: 'utf8' });
    return { dir, out: r.stdout + r.stderr };
  };
  const done = run('<p>Installation Complete</p>');
  assert.match(done.out, /^install: 0$/m);
  assert.match(done.out, /^admin\/: gone$/m);
  assert.match(done.out, /^after the tool: gone$/m);
  assert.strictEqual(fs.readFileSync(path.join(done.dir, 'asked.txt'), 'utf8'),
    "curl -s -m 300 --data 'install=2&db_type=mysqli&hostname=db&database_name=db&db_username=db&db_password=db&admin_username=db&admin_password=db&timezone=UTC&path=' http://127.0.0.1/admin/install.php",
    'the installer\'s own form, as MantisBT\'s CI posts it');
  const config = fs.readFileSync(path.join(done.dir, 'web', 'config', 'config_inc.php'), 'utf8');
  assert.match(config, /^\$g_path = 'https:\/\/site\.test\/';$/m, 'the site\'s address, its links built from it');
  assert.match(config, /^\$g_allow_signup = OFF;$/m, 'no sign-up: an administrator makes the accounts');
  const failed = run('<p>An error</p>');
  assert.match(failed.out, /^install: 1$/m);
  assert.match(failed.out, /MantisBT's installer did not complete: open https:\/\/site\.test\/admin\/install\.php to see what it says\./);
  assert.match(failed.out, /^admin\/: there$/m, 'an installer that did not complete keeps admin/, to say why');
  // Only the download unpacks MantisBT, and the build installs after it: nothing else writes admin/ back.
  assert.strictEqual(FUN.split('tar -xzf').length - 1, 1, 'one place unpacks the tarball');
  const build = fn('mantisbt_build');
  assert.ok(build.indexOf('mantisbt_download') < build.indexOf('mantisbt_install "${base_url}"'), 'the build installs after it unpacks');
  for (const name of ['mantisbt_cli_tool', 'add_mantisbt_users', 'cancel_mantisbt_users', 'mantisbt_connect', 'testing_configure_mantisbt', 'mantisbt_refresh_files']) {
    assert.doesNotMatch(fn(name), /mantisbt_download|tar -x|\/admin/, `${name} never brings admin/ back`);
  }
});

test('the runtimes: DDEV, Docker Compose, Podman and Kubernetes; another is refused before anything is changed, and so is a machine with too little memory', () => {
  assert.match(read('scripts/args/arg-mantisbt.sh'), /choices=\['ddev', 'docker', 'podman', 'kubernetes'\]/);
  const build = fn('mantisbt_build');
  const guard = build.indexOf('case "${runtime}" in');
  const removed = build.indexOf('drop_database');
  assert.ok(guard > 0 && guard < removed && guard < build.indexOf('ddev config'), 'the runtime is asked first');
  assert.match(build, /case "\$\{runtime\}" in\n\s+ddev\|docker\|podman\|kubernetes\) ;;/, 'the four runtimes the plugin was proven on');
  assert.ok(build.includes('MantisBT builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed.'));
  assert.ok(build.indexOf('declare -f rt_claim') > guard && build.indexOf('declare -f rt_claim') < removed, 'a workspace whose runtimes know no platform is told so before anything is removed');
  assert.ok(build.indexOf('mantisbt_free_memory') < removed, 'the free memory is asked before anything is removed');
  assert.ok(build.indexOf('--release takes a release of MantisBT') < removed, 'and the release');
  assert.match(FUN, /^readonly MANTISBT_MEMORY_MB=768;$/m);
  assert.match(FUN, /^readonly MANTISBT_PHP='8\.3';$/m);
  assert.match(FUN, /^readonly MANTISBT_DATABASE='mariadb:11\.4';$/m);
  assert.match(build, /ddev config --project-type=php --docroot=\$\{MANTISBT_DOCROOT\} --php-version=\$\{MANTISBT_PHP\} --webserver-type=apache-fpm \\\n\s+--project-name=\$\{PROJECT_NAME\} --database=\$\{MANTISBT_DATABASE\} --nodejs-version=\$\(ddev_nodejs_version\)/, 'on DDEV a php project on MariaDB 11.4, with the workspace\'s Node.js');
  assert.match(build, /ddev config --project-type=php --docroot=\$\{MANTISBT_DOCROOT\} --php-version=\$\{MANTISBT_PHP\} --project-name=\$\{PROJECT_NAME\} \\\n\s+--database=\$\{MANTISBT_DATABASE\} --auto/, 'elsewhere the runtime\'s own php stack, on the same database');
  assert.ok(build.indexOf('base_url="$(mantisbt_url)"') > build.indexOf('mantisbt_write_config'), 'the address is read once the runtime has given the project its port');
  assert.match(fn('mantisbt_write_config'), /\( cd "\$\{project_path\}" && rt_claim mantisbt \) \|\| return 1 ;/, 'elsewhere the plugin claims the project');
});

test('the functions carry the names the core\'s tools look for; --connect keeps the token off screens and command lines', () => {
  for (const name of ['set_mantisbt_users', 'add_mantisbt_users', 'cancel_mantisbt_users', 'testing_configure_mantisbt', 'mantisbt_build', 'mantisbt_cli_tool', 'mantisbt_connect']) {
    assert.match(FUN, new RegExp(`^function ${name}\\(\\) \\{`, 'm'), `${name} is defined`);
  }
  assert.match(FUN, /users=\(manager developer updater reporter viewer\);/, 'one account on each access level below the administrator\'s');
  assert.match(fn('set_mantisbt_users'), /printf -v "user_\$\{user\}_mail" '%s' "\$\{user\}@example\.org" ;/, 'MantisBT refuses example.com, one of its disposable domains');
  assert.match(fn('mantisbt_site'), /mantisbt_exec "MANTISBT_ROOT=\/var\/www\/html\/\$\{MANTISBT_DOCROOT\} php \/var\/www\/html\/\$\{MANTISBT_FILES\}\/mantisbt-site\.php \$\*"/, 'the site script in the web container, on MantisBT\'s code');
  assert.doesNotMatch(FUN, /ddev stop -y/, 'ddev stop takes no -y');
  const connect = fn('mantisbt_connect');
  assert.match(connect, /MANTISBT_NEW_TOKEN="\$\{token\}" python3/, 'the token reaches the settings writer in its environment only');
  assert.match(connect, /0o600/);
  assert.match(connect, /text = put\(text, 'username', login\)/, 'the account\'s username beside its token');
  assert.doesNotMatch(connect, /echo[^\n]*\$\{token\}/, 'the token is never printed');
  assert.match(connect, /grep -E '\^\[A-Za-z0-9_-\]\{32\}\$'/, 'a MantisBT API token: 32 characters');
  const testing = fn('testing_configure_mantisbt');
  assert.match(testing, /registry="\$\{registry\}\$\{user\}\|\$\{!user_name\}\|\$\{!user_password\}\|\$\{!user_fullname\}"/, 'the pack logs in with the username and knows the real name');
  assert.match(testing, /elif ! \( cd "\$\{project_path\}" && mantisbt_json_sample \| mantisbt_site sample > \/dev\/null 2>&1 \) ; then/, 'the sample content, in the project');
  assert.match(fn('mantisbt_cli_tool'), /echo '\{\}' \| mantisbt_site tidy ;/);
});

test('the assistant is told how to build, test and connect a site, and what MantisBT has', () => {
  const told = assistantContext();
  for (const c of COMMANDS) assert.ok(told.includes(c), `the assistant is told about ${c}`);
  for (const a of AGENTS) assert.ok(told.includes(a), `the assistant is told about ${a}`);
  assert.match(told, /768 MB of free memory/);
  assert.match(told, /--connect <login>/);
  assert.match(told, /administrator, password root/);
  assert.match(told, /@example\.org/);
  assert.match(told, /admin\/ folder is removed after/);
  assert.match(told, /attachments live in its database/);
  assert.match(told, /MantisBT has no sprint/);
  assert.match(told, /MantisBT's core only: no plugin of its own/);
});

test('the docs say container-based, name only what ships, say where the tarball comes from, and carry no personal value', () => {
  const docs = ['README.md', ...manifest.ai.agents, 'scripts/functions/fun-mantisbt.sh', 'config/plugin.mantisbt.settings.yml'];
  for (const f of docs) {
    const src = read(f);
    assert.doesNotMatch(src, /DDEV-only/i, `${f}: the workspace is container-based, DDEV by default`);
    assert.doesNotMatch(src, /\/home\/(?!YOUR_USER)[a-z]/, `${f} carries no personal path`);
    const mails = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/g) || [];
    for (const m of mails) assert.match(m, /@example\.(com|org)$/, `${f}: ${m} is not an example address`);
  }
  const readme = read('README.md');
  for (const c of COMMANDS) assert.ok(readme.includes(c), `the README lists ${c}`);
  const keys = [...read('config/plugin.mantisbt.settings.yml').matchAll(/^([a-z_]+):/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 13);
  for (const k of keys) assert.ok(readme.includes(`\`${k}\``), `the README describes the setting ${k}`);
  assert.match(readme, /https:\/\/sourceforge\.net\/projects\/mantisbt\/files\/mantis-stable/, 'where the tarball comes from');
  assert.match(readme, /SHA-256/, 'and that its digest is checked');
  assert.match(readme.replace(/\s+/g, ' '), /files of issues in its database/, 'that the attachments live in the database, so Backup and Import carry them');
  assert.match(readme.replace(/\s+/g, ' '), /`admin\/` folder is removed/, 'that admin/ is removed after the install');
  assert.match(readme, /none of its own plugins/);
});
