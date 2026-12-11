# Apps Script setup

Google OAuth handles WickCentral sign-in. Google Classroom and Calendar permissions live inside a separate, centrally managed Apps Script web app that sends signed snapshots. See [sign-in setup](../DEPLOY.md#2-set-up-sign-in-and-classroom).

Apps Script asks each student to authorize Classroom and Calendar access. A Workspace administrator may block those scopes. This setup does not bypass school policy or Google's verification rules.

## 1. Create the script

1. Open [script.google.com](https://script.google.com) with the school-approved operator account.
2. Create a standalone project named `WickCentral Bridge`.
3. Replace `Code.gs` with [Code.gs](../google-apps-script/Code.gs).
4. Open the project manifest and replace it with [appsscript.json](../google-apps-script/appsscript.json).
5. Share the standalone script file with the school domain as **Viewer** so student-created installable triggers can run. Never give students edit access. The server trusts data signed with this project's secret.

The manifest enables the Advanced Classroom and Calendar services. If the editor asks you to enable the matching APIs in the script's Cloud project, enable only those two.

## 2. Configure Script Properties

Open **Project Settings**, then add these Script Properties:

```text
WICKCENTRAL_URL=https://schedule.your-domain.example
WICKCENTRAL_SHARED_SECRET=the value from APPS_SCRIPT_SHARED_SECRET in .env
# Optional. Defaults to WICKCENTRAL_URL + /bridge/v1/runtime.
WICKCENTRAL_SCRIPT_URL=https://schedule.your-domain.example/bridge/v1/runtime
```

`WICKCENTRAL_URL` must be the exact public HTTPS origin without a trailing slash. Keep the shared secret out of source code, logs, screenshots, and student-accessible documents.

## 3. Deploy the web app

Choose **Deploy**, **New deployment**, and **Web app**.

- Execute as: **User accessing the web app**
- Who has access: your school domain

Copy the deployed `/exec` URL into `APPS_SCRIPT_WEB_APP_URL` in WickCentral's `.env`. A deployment URL looks like:

```text
https://script.google.com/macros/s/DEPLOYMENT_ID/exec
```

The deployed `Code.gs` is a small bootstrap. The background trigger downloads the signed runtime from `/bridge/v1/runtime`, verifies it with the shared secret, and stores it in chunked Script Properties. It checks for an update every five minutes and keeps the last verified copy if an update check fails. Create a new Apps Script deployment only when the bootstrap or manifest changes; normal runtime releases are delivered by WickCentral.

Temporary network, server, and Google API errors are retried with short delays. Repeated failures use a one-to-fifteen-minute backoff so the trigger does not hammer a failing service or fill the execution log. The first failure and later checkpoints are reported to WickCentral with an error category, never with Classroom content. A successful cycle clears the backoff and the visible sync error.

Reconnect is also the trigger-repair path. After Google confirms the user's scopes, the bootstrap creates a replacement recurring trigger before deleting the old one. If creation fails, the existing trigger is preserved and the authorization page shows the setup error. Setup and repair then require one successful Classroom cycle before returning to WickCentral. A trigger Google cannot start must be repaired with **Repair Google sync** in WickCentral. Current setup creates no one-shot triggers because Google retains completed `after()` triggers as disabled dashboard rows.

## 4. Authorize and test

1. Start WickCentral.
2. Sign in and choose **Connect Google Classroom** in Settings. On a legacy deployment without Google OAuth, choose **Continue through Apps Script** on the sign-in page.
3. Sign in with the intended school account and approve the requested permissions.
4. WickCentral opens the script in a small separate window. The script pairs the account, rotates the recurring one-minute trigger, and runs one complete Classroom cycle while Google can still show missing-permission errors.
5. The script submits the secure callback only after that cycle succeeds. Classes should already be saved when focus returns to WickCentral; use **Refresh data** to read the completed snapshot. Open **Phone calendar setup** to enable calendar publishing.

The Apps Script only reads Classroom and updates WickCentral's dedicated secondary Google Calendar. It does not request Gmail access.

Calendar sync creates a secondary calendar named `WickCentral Automatic Schedule`. The script refuses to modify the primary calendar or a saved calendar whose owner marker does not match.

## 5. Disconnect

Disconnecting in WickCentral rejects later bridge cycles and removes imported Classroom records. It cannot remove a trigger that runs in the student's Google account.

To stop the source completely, open the Apps Script project while signed in as that student, remove the `syncWickCentral` trigger, and revoke the script under the Google account's connected apps if desired.

## Limits

- Time-driven triggers are not exact. A one-minute trigger can run late.
- The first recurring trigger may start later than one minute because Google schedules time-based triggers on a best-effort basis. This does not hold the authorization page open.
- Script Properties cache the hosted runtime in 8,000-character chunks because Apps Script limits individual property values.
- Apps Script, Classroom, and Calendar quotas apply per account.
