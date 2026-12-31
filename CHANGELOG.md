# Changelog

## 0.10.1

### Changed
- New icon: a Git branch in white and violet on charcoal, which stands out on dark themes where the old one was hard to see. The icons of the Activity Bar and the editor tab match it.

## 0.10.0

### Added
- The editor shows who last changed the line the cursor is on, when, and in which commit, also while the file has unsaved changes. Point at it to open the commit in the Git Log, copy its hash, or open it on the web. It stays off next to GitLens or the inline blame of VS Code unless you turn on `gitdesk.inlineBlame`.
- Right-click in the editor or the Explorer and pick **GitDesk** to open the diff or history of a file, or to open it on GitHub, GitLab or Bitbucket. In the editor you can also see the history of the selected lines, or copy a link to them.
- Copy or save a commit as a patch from the Git Log, copy the changes of files as a patch from the sidebar, and copy the comparison of two commits. **GitDesk: Apply Patch from Clipboard** and **Apply Patch from File…** apply one, with **Undo**.
- **Show Changes Since …** on a branch shows everything it changed since it parted from the current branch.
- **Delete on Remote…** on a remote branch. It is refused when someone pushed to the branch since you last fetched.
- **Initialize Repository** for a folder without one.
- **Toggle Blame of the Whole File** shows who wrote every line, with a bar that goes from orange for new lines to dark blue for old ones.
- **Toggle Authors Above Functions** shows above each function and class who changed it last and how many people wrote it. It is off until you turn it on (`gitdesk.codeLens`).
- Step through the versions of a file in the diff of the editor with **Show Previous Version** and **Show Next Version**, also from before it was renamed, or pick one with **Compare with Older Version…**.
- Worktrees: open a branch in a folder and window of its own, so you can work on two branches without stashing. They are listed below the branches of the Git Log, where you can also remove them.
- The **⋯** button above the branches of the Git Log opens:
  - **Remotes…** to add and remove remotes.
  - **Clean Up Branches…** to delete branches that are merged, or gone from the remote, in one go.
  - **Contributors…** to see who wrote the current branch, and their commits.
- **Set Upstream…** on a branch, and a pencil button to rename a stash.
- Issue numbers such as `#12` in the details of a commit open the issue on GitHub or GitLab, or the pull request on Bitbucket.
- The Activity Bar icon shows the number of changed files, and the status bar warns about conflicts.

### Changed
- GitDesk starts with the editor, so its status bar item and inline blame work before the sidebar is first opened.

### Fixed
- Staging, unstaging and restoring hundreds of files at once works on Windows, where the command line was too long. Stashing that many picked files is refused before anything changes, because Git itself fails halfway.
- Git Blame, staging lines and merging no longer fail on very long files.
- Changed files whose name holds a line break, which Linux and macOS allow, are no longer missing from the list.
- Branch names with a comma show correctly in the Git Log.
- The graph of a filtered Git Log no longer draws lines to commits that are not in the list.
- In a narrow Git Log the commit message stays readable: the other columns make room instead of covering it.
- A file opened from another repository is no longer lost while the first repository is still loading.
- A repository made after GitDesk was opened is noticed without reloading the window.
- Buttons that confirm a deletion are red instead of blue.
- The history of selected lines is no longer narrowed by a search typed in the Git Log before.
- Unticking **Amend** takes the old commit message out again, unless you edited it.
- A commit opened from elsewhere stays selected when the Git Log refreshes in the background.
- Opening something in GitDesk no longer moves its tab to another column or window.
- Links to GitHub work for remotes that use an SSH host alias, such as `github.com-work`.
- **Suggest** reads file names with accents or spaces correctly, and settings such as `log.showSignature` no longer upset GitDesk.

## 0.9.1

### Changed
- Refreshed README, Marketplace install links, and screenshots/demo GIFs for GitDesk 0.9.

## 0.9.0

### Added
- Branches and tags are listed beside the commits of the Git Log, in folders by the slashes in their names. Click one to see only its history, double-click a branch to switch to it, and right-click for merge, rebase, rename and delete. The first button of the filter bar hides the list.
- Create a tag on any commit of the Git Log, with or without a message, push it to a remote you choose, or delete it. **Undo** brings a deleted tag back.
- Image files show as images in every diff: side by side, one over the other with a line to drag, or fading from the old one to the new one, with their dimensions and size.
- Open a commit, a file in it or a branch on GitHub, GitLab or Bitbucket, copy its link, or start a pull request from a branch. GitDesk says so when the remote does not have the commit or branch yet.
- Syntax colours for Go, Java, C, C++, C#, Kotlin, Scala, Dart, Swift, Ruby, Groovy, shell scripts, PowerShell, Dockerfiles, Lua, Perl, R, Protocol Buffers, TOML and ini files.
- Each author in the Git Log has a coloured circle with their initials. It is made on your computer; nothing is downloaded for it.

### Changed
- The colours of a language load when a diff first needs them, so the diff view has less than half as much code to load.

### Fixed
- Reverting or cherry-picking a merge commit works instead of failing.
- Searching the Git Log finds text such as `[ui]` or `a.b` as typed, instead of reading it as a pattern.
- Repositories that use SHA-256 open and show their history.
- In the light theme, the line counts of the selected file can be read.

