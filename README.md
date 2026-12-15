# SysAdmin Learning Path

A personal Linux / sysadmin learning site built with [Astro](https://astro.build) from an Obsidian vault, ready to deploy on Vercel. It includes flashcards, synced progress, a command cheat sheet, exam coverage and a study tutor.

- **`content/`** is the Obsidian vault: every note, plus `Linux-Roadmap.canvas`. You can open this folder in Obsidian and keep writing there.
- **22 spine nodes** (`01 - Navigation Basics` … `22 - Cloud & Virtualization`) are the top-level navigation: the *Spines* mega menu, the sidebar, and the cards on the home page.
- Every note's `parent:` decides where it sits in the tree. The order of notes inside a spine follows the canvas.
- `[[wikilinks]]`, `[[note|alias]]`, `[[note#heading]]`, callouts (`> [!tip]`, collapsible `> [!question]-`), tables and code all render as they do in Obsidian.
- Search is handled by [Pagefind](https://pagefind.app). The index is built after every build, so new pages are searchable straight away. Press `/` to search.
- `/sitemap-index.xml` and `/robots.txt` are regenerated on every build.
- `/roadmap/` draws the Obsidian canvas as an interactive map; `/roadmap/devops/` draws the DevOps track's canvas.
- **Material 3 dark blue theme** by default. The sun/moon button switches to the matching light scheme.
- **YouTube embeds**: any YouTube link on its own line, or `![caption](https://youtu.be/…)` (Obsidian's embed syntax), becomes a video player. The thumbnail loads first and the player only after a click, using youtube-nocookie. `youtu.be`, `watch?v=`, `shorts/`, `embed/` and `live/` links all work, and `?t=90` / `t=1m30s` start times are kept.

## Adding pages from the website

1. Click the lock icon in the top bar and enter your `EDIT_PASSWORD`. The password is kept in that browser only.
2. Then, on any note:
   - **Hover any paragraph, list, table or callout and click the + button** that appears beside it. Type the new page name and press *Create page*. A `→ [[New page]]` link is inserted **right after that block**, and the new note is created with `parent:` set to the current page.
   - **Sub-page** (top of the note) or **New page** (top bar) creates a page and adds it to a `## Sub-pages` list on its parent.
   - **Orange dashed links** point to notes that don't exist yet. Click one to create that note.
   - **Video** (top of the note), or **+ → YouTube video** after any block, embeds a YouTube video. It goes right after that block, or under a `## Videos` section. The new-page dialog also has an optional YouTube link field.
   - **Edit** opens the note's Markdown, loaded fresh from GitHub, in an editor.

Each action is a single commit to this GitHub repo. Vercel redeploys automatically (about a minute), and the new page then appears in the navigation, search and sitemap. The dialog waits for the deploy and then opens the new page.

## Study tools

None of these change the markdown. Everything is read from the notes at build time, so editing a note in Obsidian and pushing it updates them all.

- **Outline** (list icon in the top bar): the right column shows the note's headings as a collapsible tree. You can filter it, expand it to level 1, 2 and so on, and it highlights the chapter you are reading. Hide it with the X or the top-bar button; the choice is remembered. On smaller screens it opens as a drawer from the right.
- **Fold headings**: hover a heading (on touch screens, tap the arrow beside it) to collapse its section; a collapsed section shows a "…" you can click to open it again. Alt-click folds or unfolds every heading at that level, and the two buttons at the top of the outline collapse or expand everything. Folds are remembered per note. Jumping to a heading from the outline, a link or search opens whatever hides it.
- **Flashcards** (`/review/`): every `> [!question]` callout becomes a card. The callout title is the question and its body is the answer. Cards use spaced repetition (Again/Hard/Good/Easy, keys 1-4). A card counts as mastered once its interval reaches 21 days. Leading numbers like "3." are ignored, so renumbering questions keeps your history. Rewording a question starts that card fresh. Before revealing, you can say how sure you are: **Sure** (S), **Not sure** (N) or **Guess** (G); Space reveals without a rating. A card you were sure about and still got wrong is a *confident miss*: it is scheduled a little more often from then on and shows up under Problem spots.
- **Read-the-output cards.** A `> [!output] Question` callout whose body starts with a code block (real command output or a log line) followed by the explanation. On the page the output stays visible and the explanation folds under *What it means*; in Flashcards the front shows the question and the output, the back the explanation. The *Card type* menu (or `/review/?kind=output`) narrows the session to these cards. Notes put them in a `## Read the Output` section before the Self-Check Questions; use output actually seen in a lab, never invented output.
- **Hands-on checklists**: `- [ ]` items in notes can be ticked on the site. **Verify my work** (on notes with tasks) has the tutor write one read-only check per task, the way an exam grader would check it: a command and what its output should show, or a self-check for tasks you cannot check with a command. The checks appear under each task with a copy button. They are written once and kept on that device, and rewritten only when the tasks change. Needs the tutor (unlocked).
- **Reading**: each note shows its reading time, a thin progress line under the top bar, and, when you come back to a note you left halfway, a **Continue from** prompt that takes you to the heading where you stopped (kept per note on that device).
- **Focus mode**: press **F** on a note (or the corners icon in the top bar) to hide the sidebar, the outline and the top bar and keep just the text. Move to the top of the window (or tap the top edge on a phone) to get the menu back; **F** or **Esc** leaves. It stays on while you move between notes in that tab.
- **Checkpoint**: when you reach the end of a note, three of its flashcards (due and new ones first) come up right there, graded like normal reviews, followed by **Mark Learned** and **Next note**. Answering from memory right after reading is what makes it stick.
- **Topic status**: every note has Not started / Learning / Learned buttons. Progress bars in the sidebar and on **Progress by spine** (`/progress/`) add these up per spine. The dashboard has the totals, streak and plan; `/progress/` is the detail per spine, the notes in progress and the backup.
- **Re-read schedule**: a note marked Learned comes back for a quick re-read after 3 days, then 2 weeks, 6 weeks, 4 months and a year. When one is due, the note shows a banner: **Still clear** moves it to the next, longer interval; **I'd forgotten parts** starts it over at 3 days. Scoring 70% or more in Explain it back on a due note counts as a clear re-read. Due notes appear in the dashboard plan.
- **Commands** (`/commands/`): the cheat sheet and the command explainer on one page. One box: type a command or any text to filter, or paste a full command to break it down.
  - **Cheat sheet**: built from the notes' `bash`/`sh`/`shell`/`console` code blocks. Each example's description comes from its trailing `# comment`, or from the comment on the line above. Each example links back to the note heading it came from.
- **Mixed review** (`/mix/`): the quickest daily session. Everything that is due (flashcards, commands, options, config blanks, error messages) shuffled together and spread evenly, plus a few new items from the notes you mark Learning, and the re-reads that are due at the end. Pick 15 to 80 items, and whether new items come from the notes you are learning or from all notes. **Skip for good** hides a drill item that makes no sense out of context. Mixing the kinds is harder than doing one at a time, which is why it sticks better. Two more kinds come in on their own: **hands-on tasks** you ticked off a week or more ago come back as "Can you still do this without the note?" (up to two a session; the answer is the Verify my work check if you have generated one, and they then follow the normal schedule), and, once a day when unlocked, a **linking question**: the tutor asks one question that needs two notes you have learned that link to each other, and grades your reasoning. It uses the same schedule and progress as the separate pages, and new items count toward the same daily limits.
- **Drill** (`/drill/`), four modes, all with spaced repetition:
  - **Commands**: you see what a command does (its comment in the notes) and type the command from memory. Spacing, a leading `sudo` or `$` and quote style are ignored; the same words in a different order also count. Otherwise you see what was missing and grade yourself. **Hint** (or Tab in an empty box) shows the command name, then the shape of the answer; after a hint the best grade is Hard.
  - **Options**: the command with its options blanked out; type just the options, in any order (`-la` = `-l -a`).
  - **Errors**: a real error message; work out the cause and the fix (writing it down is optional), then compare and grade yourself. The errors live in `src/data/errors.yaml`, each linked to the notes that explain it. Add your own there; keep an entry's `id` unchanged so its history stays.
  - **Config**: a config block from the notes (systemd units and other ini files, sshd_config, yaml, crontabs, sudoers, nginx...) with one part blanked out, usually the directive name; for cron lines the schedule, for sudoers the rule. Type what goes in the blank. Built from the notes' `ini`, `conf`, `yaml`, `cron`, `sudoers`, `sshdconfig`, `nginx`, `haproxy`, `toml` and `hcl` blocks; lines with a comment are preferred, and a blank is skipped when the answer can be read off another line.
  By default it drills the notes you marked Learning or Learned; pick All notes or one spine instead (with nothing marked yet, the page offers to start with spine 01 or use all notes). **Skip for good** hides a prompt that makes no sense out of context.
- **Runbooks** (`/runbooks/`): step-by-step procedures in `content/Runbooks/`, one note each, written in Obsidian or created on the site (**New runbook**, or click one of the ideas). New ones start from a template: goal, before you start, steps (`### 1. ...` headings under `## Steps`), verify, roll back, pitfalls and related notes. **Run mode** shows one step at a time full screen, with copy buttons, a timer and roll back one click away; finishing a run records it in your progress. Run mode fades as you practise: the first run shows everything, runs 2 and 3 hide the commands until you reveal them (R), and from the fourth run on only the step titles show, so you do each step from memory and check after. The finish screen says how many you had to look at. The **Help** menu in run mode overrides the automatic level for that runbook. The tutor's **Review runbook** action checks a runbook like a senior sysadmin would.
- **Break-fix lab** (`/breakfix/`): troubleshooting practice on a simulated broken server. You get a ticket and a root shell; type real commands and the tutor answers as that server would, including the clues the fault leaves behind. Fix it, then click **I found it** and write your diagnosis (or **Give up and show me**) for a debrief: the root cause, what you did well, what you missed and how a senior admin would work it, plus the notes to read. The score and result are saved in your progress, and the dashboard suggests the next unsolved scenario, easiest first. A session in progress survives a reload. The scenarios live in `src/data/scenarios.yaml`: the ticket, the hidden fault, the evidence the server shows, the fix and the related notes. The fault and fix only go to the tutor on the server, never to the page. Add your own; keep an `id` unchanged so its history stays. A session costs a little more than a tutor question, since each command is one short call. Needs the tutor (unlocked, `ANTHROPIC_API_KEY`).
  - **Breakdown**: a pasted command, pipelines included, shows each command in the pipeline with the notes that use it and your own examples of the same options, and the list below narrows to those commands, with examples using your options first. No tutor needed. Every example in the list has an **Explain** button that loads it into the box.
  - **Explained**: unlocked, the tutor explains the command piece by piece, warns about what can go wrong and suggests a safe way to try it. It runs only when you press Explain (or Enter), never while you type. The drill links here from every command. The old `/explain/` address forwards here, `?c=` links included.
- **Explain it back** (on every note): write what you know about the note from memory, as if to a junior colleague, and the tutor grades it against the note: a score, what you got right, the gaps, any mistakes and what to do next. The last score shows on the button and counts toward your progress. Marking a note Learned without a score of 70% or more shows a gentle reminder. Needs the tutor (unlocked, `ANTHROPIC_API_KEY`).
- **Dashboard** (`/dashboard/`): today's plan (a mixed review, flashcards and drill items due, the next note to read where you left off, learned notes due for a re-read, the runbook you have not run for longest, the next break-fix scenario, your weakest exam objective), a weekly summary (this week or last, with suggested focus), problem spots (the notes and items you keep missing, confident misses first; a flashcard there has **Rewrite**, where the tutor diagnoses why the card is hard and rewrites it, often splitting it in two, and **Replace in note** swaps the old callout for the new cards in the note; the new card starts fresh after the next deploy), how well you know what you know (how often Sure, Not sure and Guess turn out right), your streak, a 13-week activity chart, overall totals and readiness for each exam. A study action is a graded card or command, a ticked task, a status change or a finished run.
- **Exam coverage** (`/exams/`): RHCSA, Linux+ and LPIC-1 objectives with the notes that cover each one, your readiness, objectives still to do, and objectives no note covers yet. Each objective can open a review deck of just its cards. The objectives live in `src/data/exams/*.yaml`, not in the notes. Notes are linked automatically when their **Certification mapping** table mentions an objective. LPIC-1 rows match by objective number, and the others match by the regular expression in `match`. Fix a wrong or missing link in the YAML (`notes:` to add a note, `skip:` to remove one), never in the note. To add another exam, copy a YAML file; its `row` is the exam's label in the mapping tables.
- **Tutor** (school-cap icon in the top bar, or **Ask the tutor** on a note): a side panel that answers questions about the note you are reading. On phones it opens as a bottom sheet. It reads the latest version of the note from GitHub. Quick actions: explain simpler, quiz me, **why does it fail?** (a realistic failure from the topic: output, a log or a config, and you explain why it happens and what you would check; it grades your reasoning), lab task, **connect two topics** (one question that needs this note and a related one you have studied, then it grades your answer), make flashcards and key points. Select text in a note and click **Ask about this** to ask about that passage. Generated flashcards can be added to the note with one click, which commits to the note like the Edit button does; nothing else the tutor does changes a note. It needs `ANTHROPIC_API_KEY` and works only while unlocked. Each question costs a few cents at most. The note is cached between questions in a conversation, which keeps follow-ups cheap.

- **Phones**: a bottom bar keeps Today (dashboard), Review (mixed review), Notes (the sidebar), Search and the Tutor within thumb reach. It hides while you type.
- **Offline and installable**: the site is a web app you can install (Add to Home screen, or the install icon in a desktop browser). A service worker keeps the study pages (dashboard, mixed review, flashcards, drill), the study data and every note you have opened, so they work without a connection. Progress made offline is saved on the device and syncs as soon as you are back online. The tutor and saving notes need a connection.
- **Undo** (flashcards, drill and mixed review): the Undo button next to the stats, or U (Ctrl+Z works too), takes back the last grade or skip and shows that item again.
- **Locked site**: everything that needs the tutor (the panel, Explain it back, Verify my work, the break-fix lab, the explanations on the Commands page) opens the unlock dialog when you use it while locked, saying what needs it, and carries on once you unlock. If the saved password stops working (changed in Vercel), the site forgets it and says so instead of failing quietly.

### Progress sync

Progress is saved in the browser first. Once you unlock with the lock icon (the edit password) on a device, that device also syncs through `/api/progress`. Sync stores `progress.json` on a separate branch, `progress-data`, which is created automatically on the first save. Changes are merged item by item, and the newest change wins. That makes it safe to study on a phone and a laptop. `vercel.json` turns off deployments for that branch, so saving progress never triggers a rebuild. Set `PROGRESS_BRANCH` to use a different branch name. `/progress/` also has Export and Import (JSON) as a manual backup. The small cloud chip at the top of the study pages shows the sync state: "This device only" (click it to unlock), "Synced 9:41", "Offline, saved here" (it syncs by itself when the connection is back), or "Sync failed" (hover for the reason; your progress is still safe in the browser).

Moving between devices:

- **Pull on return**: coming back to a tab that was left open (at most once a minute) fetches what your other devices did meanwhile, so a phone left in the background does not show this morning's state.
- **Settings follow you**: new cards per day, the flashcard deck, drill mode and source, and the mixed review length and source are stored with your progress (`prefs`), so every device uses the same daily allowance.
- **Sessions continue anywhere**: Mixed review, Flashcards and each Drill mode save the session in progress (`sessions`): the items left, the counters and a half-typed answer. Reopening the page, on this device or another, continues it ("Continued your session from your Windows PC"), as long as the filters are the same and it is less than 3 days old; **Start a new session** discards it. Items graded meanwhile on another device are left out. If another device moves the same session on while it is open here, the page offers **Switch to it**. The dashboard lists unfinished sessions under **Continue where you left off**.
- **Reading place**: the section you reached in a note is shared when you leave the page, so the note offers to continue there on your other devices too.
- **Pause**: after two minutes without activity, or when you come back to a hidden tab after more than 30 seconds, the item is covered with "Paused" and where you were. Nothing is timed or graded while paused; the first key or click only resumes.

The study data (`/data/*.json`: cards, commands, config blanks, errors) is built with the site and cached in the browser for 10 minutes, so moving between the study pages does not download it again. `scripts/pagefind.mjs` adds that header to the Vercel output after the build.

## Tracks: Linux first, then DevOps

The site has two tracks. The Linux Sysadmin track is the 22 numbered spines above. The DevOps track is a second set of spines, `D01 - Git and Version Control` … `D14 - Reliability and Incident Response`, under the `DevOps Roadmap` index note (with its own `DevOps-Roadmap.canvas`). The Linux spines were not renamed, so no progress is lost.

- **Frontmatter**: DevOps spines carry `track: devops`. Notes without `track:` belong to the Linux track (a note under a DevOps spine inherits the track from its spine).
- **`planned: true`** marks a spine that is only an outline. Planned spines show in the menus and on the roadmap (dimmed), but are left out of flashcards, the drill, mixed review, the daily plan and topic counts. To start a spine, remove `planned: true` and add notes with `parent: "[[D0x - …]]"`. D01 (Git) is already open.
- **`requires:`** lists the spines a spine builds on, as wikilinks (for example `requires: ["[[13 - Networking]]"]`). The spine page shows a *Ready when* section with a progress bar for each one. A prerequisite counts as done once 80% of its notes are learned (`READY_AT` in `src/lib/tracks.ts`). These are soft prerequisites: nothing is locked.
- **Active track**: the switch on the DevOps Roadmap page (Linux Sysadmin / DevOps) decides which track the dashboard's daily plan suggests new notes from. It is stored with your progress and syncs. While Linux is active, the plan mentions DevOps spines whose prerequisites you have finished.
- The D06 note is named `D06 - CI-CD` because `/` cannot be used in a file name.
- **Where this leads**: a Linux note that a note of another track links to shows those spines at the bottom of the page (*Where this leads*). Each DevOps spine's *Already in your notes* list is what feeds this, so adding a Linux note there, or linking it from a DevOps topic note, links the two. The Linux notes themselves are not changed.
- **Using AI here**: every DevOps spine has a section on where AI helps in that area and how to keep it safe; the DevOps Roadmap page has the rules that apply to all of them (AI drafts, tools verify; least privilege for agents; untrusted input stays untrusted).

## Deploying on Vercel

1. Import this repository in Vercel. It detects Astro, and the build command is `npm run build`.
2. Add these **Environment Variables** in Project → Settings:

   | Variable | Required | Value |
   |---|---|---|
   | `EDIT_PASSWORD` | yes | Any password; it unlocks editing |
   | `GITHUB_TOKEN` | yes | A [fine-grained token](https://github.com/settings/personal-access-tokens/new) limited to **this repository** with **Contents: Read and write** |
   | `GITHUB_REPO` | no | `owner/repo`. Detected automatically on Vercel |
   | `GITHUB_BRANCH` | no | Branch to commit to. Defaults to the deployed branch |
   | `ANTHROPIC_API_KEY` | no | Enables the tutor panel. Create one at console.anthropic.com |
   | `PROGRESS_BRANCH` | no | Branch for synced study progress. Defaults to `progress-data` |
   | `SITE_URL` | no | Public URL for the sitemap, e.g. `https://linux.example.com`. Defaults to the Vercel production domain |

3. Redeploy. Without `EDIT_PASSWORD` and `GITHUB_TOKEN` the site still works; only editing is disabled.

## Local development

```bash
npm install
npm run dev      # http://localhost:4321  (search needs a build)
npm run build    # site + search index + sitemap
```

To test editing locally, copy `.env.example` to `.env` and fill it in. Commits will go to the real repository.

## Writing notes: conventions

- **Distribution labels.** When a command or path differs between distributions, label it `# RHEL` or `# Ubuntu` in shell blocks (as a trailing comment or a comment line above), and **RHEL:** / **Ubuntu:** in prose and tables. Add a version only when it matters (`# RHEL 10`, `# Ubuntu 24.04`). "RHEL" covers Rocky and AlmaLinux, "Ubuntu" covers Debian; name those only where they really differ (repository IDs, defaults). Commands without a label work on both.
- **Verified date.** Add `verified: YYYY-MM-DD` to the frontmatter when you have checked a note's commands and facts against current releases. Note pages show the date, and the dashboard lists notes older than a year and notes never checked.
- **Standard blocks.** Sub-notes carry a `[!abstract] What you will be able to do after this note` callout, a `[!tip] Certification mapping` table (the exams page reads its rows), a Hands-On Checklist, Self-Check Questions (`> [!question]-`, which become flashcards) and a Quick Cheat Sheet.
- **Checks.** `npm run check` verifies that every `[[link]]` resolves, that there are no emoji, that complete shell scripts (blocks starting with `#!`) pass `bash -n` and ShellCheck, that verified dates are valid, and (as a warning only) that every spine note lists all of its sub-notes. The same checks and the build run in GitHub Actions on every push (`.github/workflows/content-checks.yml`).
- **Spine notes.** Each spine (01-22, and D01-D14 once they have sub-notes) has a generated "Sub-notes in reading order" list. After adding, moving or renaming a note, run `npm run spine-lists` to rewrite those lists (until then, `npm run check` and the GitHub run show a warning, not a failure); the text above and below them, such as the capstone task, is left alone.
- **Practice lab.** `lab/` is a kit with two practice machines (Ubuntu 24.04 and AlmaLinux 10 as systemd containers for Docker or Podman, plus a Vagrantfile for the disk, SELinux and boot labs) and the `lab` command: `up`, `shell`, `reset`, `setup`/`check` for lesson labs, `break`/`hint`/`verify` for break-fix scenarios. `npm run build` packs it into `/lab-kit.tar.gz`; the Practice lab page (`/practice/`) explains the setup and lists every lesson lab with its status. See `lab/README.md`.
- **Lesson labs.** A `> [!lab] Lab \`id\`: title` box at the end of a lesson, with the task, the commands and a `- [ ] Lab \`id\` passed` line. Its check script is `lab/labs/<id>.sh` (the build fails if it is missing). `lab check <id>` ends with `LAB <id> PASS`; pasting that into the box ticks it. Lab commands are kept out of Drill.
- **Real break-fix.** A scenario in `src/data/scenarios.yaml` with a script `lab/breakfix/<id>.sh` (`do_break`, `verify`, `# hint:` lines) gets "Practice it on a real machine" on the Break-fix page; the `BREAKFIX <id> PASS 14m hints 1` line records time and hints (synced).
- **Your own notes.** Pages made with the Sub-page button get `author: me` in their frontmatter (add it by hand to any page you write yourself). They show a "My note" label and a dashed outline in Sub-pages cards, are listed under "My notes" on the dashboard and under the **Source** filter in search, and are kept out of flashcards, the weekly plan, spine time estimates and the freshness counts.
- **Lesson mode.** A switch above each sub-note (remembered and synced) shows a long note one `## ` section at a time, with Back/Next, an estimate per lesson and the minutes left. The note's place is remembered per note on that device; links and table-of-contents jumps open the right lesson. Connections is shown with the last lesson. Notes with fewer than three sections are left as they are.
- **Freshness report.** `npm run freshness` lists notes whose `verified:` date is missing or older than 180 days (`--days N` to change), and product versions mentioned in notes (Ubuntu, Debian, RHEL, nginx, Python, Go, Node.js, PostgreSQL, Kubernetes, Docker) that have reached end of life according to endoflife.date. It never fails: an old version is often mentioned on purpose. A scheduled GitHub run (`.github/workflows/freshness.yml`, the 3rd of each month, or run it by hand from the Actions tab) writes the report to the job summary and keeps one open issue, "Content freshness report", up to date. `--offline file.json` reads release data from a file instead of the network.
- **Checked capstones (D01-D05).** Each of these spine notes links a script in `public/labs/verify-dNN.sh` under "Check it". Run it on the lab machine; it ends with a line such as `CAPSTONE d05 PASS 1,2,3 FAIL 4`. Paste that line into the box on the spine page and the tasks that passed are ticked (and synced like any other tick). Tasks the script cannot judge are reported as SKIP and stay yours to tick.

## Future work

- **Exam focus toggle (RHEL or Ubuntu).** A switch that dims or hides commands for the distribution you are not studying, for example RHEL only while preparing for the RHCSA. The consistent `# RHEL` / `# Ubuntu` and **RHEL:** / **Ubuntu:** labels above are the groundwork: a remark plugin can tag labelled lines, table rows and paragraphs with `data-distro` and the toggle can filter on it. Not built yet; until then both distributions are always shown.
- **DevOps exam coverage.** Add CKA, CKAD, CKS and HashiCorp Terraform Associate objective lists to `src/data/exams/`, so the Exams page tracks the DevOps track the way it tracks RHCSA, LFCS, LPIC-1 and Linux+. The sub-notes' `[!tip] Certification mapping` tables already name these exams; the objective files and the mapping rows that the exams page reads are the missing part.

## Project layout

```
content/                 Obsidian vault (notes, Linux-Roadmap.canvas, DevOps-Roadmap.canvas)
content/Runbooks/        runbooks (notes with type: runbook)
src/lib/vault.mjs        reads notes, resolves [[links]] and aliases
src/lib/remark-vault.mjs wikilinks, callouts, "add page here" anchors
src/lib/site.mjs         spine tree, tracks, canvas ordering, backlinks, prev/next
src/lib/tracks.ts        track readiness (Ready when) and the active track
src/components/Ready.astro  the Ready when section and chips
src/components/RoadmapView.astro  the canvas map (used by /roadmap/ and /roadmap/devops/)
src/lib/insert.mjs       inserts the new link into the parent note
src/pages/api/*          password check + GitHub commits (serverless)
src/lib/study.mjs        flashcards + checklists extracted from notes
src/lib/commands.mjs     command cheat sheet extracted from shell blocks
src/lib/srs.ts           spaced-repetition scheduling
src/lib/readiness.ts     exam readiness scoring (exams page + dashboard)
src/lib/drill-items.ts   drill items from the commands and errors data
src/data/errors.yaml     error-message drill (edit freely)
src/lib/configs.mjs      config blanks extracted from the notes' config blocks
src/pages/mix.astro      mixed review (incl. hands-on recall and linking questions)
src/components/Checkpoint.astro  end-of-note checkpoint
src/lib/confidence.ts    Sure / Not sure / Guess ratings and calibration
public/sw.js             offline support (service worker); manifest + icons in public/
src/components/Verify.astro  Verify my work (checks for hands-on tasks)
src/components/ExplainBack.astro  the Explain it back dialog
src/components/RunMode.astro  runbook run mode
src/components/Fold.astro    collapsible headings
src/components/Reread.astro  the re-read banner (schedule in src/lib/reread.ts)
src/data/scenarios.yaml  break-fix lab scenarios (edit freely)
src/pages/breakfix.astro the break-fix lab
src/pages/explain.astro  forwards the old explainer address to /commands/
src/lib/ask-client.ts    streaming client for the tutor API
src/lib/exams.mjs        exam objectives linked to notes
src/data/exams/*.yaml    exam objectives (edit these, not the notes)
src/pages/api/ask.ts     the tutor (Claude API, streamed)
src/components/Tutor.astro  the tutor panel
src/lib/progress-*       local progress store, merge and sync
src/components/EditTools.astro   the add/edit dialogs
scripts/pagefind.mjs     builds the search index after `astro build`
scripts/check-content.mjs  content checks (npm run check, also run in CI)
scripts/spine-lists.mjs    rewrites the sub-note lists in the spine notes (npm run spine-lists)
```
