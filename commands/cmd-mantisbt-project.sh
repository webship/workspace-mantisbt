#!/usr/bin/env bash

# workspace-name: MantisBT (issue tracker)

# Installed by the MantisBT plugin (plugins.sh --install mantisbt); __WORKSPACE__ is the workspace it was installed into.
#
# Build a MantisBT site in containers on the Workspace's php stack (Apache, PHP and MariaDB), from MantisBT's release
# tarball: on DDEV at https://<name>.ddev.site. With --install the workspace account takes the place of the
# administrator MantisBT's installer starts with, and the project Webship site is made; with --add-users the default
# accounts are members of it on MantisBT's access levels; with --sample-content its issues, with notes, an attachment,
# a relationship and tags.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

# Distribution.
distribution_name="mantisbt";
distribution_title="MantisBT";

ARGPARSE_DESCRIPTION="Build a ${distribution_title} site in __WORKSPACE__"
# The args file comes with the plugin: core/scripts/plugins/mantisbt/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/mantisbt/args/arg-mantisbt.sh || exit 1 ;

shift $#;

mantisbt_build ;
