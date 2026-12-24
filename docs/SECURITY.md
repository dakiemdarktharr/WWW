# Security model

RELAY trusts one workspace owner and the accounts they connect. Cloud mode serves that owner across devices; local mode remains loopback-only. This is not a multi-tenant service for mutually hostile operators. The threat model distinguishes accidental parallel edits and stale worker events from hostile code running with the same OS identity.

## Enforced boundaries

- Local mode binds only to `127.0.0.1`. HTTP Host, Origin and Fetch Metadata checks reject remote-origin and DNS-rebinding requests. No permissive CORS headers are emitted.
- A local HttpOnly, SameSite=Strict session cookie gates API reads. Mutations also require a session-bound CSRF token and JSON content type. Session tokens are memory-only; the UI obtains them from the same-origin bootstrap endpoint.
- The hosted launcher may open the local `GET /` document only through a user-initiated top-level navigation. Host and Origin validation remain active. Cross-site API/bootstrap access, embedded frames, subresources and mutations remain denied; document navigation is not an API permission grant.
- Cloud mode requires an unguessable gateway secret on every runner request, including auth and health. The gateway forwards an allowlist of headers and API paths to the named VM, never a browser-supplied target. Direct public Sandbox routes cannot read workspace state.
- Better Auth owns password hashing and persistent seven-day sessions. Secure/HttpOnly cookies and exact canonical Origin checks protect login; authenticated workspace writes retain the additional session-bound CSRF token. Only the bootstrap owner can reach the hosted workspace; no agent creates a human identity. Anonymous requests can wake the free VM; repeated public traffic can exhaust availability, so this is not a DoS-resistant public SaaS. No request can upgrade the Vercel plan.
- Public signup is open. Each account gets its own desktop identity, groups and billing records, never the owner's workspace. Registration is capped at 200 accounts and 5 attempts a minute overall, and at 3 attempts a minute and 10 accounts a day for each client address (IPv4, or IPv6 /64). The daily count is kept beside the workspace state. Many distributed addresses can still use up the shared capacity.
- Signup does not prove who owns an email address, so an unverified address never names an account to anyone else: a group invitation by email resolves only for a verified address, and otherwise needs the account ID or the room ID. An address becomes verified only when its owner completes a password-reset link, which also replaces the password and revokes existing sessions and desktop connections. Without a mail sender no address can be verified. Invitations still pending from before this rule cannot be accepted directly. Memberships accepted before it are unchanged; owners should check their member lists.
- Sign-in, recovery, signup and desktop pairing limits use the client address the gateway reads from the platform. The gateway never forwards a caller's copy of that header, and the coordinator accepts requests only with the gateway secret.
- Each member runs a separately spawned `codex app-server` over private stdio, with its own `CODEX_HOME`. It never attaches to the desktop app's logged-in daemon. Inherited provider keys, WIF settings, Codex tokens and unrelated environment secrets are excluded.
- Codex owns browser/device authentication and stores credentials in its profile. RELAY never reads or exposes `auth.json`, never handles OpenAI passwords and never substitutes a shared API key. Profile directories use mode 0700 on Unix and restricted inherited ACLs on Windows. Cloud snapshots contain private account homes and owner identity data; Vercel project access is therefore privileged.
- OAuth starts are serialized. Returned identity and limits come from the actual provider; a disconnected account has no fabricated balance.
- Execution requests workspace-write sandboxing; proposal and synthesis turns request read-only. Both require human on-request approvals. The returned policy is verified before starting the turn. Unsupported requests fail closed.
- SQLite transactions plus unique task/session leases enforce ownership. Account concurrency and quota apply across sessions/projects; legacy dispatch retains one task per member. File/directory scopes are checked for ancestor overlap. A fencing token rejects obsolete completion, room-tool and approval events. Locks are held through review.
- A timed-out turn-start might still be running. RELAY stops the owning process tree before releasing its lease; if termination cannot be confirmed the lease remains orphaned. Restart does not silently reassign interrupted work.
- Review uses the recorded base commit, including committed and uncommitted changes. Scope and common private-path checks are re-run around Git hooks. Squash integration avoids importing raw worker ancestry. Conflicts restore the pre-integration state when Git permits rollback.
- App Server stderr is drained without retaining it. Visible errors, events and structured approval details redact common credential formats. Redaction is defensive pattern matching, not a proof that arbitrary text contains no secrets.

