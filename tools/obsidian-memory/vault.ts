import {
	constants,
	closeSync,
	fstatSync,
	linkSync,
	lstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	unlinkSync,
	writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { watch } from 'chokidar'
import { parseOwnerId } from '../../packages/shared/src/owner-person-ids.ts'
import type {
	VaultRequest,
	VaultRow,
} from '../../packages/shared/src/obsidian-memory.ts'
import {
	digest,
	notePath,
	parseNote,
	relatedLinks,
	renderNote,
	type Note,
} from './notes.ts'

// Walk parents explicitly: no symlinked folders, even for writes to new paths.
function checkedPath(root: string, path: string, create = false) {
	if (
		isAbsolute(path) ||
		path.split('/').some((part) => !part || part.startsWith('.'))
	)
		throw new Error('Invalid vault path')
	let parent = root
	for (const part of path.split('/').slice(0, -1)) {
		parent = join(parent, part)
		if (create && !lstatSync(parent, { throwIfNoEntry: false }))
			mkdirSync(parent, { mode: 0o700 })
		if (!lstatSync(parent).isDirectory()) throw new Error('Unsafe vault folder')
	}
	return join(root, path)
}

export function readNote(root: string, path: string) {
	const file = checkedPath(root, path)
	const fd = openSync(
		file,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	)
	try {
		const stat = fstatSync(fd)
		if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4 * 1024 * 1024)
			throw new Error('Not a supported Markdown file')
		return { text: readFileSync(fd, 'utf8'), modified: stat.mtime }
	} finally {
		closeSync(fd)
	}
}

export function saveFile(
	root: string,
	path: string,
	text: string,
	expected?: string,
) {
	const target = checkedPath(root, path, true)
	const temp = join(dirname(target), `.memory-${randomUUID()}.tmp`)
	writeFileSync(temp, text, { flag: 'wx', mode: 0o600 })
	try {
		if (expected === undefined) linkSync(temp, target)
		else {
			if (digest(readNote(root, path).text) !== expected)
				throw new Error('Memory was edited')
			renameSync(temp, target)
			return
		}
	} finally {
		if (lstatSync(temp, { throwIfNoEntry: false })) unlinkSync(temp)
	}
}

function words(s: string) {
	return (
		s
			.normalize('NFKC')
			.toLowerCase()
			.match(/[\p{L}\p{N}]+/gu) ?? []
	)
}

function rank(note: Note, query: string) {
	const tokens = [...new Set(words(query))].filter(
		(t) =>
			t.length > 1 &&
			![
				'the',
				'and',
				'for',
				'with',
				'how',
				'what',
				'this',
				'use',
				'from',
				'which',
				'are',
				'can',
				'you',
				'that',
				'to',
				'of',
				'is',
				'in',
			].includes(t),
	)
	if (!tokens.length) return 0
	const { row } = note
	const title = new Set(
		words([row.subject, row.tags_json, ...note.aliases].join(' ')),
	)
	const summary = new Set(words(row.summary))
	const body = new Set(words(row.details))
	let score = 0,
		matched = 0
	for (const token of tokens) {
		const weight = title.has(token)
			? 8
			: summary.has(token)
				? 4
				: body.has(token)
					? 1
					: 0
		score += weight
		if (weight) matched++
	}
	if (!score || (tokens.length > 1 && matched === 1 && score < 8)) return 0
	return score + (matched === tokens.length ? 12 : 0)
}

