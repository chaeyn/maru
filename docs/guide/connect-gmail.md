# Connect Gmail

Connect a Google account so a bot can read your mail and leave replies as drafts. It takes about 2 minutes. [한국어](../ko/guide/connect-gmail.md)

You need Maru connected to a server (see [Install Maru](../install.md)).

## Steps

1. Click **Connect apps** in the sidebar.
2. Open **Gmail**. Click **Install** if it is not installed yet.
3. Click **Add account**. The label field is optional: leave it blank to name the account from the part before the `@`, or type a short label such as `work` (lowercase letters, digits, and hyphens).
4. Maru opens your browser. Pick the Google account and allow access. Maru shows **Finish signing in to Gmail in your browser…** until you are done.
5. Until Google verifies Maru, its sign-in page warns that it has not verified this app. Choose **Advanced**, then **Go to Maru**. You do this once for each account.

The account now shows under **Accounts**. Ask the bot to look at your mail to try it.

## More than one account

Add each account the same way. The first one is the **Default**. Use **Make default** to change it. Under **Notes for bots**, write what an account is for, such as "the company workspace", so a bot picks the right one.

## What the bot can do

Under **Permissions**, each tool has a rule. Read tools run freely. Tools that write, send, or cannot be undone ask first. A reply to another person stops as a draft card for you to approve, in every permission mode.

## When it does not work

- **Sign in again.** If an account needs attention, the sidebar shows a count next to **Connect apps**. Open it and use **Sign in again**.
- **No built-in Google client.** If the dialog says this build has none, or you want your own, open **Use my own Google client** and follow its three steps: create a Desktop app client in the Google Cloud console, then paste its client ID and client secret. A personal client serves only the account that created it.
- **A gateway.** To sign in through a Google gateway you host or were invited to, see [Host your own Google gateway](../self-hosting-google-gateway.md).

Sign-ins and secrets stay on Maru Server. They are never shown again or sent to a bot. **Sign out** deletes the account's credential from the server.
