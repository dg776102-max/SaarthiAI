# Gmail verification codes (works on Render's free plan)

Render's free plan blocks the normal email ports (SMTP), so Saarthi sends mail through the **Gmail API** over HTTPS.

Set these four environment variables on Render (never commit them):

| Name | Value |
| --- | --- |
| `GMAIL_CLIENT_ID` | OAuth client ID from Google Cloud |
| `GMAIL_CLIENT_SECRET` | OAuth client secret |
| `GMAIL_REFRESH_TOKEN` | Refresh token for the sending Gmail account |
| `GMAIL_SENDER` | The Gmail address that sends the codes |

## How to get them
1. Google Cloud Console -> create a project -> **APIs & Services -> Library -> Gmail API -> Enable**.
2. **OAuth consent screen**: External, add your Gmail as a *test user* (then press **Publish app** so the token does not expire after 7 days).
3. **Credentials -> Create credentials -> OAuth client ID -> Web application**. Add the redirect URI `https://developers.google.com/oauthplayground`.
4. Open https://developers.google.com/oauthplayground -> gear icon -> tick **Use your own OAuth credentials** -> paste the client ID and secret.
5. In Step 1 choose scope `https://www.googleapis.com/auth/gmail.send` -> Authorize with the sending Gmail -> **Exchange authorization code for tokens** -> copy the **Refresh token**.

When all four are set, 2-step email verification switches on automatically (`TWO_STEP_LOGIN=false` turns it off).
SMTP (`SMTP_USER` + `SMTP_PASS` app password) still works on hosts that allow it.
