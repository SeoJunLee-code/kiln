# Games made with Kiln

Made a game with Kiln? Put it on the [progress page](https://seojunlee-code.github.io/kiln/progress/) with one small file.

1. Publish the game somewhere you control: GitHub Pages, itch.io, Cloudflare Pages, Netlify or Vercel (`kiln build` makes a folder you can upload as it is). Keep the source in a repository of yours on GitHub.
2. Add `gallery/entries/<name>.json`, where `<name>` is lowercase letters, digits and dashes:

```json
{
  "title": "Dodge the Creeps",
  "github": "your-github-name",
  "repo": "https://github.com/your-github-name/dodge",
  "url": "https://your-github-name.github.io/dodge/",
  "description": "A one-button dodging game, solved by `kiln solve` in 300 ticks.",
  "edition": "lite",
  "added": "2026-12-04"
}
```

3. Open a pull request with only that file. `node scripts/gallery.ts --check` runs the same check the bot runs.

If the file passes, the bot marks the check green, a maintainer merges it, and the site shows it after the next daily build. The rules are strict so that check is enough:

- Exactly these seven keys. Plain text only: no `<` or `>`, title up to 60 characters, description up to 200.
- `github` must be the account that opens the pull request, and `repo` must be a repository of that account.
- `url` must be https on `github.io`, `itch.io`, `pages.dev`, `netlify.app` or `vercel.app`.
- At most five files in the pull request, and nothing outside `gallery/entries/`. You can change or update only your own entry.

A pull request that breaks a rule is not rejected: the bot lists the broken rule in its job log, and a maintainer reads it. To take your game down, open a pull request that deletes your file: a maintainer merges it. A link that turns out to be unsafe or not yours is removed by a maintainer without notice.
