# Contributing to Scene Margin

Thank you for helping. Scene Margin is source-available under the [Scene Margin License](LICENSE), not an open-source license, so please read how contributions are licensed before you send one. This page summarizes the license. Where they differ, the license wins.

## What counts as a contribution

A contribution is code, documentation, assets or other material you **intentionally submit for inclusion** in Scene Margin, such as a pull request or a patch (section 13.1).

Bug reports, questions, feature ideas, screenshots, sample scripts and other attachments are not contributions, unless you say you're submitting them for inclusion. Your scripts stay yours.

## How contributions are licensed

When you submit a contribution, section 13 of the license applies:

- **Copyright.** You give Silverfox0338 a permanent, worldwide, non-exclusive, royalty-free, irrevocable, transferable and sublicensable license to use, change, share and relicense your contribution under any terms, including commercial and proprietary ones.
- **Patents.** You give Silverfox0338, and everyone who receives Scene Margin under its license, a permanent, royalty-free license under any patents you own or control that your contribution needs, alone or combined with Scene Margin.
- **Your rights.** Because the license is non-exclusive, you keep your own rights and can still use your work elsewhere.
- **Your promise.** You confirm the work is yours, or that you've clearly marked where any part came from and under what license.

This lets the project change its license or offer commercial licenses later without asking every contributor. If you can't agree to it, open an issue describing the change instead of sending code.

## Other people's code

Don't include code, text or assets from other projects unless their license allows it to be shipped in Scene Margin, and say where they came from in the pull request.

Anything that belongs to someone else stays under its owner's license. Silverfox0338 can relicense it only as far as that license allows (section 13.3), so material with restrictive terms, such as GPL code or assets that forbid redistribution, usually can't be accepted.

If you add or update a production dependency, run `npm run notices` and commit the updated `THIRD_PARTY_NOTICES.txt`.

## AI tools

You may use AI tools to help write, debug, review or document a contribution. Turn off any setting that lets the tool's provider train on Scene Margin's code (section 16). You're still responsible for the contribution as if you wrote all of it.

## Forks

You may fork the repository to prepare a pull request or to keep your own working copy. A fork stays under the Scene Margin License (section 5.3):

- If your fork contains changes, say at the top of its README that it's a modified, unofficial copy of Scene Margin.
- Don't publish builds, packages or releases from it, or present it as a separate project.
- You may keep the Scene Margin name and icon in it for development and testing, as long as anything others can see is clearly marked unofficial (section 11.2).

## Plugins

You don't need to contribute here to extend Scene Margin. A plugin you write is yours, under any license you choose, and you may sell it, as long as it's an **independent plugin** (sections 1 and 12). That means it:

- works only through the documented plugin API;
- runs in the plugin sandbox;
- contains no Scene Margin code other than the plugin API materials, which are MIT licensed: `public/plugin-api.d.ts`, `public/plugin-guide.txt` and its examples, and `public/examples/` (see [LICENSE-PLUGIN-API](LICENSE-PLUGIN-API)).

Also:

- Don't copy code from the plugins included with Scene Margin (`plugins/`) or its plugin runtime. They're under the Scene Margin License.
- Don't name or describe your plugin in a way that suggests the Scene Margin project made or endorses it.
- A paid plugin may be offered on a hosted instance if it's optional and the instance works fully without it. It may improve on or offer alternatives to built-in features, but a host may not remove, limit or charge for any feature Scene Margin already has (section 7.2).

## Branches

Scene Margin uses Gitflow:

- `main` holds released versions only. Each release is tagged there.
- `develop` is where finished work comes together before a release.
- `feature/<name>` branches start from `develop` and go back into it through a pull request. Base your pull requests on `develop`.
- `release/<version>` branches start from `develop` to prepare a release, and go into both `main` and `develop`.
- `hotfix/<version>` branches start from `main` to fix a released version, and go into both `main` and `develop`.

## Before you send a pull request

```sh
npm ci
npm run build
npx playwright install chromium
npm test
npm run test:server
```

- Keep each pull request to one change, with tests where they make sense.
- Tick the contribution-terms boxes in the pull request template.
- Report security problems privately, not in a public issue. [SECURITY.md](SECURITY.md) explains how.
