<?php
# Written by the Webship Workspace's MantisBT plugin (webship/workspace-mantisbt): the site's accounts, its API token,
# its sample project and content, through MantisBT's own commands and functions, in the web container on PHP's
# command line:
#   php mantisbt-site.php <verb> < <JSON on its input>
#
#   admin     {"name", "password", "email", "realname"}: the installer's administrator becomes the Workspace's account
#             in its place, with these values
#   project   {"name", "description", "categories": [...], "versions": [{"name", "released", "description"}]}: the
#             project, its categories and its versions, made when they are not there
#   accounts  {"project", "accounts": [{"name", "password", "email", "realname", "access"}]}: each account made, or
#             brought back to these values, enabled and unlocked (its failed logins back to zero), and a member of the
#             project at its access level
#   token     {"user", "name"}: a new API token of the user under that name (one of the same name goes first), printed
#   sample    {"project", "issues": [...]}: the sample issues, once (see sample() below)
#   cancel    {"accounts": [...]}: the accounts kept from logging in (disabled); nothing else changes
#   counts    {}: the site's issues, notes, attachments, relationships, tags, the issues' tags, accounts and
#             projects, as JSON
#   list      {}: the accounts (access level, enabled or not) and the projects with their issues
#   tidy      {}: what a test run stopped half way left: its issues ("Webship test …"), deleted with MantisBT's own
#             code (their notes, files, relationships and history go with them), and the tags a test made ("webship-test…",
#             "Webship test…") that no issue has
#
# What it reads, accounts and their passwords, comes on its input, never on a command line. MantisBT's own checks
# apply: an error of MantisBT's ends the verb with its message and the exit code 1.
if( php_sapi_name() != 'cli' ) {
	echo "mantisbt-site.php runs on PHP's command line only.\n";
	exit( 1 );
}
$g_bypass_headers = 1;
require_once( ( getenv( 'MANTISBT_ROOT' ) ?: '/var/www/html/web' ) . '/core.php' );
foreach( array( 'api_token_api.php', 'authentication_api.php', 'bug_api.php', 'bugnote_api.php', 'category_api.php',
		'config_api.php', 'database_api.php', 'email_api.php', 'file_api.php', 'project_api.php', 'relationship_api.php',
		'tag_api.php', 'user_api.php', 'version_api.php' ) as $t_api ) {
	require_api( $t_api );
}

function site_fail( $p_message ) {
	fwrite( STDERR, 'mantisbt-site.php: ' . $p_message . "\n" );
	exit( 1 );
}

# The value of an access level by its name (viewer, reporter, updater, developer, manager, administrator).
function site_access( $p_name ) {
	$t_value = MantisEnum::getValue( config_get( 'access_levels_enum_string' ), $p_name );
	if( $t_value === false || $t_value === null ) {
		site_fail( "no access level named '$p_name'" );
	}
	return (int)$t_value;
}

# The installer's administrator: the first account with the administrator's access level.
function site_admin_id() {
	$t_result = db_query( 'SELECT id FROM {user} WHERE access_level=' . db_param() . ' ORDER BY id', array( ADMINISTRATOR ), 1 );
	$t_id = db_result( $t_result );
	if( !$t_id ) {
		site_fail( 'no administrator account' );
	}
	return (int)$t_id;
}

# Run as an account: MantisBT's commands check what the current user may do.
function site_login( $p_user_id ) {
	if( !auth_attempt_script_login( user_get_username( $p_user_id ) ) ) {
		site_fail( 'could not act as ' . user_get_username( $p_user_id ) );
	}
}

function site_project_id( $p_name ) {
	$t_id = project_get_id_by_name( $p_name, false );
	if( !$t_id ) {
		site_fail( "no project named '$p_name'" );
	}
	return (int)$t_id;
}

