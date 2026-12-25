<p align="center">
  <img src="media/icon.png" width="96" alt="GitDesk logo">
</p>

<h1 align="center">GitDesk</h1>

<p align="center">
  <strong>A full Git workspace inside your editor, with an Undo for almost everything.</strong><br>
  For VS Code, Cursor, Antigravity and Windsurf.
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=gitdesk.gitdesk"><img src="https://img.shields.io/visual-studio-marketplace/v/gitdesk.gitdesk?label=VS%20Code%20Marketplace&color=007acc" alt="VS Code Marketplace"></a>
  <a href="https://open-vsx.org/extension/gitdesk/gitdesk"><img src="https://img.shields.io/open-vsx/v/gitdesk/gitdesk?label=Open%20VSX&color=a60ee5" alt="Open VSX"></a>
  <a href="https://github.com/minh2319/gitdesk/actions/workflows/ci.yml"><img src="https://github.com/minh2319/gitdesk/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/minh2319/gitdesk/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-3574f0" alt="MIT license"></a>
</p>

<p align="center">
  <img src="media/screenshots/diff.png" alt="The GitDesk commit sidebar next to an editable side-by-side diff">
</p>

See what changed, fix it in the diff, commit only the lines you mean, and explore history without leaving the editor.

> GitDesk changes real repositories, so please read the [known limits](#known-limits) first.

## Highlights

### Put a fix in the commit it belongs to

Spotted a mistake from three commits ago? Select the lines and press **Add to Older Commit**. GitDesk finds the commit that wrote that code and folds your fix into it. Your other changes stay as they are, and one click undoes it. If the fix does not fit there, nothing happens.

![Selecting a line, adding it to an older commit, then undoing it](media/screenshots/older-commit.gif)

### Ask a few lines where they came from

Select any lines and press **History** to see only the commits that changed them, even from before they moved or the file was renamed.

![Selecting three lines and stepping through the commits that changed them](media/screenshots/line-history.gif)

### Undo Git itself

GitDesk saves a recovery point before actions that could lose work — revert, reset, rebase, pull, commit, and deleting tags. Press **Undo** right after, or open the **Recovery** tab later to restore one file or everything. Recovery points stay in your own repository for 30 days (the last 100) and are never pushed.

### Compare images right in the diff

Image files render directly in every diff (working tree, Git Log, Stash and Recovery) with dimensions and size changes. View them **Side by Side**, drag a split line with **Swipe**, or cross-fade between versions with **Fade**.

![Side-by-side image diff with dimensions and size change](media/screenshots/image-diff.png)

### Resolve conflicts with a clear view

Yours, the merged result, and theirs side by side. Apply everything that does not conflict in one click, then pick a side — or both — for the remaining conflicts.

![Three-way merge with one conflict left](media/screenshots/merge.png)

### Read history at a glance

A branch graph with coloured author badges and filters for text, author, path, date, and code that was added or removed. Open any commit to inspect its files and diff (side by side or unified), step from file to file, or `Ctrl`/`⌘`+click a second commit to compare everything that changed between the two.

Branches and tags live in a collapsible folder tree beside the commit list. Click any ref to filter its history, double-click a branch to switch to it, or right-click to merge, rebase, push, tag, delete, or open commits and pull requests on **GitHub, GitLab, or Bitbucket**.

Arrange the workspace the way you like: drag any pane divider, put the diff below or beside the commit list, maximize it, or use **↗** to pop the diff into a movable floating window, its own editor tab, or a separate editor window. Drag column headings to resize them or right-click to hide columns — GitDesk remembers your layout.

![Git Log with branches and tags tree, author badges, commit details and diff](media/screenshots/log.png)

### Answers right where you type

The editor shows who last changed the line you are on, when, and why. Point at it to open that commit. Right-click and pick **GitDesk** for more:

- **Toggle Blame of the Whole File** puts the author and age in front of every line, with a bar from orange for new lines to dark blue for old ones.
- **Show Previous Version** steps back through the file one commit at a time, even from before it was renamed. **Compare with Older Version…** lets you pick one.
- See the history of the lines you selected, or copy a link to them on GitHub, GitLab or Bitbucket.
- **Toggle Authors Above Functions** shows who changed each function last. It is off at first.

![Blame of a whole file, with the last author above every function](media/screenshots/blame.png)

### Two branches at once, no stashing

Right-click a branch in the Git Log and pick **Open in Its Own Folder…**. GitDesk makes a Git worktree and opens it in a new window, so you can review one branch while the other stays exactly as you left it. Your worktrees are listed below the branches.

## Everything else

| | |
|---|---|
| **Commit** | Tick files, single hunks, or single lines. See per-file `+`/`-` line counts, file-type icons, folder guides, and one-click hover actions. Amend, push, reuse earlier messages, or press **Suggest** (press again for alternatives). Drag the divider above the message box to resize it. |
| **Changelists** | Group unrelated work into named lists, each with its own commit message, and commit one list at a time. |
| **Checks** | Warns before committing conflict markers, debugger statements, secrets, and oversized files. |
| **Diff** | Side by side or unified, with on-demand syntax highlighting for 30+ languages (TS/JS, Python, Go, Rust, Java, C/C++, C#, PHP, Kotlin, Swift, Ruby, Shell, PowerShell, SQL, Dockerfile, Protobuf, TOML, YAML and more), inline word diffs, folding, and Git Blame. Edit the right side directly. |
| **Image Diff** | Compare changed images Side by Side, with a draggable Swipe divider, or Fade slider. |
| **Compare** | Compare any file against any branch, or compare an older commit against your local working copy. |
| **Rewrite** | Interactive rebase by drag and drop, cherry-pick, revert (including merge commits), and soft/mixed/hard reset. |
| **Tags** | Create lightweight or annotated tags on any commit in the Git Log, push them to a chosen remote, or delete them with **Undo**. |
| **On the web** | Right-click any commit, changed file, or branch in the Git Log to open it on GitHub, GitLab, or Bitbucket, copy its link, or start a pull/merge request. Issue numbers such as `#12` in a commit are links. |
| **Patches** | Copy or save a commit, a comparison, or changed files as a patch. Apply one from the clipboard or a file with the **GitDesk: Apply Patch** commands, with **Undo**. |
| **Branches** | See what a branch changed since it parted from yours, and set its upstream. Delete branches on the remote, unless someone pushed to them since you last fetched. **⋯ → Clean Up Branches…** deletes merged ones in one go. |
| **People & remotes** | **⋯ → Contributors…** shows who wrote the current branch and when. **⋯ → Remotes…** adds and removes remotes. |
| **Stash** | Inspect every file and diff inside a stash before applying, popping, or dropping it. Rename a stash in place. |
| **Layout & Themes** | Resize every pane across Git Log, Stash, and Recovery (double-click any divider to reset). Dark and light themes follow your editor automatically. Supports SHA-256 repositories and multi-repo workspaces. |

## Get started

- **VS Code:** Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=gitdesk.gitdesk), search **GitDesk** in Extensions, or run:
  ```bash
  code --install-extension gitdesk.gitdesk
  ```
- **Cursor, Antigravity & Windsurf:** Search **GitDesk** in Extensions, or install from [Open VSX](https://open-vsx.org/extension/gitdesk/gitdesk).
- **Manual `.vsix`:** Download the latest package from [GitHub Releases](https://github.com/minh2319/gitdesk/releases/latest) and install via **Extensions → `...` → Install from VSIX...**.

Then open any folder containing a Git repository, click the **GitDesk** icon in the Activity Bar, and select a file.

You need Git on your computer. GitDesk uses the same Git binary as your editor (`git.path`). For private remotes, sign in once with a credential helper or SSH agent — GitDesk never asks for passwords.

### Shortcuts

| Windows, Linux | macOS | Action |
|---|---|---|
| `F7` / `Shift+F7` | `F7` / `⇧F7` | Next or previous change, across files |
| `Ctrl+Enter` | `⌘Enter` | Commit |
| `Ctrl+Shift+Enter` | `⇧⌘Enter` | Commit and push |
| `Ctrl+S` | `⌘S` | Save the edited file |
| `F5` | `F5` | Refresh |
| Arrows, `Space`, `Enter` | Arrows, `Space`, `Enter` | Move in the file list (auto-previewing each file), include, open |
| Arrows, `Page Up`/`Page Down`, `Home`/`End`, `Enter` | Same | Git Log: navigate commits and open the first changed file |
| `Alt+↑` / `Alt+↓` or Arrows in **Changed Files** | `⌥↑` / `⌥↓` | Git Log: step through changed files of a commit |
| `Ctrl+Click` | `⌘Click` | Git Log: compare two commits as a single diff |
| `Esc` | `Esc` | Dock a floating diff back into the Git Log |

### Settings

| Setting | Default | What it does |
|---|---|---|
| `gitdesk.useAiForCommitMessages` | `true` | Lets **Suggest** use the AI model provided by your editor |
| `gitdesk.codeLens` | `false` | Shows above functions and classes who changed them last, and how many people wrote them |
| `gitdesk.inlineBlame` | `true` | Shows who last changed the line the cursor is on. Unless you set it, it stays off next to GitLens or the inline blame of VS Code |

## Privacy

GitDesk has no telemetry and no backend server. It only contacts the network through Git when you fetch, pull, or push.

There is one exception, and only when you press **Suggest**: if your editor offers an AI model to extensions, GitDesk sends the changed file names, up to 6,000 characters of the diff, the branch name, and recent commit messages. Your editor decides where that model runs. Turn off `gitdesk.useAiForCommitMessages` to generate suggestions entirely on your computer.

## Known limits

- **Add to Older Commit** does not work across a merge, or for a commit where the file had a different name. It does not run commit hooks, and signed commits lose their signature.
- Recovery does not cover ignored files, new untracked files over 20 MB, branches deleted on a remote, or changes in a worktree you remove.
- On Windows, many hundreds of picked files cannot be stashed at once. Stash everything, or fewer files.
- The unified diff view is for reading, staging, and reverting. Edit directly in the side-by-side view.
- Files over 500,000 characters omit syntax colours in the unified view.

## Contribute

Found a bug or missing something? [Open an issue](https://github.com/minh2319/gitdesk/issues). To build from source:

```bash
npm ci
npm test
npx vsce package --no-dependencies
```

- [PROGRESS.md](PROGRESS.md) explains how the codebase is organised.
- [CHANGELOG.md](CHANGELOG.md) lists all release notes.
- [docs/RELEASING.md](docs/RELEASING.md) documents the automated Marketplace & Open VSX release workflow.

## License

[MIT](LICENSE)
