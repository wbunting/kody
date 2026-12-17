/** Bind the local Cloudflare-compatible API, never a real Cloudflare account. */
export function selfhostMockBindings(port: number, token: string) {
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error('KODY_SELFHOST_MOCK_PORT must be a valid TCP port')
	}
	if (!token.trim()) throw new Error('KODY_CLOUDFLARE_MOCK_TOKEN missing')
	return {
		CLOUDFLARE_API_BASE_URL: `http://127.0.0.1:${port}`,
		CLOUDFLARE_API_TOKEN: token,
		// Permanent: the mock account ID is part of the local storage partition
		// key, so changing it would hide existing repositories.
		CLOUDFLARE_ACCOUNT_ID: 'cf_account_mock_123',
	}
}
