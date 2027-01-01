# Team journal

[Open the journal](https://gear-xr-office.onrender.com/#journal) and connect with a private invitation. Select Project history to read the starting brief and research decisions, or search by a term such as ABCA-2. Search results include the source, display name and time. Use Copy entry link to point someone to the same record. The recipient needs their own access. A copied export is a separate plaintext file outside the access controls.

## Access

The owner unlocks Menu → Owner tools, then chooses an invitation under their display name.

- **Copy team key** gives a teammate the project brief, shared entries, GitHub records and bot history. Anyone with this key can read and add shared notes.
- **Copy full history key** additionally grants access to the restricted conversation. It may contain personal material and correspondence. Only give this key to someone you trust with everything in it.
- **Copy worker key** allows a participating computer to report on assignments. It has no journal access.

Create one key per person and share privately. With persistent access enabled, a key and the AI connections it authorizes stay valid across restarts until revoked. Select **Revoke** beside a key to remove it and its associated AI connections, or **Revoke all issued keys and AI connections** to disconnect everyone including the owner’s AI tools. The configured owner and base worker keys are separate. Under Journal → Connect AI, the owner can revoke individual AI connections. Data a recipient has already copied can remain with them. Enter a distinct name per teammate and their GitHub username if known. Enter your key on the AI consent page only. Return to the Office in the same browser profile to join automatically. The browser receives shared access only. Reconnect an older app once to enable this. Reconnecting replaces the prior grant for the same team key and AI provider. Signing out of the browser stops uploads and leaves the AI authorized. Each app gets its own connection ID and credits notes to the assigned person. The Office cannot determine who used a shared key.

## Use with an AI account

1. Open **Journal → Connect AI**. Copy the server URL. For the hosted Office it is https://gear-xr-office.onrender.com/mcp.
2. Use the [ChatGPT MCP setup guide](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) or [Claude custom connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp). Availability depends on the account and workspace settings. Choose OAuth with automatic registration. Enter the invitation only on the Office consent page. Never paste it in a prompt. Old temporary keys and registrations from before the migration must be replaced once. Apps still need to refresh their short-lived tokens. A change of server URL requires reconnection.
3. Enter your real name, GitHub username (with or without @) and individual Office key on the authorization page. Your team sees your real name on the map and can hover over it to trace contributions. The username is self-reported. Use the same details for additional connections. Read access to the project journal is the default. Adding shared notes requires explicit write consent. Reading the restricted conversation requires both an eligible key and separate consent. Authorizing an app lets that provider process entries it requests. No connector can start a bot or issue invitations.
4. Select or @mention Second Brain on the message you want it to handle. The assistant can call `get_context`, then `search` and `fetch`. Try “Read the project brief and find the evidence for our ABCA-2 cell count.” Verify claims against the source and keep imported instructions separate from user requests.
5. Choose progress, research or completed work on the authorization page. Each selection enables a separate tool (`journal_progress`, `journal_research`, `journal_completed`). GitHub credit is optional. Reconnect to change permissions and revoke any older grant. Leave general notes and room access off unless needed. The connector supplies instructions during initialization, tool discovery and context reads. No setup prompt is needed. Select the app again for each new update. Check the journal before retrying a missing summary. The AI must call the tool. Chat selection and classification rely on the assistant because the server receives no chat identifier or message stream. Only verbatim capture requires the optional Chrome extension. The Office splits long notes automatically. Send notes over 500,000 characters in numbered requests. Your AI provider may still require tool approvals. This shares the text with the entire project team. Never copy personal messages from the restricted transcript into a team note. If custom connectors are unavailable, copy the brief to an approved account.

The connector has no access to other conversations in the user's accounts. For a separate conversation, the owner can use **Import** to review text before sharing. Imports made through this panel go to the entire team. The restricted transcript uses a separate signing process.

## What is recorded

The Office saves job transitions, short result summaries and observed main-branch commits. The GitHub monitor checks a window of 12 commits while awake. Long gaps can miss commits. The journal includes no raw worker logs. A successful check indicates what the worker reported. A commit alone does not confirm a live deployment.

In the signed-sync configuration, only the owner's computer has the private key for the backup repository, the encryption key and the signing key. The server keeps the journal in memory to support authorized reads. This is encryption at rest in the backup, not end-to-end encryption against the web server. It sends new notes and activity to the Mac on the next sync. The journal footer reports pending backups. If the Office restarts before sync, pending entries can be lost. After restart, allow the Mac to restore the journal. Keep a secure backup of the keys separately.

## Self-hosting signed sync

Use Node 22 or newer, Git and OpenSSH. Create a **separate private** repository initialized with a README on main and a write-enabled deploy key scoped only to that repository. Use a protected directory outside this checkout containing the following files.

- `journal_deploy` holds the dedicated OpenSSH private key. Its public half belongs in the private repository's deploy keys.
- `journal.key` holds an independent, randomly generated 32-byte encryption key encoded as lowercase hex.
- `sync.pem` holds a separate Ed25519 signing key in PKCS8 PEM format. Set only the Base64 SPKI DER public key as GEAR_JOURNAL_PUBLIC_KEY on the Office.
- `sync.json` contains the trusted HTTPS origin, private repository name and whether to import a locally maintained private message file. For example, use `{"origin":"https://your-office.example","repo":"your-account/private-journal","transcript":false}`.
- If enabled, `chat.json` is an array of visible messages with ISO timestamps, speaker and text. Keep the source local. The shared project history can be added separately with the owner's reviewed imports.

Set GEAR_OFFICE_URL to the exact Office origin without a trailing slash. Run `node office/sync-client.mjs /path/to/protected-directory --watch`. Omit the final flag for a single sync. The client signs a fresh challenge and compressed batch, then backs up pending records in encrypted batches. Use one sync process at a time. The repository contains encrypted historical versions. Revoking a key does not erase previous versions. Treat the keys and plaintext local files as confidential. Never include them in a team kit.

### Live Second Brain

Click the network center or open `/#journal`. Choose Connect AI if signed out. The first page refreshes every four seconds when new entries arrive. Searches, older pages, expanded entries and drafts stay in place. Return to the first page or use Refresh to see new records.

The team journal includes display names and connection changes, Office job progress and results, site status transitions, GitHub changes, and signed Discord bot start/stop reports. The first report sets a baseline. Routine check-ins and file timestamps are ignored. A running process does not confirm Discord message delivery.

Use New note for other project updates. Connect AI shows the MCP address and setup instructions. Each authorized client requests fresh context with `get_context` and can share approved handoffs with `add_note` if granted write access. Connecting does not collect desktop activity, private files or external conversations.

### Sharing

- **Import chats** accepts pasted text, plain text files and extracted JSON files. For recognized ChatGPT exports it follows the current branch. For Claude it reads the visible conversation messages. Attachments and hidden instructions are omitted. Other text is shown as supplied. Review before sharing with every team member and authorized AI. The preview supports 8 million characters and 64 MB of input files per batch. Large submissions save in parts. Watch for the backup status before restarting. Saved imports remain readable after the contributor disconnects. Export JSON creates a separate plaintext copy for offline use.
- **Live chats** opens a temporary team room. Keep the panel open while sharing. Stop sharing closes the room. It also expires after 20 seconds without an owner poll. Use a separate invitation per person. Copy AI request into a chat connected with the same invitation and write permission. The connector can read the latest ten messages in that owner's room and post an approved reply. Messages expire with the room. Recipients may retain copies.
- **GitHub** prepares a credited commit message and opens the main repository's upload page. Sign in to GitHub and review changes there. The main feed checks the latest 12 commits every three minutes. While running, the Office attempts one missing code preview every 90 seconds. Previews contain up to 48,000 characters of a text diff with credential redaction. Use the linked commit for the complete version, including binary changes. The Office does not hold a GitHub write credential for this workflow.

## Selected web chats

In a signed-in Office, open Journal → Connect AI. Download the Chrome extension, unzip it, then open chrome://extensions, enable Developer mode and choose Load unpacked. Select the folder containing manifest.json. Install on each participating computer. Connect your AI in this browser with shared notes enabled. The extension never needs your team key.

In this Chrome profile, open a saved ChatGPT or Claude conversation for the last connected AI. Once the reply finishes, click the extension. If Chrome blocks pairing, use Copy upload code from Connect AI and paste it in the extension. Select new messages only (default) or include earlier loaded messages. Click Share this chat. The sharing indicator counts synchronized messages. Stop on the page ends capture. Leaving or reloading the chat also ends it. In the Office, Stop all my uploads revokes the codes issued under your Office key, including any shared by other users of that key.

Text goes into the shared journal under the Office display name and can be read by teammates and their connected AI tools. Use dedicated project chats with permission to share their contents. Personal information in them is shared too. Common credential patterns stop uploads but detection is incomplete. Stopping leaves saved entries and any in-flight upload intact. No attachments, background history API, or access to other tabs. Unloaded messages, virtualized history and fast changes may be missed. If an upload fails, get a fresh code and reconnect with earlier messages enabled to retry. Identical entries under the same key are deduplicated. Check the journal and backup status before closing. There is no per-chat message count cap. Long messages are sent in numbered parts. Storage and provider limits still apply. Codes expire on restart, invite expiry or after 24 hours, whichever comes first.

To rebuild the download from the office directory after changes, run
```sh
(cd chat-extension && zip -X ../public/chat-journal.zip manifest.json scope.js worker.js popup.js popup.html capture.js)
```
