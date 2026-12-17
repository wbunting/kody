# Self-hosted package storage (fork)

Omarchy’s production-bundle launcher, `selfhost-serve.mjs`, is staged outside
Git. It intentionally omits Wrangler’s always-remote `ARTIFACTS` binding.
Origin, platform, and runtime instead use the loopback Cloudflare-compatible
REST adapter in `packages/mock-servers/cloudflare`. The adapter uses the local
Git backend (`tools/selfhost-git-server.ts`) for package repositories.

When staging a release from the current self-hosted launcher, include
`tools/selfhost-mock-bindings.ts` and apply the patch from the **new release
root**, not the running release:

```sh
patch --dry-run --fuzz=0 -p1 < tools/selfhost-serve-mock-bindings.patch
patch --fuzz=0 -p1 < tools/selfhost-serve-mock-bindings.patch
```

The launcher sets the loopback URL, the existing `KODY_CLOUDFLARE_MOCK_TOKEN`,
and the fixed `cf_account_mock_123` fixture identifier on those three workers at
startup. The latter is a URL segment and mock state partition key, not a real
account or credential. Keep the existing mock token, mock state directory,
Artifacts namespace, and Git root when staging a production cutover. Do not
supply real Cloudflare credentials or re-add the remote binding. Before cutover,
exercise `packageGetGitRemote` with `create: true` and `packageSave` against
separate scratch D1, mock, and Git state.
