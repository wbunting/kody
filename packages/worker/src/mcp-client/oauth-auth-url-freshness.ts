import { mcpClientName } from './client-id-metadata.ts'

/**
 * Mirrors `STATE_EXPIRATION_MS` in the Agents SDK
 * `DurableObjectOAuthClientProvider` (agents/mcp/client). A stored auth URL
 * whose `state` is older than this is rejected at the callback with
 * "State expired", so it must not be offered to the user.
 */
export const mcpOAuthStateLifetimeMs = 10 * 60 * 1000

/**
 * Hide an auth URL that will expire before the user can realistically finish
 * the provider's consent screen. Reconnect mints a fresh one.
 */
export const mcpOAuthAuthUrlMinRemainingMs = 60 * 1000

/** Same key layout as `DurableObjectOAuthClientProvider.stateKey`. */
export function mcpOAuthStateStorageKey(serverId: string, nonce: string) {
	return `/${mcpClientName}/${serverId}/state/${nonce}`
}

/**
 * Returns the state nonce for an auth URL minted for `serverId`, or null when
 * the URL carries no Agents-style `<nonce>.<serverId>` state.
 */
export function readMcpOAuthAuthUrlStateNonce(
	authUrl: string,
	serverId: string,
): string | null {
	let state: string | null
	try {
		state = new URL(authUrl).searchParams.get('state')
	} catch {
		return null
	}
	if (!state) return null
	const parts = state.split('.')
	if (parts.length !== 2) return null
	const [nonce, stateServerId] = parts
	if (!nonce || stateServerId !== serverId) return null
	return nonce
}

/**
 * Whether a stored OAuth state record (as written by the Agents SDK provider)
 * can still be redeemed at the callback with at least `minRemainingMs` left.
 */
export function isMcpOAuthStoredStateRedeemable(
	stored: unknown,
	now: number,
	minRemainingMs: number = mcpOAuthAuthUrlMinRemainingMs,
): boolean {
	if (!stored || typeof stored !== 'object') return false
	const createdAt = (stored as { createdAt?: unknown }).createdAt
	if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) {
		return false
	}
	return now - createdAt + minRemainingMs <= mcpOAuthStateLifetimeMs
}
