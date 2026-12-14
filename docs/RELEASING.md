# Releasing GitDesk

Releases are automated by [`.github/workflows/release.yml`](../.github/workflows/release.yml).
Pushing a tag `vX.Y.Z` publishes to the VS Code Marketplace, Open VSX and GitHub Releases.

## One-time setup

1. **VS Code Marketplace (Trusted Publishing — no Azure DevOps PAT needed):**
   - Open [marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage) → publisher `gitdesk` → **Trusted Publishing** → **Create**:
     - **Repository owner:** `minh2319`
     - **Repository:** `gitdesk`
     - **Workflow:** `release.yml`
     - **Environment:** *(leave blank)*
2. **Open VSX (for Cursor & Antigravity):**
   - Create an access token at [open-vsx.org](https://open-vsx.org) → **Settings** → **Access Tokens**.
   - Add it as a GitHub Actions secret named `OVSX_PAT` in **Settings → Secrets and variables → Actions** (or run `gh secret set OVSX_PAT`).

## Releasing a fix or feature

1. Fix the code and make sure it passes locally:
   ```
   npm run typecheck
   npm test
   ```
2. Update `CHANGELOG.md` and commit.
3. Bump the version, which also creates the commit and the tag:
   ```
   npm version patch    # bug fix: 0.8.0 -> 0.8.1
   npm version minor    # new feature: 0.8.0 -> 0.9.0
   npm version major    # breaking change
   ```
4. Push the commit and the tag:
   ```
   git push --follow-tags
   ```
5. Watch the **Release** run in the GitHub Actions tab.

## What the workflow does

1. Checks that the tag matches the `version` in `package.json`.
2. Runs typecheck and tests.
3. Builds `gitdesk-<version>.vsix`.
4. Publishes to the VS Code Marketplace (`vsce publish --skip-duplicate`).
5. Publishes to Open VSX (`ovsx publish`, used by Cursor and Antigravity).
6. Creates or updates the GitHub Release with the `.vsix` attached.

You can also trigger the **Release** workflow manually from the GitHub Actions tab (`workflow_dispatch`) after adding or updating secrets.

## Notes

- A published version cannot be overwritten or deleted. If a release is broken, publish a new patch version.
- If a publish step fails, later steps do not run. Fix the cause (usually a token), then delete the tag and push it again:
  ```
  git tag -d vX.Y.Z
  git push origin :refs/tags/vX.Y.Z
  ```
  Only do this if the failed step had not already published.
- Users receive updates automatically within minutes to hours.

## Manual fallback

```
npx vsce package --no-dependencies
npx vsce publish --packagePath gitdesk.vsix
npx ovsx publish gitdesk.vsix -p <OVSX_PAT>
```
