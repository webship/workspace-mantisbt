#!/usr/bin/env bash

# MantisBT for the Webship Workspace: build a site of MantisBT (the open-source issue tracker) on the Workspace's php
# stack from MantisBT's release tarball, install it the way MantisBT's own CI does (a POST to admin/install.php), put
# the workspace account in the place of its administrator, add its default accounts on MantisBT's access levels and
# its sample project, and wire its step pack into the testing setup.
#
# Placed by `plugins.sh --install mantisbt` in core/scripts/plugins/mantisbt/functions/, where bootstrap sources it
# after the core's own functions. Everything runs in containers, never on the host:
#   - DDEV (the default): a php project (Apache, PHP 8.3, MariaDB) with MantisBT in web/, at https://<name>.ddev.site;
#     DDEV's mail catcher takes the site's mail.
#   - Docker Compose, Podman and Kubernetes (--runtime docker|podman|kubernetes), through the core's runtime layer: the
#     same php stack (Apache, PHP 8.3 and MariaDB), at the address the runtime gives it (http://127.0.0.1:<port>, or
#     the node's address on Kubernetes); the stack's Mailpit takes the site's mail.
# Lando and Docksal are not proven yet: asked for one, the builder says so and changes nothing.
# The release tarball comes from MantisBT's downloads on SourceForge (mantis-stable/<release>/), with retries, and its
# SHA-256 is checked before anything is unpacked: the default release's is in this file; another release's is read
# from the .digests file MantisBT publishes beside its tarball. MantisBT's admin/ folder is removed once the installer
# has run. Attachments live in the database (MantisBT's default), so the row's Backup and Import carry them.
# The site's accounts and content go through MantisBT's own code in the web container (mantisbt-site.php, on its
# commands): what it reads (accounts, passwords) comes on its input, never on a command line. MantisBT's core only: no
# plugin of its own is installed.
#
# The container tool has no project type for MantisBT, so a site of this plugin is recognised by a file on DDEV
# (.ddev/config.mantisbt.yaml, written by the builder), and by the plugin's claim elsewhere.
# Four names are the ones the core's tools look for:
#   set_mantisbt_users          the default accounts                     (cmd-tools-add-users.sh <project> mantisbt)
#   add_mantisbt_users          make them, on their access levels        (the same tool, and --add-users of the builder)
#   cancel_mantisbt_users       keep them from logging in                (cmd-tools-cancel-users.sh <project> mantisbt)
#   testing_configure_mantisbt  the step pack in the testing stack       (cmd-tools-testing.sh <project>)

# The step pack a site is tested with, and the release line it is required at.
readonly MANTISBT_STEPS_PACKAGE='@webship-js/mantisbt-steps';
readonly MANTISBT_STEPS_VERSION='^2.0.0';

# The release the builder runs when none is asked for, and the SHA-256 of its tarball (mantisbt-2.29.0.tar.gz, as
# MantisBT's .digests file gives it).
readonly MANTISBT_DEFAULT_RELEASE='2.29.0';
readonly MANTISBT_DEFAULT_SHA256='bf878d36e241e46084e524a3364647471a8446780aff6d77447e4c5475ed2c9d';
readonly MANTISBT_DOWNLOADS='https://sourceforge.net/projects/mantisbt/files/mantis-stable';

# The sample project the default accounts work in, the folder of a site with the plugin's scripts and the site's own
# values, and the folder MantisBT is unpacked in (the site's document root).
readonly MANTISBT_PROJECT_NAME='Webship site';
readonly MANTISBT_FILES='mantisbt';
readonly MANTISBT_DOCROOT='web';

# The free memory a build asks for, in MB: Apache and PHP, beside MariaDB.
readonly MANTISBT_MEMORY_MB=768;

# The project's PHP and database: MantisBT 2.29 asks for PHP 8.1 or later, and speaks MySQL and MariaDB (mysqli),
# PostgreSQL and others; the Workspace uses MariaDB, so a site's database is the same on every runtime.
readonly MANTISBT_PHP='8.3';
readonly MANTISBT_DATABASE='mariadb:11.4';

# The default accounts, the ones a scenario logs in as, one on each of MantisBT's access levels below the
# administrator's, and each a member of the sample project at that level. MantisBT logs in by username and shows the
# real name. Accounts are configuration, made once on the site; a test suite never creates or deletes one. The
# workspace account the builder puts in the place of MantisBT's own administrator with --install is the site's
# administrator and is not in this list. Their addresses are @example.org: MantisBT refuses an account an address of
# its list of disposable domains, which has example.com.
function set_mantisbt_users() {
  users=(manager developer updater reporter viewer);
  local user ;
  for user in "${users[@]}" ; do
    printf -v "user_${user}_name" '%s' "${user}" ;
    printf -v "user_${user}_mail" '%s' "${user}@example.org" ;
    printf -v "user_${user}_password" '%s' 'dD.123123ddd' ;
    printf -v "user_${user}_fullname" '%s' "${user^} Test" ;
    printf -v "user_${user}_role" '%s' "${user}" ;
  done
}

