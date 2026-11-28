---
name: mantisbt-scenarios
description: Write webship-js scenarios for a MantisBT site (the open-source issue tracker) of the Webship Workspace from phrases that exist — the MantisBT step pack's steps by area (logging in and out and a refused login, the current project, test content, reporting, one issue with its notes, tags, assignee, status, files, relationships and monitors, the issue list, My View, the change log, the roadmap and the summary, and what an access level may not do), the sample content they read, and the traps found on real sites. Use when writing or fixing a MantisBT scenario.
---

# mantisbt-scenarios

Scenarios for a site built with the MantisBT plugin (`bash cmd-mantisbt-project.sh <site> --install --add-users
--sample-content`) in a container-based workspace (DDEV by default), tested with webship-js and
`@webship-js/mantisbt-steps` once `bash cmd-tools-testing.sh <site>` set the project up. Every phrase below exists in
the pack or in webship-js; a scenario names no platform.

## Accounts

- `Given I am a logged in user with the "developer" user`: `manager`, `developer`, `updater`, `reporter`, `viewer`,
  each named after its access level, the one it has on the site and in Webship site. `Given I am not logged in` for a
  visitor.
- The accounts are made by the build (`cmd-tools-mantisbt-cli.sh <site> --add-users`); a suite never creates or
  deletes one, and never writes a password: it logs in by the handle. Each logs in with its username (`developer`) and
  has a real name (`Developer Test`); the site shows the username unless it is set to show real names.

## Phrases by area

| Area | Steps |
| --- | --- |
| Session | `I am a logged in user with the "developer" user`, `I log in with the "developer" user`, `I log in as "developer" with the password "…"`, `the login should be refused with "the username/password you entered is incorrect"`, `I am not logged in`, `I log out`, `I should be logged in as "Developer Test"`, `I should not be logged in` |
| Projects | `I open the project "Webship site"` (the current project), `I should be refused the page "/manage_user_page.php"` |
| Test content | `there is an issue "Webship test …" in the project "Webship site"` (it goes after the scenario), `there is no issue "Webship test …" in the project "Webship site"`, `I report the issue "Webship test …" in the category "Interface"` (it goes after the scenario) |
| One issue | `I open the issue "…"` (its summary, or its number "#1"), `I add the note "…" to the issue`, `the issue should show the note "…" by "developer"`, `I attach the tag "login" to the issue`, `the issue should have the tag "login"`, `I assign the issue to "developer"`, `the issue should be assigned to "developer"`, `I change the status of the issue to "confirmed"`, `I resolve the issue as "fixed"`, `I close the issue`, `I reopen the issue`, `the issue should have the status "resolved" and the resolution "fixed"`, `I attach the file "tests/fixtures/upload.txt" to the issue`, `the issue should list the file "upload.txt"`, `I relate the issue to "…" as "related to"`, `the issue should be related to "…" as "related to"`, `I monitor the issue`, `the issue should be monitored by "updater"`, `the issue should be reported by "reporter"` |
| The views | `I open the issue list of the project "Webship site"`, `I search the issue list for "export"`, `the issue list should show "…"` (`should not show`), `My View should list "…" in "Assigned to Me"` (`should not list`), `the change log of the version "1.0" should list "…"`, `the roadmap of the version "1.1" should list "…"`, `the summary should count at least 1 issue "resolved"` |
| What an access level may not do | `I should not be able to report an issue`, `I should not be able to add a note to the issue`, `I should not be able to change the status of the issue`, `I should not be able to assign the issue` |

## The sample content

`--sample-content` gives Webship site, with the categories Interface and Back end (and MantisBT's General), the version
1.0 (released) and 1.1, and five issues: "The login page does not keep the username" (#1, by reporter, in Interface,
tagged login, assigned to developer, with developer's note "Reproduced: the redirect clears the field.", targeting
1.1), "Exported reports have no date" (#2, by updater, in Back end, tagged export, acknowledged, nobody's), "Attachments
larger than 2 MB fail" (#3, by reporter, in Back end, with the file upload-error.txt and the notes "Fixed with a larger
upload limit." of developer and "Confirmed: a 3 MB file goes through now." of reporter, resolved as fixed in 1.0), "The
upload error page has no way back" (#4, by manager, related to #3, closed as fixed in 1.0: the issue list leaves it
out) and "A typo in the welcome mail" (#5, by reporter, in General, new). A suite reads them and never changes them.

## Traps found on real sites

- The login is two forms: the username, then the password. A wrong password comes back on the first form with "Your
  account may be disabled or blocked or the username/password you entered is incorrect.".
- MantisBT locks an account after 5 failed logins in a row, and a new password alone does not unlock it:
  `bash cmd-tools-mantisbt-cli.sh <site> --add-users` gives the default accounts back their values, unlocked.
- With one project the site shows no project menu: the current project is set as the menu sets it, and the site keeps
  it in a cookie.
- The site keeps each account's filter of View Issues for its next visit: the step that opens the list starts from its
  default filter, which leaves out the closed issues.
- "Change Status To:" and "Assign To:" are a developer's and above; a resolved issue has Close and Reopen in the place
  of the status list.
- A file goes with a note: Add Note's upload box takes it, and the site keeps it with that note.
- A tag a scenario makes outlives the issue: tag with a tag the site has ("login", "export").
- The summary is a manager's; a page above an account's access level answers "Access Denied.": tag those scenarios
  `@js-off`, since the browser logs the refused page.
- A run that was stopped half way leaves its "Webship test …" issues: `bash cmd-tools-mantisbt-cli.sh <site> --tidy`
  removes them.

## Whole features

`examples/` holds three features that pass on a site built with `--install --add-users --sample-content`: the session
(`session.feature`), an issue worked by a developer (`issue.feature`) and the access levels (`roles.feature`).

## The book

For any automated functional testing in this work (a Gherkin feature, a step definition, choosing a
step, a test run and its failures), read the book *Automated Functional Testing Recipes* first.

- **Where.** Use the first that exists: `.claude/automated-functional-testing-recipes/` in the project,
  `~/.claude/automated-functional-testing-recipes/` (installed by webship/webship-js-ai-agent,
  webship/webship-js-skills or webship/ai-agents), or
  https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes
- **How.** Its `README.md` first, then the chapter that matches the task (one file per chapter,
  named by its subject), not the single complete file.
- **Which wins.** The installed webship-js package and the step pack are the source of truth for
  step phrasing. When they differ from the book, follow them and say so.
- **For a site.** Start with `ch10-authentication-authorization.md` (logins, refusals and what each role may do),
  `ch07-waiting-dynamic-content.md` (waiting on the app's own signals) and `ch26-testing-cms-applications.md`
  (content made and removed, roles, a workflow across roles).
