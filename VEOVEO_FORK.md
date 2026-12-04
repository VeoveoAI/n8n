# VeoveoAI Fork

This fork carries Veoveo changes on the `veoveo` branch over an upstream n8n release
(`upstream` = `https://github.com/n8n-io/n8n`).

- Current upstream base: release `n8n@3.4.4` (`a527b5e260da5c73392d90a6225169b4343ffabc`).
- Each change is the smallest one that closes a verified gap. Changes stay in this fork;
  they are not offered upstream.
- Update this file whenever a fork change is added, changed or retired.

## Updating To A New Release

1. Fetch the release tag from `upstream` and replay the changes below onto it in a new
   branch.
2. For each change, first check whether upstream now does the same. If it does, drop the
   change and record that here.
3. Run each change's check, then update the base above.

## Release Audit: 3.4.4

The source audit uses the exact release above and the published fork parent
`0dd3bc2e2a6a0637d097bdcd5c28759203b7fcef`. The integration retains both Git
histories. These decisions describe source behavior, not runtime qualification.

| Contract | Stock release evidence | Decision |
|---|---|---|
| Restricted PostgreSQL schema | `PostgresDriver.afterConnect` still issues `CREATE SCHEMA IF NOT EXISTS` without checking the namespace. | Retain the namespace check. |
| Per-sandbox home | `workspace-root.ts` still fixes the native service home at `/home/user`. Prompt, command, and mirror paths need the same selected sandbox ID. | Retain the optional home-root configuration and call-site bindings. |
| Modern MCP negotiation | `mcp-connection.ts` still loads `@modelcontextprotocol/sdk` 1.32.0. Its HTTP timeout, redirect fetch, reconnect, and SSE fallback are native behavior. | Retain client 2.4.0 negotiation. Preserve the native timeout, redirect, reconnect, and fallback behavior. |
| Verified MCP skills | Stock has runtime file skills and message-based loaded-skill tracking. It has no MCP Skills client, verified remote source, or source approval contract. | Retain the MCP source and approval gates. Use native runtime skill loading and loaded-message tracking. |
| Environment-owned admin fields | Stock rejects admin edits to these fields, but its persisted shape still stores and reapplies them. | Retain the narrow omission from stored settings and old-row parsing. |
| Debian native modules | Stock `Dockerfile.debian` and the `n8n-debian` bake target rebuild SQLite, isolated-vm, and Kafka and install GNU NAPI bindings. They retain GraphicsMagick restrictions. | Drop `Dockerfile.veoveo` and `scripts/napi-gnu.mjs`. Use native Debian packaging. |
| Node security floor | Stock bake defaults select Node 26.13.0. The previous fork build selects 26.13.1. | Select the existing official 26.13.1 builder and the published native 26.13.1 Debian base by digest. No fork base image is needed. |
| Retired OTEL override | Stock dependency policy owns the OTEL graph. | Keep the override retired. |
| Table ownership | The PostgreSQL driver still uses the native `pg` connection and `PGOPTIONS`. | Keep configuration; add no code. |

The fork keeps the existing focused tests for each behavioral contract. Native
skill-file error callbacks, unload behavior, and redirect protections remain in
place. The command gate uses native `allowSessionApproval: false`; the fork no longer
adds a nullable grant key for that behavior. Skill-load approvals still need a
per-skill grant key.

Full build, focused tests, restricted-role PostgreSQL startup, and runtime
acceptance are release gates, not claims made by this audit.

## Carried

### Schema check before `CREATE SCHEMA`

- `packages/@n8n/typeorm/src/driver/postgres/PostgresDriver.ts`: `afterConnect` checks
  `pg_catalog.pg_namespace` for the configured schema and runs
  `CREATE SCHEMA IF NOT EXISTS` only when the schema is missing.