# The runtime of the project in this folder, or of a new build (--runtime, else the workspace's setting, else DDEV).
# A core without the runtime layer has DDEV only.
function mantisbt_runtime() {
  if declare -f runtime_of > /dev/null ; then runtime_of "$@" ; else echo 'ddev' ; fi
}

# The address of the site in this folder (or of a new build named PROJECT_NAME, on DDEV); on another runtime the one
# the runtime gives it.
function mantisbt_url() {
  if [ "$(mantisbt_runtime)" != 'ddev' ] && declare -f rt_url > /dev/null ; then rt_url ; return ; fi
  echo "https://${1:-${PROJECT_NAME}}.ddev.site" ;
}

# Is this folder a MantisBT site of this plugin? On DDEV the builder leaves .ddev/config.mantisbt.yaml in it; on
# another runtime the project carries the plugin's claim.
function mantisbt_is_project() {
  local project_path="$1" ;
  [ -f "${project_path}/.ddev/config.mantisbt.yaml" ] && return 0 ;
  if declare -f rt_is_platform > /dev/null ; then rt_is_platform "${project_path}" mantisbt ; return $? ; fi
  return 1 ;
}

# Go to the project a tool was asked about, or say why not.
function mantisbt_enter_project() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}";
  if [ ! -d "${project_path}" ] ; then
    echo "No project ${PROJECT_NAME} in ${WORKSPACE_ROOT}/${doc_name}." ;
    return 1 ;
  fi
  if ! mantisbt_is_project "${project_path}" ; then
    echo "${doc_name}/${PROJECT_NAME} is not a MantisBT site of this plugin." ;
    return 1 ;
  fi
  mantisbt_refresh_files "${project_path}" || return 1 ;
  cd "${project_path}" || return 1 ;
}

# The site's copy of the plugin's script (mantisbt/mantisbt-site.php), brought up to the installed plugin's, so a
# plugin updated with --install reaches the sites built before it. The site's own values (mantisbt/env) stay.
function mantisbt_refresh_files() {
  local project_path="$1" from="${WORKSPACE_SCRIPTS}/plugins/mantisbt" ;
  [ -d "${project_path}/${MANTISBT_FILES}" ] || return 0 ;
  if [ -f "${from}/mantisbt-site.php" ] && ! cmp -s "${from}/mantisbt-site.php" "${project_path}/${MANTISBT_FILES}/mantisbt-site.php" ; then
    cp "${from}/mantisbt-site.php" "${project_path}/${MANTISBT_FILES}/mantisbt-site.php" || return 1 ;
  fi
}

# A value of the site's own values (mantisbt/env), never printed by the tools: MANTISBT_RELEASE.
function mantisbt_setting() {
  sed -n "s/^$1=\\(.*\\)\$/\\1/p" "${2:-.}/${MANTISBT_FILES}/env" 2>/dev/null | head -n 1 ;
}

# The free memory of this machine, in MB (what the kernel says is available).
function mantisbt_free_memory() {
  awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null ;
}

# MantisBT's release tarball, downloaded with retries into the project's mantisbt/ folder and checked against its
# SHA-256 before it is unpacked into web/: the default release's is in this file; another's comes from the .digests
# file MantisBT publishes beside its tarball (its 64-character line).
function mantisbt_download() {
  local project_path="$1" release="$2" sha="" tarball="mantisbt-${2}.tar.gz" ;
  local folder="${project_path}/${MANTISBT_FILES}" ;
  mkdir -p "${folder}" "${project_path}/${MANTISBT_DOCROOT}" || return 1 ;
  if [ "${release}" = "${MANTISBT_DEFAULT_RELEASE}" ] ; then
    sha="${MANTISBT_DEFAULT_SHA256}" ;
  else
    sha="$(curl -sSL --retry 5 --retry-all-errors --connect-timeout 20 "${MANTISBT_DOWNLOADS}/${release}/${tarball}.digests/download" 2>/dev/null \
      | sed -n "s/^\\([0-9a-f]\\{64\\}\\) [ *]${tarball}\$/\\1/p" | head -n 1)" ;
    if [ -z "${sha}" ] ; then
      echo "MantisBT ${release} has no SHA-256 beside its tarball at ${MANTISBT_DOWNLOADS}/${release}/: is it a release of MantisBT? Nothing was unpacked." ;
      return 1 ;
    fi
    echo "MantisBT ${release} is not the release this plugin pins: its SHA-256 is the one its .digests file gives." ;
  fi
  echo "Downloading MantisBT ${release} (${MANTISBT_DOWNLOADS}/${release}/${tarball}, about 30 MB)." ;
  curl -sSL --retry 5 --retry-all-errors --connect-timeout 20 -o "${folder}/${tarball}" "${MANTISBT_DOWNLOADS}/${release}/${tarball}/download" || {
    echo "MantisBT ${release} could not be downloaded." ; rm -f "${folder}/${tarball}" ; return 1 ;
  } ;
  if ! ( cd "${folder}" && printf '%s  %s\n' "${sha}" "${tarball}" | sha256sum -c --quiet - ) ; then
    echo "The tarball of MantisBT ${release} is not the one its SHA-256 says: it was not unpacked." ;
    rm -f "${folder}/${tarball}" ;
    return 1 ;
  fi
  tar -xzf "${folder}/${tarball}" -C "${project_path}/${MANTISBT_DOCROOT}" --strip-components=1 || return 1 ;
  rm -f "${folder}/${tarball}" ;
}

