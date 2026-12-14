import { readFileSync, realpathSync, lstatSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { ownerIdFromStored } from '../../packages/shared/src/owner-person-ids.ts'
import {
	notePath,
	optIn,
	parseNote,
	renderNote,
	relatedLinks,
	digest,
	type Note,
} from './notes.ts'
import { readNote, saveFile } from './vault.ts'

const exported = z.object({
	kind: z.literal('kody-memories'),
	version: z.literal(1),
	memories: z.array(
		z.object({
			id: z.string().regex(/^[\w-]{1,128}$/),
			subject: z.string().min(1),
			summary: z.string(),
			details: z.string(),
			tags: z.array(z.string()),
			sourceUris: z.array(z.url()),
			dedupeKey: z.string().nullable(),
			category: z.string().nullable(),
			status: z.enum(['active', 'archived', 'deleted']),
			createdAt: z.string(),
			updatedAt: z.string(),
		}),
	),
})

export function planMigration(
	directory: string,
	input: unknown,
	links: Record<string, string> = {},
) {
	const root = realpathSync(directory)
	if (root === '/' || !lstatSync(root).isDirectory())
		throw new Error('Expected a vault directory')
	const { memories } = exported.parse(input)
	const notes = new Map<string, Note>()
	const owner = ownerIdFromStored('preview') // never serialized
	function scan(dir: string) {
		for (const item of readdirSync(dir, { withFileTypes: true })) {
			if (item.name.startsWith('.') || item.isSymbolicLink()) continue
			const file = join(dir, item.name)
			if (item.isDirectory()) scan(file)
			else if (item.isFile() && item.name.endsWith('.md')) {
				const path = relative(root, file)
				const { text, modified } = readNote(root, path)
				const note = parseNote(owner, path, text, modified)
				if (!note) continue
				if (notes.has(note.row.id)) throw new Error('Duplicate vault memory-id')
				notes.set(note.row.id, note)
			}
		}
	}
	scan(root)
	const plan: Array<{ path: string; text: string; expected?: string }> = []
	const ids = new Set<string>()
	const paths = new Set<string>()
	const counts = {
		historical: 0,
		deleted: 0,
		existing: 0,
		linked: 0,
		created: 0,
	}
	const base = '08 - Agent/Memories.base'
	if (!lstatSync(join(root, base), { throwIfNoEntry: false }))
		plan.push({
			path: base,
			text: readFileSync(new URL('./Memories.base', import.meta.url), 'utf8'),
		})
	for (const m of memories) {
		if (ids.has(m.id)) throw new Error('Duplicate export id')
		ids.add(m.id)
		if (m.status === 'deleted') {
			counts.deleted++
			continue
		}
		if (
			m.tags.includes('codex-import') ||
			m.tags.includes('historical-context')
		) {
			counts.historical++
			continue
		}
		const linked = Object.hasOwn(links, m.id) ? links[m.id] : undefined
		const old = notes.get(m.id)
		if (old) {
			if (linked && old.path !== linked)
				throw new Error('Memory already linked to another file')
			counts.existing++
			continue
		}
		const row = {
			id: m.id,
			user_id: owner,
			category: m.category,
			status: m.status,
			subject: m.subject,
			summary: m.summary,
			details: m.details,
			tags_json: JSON.stringify(m.tags),
			source_uris_json: JSON.stringify(m.sourceUris),
			dedupe_key: m.dedupeKey,
			created_at: m.createdAt,
			updated_at: m.updatedAt,
			last_accessed_at: null,
			deleted_at: null,
		}
		const path = linked ?? notePath(row)
		if (paths.has(path) || !path.endsWith('.md'))
			throw new Error('Invalid or duplicate note path')
		paths.add(path)
		if (linked) {
			if (m.status !== 'active')
				throw new Error('Only active memories may link to project notes')
			const { text, modified } = readNote(root, path)
			const next = optIn(text, m.id, m.tags, m.summary)
			const note = parseNote(owner, path, next, modified)
			if (!note || note.managed) throw new Error('Invalid linked note')
			notes.set(m.id, note)
			plan.push({ path, text: next, expected: digest(text) })
			counts.linked++
		} else {
			if (lstatSync(join(root, path), { throwIfNoEntry: false }))
				throw new Error(`Won't overwrite ${path}`)
			const text = renderNote(row, relatedLinks(row, notes.values()))
			if (!parseNote(owner, path, text, new Date())?.managed)
				throw new Error('Invalid generated note')
			plan.push({ path, text })
			counts.created++
		}
	}
	if (Object.keys(links).some((id) => !ids.has(id)))
		throw new Error('Unknown mapping id')
	return {
		counts,
		plan,
		apply() {
			for (const file of plan)
				saveFile(root, file.path, file.text, file.expected)
		},
	}
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			vault: { type: 'string' },
			export: { type: 'string' },
			links: { type: 'string' },
			apply: { type: 'boolean' },
		},
	})
	if (!values.vault || !values.export)
		throw new Error(
			'Supply --vault <directory> --export <kody.json> [--links <id-to-path.json>] [--apply]',
		)
	const input = JSON.parse(readFileSync(values.export, 'utf8'))
	const links = values.links
		? z
				.record(z.string(), z.string().min(1))
				.parse(JSON.parse(readFileSync(values.links, 'utf8')))
		: {}
	const migration = planMigration(values.vault, input, links)
	console.log(values.apply ? 'Applying' : 'Preview only', migration.counts)
	for (const { path, expected } of migration.plan)
		console.log(expected ? 'Link' : 'Create', path)
	if (values.apply) migration.apply()
}