- Why: PostgreSQL checks the CREATE privilege on the database before it applies
  `IF NOT EXISTS`. A Veoveo server's login owns its schema through its group role and
  has no CREATE privilege on the database, so unmodified n8n cannot connect: it stays
  at "Initializing n8n process"
  ([record](https://github.com/VeoveoAI/veoveo-docs/blob/main/records/2026-10-30-n8n-containment-spike.md)).
- Check: n8n starts against a schema that its login's group role owns, with no CREATE
  privilege on the database, and creates its tables there.

### A home for each sandbox: `N8N_SANDBOX_SERVICE_HOMES`

- `packages/@n8n/agents/src/workspace/sandbox/workspace-root.ts`: `getN8nSandboxHome`
  returns `/home/user` as before, or, when `N8N_SANDBOX_SERVICE_HOMES` names a
  directory, `{N8N_SANDBOX_SERVICE_HOMES}/{sandbox id}`. `getSandboxHome` and
  `getPromptWorkspaceRoot` take the sandbox's id for it. The n8n-sandbox adapter's
  instructions and working directory, Instance AI's prompt root (the thread's sandbox
  id, `buildThreadScopedSandboxUuid`) and the agents module's sandbox and the knowledge module's mirror
  paths pass the id. Instance AI's prompt root is upstream's `PORTABLE_WORKSPACE_ROOT`
  (`/home/user/workspace`) for every provider; with the n8n-sandbox provider it is
  `getPromptWorkspaceRoot`'s, the same path while the variable is unset.
- Why: n8n's sandbox service runs each sandbox in its own container, whose home is
  `/home/user`, and n8n states that path in the Assistant's prompt. In a person's
  Computer, `veoveo-n8n-computer` serves the same API on loopback and keeps each sandbox
  in a directory of the person's home, `$HOME/n8n/.sandboxes/{id}`, with commands run
  as the person. The prompt's root must be the root the commands and file calls use: the
  scoped workspace refuses an absolute path outside it.
- Check: `@n8n/agents` `workspace-root.test.ts` and `n8n-sandbox-sandbox.test.ts`; the
  cli's `assistant-turn-environment.factory.test.ts`, "gives the prompt the thread's
  sandbox home under N8N_SANDBOX_SERVICE_HOMES"; with the variable set, the Assistant's
  prompt names the sandbox's own workspace and its commands run there.

### MCP 2026-07-28 first in `@n8n/agents`' MCP client

- `packages/@n8n/agents/src/runtime/mcp/mcp-connection.ts`: `McpConnection` uses
  `@modelcontextprotocol/client` 2.4.0 instead of `@modelcontextprotocol/sdk` 1.32.0.
  Over Streamable HTTP and stdio it offers MCP `2026-07-28` first, through
  `server/discover`, and falls back to the 2025 `initialize` handshake when the server
  does not support it: the SDK's own `versionNegotiation: { mode: 'auto' }`. An
  authorization refusal (401, 403), a network failure, a server error (5xx), an
  unusable reply or an HTTP probe timeout fails the connection instead of falling back;
  on stdio the probe runs on a short-lived sibling process the SDK spawns from the same
  command, and a server that closes or stays silent there is taken as a 2025 server. The
  SSE transport predates `2026-07-28`, so `transport: 'sse'` keeps the handshake alone,
  and an unconfigured URL whose Streamable HTTP endpoint answers 404 or 405 is retried
  over SSE, as upstream does. `callTool` takes the 2.x client's result type without a
  result schema, and lifts the protocol's reserved `_meta` keys
  (`io.modelcontextprotocol/…`, such as the `serverInfo` a 2026-07-28 server stamps on
  every result) out of the result, as the SDK lifts them out of requests and
  notifications: they describe the exchange, not the tool's output, and stay out of the
  model's context. Upstream's redirect handling stays: configured headers go through
  `@n8n/ai-utilities`' redirect-aware fetch, which keeps them to the starting origin, and
  both HTTP transports take `redirectPolicy: 'follow'`, which the 2.x client has too.
- Why: the Veoveo Hub serves MCP `2026-07-28` only, and SDK 1.32.0 negotiates at most
  `2025-11-25`, so Instance AI and the agents module could not reach it. Other servers
  keep upstream's behaviour: a 2025-era server is reached with the handshake as before.
- Scope: this is the MCP client of Instance AI (`N8N_INSTANCE_AI_MCP_SERVERS` and the
  MCP registry) and of the agents module. The MCP nodes of `@n8n/n8n-nodes-langchain`
  keep their own SDK 1.32.0 client; Veoveo excludes them.
- Check: `@n8n/agents` `mcp-connection.test.ts` and the MCP integration tests, among
  them `mcp-protocol-version.test.ts`: a server of `@modelcontextprotocol/server` 2.x
  that refuses the 2025 protocol is reached at `2026-07-28` with no `initialize`; the
  1.x servers of the other tests, which speak the 2025 protocol only, are reached after
  the fallback, over Streamable HTTP, SSE and stdio; a 401 and a network failure end the
  connection after the probe; upstream's `mcp-connection-redirects.test.ts` checks
  the 2.x client. In a person's Computer, the Assistant lists and calls the person's Hub
  tools.

### MCP Skills in `@n8n/agents` and the Assistant

- `packages/@n8n/agents/src/runtime/mcp/mcp-connection.ts`: on a 2026-07-28 connection
  whose server declares the MCP Skills extension (`io.modelcontextprotocol/skills`,
  SEP-2640), `McpConnection.skills()` serves the server's skills through the SDK's
  `SkillsClient` (`@modelcontextprotocol/client` 2.4.0), which verifies each file it
  reads against the skill's entry: listed, its size and digest, and `SKILL.md`'s
  frontmatter. A 2025 connection serves none. `instructions()` reads the server's
  `instructions`.
- `runtime/mcp/mcp-skill-source.ts`: `createMcpRuntimeSkillSource` makes the servers'
  skills one `RuntimeSkillSource`, read lazily: nothing is fetched until a skill loads.
  - Each skill's id is `mcp:{server}:{SKILL.md URI}#{file set}`, the file set being the
    first 12 hex digits of a SHA-256 over every file's URI, digest and size. An active
    skill so names its server and URI, and a skill whose files changed is another
    skill.
  - Each entry carries `origin` (`{type: 'mcp', server, uri, approved, fingerprint}`)
    and the configured server name as `sourceName`, and its manifest as linked files.
  - It refuses `"dynamic"` skills and skills over 512 files or 16 MiB, and takes no
    `allowed-tools`, dependencies, policy or interface from MCP frontmatter.
- `McpServerConfig.skills.approved`: skill URIs, or URI prefixes ending in `/`, that load
  without asking. `McpClient.skillSource()` and `instructions()` serve the connected
  servers' skills and instructions.
- Approval: `load_skill` (`skills/tools.ts`) asks before it loads a skill that is not
  pre-approved, or reads one of its files, through the agents' approval gate. A session
  approval binds to the skill's id, so it ends when the file set changes, and the origin stays bound to that exact file set. `ApprovalConfig` gains `grantKey` (the
  grant a session approval records) and passes the tool context to
  `needsApprovalFn`.
