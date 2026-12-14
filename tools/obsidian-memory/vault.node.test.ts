import {
	mkdtempSync,
	readFileSync,
	writeFileSync,
	rmSync,
	symlinkSync,
	mkdirSync,
	renameSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test, afterEach } from 'vitest'
import { parse } from 'yaml'
import { openVault, bindObsidianMemory } from './vault.ts'
import { planMigration } from './migrate.ts'
import type {
	VaultEntry,
	VaultRequest,
} from '../../packages/shared/src/obsidian-memory.ts'

const owner = 'a'.repeat(64)
const roots: Array<string> = []
function temp() {
	const root = mkdtempSync(join(tmpdir(), 'kody-memory-'))
	roots.push(root)
	return root
}
afterEach(() => {
	for (const root of roots.splice(0))
		rmSync(root, { recursive: true, force: true })
})

const memory = {
	id: 'stable-1',
	subject: 'Editor theme',
	summary: 'Prefer contrast for Project Alpha',
	details: 'An example with [[Code]]',
	tags: ['editor'],
	category: 'preference',
	dedupeKey: 'editor',
	status: 'active',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-02T00:00:00Z',
	sourceUris: ['https://example.com'],
}
const data = {
	kind: 'kody-memories',
	version: 1,
	memories: [
		{ ...memory, id: 'project' },
		memory,
		{ ...memory, id: 'old', tags: ['codex-import'] },
		{ ...memory, id: 'gone', status: 'deleted' },
	],
}
const links = { project: 'Project Alpha.md' }
function request(body: VaultRequest, actor = owner) {
	return new Request('https://memory.internal/', {
		method: 'POST',
		headers: { 'x-memory-owner': actor },
		body: JSON.stringify(body),
	})
}

test('migration defaults to a plan, links existing notes without duplicating the body and replays safely', async () => {
	const root = temp(),
		file = join(root, links.project)
	const body =
		'---\ntitle: Project Alpha\nstatus: pilot # preserved\n---\nPrivate project text.'
	writeFileSync(file, body)
	const plan = planMigration(root, data, links)
	expect(plan.counts).toMatchObject({
		linked: 1,
		created: 1,
		historical: 1,
		deleted: 1,
	})
	expect(readFileSync(file, 'utf8')).toBe(body)
	plan.apply()
	expect(readFileSync(file, 'utf8')).toContain('status: pilot # preserved')
	expect(readFileSync(file, 'utf8')).toMatch(/---\nPrivate project text\.$/)
	expect(
		parse(readFileSync(join(root, '08 - Agent/Memories.base'), 'utf8')).views,
	).toHaveLength(7)
	expect(planMigration(root, data, links).plan).toHaveLength(0)
	const path = join(
		root,
		plan.plan.find((f) => f.path.includes('Preferences/'))!.path,
	)
	expect(readFileSync(path, 'utf8')).toContain('[[Project Alpha]]')
	const vault = await openVault(root, owner)
	try {
		const get = async () =>
			(await (
				await vault.fetch(request({ op: 'get', id: memory.id }))
			).json()) as VaultEntry
		const first = await get()
		expect(first.row.details).toBe(memory.details)
		writeFileSync(
			path,
			readFileSync(path, 'utf8').replace('[[Code]]', '[[Docs]]') +
				'\nMy comments\n',
		)
		expect(
			(
				await vault.fetch(
					request({ op: 'remove', id: memory.id, revision: first.revision }),
				)
			).status,
		).toBe(409)
		const edited = await get()
		expect(edited.row.details).toContain('[[Docs]]')
		expect(
			(
				await vault.fetch(
					request({
						op: 'save',
						row: { ...edited.row, summary: 'New' },
						revision: edited.revision,
					}),
				)
			).ok,
		).toBe(true)
		expect(readFileSync(path, 'utf8')).toContain('My comments')
		const project = (await (
			await vault.fetch(request({ op: 'get', id: 'project' }))
		).json()) as VaultEntry
		expect(project.managed).toBe(false)
		expect(
			(
				await vault.fetch(
					request({ op: 'remove', id: 'project', revision: project.revision }),
				)
			).status,
		).toBe(409)
		writeFileSync(file, body)
		expect(
			await (await vault.fetch(request({ op: 'get', id: 'project' }))).json(),
		).toBeNull()
	} finally {
		await vault.close()
	}
	renameSync(path, join(root, '08 - Agent/Memories/Renamed.md'))
	const rebuilt = await openVault(root, owner)
	try {
		expect(
			await (await rebuilt.fetch(request({ op: 'get', id: memory.id }))).json(),
		).toMatchObject({ row: { summary: 'New' }, managed: true })
	} finally {
		await rebuilt.close()
	}
})

test('only opted-in documents are searchable, including older entries, with owner and resource isolation', async () => {
	const root = temp()
	writeFileSync(join(root, 'Private.md'), 'Not shared')
	for (let i = 0; i < 210; i++)
		writeFileSync(
			join(root, `Note ${i}.md`),
			`---\nagent-memory: true\nmemory-id: id-${i}\n---\n${i === 0 ? 'ExactNeedle' : 'unrelated'}`,
		)
	const vault = await openVault(root, owner)
	try {
		const search: VaultRequest = {
			op: 'search',
			query: 'ExactNeedle',
			category: null,
			limit: 5,
		}
		expect((await vault.fetch(request(search, 'b'.repeat(64)))).status).toBe(
			403,
		)
		expect(await (await vault.fetch(request(search))).json()).toMatchObject({
			hits: [{ row: { id: 'id-0' } }],
		})
		for (const extra of [
			{ ids: ['id-1'] },
			{ query: 'private' },
			{ query: 'anythingelse' },
		])
			expect(
				await (await vault.fetch(request({ ...search, ...extra }))).json(),
			).toMatchObject({ hits: [] })
		await vault.fetch(
			request({ op: 'ack', ids: ['id-0'], conversationId: 'one' }),
		)
		expect(
			await (
				await vault.fetch(request({ ...search, conversationId: 'one' }))
			).json(),
		).toMatchObject({ hits: [], suppressedCount: 1 })
	} finally {
		await vault.close()
	}
})

test('rejects ambiguous, incomplete and unsafe destinations', async () => {
	const root = temp(),
		outside = temp()
	await expect(
		bindObsidianMemory([], { KODY_OBSIDIAN_OWNER: owner }),
	).rejects.toThrow('Set both')
	mkdirSync(join(root, '08 - Agent'))
	symlinkSync(outside, join(root, '08 - Agent/Memories'))
	expect(() => planMigration(root, data).apply()).toThrow('Unsafe vault folder')
	expect(() => planMigration(root, data, { project: '../file.md' })).toThrow(
		'Invalid vault path',
	)
	for (const name of ['a', 'b'])
		writeFileSync(
			join(root, name + '.md'),
			'---\nagent-memory: true\nmemory-id: duplicate\n---\n',
		)
	expect(() => planMigration(root, data)).toThrow('Duplicate')
})