# Write the project's files: the plugin's script and, on DDEV, the claim (.ddev/config.mantisbt.yaml); on another
# runtime the plugin's claim.
function mantisbt_write_config() {
  local project_path="$1" release="$2" runtime="${3:-ddev}" ;
  local from="${WORKSPACE_SCRIPTS}/plugins/mantisbt" ;
  if [ ! -f "${from}/mantisbt-site.php" ] ; then
    echo "mantisbt-site.php is not in ${from}: install the plugin (plugins.sh --install mantisbt)." ;
    return 1 ;
  fi
  mkdir -p "${project_path}/${MANTISBT_FILES}" || return 1 ;
  cp "${from}/mantisbt-site.php" "${project_path}/${MANTISBT_FILES}/" || return 1 ;
  if [ "${runtime}" != 'ddev' ] ; then
    ( cd "${project_path}" && rt_claim mantisbt ) || return 1 ;
    return 0 ;
  fi
  cat > "${project_path}/.ddev/config.mantisbt.yaml" <<YAMLEOF
# MantisBT in this project: its code in ../${MANTISBT_DOCROOT}, the site's own values in ../${MANTISBT_FILES}/env.
# Written by the MantisBT builder of the workspace; build again rather than editing.
web_environment:
  - MANTISBT_RELEASE=${release}
YAMLEOF
}

# The site's own values (mantisbt/env, which only you can read): its release and its address. MantisBT keeps its
# database's values and its secret (crypto_master_salt) in its own config/config_inc.php.
function mantisbt_write_env() {
  local project_path="$1" release="$2" base_url="$3" ;
  ( umask 077 && cat > "${project_path}/${MANTISBT_FILES}/env" <<ENVEOF
# The values of this MantisBT site, made by the MantisBT builder of the workspace; never printed.
MANTISBT_RELEASE=${release}
MANTISBT_URL=${base_url}
ENVEOF
  ) ;
}

# Run a command line in the web container, where MantisBT is (/var/www/html/web); what is piped in reaches it.
function mantisbt_exec() {
  ddev exec "cd /var/www/html/${MANTISBT_DOCROOT} && ${1}" ;
}

# The answer of MantisBT's login page, asked in the web container: 200 once the site is up.
function mantisbt_probe() {
  ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' http://127.0.0.1/login_page.php" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 ;
}

# Wait until the site answers, in the project's folder: up to five minutes.
function mantisbt_wait() {
  local attempt code="" ;
  for attempt in $(seq 1 100) ; do
    code="$(mantisbt_probe)" ;
    [ "${code}" = '200' ] && return 0 ;
    sleep 3 ;
  done
  echo "MantisBT did not answer (its login page: ${code:-none}); the end of the web server's log:" ;
  ddev logs --tail 40 < /dev/null 2>/dev/null ;
  return 1 ;
}

# Run verbs of mantisbt-site.php (admin, project, accounts, token, sample, cancel, counts) with MantisBT's own code in
# the web container. A payload (accounts, passwords) travels on the input, never on a command line.
function mantisbt_site() {
  mantisbt_exec "MANTISBT_ROOT=/var/www/html/${MANTISBT_DOCROOT} php /var/www/html/${MANTISBT_FILES}/mantisbt-site.php $*" ;
}

# The release the site runs, as MantisBT's own constant says it (core/constant_inc.php, in the project's web/).
function mantisbt_version() {
  sed -n "s/^define( 'MANTIS_VERSION', '\([^']*\)' );.*/\1/p" \
    "${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}/${MANTISBT_DOCROOT}/core/constant_inc.php" 2>/dev/null | head -n 1 ;
}

# MantisBT's own installer (admin/install.php, as its CI runs it): the schema in the project's database, then
# config/config_inc.php with the database's values. The site's address goes into it after, sign-up is turned off, its
# mail is the site's, and admin/ is removed: an installed site needs it no more, and MantisBT warns while it is there.
function mantisbt_install() {
  local base_url="$1" ;
  local query='install=2&db_type=mysqli&hostname=db&database_name=db&db_username=db&db_password=db&admin_username=db&admin_password=db&timezone=UTC&path=' ;
  if ! mantisbt_exec "curl -s -m 300 --data '${query}' http://127.0.0.1/admin/install.php" < /dev/null 2>/dev/null | grep -q 'Installation Complete' ; then
    echo "MantisBT's installer did not complete: open ${base_url%/}/admin/install.php to see what it says." ;
    return 1 ;
  fi
  [ -f "${MANTISBT_DOCROOT}/config/config_inc.php" ] || { echo "MantisBT's installer wrote no config/config_inc.php." ; return 1 ; } ;
  cat >> "${MANTISBT_DOCROOT}/config/config_inc.php" <<PHPEOF

# Written by the MantisBT builder of the Webship Workspace: the site's address (MantisBT builds its links from it),
# no sign-up (an administrator makes the accounts), and example addresses for its mail, which the project's mail
# catcher takes.
\$g_path = '${base_url%/}/';
\$g_allow_signup = OFF;
\$g_webmaster_email = 'webmaster@example.com';
\$g_from_email = 'mantisbt@example.com';
\$g_return_path_email = 'mantisbt@example.com';
PHPEOF
  rm -rf "${MANTISBT_DOCROOT:?}/admin" ;
  [ ! -e "${MANTISBT_DOCROOT}/admin" ] || { echo "MantisBT's admin/ folder could not be removed." ; return 1 ; } ;
}

