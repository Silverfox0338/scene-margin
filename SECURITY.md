# Security

## Reporting a problem

Please report security problems privately, not in a public issue, pull request or discussion.

- **Preferred:** use the **Report a vulnerability** button on the repository's **Security** tab.
- **If that button isn't there:** contact Silverfox0338 through the contact details on their GitHub profile, and ask for a private channel before sending details.

Include what you found, the Scene Margin version, how to reproduce it, and what someone could do with it. A proof of concept helps, but don't access or change scripts that aren't yours to show it.

## What to expect

Scene Margin is maintained by one person in their own time, so there is no guaranteed response time and no bug bounty (see section 19 of the [Scene Margin License](LICENSE)). Reports are read, and confirmed problems are fixed in a new release. You'll be credited in the release notes unless you'd rather not be.

## Supported versions

Only the latest release gets security fixes.

## In scope

- The Scene Margin server (`server/`): sign-in, passphrase handling, sessions, the origin and host checks, HTTPS, storage and backups.
- The web app (`src/`), including the plugin sandbox and plugin permissions.
- The included plugins (`plugins/`).

## Out of scope

- Instances hosted by other people. Each host is responsible for its own instance (section 8.4 of the license); report problems there to its host.
- Independent plugins written by others. Report those to their authors.
- Problems that need someone who already has the server's passphrase or access to its files.
- Running the server over plain HTTP on an untrusted network. The README explains how to turn on HTTPS.