- The gate: while a skill that is not pre-approved is active, `workspace_execute_command`
  asks before each call, with no session approval (`gateCommandsForMcpSkills`, applied in
  `Agent.build`). The tool context's `activeSkillIds()` reads upstream's `detectLoadedSkills` from
  the model-visible messages at the time of each call. No separate active-skill store
  is introduced.
- Framing: an MCP skill's body reaches the model inside `<mcp_skill server uri>`, which
  says it comes from that server and is not part of the instructions, with a
  `[Skill origin: …]` line. The catalog lists its origin. The body is an ordinary
  upstream `load_skill` tool result. It is not inserted into a trusted system block.
- `combineRuntimeSkillSources` (`skills/registry.ts`) adds a lazy source to a source; the
  base wins on an id or name, so MCP skills never shadow the Assistant's own.
- The Assistant (`packages/@n8n/instance-ai`): `McpClientManager.getSkillsAndInstructions`
  lists the connected servers' skills on each turn, and `createInstanceAgent` adds them
  as a third source after the bundled skills and the builder's skills, and puts the
  servers' instructions in the system prompt under `<mcp_server_instructions>`.
- `N8N_INSTANCE_AI_MCP_APPROVED_SKILLS` (`@n8n/config`): comma-separated `name=uri`
  pairs naming each server's pre-approved skills; `assistant-agent.factory.ts` adds them
  to the servers of `N8N_INSTANCE_AI_MCP_SERVERS`. In a person's Computer
  `veoveo-n8n-computer` sets the `veoveo` server's five prefixes: `skill://veoveo/`,
  `skill://console/`, `skill://artifact/`, `skill://media/`, `skill://embedding/`.
