@session
Feature: Logging in and out
  The site logs in on two forms, the username and then the password, and keeps the session in its cookies. A wrong
  password is refused with the site's alert, and Logout ends the session.

  Scenario: A developer logs in through the forms and out again
    Given I am not logged in
    When I log in with the "developer" user
    Then I should be logged in as "Developer Test"
    When I log out
    Then I should not be logged in

  Scenario: A wrong password is refused
    Given I am not logged in
    When I log in as "developer" with the password "not-the-right-password"
    Then the login should be refused with "the username/password you entered is incorrect"
    And I should not be logged in

  Scenario: A logged in user keeps the session
    Given I am a logged in user with the "reporter" user
    Then I should be logged in as "reporter"
