@roles
Feature: What each access level may not do
  A viewer reads only; a reporter reports and adds notes, and may not work an issue; a page below the account's access
  level answers "Access Denied".

  Scenario: A viewer may not report, add a note or change a status
    Given I am a logged in user with the "viewer" user
    When I open the project "Webship site"
    Then I should not be able to report an issue
    When I open the issue "The login page does not keep the username"
    Then I should not be able to add a note to the issue
    And I should not be able to change the status of the issue

  # A refused page makes the browser log it: no JavaScript error counts here.
  @js-off
  Scenario: A reporter may not assign an issue or manage the users
    Given I am a logged in user with the "reporter" user
    When I open the issue "Exported reports have no date"
    Then I should not be able to assign the issue
    And I should be refused the page "/manage_user_page.php"