## 0.8.7

### Added
- The sidebar file list shows how many lines each file adds and removes, colours each file by its state (modified files in amber instead of blue), gives each kind of file its own icon, and draws guide lines for nested folders.
- Hover a file in the sidebar to open it in the editor or roll it back with one click. Each group shows how many files it holds and how many are selected for the commit.
- Drag the bar above **Commit Message** to make the message box as tall as you like; the size is remembered, and a double-click resets it.
- Tooltips show soon after the pointer rests on a button, and every icon button has one.

### Changed
- **Suggest** fills in the message right away, and pressing it again gives a different message instead of the same one. With AI, the model is told which messages it already gave.
- **Suggest** leaves unversioned files out, so hundreds of build or scratch files no longer turn the message into "update 342 files". It names the folders and files that changed instead of a count, and marks changes to docs and configuration only as `docs` or `chore` rather than `fix`.
- **Fetch** has its own cloud icon, so it no longer looks like **Refresh**.

## 0.8.6

### Added
- Resize every pane of the Git Log, Stash and Recovery tabs by dragging the bars between them. Sizes are remembered; double-click a bar to reset it.
- The commit message in the Git Log details can be made taller to read all of it, and the commit message box can grow taller.
- The Git Log diff can be maximized, shown beside the commit list instead of below it, and shown unified as well as side by side.
- The **↗** button of the Git Log diff opens a menu: float the diff over the Git Log in a window you can move and resize (`Esc` puts it back), open it in a new editor tab, or open it in a new window of the editor. Where the editor cannot give a tab a window of its own, the diff opens in a new tab and GitDesk says so.
- A diff in its own tab or window follows the Git Log: select another file or commit there, and it shows that one, with its tab title to match. Its link button keeps the file it shows instead. A diff with unsaved edits is never replaced.
- Compare any two commits in the Git Log: `Ctrl`/`⌘`+click a second commit, or right-click it and pick **Compare with …**. The files and the diff show everything that changed from the older commit to the newer one.
- Step to the previous or next file of a commit from the diff toolbar, with `Alt+↑` / `Alt+↓`, or with the arrow keys in **Changed Files**.
- Drag a column heading of the commit list to resize Author, Date or Hash, and right-click the headings to hide any of them.
- Move through the commit list with the arrow keys, `Page Up`/`Page Down` and `Home`/`End`; `Enter` opens the first file.

### Changed
- Arrow keys in the sidebar file list show the diff of each file they pass, instead of only moving the focus. Clicking a file shows its diff and leaves the keyboard in the list.

### Fixed
- Arrow keys in the sidebar file list did nothing after a click on a checkbox or on the ⋯ button of a row.

## 0.8.2

### Fixed
- Large files already open in GitDesk now jump to the first change when external edits move the diff out of view or when re-opening the same file.
- Toggling **Collapse unchanged** in Side-by-Side view keeps both panes centered on the active change instead of jumping back to line 1.
- Remounting the Side-by-Side diff editors reliably centers both panes on the first change.

## 0.8.1

### Fixed
- Buttons in the diff toolbars (previous and next change, fold, close and the others) sometimes needed two or three clicks.
- A change that can be shown in more than one place, such as an entry added to a JSON file whose lines start and end like its neighbours, is now marked where `git diff` marks it, instead of one or two lines off.
- Undo points saved before the extension was renamed from DiffLoom show up in Recovery again and no longer appear in the Git Log.
- The setting to keep commit message suggestions on your computer is honoured when it was set under the old name `diffloom.useAiForCommitMessages`.

## 0.8.0

### Added
- Undo for Git actions, and a Recovery tab that keeps the state before each of them.
- Changelists: group changes, drag files between groups, commit one group on its own. Each can keep a commit message, and one can receive all new changes.
- Include or revert single lines of a change.
- Add selected lines to the older commit they belong to, without a manual rebase.
- History of selected lines, also from before they moved or the file was renamed.
- Warnings before committing conflict markers and debugging leftovers.
- Branch menu with merge, rebase, rename and delete; dialogs for pull and push.
- Log filters for date and for added or removed code.
- Syntax colours, changed words, folding, staging, blame and reverting one change in the unified view.
- Keyboard navigation in the file list.
- Setting to keep commit message suggestions on your computer.
- Support for several repositories in one window.

### Changed
- New look with floating panels, smoother movement, and a layout that fits narrow editor columns.
- Long file lists and long unified diffs only draw what is in view.
- The commit view loads a quarter of the code it used to, and views refresh with fewer Git calls.
- Uses the Git your editor found, and says so when Git is missing.
- Shortcuts and menu names follow your operating system.

### Fixed
- Several cases in which reverting, staging or switching could lose uncommitted work.
- Pull, rebase and merge keep the staged part of your changes.
- Git commands in a terminal no longer fail with "index.lock exists" while GitDesk refreshes.
- A refresh no longer drops the older commits you had loaded in the log.
- Colours that could not be read in the light theme.

## 0.7.0

- Blame next to the code, and a banner to continue, skip or abort a merge or rebase.

## 0.6.0

- Stash manager, interactive rebase, file history, compare with a branch, light theme.

## 0.5.0

- Git log with branch graph and commit details.

## 0.4.0

- 3-way merge for conflicts.
