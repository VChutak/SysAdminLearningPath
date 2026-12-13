# SysAdmin Learning Path

A personal Linux / sysadmin learning site built with [Astro](https://astro.build) from an Obsidian vault and ready to deploy on Vercel.

- **`content/`** is the Obsidian vault: every note, plus `Linux-Roadmap.canvas`. You can open this folder in Obsidian and keep writing there.
- **22 spine nodes** (`01 - Navigation Basics` … `22 - Cloud & Virtualization`) are the top-level navigation: the *Spines* mega menu, the sidebar, and the cards on the home page.
- Every note's `parent:` decides where it sits in the tree. The order of notes inside a spine follows the canvas.
- `[[wikilinks]]`, `[[note|alias]]`, `[[note#heading]]`, callouts (`> [!tip]`, collapsible `> [!question]-`), tables and code all render as they do in Obsidian.
- Search is handled by [Pagefind](https://pagefind.app). The index is built after every build, so new pages are searchable straight away. Press `/` to search.
- `/sitemap-index.xml` and `/robots.txt` are regenerated on every build.
- `/roadmap/` draws the Obsidian canvas as an interactive map.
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

## Deploying on Vercel

1. Import this repository in Vercel. It detects Astro, and the build command is `npm run build`.
2. Add these **Environment Variables** in Project → Settings:

   | Variable | Required | Value |
   |---|---|---|
   | `EDIT_PASSWORD` | yes | Any password; it unlocks editing |
   | `GITHUB_TOKEN` | yes | A [fine-grained token](https://github.com/settings/personal-access-tokens/new) limited to **this repository** with **Contents: Read and write** |
   | `GITHUB_REPO` | no | `owner/repo`. Detected automatically on Vercel |
   | `GITHUB_BRANCH` | no | Branch to commit to. Defaults to the deployed branch |
   | `SITE_URL` | no | Public URL for the sitemap, e.g. `https://linux.example.com`. Defaults to the Vercel production domain |

3. Redeploy. Without `EDIT_PASSWORD` and `GITHUB_TOKEN` the site still works; only editing is disabled.

## Local development

```bash
npm install
npm run dev      # http://localhost:4321  (search needs a build)
npm run build    # site + search index + sitemap
```

To test editing locally, copy `.env.example` to `.env` and fill it in. Commits will go to the real repository.

## Project layout

```
content/                 Obsidian vault (notes + Linux-Roadmap.canvas)
src/lib/vault.mjs        reads notes, resolves [[links]] and aliases
src/lib/remark-vault.mjs wikilinks, callouts, "add page here" anchors
src/lib/site.mjs         spine tree, canvas ordering, backlinks, prev/next
src/lib/insert.mjs       inserts the new link into the parent note
src/pages/api/*          password check + GitHub commits (serverless)
src/components/EditTools.astro   the add/edit dialogs
scripts/pagefind.mjs     builds the search index after `astro build`
```