- `@modelcontextprotocol/server` 2.4.0 (catalog) serves the test fixtures.
- Why: Veoveo servers serve their guidance as MCP skills through the Hub, and the
  Assistant had no MCP skill support; a skill that the installation did not approve
  must not run code in the person's name unseen.
- Check: `@n8n/agents` `src/runtime/__tests__/mcp-skills.test.ts` (source, limits,
  approval binding, framing, the gate) and the integration test
  `src/__tests__/integration/mcp-skills.test.ts` against a 2.4.0 `SkillsExtension`
  server (verified reads, a digest mismatch refused, no skills on 2025, instructions);
  `@n8n/instance-ai` `instance-agent.test.ts`, "joins the MCP servers' skills as a third
  source". In a person's Computer, the Assistant lists the Hub's skills with their origin
  and loads one on demand.

### The environment alone sets Instance AI's environment-managed settings

- `packages/cli/src/modules/instance-ai/instance-ai-settings.service.ts`: the admin
  fields `MANAGED_ADMIN_FIELDS` (`mcpServers`, `sandboxImage`, `sandboxTimeout`), which
  upstream sources from the environment only (`N8N_INSTANCE_AI_MCP_SERVERS` and the
  sandbox's variables) and refuses in an update, are no longer in the persisted admin
  settings: a save does not write them, and the row is parsed without them, so a row that
  already holds them is ignored for those fields and the environment decides. The
  settings-updated event no longer compares `mcpServers`, which cannot change while n8n
  runs. No migration: an old row keeps its other fields.
- Why: upstream made these fields environment-only (#33488) but kept persisting them
  with every admin save and applying the persisted value over the environment's at
  load. Any save, such as turning web search off, froze the Assistant's MCP servers at
  that start's value. In a person's Computer `veoveo-n8n-computer` saves
  `{"searchDisabled": true}` at each start and names the Assistant's MCP endpoint, whose
  URL holds that start's token, in `N8N_INSTANCE_AI_MCP_SERVERS`: a Computer whose first
  start persisted `mcpServers: ""` had no MCP server after that, and one that persisted
  a URL would keep a stale token.
- Check: `instance-ai-settings.service.test.ts`, "environment-managed admin fields": a
  persisted row does not override the environment, a save from such a row writes none of
  them, and the other fields still persist and apply; in a person's Computer, the
  Assistant lists the person's Hub tools after a restart.

## Retired

- **One `@opentelemetry/sdk-trace-base` for the production tree** (`8e870075d5` on
  2.46.0): an override pinned it to 2.11.0, so that `@langchain/core` 1.2.8 and
  `langsmith` 0.6.0 had one peer variant each and `pnpm deploy` accepted the production
  tree. Upstream #42379 (`7fc98d3f6d`, in 2.48) takes it from the catalog at 2.10.0,
  for the Daytona SDK as well, and with `@modelcontextprotocol/server` 2.4.0 the
  lockfile keeps one variant of each.

## Updates

- **2026-12-04, 2.50.6 to 3.4.4.** Source replay retains the five behavioral
  contracts after the audit above. Native per-call approval replaces the fork's
  nullable grant key for commands. Native linked-file pagination stays intact.
  Native Debian packaging replaces the duplicate fork recipe and GNU helper.
  The published native base and official builder retain Node 26.13.1.
  This source candidate needs the release gates before adoption.


- **2026-12-03, 2.48.7 to 2.50.6.** The five carried features were replayed on the exact
  release. For this update, a forward merge retained the published fork line; its
  complete tree was compared with the independently replayed tree. Keep the upstream lazy MCP imports, skill load/unload behavior,
  and environment-owned configuration. The new Assistant lease carries its own
  native sandbox id to the prompt; the older Instance AI uses its original scheme.
  Knowledge mirror paths follow the new upstream module. The removed `ActiveSkills`
  class is not restored. A regression checks the command gate against actual native
  message-based loaded ids. The fork has no new platform service or credential path. Run the existing focused regressions and the real restricted-role
  schema startup check before adopting the built image.

- **2026-11-19, 2.46.0 to 2.48.5** (branch `veoveo-sync-2.48.5`; `veoveo/…` cannot be
  created beside `veoveo`). Each change replayed as one commit:
  - The schema check and the environment-managed settings applied unchanged.
  - Sandbox homes: upstream's portable workspace root (#42882) makes
    `/home/user/workspace` Instance AI's prompt root for every provider; Daytona keeps it,
    and the n8n sandbox service takes the sandbox's own home while
    `N8N_SANDBOX_SERVICE_HOMES` is set. A factory test checks it.
  - MCP 2026-07-28: the two commits of 2.46.0 (2026-07-28 only, then first with the
    fallback) as one. Upstream moved to `@modelcontextprotocol/sdk` 1.32.0, which still
    negotiates at most 2025-11-25, and added the redirect-aware fetch with
    `redirectPolicy: 'follow'` (#42559); both stay on the 2.x client.
  - MCP skills: upstream keeps the skill availability notice out of the system prompt
    (#42922); the servers' instructions still follow it. `mcpContentToMessageParts` is no
    longer exported: upstream removed it (#42469).
  - The lockfile is pnpm 12.4.2's `install --lockfile-only` at each change that moves a
    dependency. Re-resolving `@n8n/agents` moved `@ai-sdk/provider-utils` to 5.0.70,
    which upstream's `minimumReleaseAgeExclude` names, and its
    `@opentelemetry/sdk-trace-node` to 2.10.0.

- **2026-11-20, 2.48.5 to 2.48.7** (branch `veoveo-sync-2.48.7`). The five changes
  applied unchanged, one commit each. The two patch releases change no dependency and
  leave `pnpm-lock.yaml` as it was. Upstream's image moved to its own Node 26.13.0 build
  with a V8 patch (#44351); the fork's Debian image stays on the official Node images and
  takes Node 26.13.1, the 2026-11-11 security release that upstream does not pin yet.

## Debian Build

Use the release's `docker/images/n8n/Dockerfile.debian` through its native
`n8n-debian` bake target. Run `pnpm install --frozen-lockfile` and
`node scripts/build-n8n.mjs` first. Set `N8N_VERSION=3.4.4` and
`N8N_RELEASE_TYPE=stable` for the image build.

The two Debian pins in `docker/docker-bake.hcl` select the existing official
Node 26.13.1 builder and upstream's published
`n8nio/base:26.13.1-debian-5a2083cbed85fb0715f7adbf1b8f855848057f29` by immutable
digest. The registry config records Node `26.13.1-0`. This retains the
[November 11 Node security release](https://nodejs.org/en/blog/release/v26.13.1)
instead of the release tag's older 26.13.0 defaults.

The native base supplies tini, runtime libraries, and the expected Node layout.
The native app Dockerfile installs GNU bindings and rebuilds SQLite, isolated-vm,
and Kafka against its builder. No fork base, app Dockerfile, or NAPI helper is
needed. The release gate must check the final consumer's entrypoint, Node/npm,
native modules, and user permissions; registry metadata alone does not prove
those executable checks.

## Configuration, Not Changes

- **Table ownership:** n8n's PostgreSQL client (`pg` 8.21.0) reads `PGOPTIONS`, so
  `PGOPTIONS='-c role=server_<server>'` makes every connection take the server's group
  role, and n8n's tables belong to it instead of the per-registration login.