# The JSON of an account, or of the workspace account, for mantisbt-site.php: built in Python from the environment,
# so a password never reaches a command line.
function mantisbt_json_admin() {
  MANTISBT_NAME="$1" MANTISBT_PASSWORD="$2" MANTISBT_MAIL="$3" MANTISBT_REALNAME="$4" python3 -c '
import json, os
print(json.dumps({"name": os.environ["MANTISBT_NAME"], "password": os.environ["MANTISBT_PASSWORD"],
      "email": os.environ["MANTISBT_MAIL"], "realname": os.environ["MANTISBT_REALNAME"]}))' ;
}

# The default accounts (set_mantisbt_users) as the JSON of the accounts verb: rows travel in MANTISBT_ROWS.
function mantisbt_json_accounts() {
  local user user_name user_mail user_password user_fullname user_role rows="" ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail"; user_password="user_${user}_password";
    user_fullname="user_${user}_fullname"; user_role="user_${user}_role";
    rows="${rows}${!user_name}"$'\x1f'"${!user_mail}"$'\x1f'"${!user_password}"$'\x1f'"${!user_fullname}"$'\x1f'"${!user_role}"$'\x1e' ;
  done
  MANTISBT_ROWS="${rows}" MANTISBT_PROJECT="${MANTISBT_PROJECT_NAME}" python3 -c '
import json, os
accounts = []
for line in os.environ["MANTISBT_ROWS"].split("\x1e"):
    if line:
        name, mail, password, realname, access = line.split("\x1f")
        accounts.append({"name": name, "email": mail, "password": password, "realname": realname, "access": access})
print(json.dumps({"project": os.environ["MANTISBT_PROJECT"], "accounts": accounts}))' ;
}

# The sample project: its categories and versions (1.0 released, 1.1 to come), as the project verb takes them.
function mantisbt_json_project() {
  MANTISBT_PROJECT="${MANTISBT_PROJECT_NAME}" python3 -c '
import json, os
print(json.dumps({"name": os.environ["MANTISBT_PROJECT"], "description": "The project the scenarios report and work on.",
      "categories": ["Interface", "Back end"],
      "versions": [{"name": "1.0", "released": True, "description": "The first release."},
                   {"name": "1.1", "released": False, "description": "The next release."}]}))' ;
}

# The sample issues: reported by the default accounts, some with notes, one attachment, one relationship and tags, at
# several points of MantisBT's workflow (new, acknowledged, assigned, resolved and fixed in 1.0, closed).
function mantisbt_json_sample() {
  MANTISBT_PROJECT="${MANTISBT_PROJECT_NAME}" python3 -c '
import json, os
issues = [
    {"summary": "The login page does not keep the username", "description": "After a wrong password the username field is empty again.",
     "reporter": "reporter", "category": "Interface", "severity": "minor", "priority": "normal", "tags": ["login"],
     "notes": [{"author": "developer", "text": "Reproduced: the redirect clears the field."}],
     "handler": "developer", "status": "assigned", "target_version": "1.1"},
    {"summary": "Exported reports have no date", "description": "The CSV export of the issue list has no column for the date submitted.",
     "reporter": "updater", "category": "Back end", "severity": "feature", "priority": "low", "tags": ["export"],
     "status": "acknowledged"},
    {"summary": "Attachments larger than 2 MB fail", "description": "An upload of a 3 MB file ends with an error page.",
     "reporter": "reporter", "category": "Back end", "severity": "major", "priority": "high",
     "file": {"name": "upload-error.txt", "content": "The upload stopped at 2 MB.\n"},
     "notes": [{"author": "developer", "text": "Fixed with a larger upload limit."}, {"author": "reporter", "text": "Confirmed: a 3 MB file goes through now."}],
     "handler": "developer", "status": "resolved", "resolution": "fixed", "fixed_in_version": "1.0", "target_version": "1.0"},
    {"summary": "The upload error page has no way back", "description": "The error page after a failed upload has no link back to the issue.",
     "reporter": "manager", "category": "Interface", "severity": "minor", "priority": "normal", "related_to": 2,
     "handler": "developer", "status": "closed", "resolution": "fixed", "fixed_in_version": "1.0", "target_version": "1.0"},
    {"summary": "A typo in the welcome mail", "description": "The welcome mail says \"Welcom\".",
     "reporter": "reporter", "category": "General", "severity": "text", "priority": "low"},
]
print(json.dumps({"project": os.environ["MANTISBT_PROJECT"], "issues": issues}))' ;
}

