@issues
Feature: An issue worked by a developer
  Scenario: A note, a tag, an assignee and a status
    Given there is an issue "Webship test work" in the project "Webship site"
    And I am a logged in user with the "developer" user
    When I open the issue "Webship test work"
    And I add the note "Checked on the test site" to the issue
    And I attach the tag "login" to the issue
    And I assign the issue to "developer"
    And I change the status of the issue to "confirmed"
    Then the issue should show the note "Checked on the test site" by "developer"
    And the issue should have the tag "login"
    And the issue should be assigned to "developer"
    And the issue should have the status "confirmed"

  Scenario: Resolved, closed and reopened
    Given there is an issue "Webship test resolve" in the project "Webship site"
    And I am a logged in user with the "developer" user
    When I open the issue "Webship test resolve"
    And I resolve the issue as "fixed"
    Then the issue should have the status "resolved" and the resolution "fixed"
    When I close the issue
    Then the issue should have the status "closed"
    When I reopen the issue
    Then the issue should have the status "feedback"