# An address MantisBT takes for an account: one of its list of disposable domains (example.com is on it) or one that is
# no address becomes <name>@example.org, and the script says so.
function site_mail( $p_email, $p_name ) {
	if( email_is_valid( $p_email ) && !email_is_disposable( $p_email ) ) {
		return $p_email;
	}
	$t_mail = $p_name . '@example.org';
	echo 'MantisBT takes no account at ', $p_email, ' (a domain of its list of disposable ones, or no address): ', $p_name, ' is at ', $t_mail, ".\n";
	return $t_mail;
}

function admin( array $p_in ) {
	$t_id = site_admin_id();
	if( user_get_username( $t_id ) !== $p_in['name'] ) {
		user_set_name( $t_id, $p_in['name'] );
	}
	user_set_password( $t_id, $p_in['password'], true );
	user_set_email( $t_id, site_mail( $p_in['email'], $p_in['name'] ) );
	user_set_realname( $t_id, $p_in['realname'] );
	echo 'The administrator is ', $p_in['name'], ".\n";
}

function project( array $p_in ) {
	site_login( site_admin_id() );
	$t_id = project_get_id_by_name( $p_in['name'], false );
	if( !$t_id ) {
		$t_id = project_create( $p_in['name'], $p_in['description'] ?? '', 10 /* development */, VS_PUBLIC, '', true, true );
	}
	foreach( $p_in['categories'] ?? array() as $t_category ) {
		if( !category_get_id_by_name( $t_category, $t_id, false ) ) {
			category_add( $t_id, $t_category );
		}
	}
	foreach( $p_in['versions'] ?? array() as $t_version ) {
		if( version_get_id( $t_version['name'], $t_id ) === false ) {
			version_add( $t_id, $t_version['name'], !empty( $t_version['released'] ) ? VERSION_RELEASED : VERSION_FUTURE,
				$t_version['description'] ?? '' );
		}
	}
	echo 'The project ', $p_in['name'], ' is #', $t_id, ".\n";
}

function accounts( array $p_in ) {
	$t_project_id = isset( $p_in['project'] ) ? site_project_id( $p_in['project'] ) : 0;
	foreach( $p_in['accounts'] ?? array() as $t_account ) {
		$t_level = site_access( $t_account['access'] );
		$t_id = user_get_id_by_name( $t_account['name'] );
		if( !$t_id ) {
			user_create( $t_account['name'], $t_account['password'], site_mail( $t_account['email'], $t_account['name'] ), $t_level, false, true,
				$t_account['realname'] );
			$t_id = user_get_id_by_name( $t_account['name'] );
		} else {
			user_set_password( $t_id, $t_account['password'] );
			user_set_email( $t_id, site_mail( $t_account['email'], $t_account['name'] ) );
			user_set_realname( $t_id, $t_account['realname'] );
			user_set_field( $t_id, 'access_level', $t_level );
			user_set_field( $t_id, 'enabled', 1 );
			# MantisBT locks an account after max_failed_login_count failed logins in a row; a new password does not
			# unlock it.
			user_reset_failed_login_count_to_zero( $t_id );
		}
		if( $t_project_id ) {
			if( project_get_local_user_access_level( $t_project_id, $t_id ) === false ) {
				project_add_user( $t_project_id, $t_id, $t_level );
			} else {
				project_set_user_access( $t_project_id, $t_id, $t_level );
			}
		}
		echo $t_account['name'], ' (', $t_account['access'], ")\n";
	}
}

function token( array $p_in ) {
	$t_id = user_get_id_by_name( $p_in['user'] );
	if( !$t_id ) {
		site_fail( "no account named '{$p_in['user']}'" );
	}
	foreach( api_token_get_all( $t_id ) as $t_token ) {
		if( $t_token['name'] === $p_in['name'] ) {
			api_token_revoke( $t_token['id'], $t_id );
		}
	}
	echo api_token_create( $p_in['name'], $t_id ), "\n";
}

