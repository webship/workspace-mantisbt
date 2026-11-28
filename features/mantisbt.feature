Feature: The MantisBT plugin on the dashboard
  Once the plugin is activated and installed, the sites folders offer the MantisBT builder, each AI folder lists the
  items of its kind the plugin ships, the Plugins page lists the plugin with its settings, and the project rows of
  sites and code folders carry the MANTISBT menu of issues once a MantisBT is connected.

  # Settings lists every plugin that was added; the package and what the plugin ships are on its own page.
  Scenario: Settings lists the plugin, and its own page names its package, what it ships and its settings
    Given I am on "/settings"
     Then I should see "MantisBT"
     When I go to "/settings/plugin/mantisbt"
     Then I should see "@webship.co/workspace-mantisbt"
      And I should see "cmd-mantisbt-project.sh"
      And I should see "mantisbt-site-builder"
      And I should see "Writes to MantisBT (issues)"

  Scenario: A sites folder offers the MantisBT builder
    Given I am on "/dev"
     Then "option[value='cmd-mantisbt-project.sh']" should be attached

  # The AI folders are searched by name: with every plugin on, a folder lists more than one page of items.
  Scenario: The AI Agents folder lists the agents the plugin ships
    Given I am on "/ai-agents?q=mantisbt-"
     Then I should see "mantisbt-site-builder"
      And I should see "mantisbt-tester"
      And I should see "mantisbt-issue-worker"

  Scenario: The AI Skills folder lists the skill the plugin ships
    Given I am on "/ai-skills?q=mantisbt-scenarios"
     Then I should see "mantisbt-scenarios"

  Scenario: The AI Commands folder lists the command the plugin ships
    Given I am on "/ai-commands?q=mantisbt-test"
     Then I should see "mantisbt-test"

  Scenario: The AI Prompts folder lists the prompts the plugin ships
    Given I am on "/ai-prompts?q=mantisbt-"
     Then I should see "mantisbt-build-and-test"
      And I should see "mantisbt-issue-to-branch"

  # The issues as work items (@webship.co/workspace-tracker). The list asks MantisBT again when its View or its filter
  # changes, and Enter submits it. It needs a MantisBT with a token, a default project and a project in the dev
  # folder: CI has none, so it skips this, saying why.
  @needs-setting-mantisbt-token @needs-setting-mantisbt-default_scope @needs-project-dev
  Scenario: The issue list follows its View and its filter
    Given I am on "/dev"
     When I click on the element ".act-menu-mantisbt > button"
      And I click on the element ".act-menu-mantisbt a[hx-get*='/tracker/list/']"
     Then eventually I should see "All open issues ·" within 30 seconds
     When I select "My issues" from "view"
     Then eventually I should see "My issues ·" within 30 seconds
     When I fill in "q" with "#1"
      And I press the key "Enter" on the element "input[name=q]"
     Then eventually I should see "MantisBT issue #1 ·" within 30 seconds
