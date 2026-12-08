import { expect, test } from 'vitest'
import {
	isMcpOAuthStoredStateRedeemable,
	mcpOAuthStateLifetimeMs,
	mcpOAuthStateStorageKey,
	readMcpOAuthAuthUrlStateNonce,
} from './oauth-auth-url-freshness.ts'

const authUrl = (state: string) =>
	`https://mcp.linear.app/authorize?client_id=c&state=${encodeURIComponent(state)}&code_challenge=x`

test('reads the Agents state nonce only for the matching server', () => {
	expect(
		readMcpOAuthAuthUrlStateNonce(authUrl('abc123.server-1'), 'server-1'),
	).toBe('abc123')
	expect(
		readMcpOAuthAuthUrlStateNonce(authUrl('abc123.server-2'), 'server-1'),
	).toBeNull()
	expect(
		readMcpOAuthAuthUrlStateNonce(authUrl('opaque'), 'server-1'),
	).toBeNull()
	expect(
		readMcpOAuthAuthUrlStateNonce('https://idp.example/authorize', 'server-1'),
	).toBeNull()
	expect(readMcpOAuthAuthUrlStateNonce('not a url', 'server-1')).toBeNull()
})

test('state storage key matches the Agents provider layout', () => {
	expect(mcpOAuthStateStorageKey('server-1', 'abc123')).toBe(
		'/Kody/server-1/state/abc123',
	)
})

test('stored state is redeemable only with time left before expiry', () => {
	const now = 1_000_000_000
	expect(isMcpOAuthStoredStateRedeemable({ createdAt: now - 1000 }, now)).toBe(
		true,
	)
	// Expired at the callback.
	expect(
		isMcpOAuthStoredStateRedeemable(
			{ createdAt: now - mcpOAuthStateLifetimeMs - 1 },
			now,
		),
	).toBe(false)
	// Less than a minute left: too late to finish the consent screen.
	expect(
		isMcpOAuthStoredStateRedeemable(
			{ createdAt: now - mcpOAuthStateLifetimeMs + 30_000 },
			now,
		),
	).toBe(false)
	// Missing (already consumed or deleted on an expired callback).
	expect(isMcpOAuthStoredStateRedeemable(undefined, now)).toBe(false)
	expect(isMcpOAuthStoredStateRedeemable({ createdAt: 'x' }, now)).toBe(false)
})
