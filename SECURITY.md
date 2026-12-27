# Security

Concierge holds your GitHub, Linear and agent sign-ins and runs agents that execute commands, so a hole in it matters. Please report one privately.

## How to report

Use GitHub's private reporting on this repository: [**Report a vulnerability**](https://github.com/ylkhayat/concierge/security/advisories/new) (the Security tab). Do not open a public issue, discussion or pull request for it.

Say what an attacker can do, how to reproduce it, and which version you run (Settings → About). Leave out real tokens, keys and private repository names.

## What to report

- Reaching the dashboard or its API without being allowed to: past the password, the list of who can open it, or the check that a request comes from your own page.
- Text someone else wrote (a pull request, a ticket, a comment, a web page) that makes Concierge or an agent publish, push, run or reveal something you did not agree to.
- An agent getting out of [the sandbox](docs/sandbox.md), or a review run of someone else's pull request reading secrets it is not given.
- Keys that end up where they should not: logs, the page, a backup that is not encrypted, another machine that was not let in.

Known and documented, so not a vulnerability by itself: keys are plain text on your own disk, and an agent working on your own code runs as you and can read them ([what to be careful with](README.md#where-your-data-lives-and-what-to-be-careful-with)); listening beyond your machine with no password, which you have to switch on.

## What to expect

One person maintains Concierge, so there is no promised response time and no bounty. A report is read and answered in the advisory itself, fixed on `main`, and published there once the fix is out, with credit to you if you want it.

Only the latest `main` is supported. Installs update themselves from it; press Settings → Update now to take a fix at once.