function cancel( array $p_in ) {
	foreach( $p_in['accounts'] ?? array() as $t_name ) {
		$t_id = user_get_id_by_name( $t_name );
		if( $t_id ) {
			user_set_field( $t_id, 'enabled', 0 );
			echo $t_name, " can no longer log in.\n";
		}
	}
}

# The sample issues, once: each {"summary", "description", "reporter", "category", "severity", "priority",
# "handler", "status", "resolution", "target_version", "fixed_in_version", "tags": [...], "notes": [{"author", "text"}],
# "file": {"name", "content"}, "related_to": <index of an earlier issue>}, reported by its reporter.
function sample( array $p_in ) {
	$t_project_id = site_project_id( $p_in['project'] );
	if( (int)db_result( db_query( 'SELECT COUNT(*) FROM {bug} WHERE project_id=' . db_param(), array( $t_project_id ) ) ) > 0 ) {
		echo "The sample issues are there already.\n";
		return;
	}
	$t_ids = array();
	foreach( $p_in['issues'] ?? array() as $t_issue ) {
		site_login( user_get_id_by_name( $t_issue['reporter'] ) );
		$t_payload = array(
			'summary' => $t_issue['summary'],
			'description' => $t_issue['description'],
			'project' => array( 'id' => $t_project_id ),
			'category' => array( 'name' => $t_issue['category'] ?? 'General' ),
		);
		foreach( array( 'severity', 'priority' ) as $t_field ) {
			if( isset( $t_issue[$t_field] ) ) {
				$t_payload[$t_field] = array( 'name' => $t_issue[$t_field] );
			}
		}
		if( isset( $t_issue['tags'] ) ) {
			$t_payload['tags'] = array_map( function( $p_tag ) { return array( 'name' => $p_tag ); }, $t_issue['tags'] );
		}
		$t_command = new IssueAddCommand( array( 'payload' => array( 'issue' => $t_payload ) ) );
		$t_result = $t_command->execute();
		$t_id = (int)$t_result['issue_id'];
		$t_ids[] = $t_id;
		foreach( $t_issue['notes'] ?? array() as $t_note ) {
			site_login( user_get_id_by_name( $t_note['author'] ) );
			$t_command = new IssueNoteAddCommand( array( 'query' => array( 'issue_id' => $t_id ),
				'payload' => array( 'text' => $t_note['text'] ) ) );
			$t_command->execute();
		}
		if( isset( $t_issue['file'] ) ) {
			$t_tmp = tempnam( sys_get_temp_dir(), 'mantisbt-sample-' );
			file_put_contents( $t_tmp, $t_issue['file']['content'] );
			$t_command = new IssueFileAddCommand( array( 'query' => array( 'issue_id' => $t_id ),
				'payload' => array( 'files' => array( array( 'name' => $t_issue['file']['name'], 'tmp_name' => $t_tmp ) ) ) ) );
			$t_command->execute();
			@unlink( $t_tmp );
		}
		if( isset( $t_issue['related_to'] ) && isset( $t_ids[$t_issue['related_to']] ) ) {
			$t_command = new IssueRelationshipAddCommand( array( 'query' => array( 'issue_id' => $t_id ),
				'payload' => array( 'issue' => array( 'id' => $t_ids[$t_issue['related_to']] ), 'type' => array( 'name' => 'related-to' ) ) ) );
			$t_command->execute();
		}
		# Who works on it, and how far it has come: as MantisBT's own update does it, field by field.
		if( isset( $t_issue['handler'] ) ) {
			bug_set_field( $t_id, 'handler_id', user_get_id_by_name( $t_issue['handler'] ) );
		}
		foreach( array( 'target_version', 'fixed_in_version' ) as $t_field ) {
			if( isset( $t_issue[$t_field] ) ) {
				bug_set_field( $t_id, $t_field, $t_issue[$t_field] );
			}
		}
		if( isset( $t_issue['status'] ) ) {
			bug_set_field( $t_id, 'status', MantisEnum::getValue( config_get( 'status_enum_string' ), $t_issue['status'] ) );
		}
		if( isset( $t_issue['resolution'] ) ) {
			bug_set_field( $t_id, 'resolution', MantisEnum::getValue( config_get( 'resolution_enum_string' ), $t_issue['resolution'] ) );
		}
		echo 'Issue #', $t_id, ': ', $t_issue['summary'], "\n";
	}
}

