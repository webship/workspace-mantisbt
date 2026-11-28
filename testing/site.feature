@site
Feature: The issues of the site
  A first feature of a MantisBT site of the Webship Workspace, placed by the testing setup: the site opens on its login
  page, a developer reads the sample project's issues, and works an issue of its own, which goes after the scenario.
  It passes on a site built with --install --add-users --sample-content; add your own features beside it.

  # A visitor is sent to the login page: the site has no anonymous access and no sign-up.
  Scenario: The site opens on its login page
    Given I am not logged in
    When I go to the homepage
    Then I should see "Login"
    And "input#username" should be attached

  Scenario: A developer reads the sample project's issues
    Given I am a logged in user with the "developer" user
    When I open the issue list of the project "Webship site"
    Then the issue list should show "The login page does not keep the username"
    And the issue list should not show "The upload error page has no way back"

  Scenario: A developer works an issue of its own
    Given there is an issue "Webship test site" in the project "Webship site"
    And I am a logged in user with the "developer" user
    When I open the issue "Webship test site"
    And I add the note "Checked on the test site" to the issue
    And I change the status of the issue to "confirmed"
    Then the issue should show the note "Checked on the test site" by "developer"
    And the issue should have the status "confirmed"

  @js-off
  Scenario: A viewer is refused the users' page
    Given I am a logged in user with the "viewer" user
    Then I should be refused the page "/manage_user_page.php"