export async function openVault(directory: string, ownerId: string) {
	const owner = parseOwnerId(ownerId)
	if (!owner || owner !== ownerId || !isAbsolute(directory))
		throw new Error('Expected an absolute vault path and a personal org ID')
	const root = realpathSync(directory)
	if (!lstatSync(root).isDirectory() || root === '/')
		throw new Error('Invalid vault directory')
	const files = new Map<string, Note>()
	const hidden = new Map<string, Map<string, number>>()
	function refresh(path: string) {
		files.delete(path)
		const { text, modified } = readNote(root, path)
		const note = parseNote(owner!, path, text, modified)
		if (note) files.set(path, note)
	}
	let failed = false
	const watcher = watch(root, {
		followSymlinks: false,
		persistent: false,
		atomic: false,
		ignored: (file, stat) =>
			relative(root, file)
				.split('/')
				.some((s) => s.startsWith('.')) ||
			Boolean(stat?.isFile() && !file.endsWith('.md')),
	})
	watcher.on('all', (event, file) => {
		const path = relative(root, file)
		if (!path.endsWith('.md')) return
		if (event === 'unlink') files.delete(path)
		else if (event === 'add' || event === 'change') {
			try {
				refresh(path)
			} catch {
				console.warn('Skipped unreadable or invalid vault note:', path)
			}
		}
	})
	watcher.on('error', () => {
		failed = true
	})
	await new Promise<void>((ready, reject) => {
		watcher.once('ready', ready)
		watcher.once('error', reject)
	}).catch(async (error) => {
		await watcher.close()
		throw error
	})

	function handle(req: VaultRequest) {
		if (failed || realpathSync(root) !== root)
			throw new Error('Vault unavailable')
		const notes = new Map<string, Note>()
		for (const [path, note] of files) {
			// Never return a deleted, opted-out or replaced note while a watch event is pending.
			try {
				if (digest(readNote(root, path).text) !== note.revision) refresh(path)
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
				files.delete(path)
				continue
			}
			const current = files.get(path)
			if (!current) continue
			if (notes.has(current.row.id)) throw new Error('Duplicate memory-id')
			notes.set(current.row.id, current)
		}
		switch (req.op) {
			case 'get': {
				const note = notes.get(req.id)
				return note
					? { row: note.row, managed: note.managed, revision: note.revision }
					: null
			}
			case 'list': {
				const rows = [...notes.values()]
					.map((n) => n.row)
					.filter(
						(r) =>
							(req.includeDeleted || !r.deleted_at) &&
							(!req.afterId || r.id > req.afterId),
					)
				rows.sort((a, b) =>
					req.afterId !== undefined
						? a.id < b.id
							? -1
							: 1
						: b.updated_at.localeCompare(a.updated_at),
				)
				return rows
					.slice(0, req.limit)
					.map((r) => (req.metadataOnly ? { ...r, details: '' } : r))
			}
			case 'ack': {
				const ids = hidden.get(req.conversationId) ?? new Map<string, number>()
				for (const id of req.ids) ids.set(id, Date.now() + 30 * 86400000)
				hidden.set(req.conversationId, ids)
				if (hidden.size > 1000) hidden.delete(hidden.keys().next().value!)
				return null
			}
			case 'search': {
				const allowed = req.ids && new Set(req.ids)
				const hits = []
				let suppressedCount = 0
				for (const note of notes.values()) {
					const { row, managed } = note
					if (
						(allowed && !allowed.has(row.id)) ||
						(!req.includeDeleted && row.deleted_at) ||
						(req.category && row.category !== req.category)
					)
						continue
					const score = rank(note, req.query)
					if (!score) continue
					if (
						req.conversationId &&
						(hidden.get(req.conversationId)?.get(row.id) ?? 0) > Date.now()
					) {
						suppressedCount++
						continue
					}
					hits.push({ row, managed, score })
				}
				hits.sort(
					(a, b) =>
						b.score - a.score ||
						b.row.updated_at.localeCompare(a.row.updated_at),
				)
				// Don't spend the other automatic slot on an incidental word match.
				const floor = (hits[0]?.score ?? 0) / 4
				return {
					hits: hits.filter((hit) => hit.score >= floor).slice(0, req.limit),
					suppressedCount,
				}
			}
			case 'save':
			case 'remove': {
				const id = req.op === 'save' ? req.row.id : req.id
				const existing = notes.get(id)
				if (
					(existing?.revision ?? null) !== req.revision ||
					(existing && !existing.managed)
				)
					throw new Error('Read-only or changed memory')
				if (req.op === 'remove') {
					if (!existing) throw new Error('Unknown memory')
					unlinkSync(checkedPath(root, existing.path))
					files.delete(existing.path)
					return null
				}
				const row: VaultRow = req.row
				if (row.user_id !== owner) throw new Error('Owner mismatch')
				const path = existing?.path ?? notePath(row)
				const text = renderNote(
					row,
					relatedLinks(row, notes.values()),
					existing?.text,
				)
				const next = parseNote(owner!, path, text, new Date())
				if (!next?.managed || next.row.id !== id)
					throw new Error('Invalid note')
				saveFile(root, path, text, existing?.revision)
				files.set(path, next)
				return null
			}
		}
	}
	return {
		close: () => watcher.close(),
		async fetch(request: Request) {
			if (
				request.method !== 'POST' ||
				request.headers.get('x-memory-owner') !== owner
			)
				return new Response(null, { status: 403 })
			try {
				return Response.json(handle((await request.json()) as VaultRequest))
			} catch {
				return new Response(
					'Vault unavailable, invalid, or changed. Check the vault and retry.',
					{ status: 409 },
				)
			}
		},
	}
}

// Install once, after the launcher's worker options are assembled and before
// convertV4MiniflareOptions. Only trusted Kody workers receive the binding.
export async function bindObsidianMemory(
	workers: Array<{
		name?: string
		bindings?: Record<string, unknown>
		serviceBindings?: Record<string, unknown>
	}>,
	env = process.env,
) {
	const directory = env.KODY_OBSIDIAN_VAULT,
		owner = env.KODY_OBSIDIAN_OWNER
	if (directory === undefined && owner === undefined) return
	if (!directory || !owner)
		throw new Error('Set both KODY_OBSIDIAN_VAULT and KODY_OBSIDIAN_OWNER')
	const targets = workers.filter((w) =>
		['kody-production', 'kody-platform', 'kody-runtime'].includes(w.name ?? ''),
	)
	if (!targets.some((w) => w.name === 'kody-production'))
		throw new Error('Missing Kody origin')
	const vault = await openVault(directory, owner)
	for (const worker of targets) {
		worker.bindings = { ...worker.bindings, OBSIDIAN_MEMORY_OWNER: owner }
		worker.serviceBindings = {
			...worker.serviceBindings,
			OBSIDIAN_MEMORY: vault.fetch,
		}
	}
	return vault
}
