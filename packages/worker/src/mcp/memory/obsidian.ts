import { withDeadline } from '@kody-internal/shared/with-deadline.ts'
import type { OwnerId } from '@kody-internal/shared/owner-person-ids.ts'
import type {
	VaultEntry,
	VaultHits,
	VaultRequest,
} from '@kody-internal/shared/obsidian-memory.ts'
import type { McpMemoryRow } from './types.ts'
import { listMemoriesByUserId } from './repo.ts'

// A binding is installed only for a single self-hosted personal org. Never
// silently fall back to stale D1 rows on a partial configuration or I/O error.
export function memoryVault(env: Pick<Env, 'APP_DB'>, userId: OwnerId) {
	const { OBSIDIAN_MEMORY: service, OBSIDIAN_MEMORY_OWNER: owner } =
		env as Partial<Env>
	if (service === undefined && owner === undefined) return null
	if (!owner || !service)
		throw new Error('Incomplete Obsidian memory configuration')
	if (owner !== userId) return null
	async function call<T>(request: VaultRequest) {
		const result = await withDeadline(
			{ label: 'obsidian-memory', timeoutMs: 5000 },
			(signal) =>
				service!.fetch('https://memory.internal/', {
					signal,
					method: 'POST',
					headers: { 'x-memory-owner': userId },
					body: JSON.stringify(request),
				}),
		)
		if (!result.ok)
			throw new Error(
				'Obsidian memory unavailable or changed. Check the vault and retry.',
			)
		return await result.json<T>()
	}
	return {
		get: (id: string) => call<VaultEntry | null>({ op: 'get', id }),
		save: (row: McpMemoryRow, revision: string | null) =>
			call<null>({ op: 'save', row, revision }),
		remove: (id: string, revision: string) =>
			call<null>({ op: 'remove', id, revision }),
		list: (input: Omit<Extract<VaultRequest, { op: 'list' }>, 'op'>) =>
			call<Array<McpMemoryRow>>({ op: 'list', ...input }),
		search: (input: Omit<Extract<VaultRequest, { op: 'search' }>, 'op'>) =>
			call<VaultHits>({ op: 'search', ...input }),
		ack: (conversationId: string, ids: Array<string>) =>
			call<null>({ op: 'ack', conversationId, ids }),
	}
}

export const vaultReadOnly =
	'Edit this note in Obsidian. Remove agent-memory to stop sharing it with Kody.'

export async function listPersonalMemories(
	env: Pick<Env, 'APP_DB'>,
	userId: OwnerId,
	options: NonNullable<Parameters<typeof listMemoriesByUserId>[2]>,
) {
	const vault = memoryVault(env, userId)
	if (!vault) return listMemoriesByUserId(env.APP_DB, userId, options)
	const rows = await vault.list({
		includeDeleted: options.includeDeleted,
		metadataOnly: true,
	})
	return rows
		.filter(
			(row) =>
				!options.statuses?.length || options.statuses.includes(row.status),
		)
		.slice(0, options.limit)
}