function counts() {
	$t_counts = array();
	foreach( array( 'issues' => 'bug', 'notes' => 'bugnote', 'attachments' => 'bug_file', 'relationships' => 'bug_relationship',
			'tags' => 'tag', 'issue_tags' => 'bug_tag', 'accounts' => 'user', 'projects' => 'project' ) as $t_key => $t_table ) {
		$t_counts[$t_key] = (int)db_result( db_query( 'SELECT COUNT(*) FROM {' . $t_table . '}' ) );
	}
	echo json_encode( $t_counts ), "\n";
}

function site_list() {
	$t_levels = config_get( 'access_levels_enum_string' );
	$t_result = db_query( 'SELECT id, username, realname, access_level, enabled FROM {user} ORDER BY id' );
	while( $t_row = db_fetch_array( $t_result ) ) {
		printf( "  %-14s %-14s %-24s%s\n", $t_row['username'], MantisEnum::getLabel( $t_levels, (int)$t_row['access_level'] ),
			$t_row['realname'], $t_row['enabled'] ? '' : ' (cannot log in)' );
	}
	$t_result = db_query( 'SELECT p.name, COUNT(b.id) AS issues FROM {project} p LEFT JOIN {bug} b ON b.project_id = p.id GROUP BY p.id, p.name ORDER BY p.name' );
	while( $t_row = db_fetch_array( $t_result ) ) {
		echo '  project ', $t_row['name'], ': ', $t_row['issues'], " issues\n";
	}
}

function tidy() {
	site_login( site_admin_id() );
	$t_result = db_query( 'SELECT id, summary FROM {bug} WHERE summary LIKE ' . db_param() . ' ORDER BY id', array( 'Webship test%' ) );
	$t_count = 0;
	while( $t_row = db_fetch_array( $t_result ) ) {
		bug_delete( (int)$t_row['id'] );
		echo 'Deleted #', $t_row['id'], ': ', $t_row['summary'], "\n";
		$t_count++;
	}
	$t_result = db_query( 'SELECT t.id, t.name FROM {tag} t LEFT JOIN {bug_tag} b ON b.tag_id = t.id WHERE b.tag_id IS NULL AND ( t.name LIKE '
		. db_param() . ' OR t.name LIKE ' . db_param() . ' ) ORDER BY t.id', array( 'webship-test%', 'Webship test%' ) );
	while( $t_row = db_fetch_array( $t_result ) ) {
		tag_delete( (int)$t_row['id'] );
		echo 'Deleted the tag ', $t_row['name'], "\n";
		$t_count++;
	}
	echo $t_count ? '' : "Nothing a test run left.\n";
}

$t_verb = $argv[1] ?? '';
$t_input = stream_get_contents( STDIN );
$t_in = $t_input === '' ? array() : json_decode( $t_input, true );
if( !is_array( $t_in ) ) {
	site_fail( 'its input is not JSON' );
}
switch( $t_verb ) {
	case 'admin': admin( $t_in ); break;
	case 'project': project( $t_in ); break;
	case 'accounts': accounts( $t_in ); break;
	case 'token': token( $t_in ); break;
	case 'sample': sample( $t_in ); break;
	case 'cancel': cancel( $t_in ); break;
	case 'counts': counts(); break;
	case 'list': site_list(); break;
	case 'tidy': tidy(); break;
	default: site_fail( 'a verb, please: admin, project, accounts, token, sample, cancel, counts, list or tidy' );
}