# Build a MantisBT site from nothing: the project and MantisBT; with --install the workspace account in the place of
# MantisBT's own administrator; with --add-users the default accounts on their access levels in the sample project;
# with --sample-content its issues, notes, an attachment, a relationship and tags.
function mantisbt_build() {
  trim_project_name ;
  local release="${MANTISBT_VERSION:-${site_mantisbt_release:-${MANTISBT_DEFAULT_RELEASE}}}" ;
  release="${release#v}" ;
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  local runtime ; runtime="$(cd "${WORKSPACE_ROOT}/${doc_name}" && mantisbt_runtime)" ;

  case "${runtime}" in
    ddev|docker|podman|kubernetes) ;;
    *) echo "MantisBT builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed." ; exit 1 ;;
  esac
  if [ "${runtime}" != 'ddev' ] && ! declare -f rt_claim > /dev/null ; then
    echo "--runtime ${runtime} needs a Webship Workspace whose runtimes know a platform's projects (rt_claim): update the workspace, or build on DDEV. Nothing was changed." ;
    exit 1 ;
  fi
  if ! [[ "${release}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ; then
    echo "--release takes a release of MantisBT (2.29.0), not ${release}. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${ADD_USERS}" == 'yes' ] && [ "${INSTALL}" != 'yes' ] ; then
    echo "--add-users needs --install: the default accounts go into the site --install sets up." ;
    exit 1 ;
  fi
  if [ "${SAMPLE_CONTENT}" == 'yes' ] && [ "${ADD_USERS}" != 'yes' ] ; then
    echo "--sample-content needs --add-users: the sample issues are reported by the default accounts." ;
    exit 1 ;
  fi
  if [ ${#PROJECT_NAME} -gt 40 ] || ! [[ "${PROJECT_NAME}" =~ ^[a-z0-9][a-z0-9-]*$ ]] ; then
    echo "The project name ${PROJECT_NAME} must be small letters, digits and dashes (its address and its containers take it). Nothing was changed." ;
    exit 1 ;
  fi
  local free ; free="$(mantisbt_free_memory)" ;
  if [ -n "${free}" ] && [ "${free}" -lt "${MANTISBT_MEMORY_MB}" ] ; then
    echo "MantisBT needs about ${MANTISBT_MEMORY_MB} MB of free memory (Apache and PHP, and MariaDB); this machine has ${free} MB available now. Stop a site you do not need, then build again. Nothing was changed." ;
    exit 1 ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name} || exit 1 ;

  # A project of the same name goes first, with its containers and its volumes (MantisBT's database, its attachments).
  drop_database ;
  rm -rf "${PROJECT_NAME:?}" ;
  mkdir -p "${PROJECT_NAME}" ;
  cd "${project_path}" || exit 1 ;

  mantisbt_download "${project_path}" "${release}" || exit 1 ;
  if [ "${runtime}" = 'ddev' ] ; then
    ddev config --project-type=php --docroot=${MANTISBT_DOCROOT} --php-version=${MANTISBT_PHP} --webserver-type=apache-fpm \
      --project-name=${PROJECT_NAME} --database=${MANTISBT_DATABASE} --nodejs-version=$(ddev_nodejs_version) < /dev/null || exit 1 ;
  else
    # The runtime's own project: Docker Compose, Podman or Kubernetes, through the runtime layer: its php stack.
    ddev config --project-type=php --docroot=${MANTISBT_DOCROOT} --php-version=${MANTISBT_PHP} --project-name=${PROJECT_NAME} \
      --database=${MANTISBT_DATABASE} --auto < /dev/null || exit 1 ;
  fi
  mantisbt_write_config "${project_path}" "${release}" "${runtime}" || exit 1 ;
  # The address once the runtime has given the project its port.
  local base_url ; base_url="$(mantisbt_url)" ;
  mantisbt_write_env "${project_path}" "${release}" "${base_url}" || exit 1 ;

  echo "Starting the project and MantisBT ${release} on PHP ${MANTISBT_PHP} and $(echo "${MANTISBT_DATABASE}" | sed 's/^mariadb:/MariaDB /')." ;
  ddev_up start -y < /dev/null || exit 1 ;
  echo "Running MantisBT's installer (admin/install.php), as MantisBT's own CI does." ;
  mantisbt_install "${base_url}" || exit 1 ;
  mantisbt_wait || exit 1 ;

  if [ "${INSTALL}" == 'yes' ] ; then
    echo "Setting MantisBT up: the workspace account in the place of the administrator its installer starts with (administrator, password root)." ;
    mantisbt_json_admin "${account_name}" "${account_pass}" "${account_mail:-${account_name}@example.org}" "${account_name^} Workspace" \
      | mantisbt_site admin || { echo "MantisBT could not be set up." ; exit 1 ; } ;
    mantisbt_json_project | mantisbt_site project || { echo "The sample project could not be made." ; exit 1 ; } ;
    if [ "${ADD_USERS}" == 'yes' ] ; then
      set_mantisbt_users ;
      add_mantisbt_users || exit 1 ;
      cd "${project_path}" || exit 1 ;
      if [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
        echo "Adding the sample content: the issues of ${MANTISBT_PROJECT_NAME}, with notes, an attachment, a relationship and tags." ;
        mantisbt_json_sample | mantisbt_site sample || exit 1 ;
      fi
      users=() ;
    fi
    echo "${doc_name} ${PROJECT_NAME} has been installed: MantisBT $(mantisbt_version).";
    echo "The site: ${base_url}" ;
    echo "The workspace account logs in as ${account_name}, the site's administrator; sign-up is off: an administrator makes the accounts." ;
  else
    echo "${doc_name} ${PROJECT_NAME} is ready at ${base_url}: MantisBT's own administrator is there (administrator, password root)." ;
    echo "Build it again with --install (and --add-users) for the workspace account in its place and the default accounts.";
  fi

  if [ "${LAUNCH}" == 'yes' ] ; then
    ddev launch ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name};
}

# Make the default accounts, or give them back their names, passwords and access levels, each a member of the sample
# project at its level. The list is loaded by the caller (set_mantisbt_users): the core's add_users, the builder, the
# tool.
function add_mantisbt_users() {
  mantisbt_enter_project || return 1 ;
  local user user_name user_mail user_password user_role ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_role="user_${user}_role";
    echo " ---------------------------------------------------------------- ";
    echo "      User name: ${!user_name}";
    echo "      User mail: ${!user_mail}";
    echo "  User password: ${!user_password}";
    echo "      User role: ${!user_role} of ${MANTISBT_PROJECT_NAME}";
    echo " ================================================================= ";
  done
  mantisbt_json_project | mantisbt_site project > /dev/null \
    && mantisbt_json_accounts | mantisbt_site accounts > /dev/null ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Keep the default accounts from logging in (their work stays), never the workspace account.
function cancel_mantisbt_users() {
  mantisbt_enter_project || return 1 ;
  local user user_name user_mail names=() ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_mail="user_${user}_mail";
    echo " ---------------------------------------------------------------- ";
    echo "      User name: ${!user_name}";
    echo "      User mail: ${!user_mail}";
    echo " ================================================================= ";
    names+=("${!user_name}") ;
  done
  python3 -c 'import json, sys; print(json.dumps({"accounts": sys.argv[1:]}))' "${names[@]}" | mantisbt_site cancel ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Point the dashboard's MantisBT (core/config/plugin.mantisbt.settings.yml) at this site, as an account of it: a new
# API token of that account (made by MantisBT's own code in the web container, in the place of its earlier one of the
# same name) goes into the settings file, which only you can read, never on a screen or in a log; with it the
# account's username and the site's address, and the sample project as the default one when none was set.
function mantisbt_connect() {
  local login="$1" settings="${WORKSPACE_CONFIG}/plugin.mantisbt.settings.yml" out token url ;
  if ! [[ "${login}" =~ ^[A-Za-z0-9._@-]+$ ]] ; then echo "--connect takes the username of an account of the site." ; return 1 ; fi
  if [ ! -f "${settings}" ] ; then echo "No ${settings}: install the plugin first (plugins.sh --install mantisbt)." ; return 1 ; fi
  out="$(python3 -c 'import json, sys; print(json.dumps({"user": sys.argv[1], "name": "Webship Workspace"}))' "${login}" | mantisbt_site token 2>/dev/null)" ;
  token="$(printf '%s\n' "${out}" | tr -d '\r' | grep -E '^[A-Za-z0-9_-]{32}$' | tail -n 1)" ;
  out='' ;
  if [ -z "${token}" ] ; then echo "No token could be made for ${login} (is it an active account of the site?)." ; return 1 ; fi
  url="$(mantisbt_url)" ;
  MANTISBT_NEW_TOKEN="${token}" python3 - "${settings}" "${url}" "${login}" "${MANTISBT_PROJECT_NAME}" <<'PYEOF' || return 1
import os, re, sys
path, url, login, scope = sys.argv[1:5]
token = os.environ['MANTISBT_NEW_TOKEN']
text = open(path).read()
def put(text, key, value):
    line = '%s: %s' % (key, value)
    if re.search(r'^%s:.*$' % key, text, re.M):
        return re.sub(r'^%s:.*$' % key, lambda m: line, text, count=1, flags=re.M)
    return text.rstrip('\n') + '\n' + line + '\n'
text = put(text, 'url', url)
text = put(text, 'username', login)
text = put(text, 'token', token)
if not re.search(r'^default_scope:[ \t]*[^ \t\n"]', text, re.M) and not re.search(r'^default_scope:[ \t]*"[^"]', text, re.M):
    text = put(text, 'default_scope', '"%s"' % scope)
fd = os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f:
    f.write(text)
os.replace(path + '.new', path)
PYEOF
  token='' ;
  echo "The dashboard reads the issues of ${url} as ${login} now: a new API token of that account is in ${settings} (not shown here, its earlier one replaced), and ${MANTISBT_PROJECT_NAME} is the default project." ;
}

# What cmd-tools-mantisbt-cli.sh does: the first of --add-users, --cancel-users, --sample-content, --tidy, --connect
# that was asked for; with none of them, what the site is, its accounts and its counts.
function mantisbt_cli_tool() {
  trim_project_name ;
  mantisbt_enter_project || exit 1 ;

  [ "$(mantisbt_probe)" = '200' ] || ddev start -y < /dev/null || exit 1 ;
  mantisbt_wait > /dev/null || { echo "MantisBT of ${PROJECT_NAME} does not answer; start it again (ddev restart in ${doc_name}/${PROJECT_NAME})." ; exit 1 ; } ;

  set_mantisbt_users ;
  if [ "${ADD_USERS}" == 'yes' ] ; then
    add_mantisbt_users ;
  elif [ "${CANCEL_USERS}" == 'yes' ] ; then
    cancel_mantisbt_users ;
  elif [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
    mantisbt_json_sample | mantisbt_site sample ;
  elif [ "${TIDY}" == 'yes' ] ; then
    # What a test run that was stopped half way left: its issues ("Webship test …"), with their notes and files.
    echo '{}' | mantisbt_site tidy ;
  elif [ "${CONNECT}" != '_none_' ] ; then
    mantisbt_connect "${CONNECT}" ;
  else
    echo "${doc_name}/${PROJECT_NAME}: MantisBT $(mantisbt_version)" ;
    echo "  the site:  $(mantisbt_url)" ;
    echo "  its counts: $(echo '{}' | mantisbt_site counts 2>/dev/null | tr -d '\r' | tail -n 1)" ;
    echo "" ;
    echo '{}' | mantisbt_site list ;
  fi
  cd ${WORKSPACE_ROOT}/${doc_name};
}

# The step pack in the testing stack of a MantisBT site. The core's testing_configure calls this in the project
# folder once webship-js is scaffolded and before the dependencies are installed; for a project that is not one of
# this plugin's it changes nothing.
#
# It adds the pack to package.json, lists its step definitions in cucumber.js after webship-js's own, gives cucumber.js
# the tags that keep the pack's assertions that must fail out of a normal run, the account that prepares and removes
# test content (manager), the project the steps work in when they name none, and the users registry of the default
# accounts (a handle a scenario reads, mapped to an account; never the workspace account), and writes a first feature
# when the project has none of its own. Every part is skipped when it is already there, so a second run adds what the
# first missed and never resets a suite.
function testing_configure_mantisbt() {
  local project_path="$1";
  mantisbt_is_project "${project_path}" || return 0 ;
  if [ ! -f "${project_path}/cucumber.js" ] || [ ! -f "${project_path}/package.json" ] ; then
    echo "  MantisBT: cucumber.js is not here yet — run the testing setup again once webship-js is scaffolded." ;
    return 1 ;
  fi

  echo "Adding the MantisBT step pack (${MANTISBT_STEPS_PACKAGE} ${MANTISBT_STEPS_VERSION}).";
  set_mantisbt_users ;
  # MantisBT logs in with the username, and shows the person's real name.
  local registry="" user user_name user_password user_fullname ;
  for user in "${users[@]}" ; do
    user_name="user_${user}_name"; user_password="user_${user}_password"; user_fullname="user_${user}_fullname";
    registry="${registry}${user}|${!user_name}|${!user_password}|${!user_fullname}"$'\n' ;
  done

  local address ;
  address="$(cd "${project_path}" && mantisbt_url "$(sed -n 's/^name:[[:space:]]*"\{0,1\}\([A-Za-z0-9._-]*\)"\{0,1\}[[:space:]]*$/\1/p' .ddev/config.yaml 2>/dev/null | head -n 1)")" ;

  python3 - "${project_path}" "${MANTISBT_STEPS_PACKAGE}" "${MANTISBT_STEPS_VERSION}" 'MANTISBT' "${registry}" "${address}" "${MANTISBT_PROJECT_NAME}" <<'PYEOF' || return 1
import json, re, sys

project, pack, version, prefix, registry, address, sample = sys.argv[1:8]

# package.json: the pack as a dev dependency, at the release line this plugin was proven on.
pkg_file = project + '/package.json'
pkg = json.load(open(pkg_file))
if pack not in pkg.get('dependencies', {}) and pack not in pkg.get('devDependencies', {}):
    pkg.setdefault('devDependencies', {})[pack] = version
    open(pkg_file, 'w').write(json.dumps(pkg, indent=4) + '\n')
    print('  package.json: %s %s' % (pack, version))

cucumber_file = project + '/cucumber.js'
src = open(cucumber_file).read()
before = src

if ('node_modules/%s/' % pack) not in src:
    line = "'node_modules/%s/tests/step-definitions/**/*.js'," % pack
    core = re.search(r"^([ \t]*)'node_modules/webship-js/tests/step-definitions/[^']*',.*$", src, re.M)
    opening = re.search(r"^([ \t]*)require:[ \t]*\[[ \t]*$", src, re.M)
    if core:
        src = src[:core.end()] + '\n' + core.group(1) + line + src[core.end():]
    elif opening:
        src = src[:opening.end()] + '\n' + opening.group(1) + '  ' + line + src[opening.end():]
    else:
        sys.exit("  cucumber.js has no require list this can add to. Add this line to it:\n    " + line)
    print('  cucumber.js: the step definitions of %s' % pack)

if not re.search(r"^[ \t]*tags:", src, re.M):
    default = re.search(r"^([ \t]*)default:[ \t]*\{[ \t]*$", src, re.M)
    if default:
        pad = default.group(1) + '  '
        block = [
            pad + "// The pack's assertions that must fail are no part of a normal run.",
            pad + "tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',",
        ]
        src = src[:default.end()] + '\n' + '\n'.join(block) + src[default.end():]
        print('  cucumber.js: the tags that keep the assertions that must fail out of a normal run')

world = re.search(r"^([ \t]*)worldParameters:[ \t]*\{[ \t]*$", src, re.M)
if not world:
    sys.exit("  cucumber.js has no worldParameters block to add the users registry to.")
pad = world.group(1) + '  '
additions = []
if not re.search(r"^[ \t]*manager:", src, re.M):
    additions += [
        pad + "// The account that prepares and removes test content through the site's API: the manager of the project.",
        pad + "manager: process.env.MANAGER || 'manager',",
    ]
if not re.search(r"^[ \t]*project:", src, re.M):
    additions += [
        pad + "// The project the steps work in when they name none (its name).",
        pad + "project: process.env.PROJECT || '%s'," % sample,
    ]
if not re.search(r"^[ \t]*users:[ \t]*\{", src, re.M):
    rows = [r.split('|') for r in registry.splitlines() if r.strip()]
    additions += [
        pad + "// The users registry: a handle a scenario reads, mapped to an account of the site (the default accounts:",
        pad + "// cmd-tools-mantisbt-cli.sh --add-users). Override one with %s_<HANDLE>_USER and %s_<HANDLE>_PASSWORD." % (prefix, prefix),
        pad + "users: {",
    ]
    for handle, login, password, display in rows:
        env = '%s_%s' % (prefix, handle.upper())
        additions.append(pad + "  %s: { username: process.env.%s_USER || '%s', password: process.env.%s_PASSWORD || '%s', name: '%s' }," % (handle, env, login, env, password, display))
    additions.append(pad + "},")
    print('  cucumber.js: the users registry (%s)' % ', '.join(r[0] for r in rows))
if additions:
    src = src[:world.end()] + '\n' + '\n'.join(additions) + src[world.end():]
    print('  cucumber.js: the managing account and the project of the steps')

# The address the suite opens when LAUNCH_URL is not set: the placeholder of the scaffold becomes the site's.
placeholder = "process.env.LAUNCH_URL || 'http://localhost:8080'"
if placeholder in src:
    src = src.replace(placeholder, "process.env.LAUNCH_URL || '%s'" % address)
    print('  cucumber.js: the address of the site (%s)' % address)

if src != before:
    open(cucumber_file, 'w').write(src)
PYEOF

  # A first feature, when the project has none for the site yet.
  local feature="${WORKSPACE_SCRIPTS}/plugins/mantisbt/site.feature" ;
  if [ -f "${feature}" ] && [ ! -f "${project_path}/tests/features/site.feature" ] ; then
    mkdir -p "${project_path}/tests/features" && cp "${feature}" "${project_path}/tests/features/site.feature" \
      && echo "  tests/features/site.feature: a first feature for the issues of the sample project" ;
  fi

  # The scenarios log in as the default accounts and read the sample project: make sure the site has them, once it
  # answers again (installing the testing stack may restart the project). Each part says when it did not work, and each
  # runs in the project (add_mantisbt_users ends in the folder).
  if ! ( cd "${project_path}" && mantisbt_wait > /dev/null 2>&1 ) ; then
    echo "  MantisBT does not answer: is the site running (ddev start in ${project_path})? The default accounts and the sample content were not checked." ;
  elif ! ( cd "${project_path}" && add_mantisbt_users > /dev/null 2>&1 ) ; then
    echo "  The default accounts could not be written (bash cmd-tools-mantisbt-cli.sh <site> --add-users says why)." ;
  elif ! ( cd "${project_path}" && mantisbt_json_sample | mantisbt_site sample > /dev/null 2>&1 ) ; then
    echo "  The sample content could not be written (bash cmd-tools-mantisbt-cli.sh <site> --sample-content says why)." ;
  else
    echo "  the default accounts and the sample content are on the site (${users[*]})" ;
  fi
}
