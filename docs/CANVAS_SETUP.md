# Canvas setup

Canvas OAuth lets students sign in with the school's Canvas account and authorize read access to their coursework. The server uses one Canvas site per deployment.

## Register the developer key

Ask the school's Canvas root-account administrator for an API developer key. Enable **Enforce Scopes** and **Allow Include Parameters**. WickCentral uses `include[]=submission` to read each student's assignment status. Grant these scopes.

```text
url:GET|/api/v1/users/:user_id/profile
url:GET|/api/v1/courses
url:GET|/api/v1/courses/:course_id/assignments
```

Register the exact WickCentral redirect URI in the key settings. For example, if `APP_ORIGIN` is `https://schedule.your-domain.example`, register `https://schedule.your-domain.example/auth/canvas/callback`. Enter the key ID and secret in `.env` and restart WickCentral.

```dotenv
CANVAS_ORIGIN=https://school.instructure.com
CANVAS_OAUTH_CLIENT_ID=your-developer-key-id
CANVAS_OAUTH_CLIENT_SECRET=your-developer-key-secret
```

Instructure documents [developer keys](https://developerdocs.instructure.com/services/canvas/oauth2/file.developer_keys) and the [OAuth authorization and refresh flows](https://developerdocs.instructure.com/services/canvas/oauth2/file.oauth_endpoints).

## Sign in and connect

- If you already have a WickCentral account, sign in the usual way. Open **Settings**, find **Canvas**, and choose **Connect Canvas** or **Enable Canvas sign-in**. After authorization, you can use either linked provider to sign in to that account.
- If you're new to WickCentral, choose **Continue with Canvas** and authorize access. A new account requires a Canvas login or primary email from an approved school domain.
- To add Google to a Canvas-first account, choose **Link Google account** in Settings. WickCentral checks the Google identity before activating Google sign-in and Classroom setup.

WickCentral imports active courses and assignments after connecting. It refreshes encrypted Canvas credentials as needed and checks coursework every 30 minutes while background sync is enabled. A rejected authorization pauses automatic sync until you reconnect Canvas. **Disconnect sync** erases WickCentral's OAuth credentials and preserves imported data and your Canvas sign-in. Manage the original authorization in Canvas under **Account â†’ Settings â†’ Approved Integrations**.

Previously saved personal tokens keep working. A deployment with only `CANVAS_ORIGIN` can still accept personal tokens from signed-in users. Enable the developer key for OAuth and Canvas sign-in.
