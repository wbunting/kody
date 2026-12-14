# Self-hosted personal memory in Obsidian

This is an opt-in backend for the local Node 26 / Miniflare launcher. The
configured personal org uses Markdown **instead of** `mcp_memories` for the
memory tools, automatic retrieval, account list, export and command search.
Other owners and deployments with both settings absent continue to use D1. There
is no network listener, background sync to D1, or vector upload. The watcher
rebuilds from disk on startup; conversation suppression is ephemeral. Kody still
needs its account, authorization, usage and audit infrastructure. Audit records
can contain a short subject. Historical D1 rows, backups and Git history are not
erased; deleting a Kody account does not erase your vault.

## Prepare and review

1. Back up the vault. Download the personal account's Memories JSON **before**
   enabling this backend, including deleted entries if needed. Keep this private
   export outside the vault and checkout. Preserve it for historical review.
2. Optionally prepare a JSON object mapping a memory ID to an existing note,
   e.g. `{"<id-from-export>":"01 - Projects/Content OS.md"}`. Review those
   notes: mapping opts the **entire** document into personal memory, retaining
   the old ID, summary and search keywords. The project body becomes the
   details, not the old pointer text. Other entries become dedicated notes. The
   tool skips deleted records and `codex-import` or `historical-context` tags.
   It does not erase the source export or import historical fragments wholesale.
3. With dependencies installed, preview from the repository root:

   ```sh
   npm run memory:obsidian -- --vault "$VAULT" --export "$EXPORT" --links "$LINKS"
   ```

   Omit `--links` if unnecessary. Check the paths, pause other writers and
   repeat with `--apply` only if approved. Inspect the vault diff. Writes are
   atomic per file, not across the whole plan. Existing IDs are skipped on a
   retry; conflicts require review. The migration installs
   `08 - Agent/Memories.base` unless already present. For a new vault use an
   empty version-1 export: `{"kind":"kody-memories","version":1,"memories":[]}`.

## Enable in a new release

Build the **self-hosted branch** with the worker changes; do not replace the
local self-host patches with upstream main. The deployment's
`selfhost-serve.mjs` is outside Git. In the staged release root apply
`patch -p1 < tools/obsidian-memory/selfhost.patch` (or call
`await bindObsidianMemory(workers)` before converting the main worker options,
then close the returned watcher on shutdown). Include the tools, shared sources,
`yaml` and `chokidar` in the release. Set both launcher variables:

- `KODY_OBSIDIAN_VAULT`: absolute path to a local trusted vault, **not** a URL.
- `KODY_OBSIDIAN_OWNER`: the 64-character lowercase hex **personal org ID**;
  verify against the intended account's `users.personal_org_id` (legacy: its
  `stable_user_id`). Never use a team ID. Don't expose the binding to user code.

Test on a throwaway vault and isolated state before switching live. Confirm the
expected titles and counts in the personal Memories page and via MCP search.
Check an edit in both directions and restart to verify reconstruction. To roll
back, stop writes, preserve the latest vault, unset **both** variables and
restart: D1 resumes from its prior state, not from a mirror of new notes.

## Note conventions

- Only `agent-memory: true` in YAML opts in. Opt-in grants agents with personal
  memory access the note body; links are not followed. Only opt in suitable
  notes. Search ranks terms from titles, tags, aliases, links, summaries and
  body across all opted-in notes. Automatic snippets use `memory-summary`,
  `summary`, or a path prompt, not an arbitrary excerpt from a project.
- Existing notes are read-only via memory commands. Set
  `memory-status: archived` to stop automatic surfacing, or remove
  `agent-memory` to opt out. Provide a unique `memory-id` (UUID recommended) to
  preserve references across renames; without one, the ID derives from the
  vault-relative path. Duplicate IDs fail closed. Hidden folders, symlinks, hard
  links and files over 4 MiB are unsupported.
- Created notes live under
  `08 - Agent/Memories/{Preferences,Decisions,Context}`. Edit the title,
  summary, category, tags, status and sources in Properties and supporting text
  between the `kody:details` comments. Add your own text outside the markers.
  Updates preserve that text and custom properties. Include explicit
  `[[wikilinks]]` in details; matching opted-in titles also become `related`
  links. `needs-review: true` flags a note in the Base. Soft deletion sets
  status to deleted; force deletion removes the whole managed file, including
  annotations. Moving a managed note outside that tree makes it read-only.
