#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the project: its folder, its project in containers and its host name.')
parser.add_argument('--runtime',
                    dest='RUNTIME',
                    default="_none_",
                    choices=['ddev', 'docker', 'podman', 'kubernetes'],
                    help='The container runtime to build on: ddev (the default), docker (Docker Compose), podman or kubernetes. MantisBT is not proven on Lando or Docksal yet.')
parser.add_argument('-i', '--install',
                    action='store_true',
                    default=False,
                    help='Set MantisBT up with the workspace account in the place of the administrator its installer starts with (administrator, password root), so no default password is left, and the project Webship site with its categories and versions.')
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help='With --install, add the default accounts, one on each of MantisBT\'s access levels below the administrator\'s (manager, developer, updater, reporter, viewer), each a member of Webship site at that level: the ones the test scenarios log in as.')
parser.add_argument('-s', '--sample-content',
                    action='store_true',
                    default=False,
                    help='With --install and --add-users, add the sample content the step pack and the tracker are tested on: the issues of Webship site at several points of its workflow, with notes, an attachment, a relationship and tags.')
parser.add_argument('-v', '--release',
                    dest='MANTISBT_VERSION',
                    default="",
                    help='The release of MantisBT (its tarball from mantis-stable on SourceForge, its SHA-256 checked): 2.29.0 by default. Example: --release 2.29.0')
parser.add_argument('-l', '--launch',
                    action='store_true',
                    default=False,
                    help='Open the site in a browser when it is ready.')
ARGEOF
