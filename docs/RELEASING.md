# Releasing GitDesk

Releases are automated by [`.github/workflows/release.yml`](../.github/workflows/release.yml).
Pushing a tag `vX.Y.Z` (or running the workflow manually) builds, tests, and publishes to:

- **VS Code Marketplace** (via OIDC Trusted Publishing — no Azure DevOps org or PAT needed)
- **Open VSX** (used by Cursor and Antigravity, via `OVSX_PAT`)
- **GitHub Releases** (attaches `gitdesk-<version>.vsix`)

## One-time setup (already configured)

1. **VS Code Marketplace (Trusted Publishing / OIDC):**
   - Open [marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage) → publisher `gitdesk` → **Trusted Publishing** → **Create**:
     - **Policy name:** `GitHub Release`
     - **Repository owner:** `minh2319`
     - **Repository:** `gitdesk`
     - **Workflow:** `release.yml`
     - **Environment:** *(leave blank)*
2. **Open VSX (for Cursor & Antigravity):**
   - Create an access token at [open-vsx.org](https://open-vsx.org) → **Settings** → **Access Tokens**.
   - Save it as repository secret `OVSX_PAT` in **GitHub → Settings → Secrets and variables → Actions**, or via CLI:
     ```powershell
     gh secret set OVSX_PAT
     ```

## Releasing a fix or feature

1. Fix the code and verify locally:
   ```powershell
   npm run typecheck
   npm test
   ```
2. Update `CHANGELOG.md` and commit your changes.
3. Bump the version (creates the version commit and tag `vX.Y.Z`):
   ```powershell
   npm version patch    # bug fix: 0.8.2 -> 0.8.3
   npm version minor    # new feature: 0.8.2 -> 0.9.0
   npm version major    # breaking change
   ```
4. Push `main` and the new tag:
   ```powershell
   git push origin main --tags
   ```
5. Watch the **Release** workflow in GitHub Actions (or run `gh run list --workflow release.yml`).

## Re-running or triggering manually

If you want to run the release workflow without pushing a new tag (for example after fixing a secret or transient error), trigger `workflow_dispatch` from the GitHub Actions tab or via CLI:

```powershell
gh workflow run release.yml --ref main
```

## What the workflow does

1. Resolves `version` from `package.json` and verifies that a pushed tag matches `v<version>`.
2. Runs `npm run typecheck` and `npm test`.
3. Packages `gitdesk-<version>.vsix` (`npx vsce package --no-dependencies`).
4. Publishes to **VS Code Marketplace** via OIDC (`npx --yes @vscode/vsce@latest publish --oidc --packagePath gitdesk-<version>.vsix --no-dependencies --skip-duplicate`).
5. Publishes to **Open VSX** (`npx --yes ovsx publish gitdesk-<version>.vsix` using `OVSX_PAT`).
6. Creates (or updates) the **GitHub Release** `v<version>` with `gitdesk-<version>.vsix` attached.

## Notes

- A published version cannot be overwritten or deleted on either marketplace. If a release has a bug, publish a new patch version.
- Both marketplaces take a few minutes to verify a newly uploaded `.vsix` before showing the update to users in VS Code, Cursor, and Antigravity.

## Manual fallback

```powershell
npx vsce package --no-dependencies --out gitdesk-local.vsix
npx --yes ovsx publish gitdesk-local.vsix -p <OVSX_PAT>
```
