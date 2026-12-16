# Preview Next Block locally

The public site at `https://nextblock.fyi` uses real accounts. The former beta address redirects there. For a preview with fictional students, use a local demo database. Use Node 22.16 or newer.

## PowerShell

```powershell
$env:NEXT_BLOCK_SITE = 'true'
$env:DATABASE_PATH = './data/nextblock-demo.db'
npm run demo
```

## macOS or Linux

```sh
NEXT_BLOCK_SITE=true DATABASE_PATH=./data/nextblock-demo.db npm run demo
```

Open [the local app](http://localhost:3000) and use the demo sign-in. The demo clears the Apps Script connection and disables background sync. Keep its database separate from production. A demo login cannot test school authorization.

## What to check

1. Open [/privacy](http://localhost:3000/privacy) and [/terms](http://localhost:3000/terms) while signed out.
2. Sign in and switch between a weekday and a weekend. Open a class, add a personal task, then rename it and set a deadline.
3. Open the bell and dismiss a Classroom alert. The post should remain in the stream.
4. In Settings, create a class without linking a course. Reload and check its name and room.
5. Run `npm run check` and `npm test`. See [production routing](NEXT_BLOCK_BETA.md) for the browser suites and [deployment](../DEPLOY.md) for school sign-in.

Keep production credentials and student exports out of previews. Use a separate school-approved project and callback origin if you need to test an actual provider.
