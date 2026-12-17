import { expect, test, vi } from 'vitest'
import {
	ensureArtifactRepoReady,
	hasArtifactsAccess,
} from '../packages/worker/src/repo/artifacts.ts'
import { selfhostMockBindings } from './selfhost-mock-bindings.ts'

test('self-hosted Artifacts use the existing mock account without cloud credentials', async () => {
	const env = {
		WRANGLER_IS_LOCAL_DEV: 'true',
		ARTIFACTS_NAMESPACE: 'production',
		...selfhostMockBindings(9028, 'local-mock-token'),
	} as Env
	const remote = 'http://127.0.0.1:9029/git/production/package-test.git'
	const repoCollection =
		'http://127.0.0.1:9028/client/v4/accounts/cf_account_mock_123/artifacts/namespaces/production/repos'
	const fetchMock = vi
		.spyOn(globalThis, 'fetch')
		.mockImplementation(async (url, init) => {
			expect(new Headers(init?.headers).get('authorization')).toBe(
				'Bearer local-mock-token',
			)
			if (init?.method === 'GET') {
				expect(url.toString()).toBe(`${repoCollection}/package-test`)
				return Response.json({ success: false }, { status: 404 })
			}
			expect(init?.method).toBe('POST')
			expect(url.toString()).toBe(repoCollection)
			return Response.json({
				success: true,
				result: {
					id: 'repo-test',
					name: 'package-test',
					default_branch: 'main',
					remote,
					token: 'art_v1_create?expires=1760000000',
				},
			})
		})
	try {
		expect(hasArtifactsAccess(env)).toBe(true)
		await expect(
			ensureArtifactRepoReady(env, 'package-test'),
		).resolves.toMatchObject({
			recreated: true,
			bootstrapAccess: { defaultBranch: 'main', remote },
		})
		expect(fetchMock).toHaveBeenCalledTimes(2)
	} finally {
		fetchMock.mockRestore()
	}
})

test('self-hosted mock bindings reject a missing token or invalid port', () => {
	expect(() => selfhostMockBindings(9028, ' ')).toThrow('MOCK_TOKEN missing')
	expect(() => selfhostMockBindings(0, 'local-mock-token')).toThrow('TCP port')
})
