# Contributing

Thanks for helping. Bug reports, ideas and pull requests are welcome.

## Before you start
- Read [LICENSING.md](LICENSING.md). The project is source available under the PolyForm Noncommercial License, with commercial licenses and paid add-ons offered separately by the owner.
- For anything large, open an issue first so we can agree on the approach.

## Ground rules
- **No load recommendations.** The app records and analyzes the user's own data. Do not add features or wording that suggests, ranks, validates or auto-generates loads, starting charges, or "safe", "best", "optimal" or "recommended" loads. A test checks the analysis wording, and reviewers will check the rest.
- **No outside load data in the repo**, and no copied manual data.
- **Tests must pass:** `npm test`. Add tests for new logic. Browser tests need Playwright (`npm install --no-save playwright`).
- Keep the app dependency-free at runtime (Node built-ins only on the server). Discuss before adding a dependency.
- Keep changes small and explain why.

## Contributor terms (required)
By submitting a contribution (code, documentation, designs or other material) you agree that:

1. You wrote it, or you have the right to submit it, and it does not knowingly include code under terms that conflict with this project.
2. You keep the copyright in your contribution.
3. You grant **Mike Mosier** (the "Owner") a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, copy, modify, publish, distribute and **sublicense** your contribution, and any patents you can license that it needs, **under any terms**, including commercial and proprietary licenses.
4. You also license your contribution to everyone else under the project's public license ([LICENSE](LICENSE)).
5. Your contribution is provided "as is" without warranty.

To accept these terms, add this line to every pull request description (the pull request template includes it):

> I agree to the contributor terms in CONTRIBUTING.md.

These terms exist so the Owner can keep offering the project under both the free noncommercial license and commercial licenses. *(Have a lawyer review this wording before you publish.)*

## Reporting security problems
Do not open a public issue. See [SECURITY.md](SECURITY.md).
