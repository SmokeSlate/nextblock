# Canvas setup for Next Block

For the hosted site, use `https://nextblock.fyi/auth/canvas/callback` as the callback. Students manage their connection in [Settings → Connections](https://nextblock.fyi/#settings/connections). Classroom stream alerts come from Google and do not use Canvas permissions.

Canvas OAuth lets students sign in with the school's Canvas account and authorize read access to their coursework. The server uses one Canvas site per deployment.

## Register the developer key

Ask the school's Canvas root-account administrator for an API developer key. Enable **Enforce Scopes** and **Allow Include Parameters**. Next Block uses `include[]=submission` to read each student's assignment status. Grant these scopes.

```text
url:GET|/api/v1/users/:user_id/profile
url:GET|/api/v1/courses
url:GET|/api/v1/courses/:course_id/assignments
```

Register the exact Next Block redirect URI in the key settings. For example, if `APP_ORIGIN` is `https://schedule.your-domain.example`, register `https://schedule.your-domain.example/auth/canvas/callback`. Enter the key ID and secret in `.env` and restart Next Block.

```dotenv
CANVAS_ORIGIN=https://school.instructure.com
CANVAS_OAUTH_CLIENT_ID=your-developer-key-id
CANVAS_OAUTH_CLIENT_SECRET=your-developer-key-secret
```

Instructure documents [developer keys](https://developerdocs.instructure.com/services/canvas/oauth2/file.developer_keys) and the [OAuth authorization and refresh flows](https://developerdocs.instructure.com/services/canvas/oauth2/file.oauth_endpoints).

## Sign in and connect

- If you already have a Next Block account, sign in the usual way. Open **Settings**, find **Canvas**, and choose **Connect Canvas** or **Enable Canvas sign-in**. After authorization, you can use either linked provider to sign in to that account.
- If you're new to Next Block, choose **Continue with Canvas** and authorize access. A new account requires a Canvas login or primary email from an approved school domain.
- To add Google to a Canvas-first account, choose **Link Google account** in Settings. Next Block checks the Google identity before activating Google sign-in and Classroom setup.

Next Block imports active courses and assignments after connecting. It refreshes encrypted Canvas credentials as needed and checks coursework every 30 minutes while background sync is enabled. A rejected authorization pauses automatic sync until you reconnect Canvas. **Disconnect sync** erases Next Block's OAuth credentials and preserves imported data and your Canvas sign-in. Manage the original authorization in Canvas under **Account â†’ Settings â†’ Approved Integrations**.

Previously saved personal tokens keep working. Set `CANVAS_ORIGIN` to let signed-in users connect with a personal token. Adding the developer key enables Canvas OAuth and Canvas sign-in alongside personal tokens.