## Trust that remains with the operator

All workers run as the same operating-system user. Git worktrees separate working copies; they do not isolate credentials, processes, network resources or every path that Codex can read. Skills, plugins, MCP servers, Git hooks and repositories can execute code. Do not use this version to run mutually hostile accounts or untrusted third-party code. Separate OS users, VMs or containers with explicit credential brokers would be needed for that threat model.

RELAY preserves Git hooks. An intentionally malicious hook has OS-user privileges; checking its resulting diff does not neutralize its other effects. Likewise, task scope is a scheduling and integration rule, not an OS access-control rule.

Skills import is opt-in. It ignores symlinks and recognizable credential/configuration filenames, enforces size/count bounds, and leaves existing files intact. It does not determine whether a skill's instructions or scripts are trustworthy. Plugins must be configured in the profile's own home; copying another profile's login material is not a supported migration route.

Room content and repository files are untrusted model context. Dynamic room tools only operate on the task's current project; they cannot approve requests or integrate code. Planning tools submit a bounded proposal or DAG to the coordinator, which validates it and assigns tasks after successful synthesis. A worker cannot choose another account, change the roster or bypass scope/dependency locks. Plans are data, never evaluated code. A room message is not a higher-priority instruction. Models can still misunderstand content, so reviews remain necessary.

Run team authorizes model turns for every signed-in profile in the roster. Normal dependency progress is automatic; failed turns block rather than retry in a usage loop. Resume explicitly authorizes another attempt. Restart pauses all unfinished workflows. Read-only repository planning does not isolate externally configured MCP tools or plugins from their own permissions.

Accepting a review explicitly permits writing a squash commit on the project's currently checked-out branch. Clean-tree checks and an in-process integration lock reduce collisions; avoid editing or committing in that primary checkout while integration is underway. Worker worktrees and Git objects remain available locally. If a real secret was accidentally committed, rotate it and follow a deliberate Git-history cleanup procedure; squash is not secret erasure.

## Recovery

The 0.2 foundation also checks exact source session/token ownership throughout handoff, verifies pushed checkpoint SHAs, separates inbox delivery/read/ACK, and binds reserve grants to account/project/floor/expiry. Sender identity comes from the coordinator; an agent emitting `!!` cannot gain human authority. Session routes require the same cookie and CSRF checks as the rest of the API. Native Codex processes share an account home only within the same trusted operator's local account boundary.

After a crash, the UI retains interrupted tasks and locks. Stop any old RELAY-owned Codex process trees before acknowledging recovery. The coordinator also stops any old client it still owns before releasing orphaned locks. Reviewed tasks keep their reservations through restart and need review or revision, not orphan recovery.

Never expose this HTTP service publicly. Authentication here protects a local browser session; it is not Internet access control. Do not put `.relay`, runtime profiles, SQLite databases or their backups in the repository or in public storage.

## Verification boundary

Automated coverage includes cross-origin/Host/CSRF checks, scoped room messages, stale approvals, sandbox downgrade rejection, competing SQLite claims, dependency and scope locks, shutdown failure, restart recovery, actual Git isolation/rollback, Unicode paths, and hook-time scope checks. Protocol tests use a controlled child process. An installed Codex handshake was also exercised without logging in.

Real OAuth completion, concurrent paid-account turns, quota updates and every installed plugin's permissions have not been verified without the user's accounts. No claim of a complete security audit or cross-user isolation is made.
