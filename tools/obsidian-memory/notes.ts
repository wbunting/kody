import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { parseDocument, stringify } from 'yaml'
import type { OwnerId } from '../../packages/shared/src/owner-person-ids.ts'
import type {
	VaultEntry,
	VaultRow,
} from '../../packages/shared/src/obsidian-memory.ts'

export const folder = '08 - Agent/Memories'
const start = '<!-- kody:details -->'
const end = '<!-- /kody:details -->'
const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/
export const digest = (value: string) =>
	createHash('sha256').update(value).digest('hex')
const value = (v: unknown) =>
	typeof v === 'string' && v.trim() ? v.trim() : null
const strings = (v: unknown): Array<string> =>
	Array.isArray(v)
		? v.filter((s): s is string => typeof s === 'string')
		: value(v)
			? [String(v)]
			: []

export function notePath(row: VaultRow) {
	const section =
		row.category === 'decision'
			? 'Decisions'
			: ['workflow', 'preference'].includes(row.category ?? '')
				? 'Preferences'
				: 'Context'
	const name =
		row.subject
			.replace(/[\p{Cc}\\/:*?"<>|#^[\]]/gu, ' ')
			.replace(/\s+/g, ' ')
			.replace(/^[. ]+|[. ]+$/g, '')
			.slice(0, 55) || 'Memory'
	return `${folder}/${section}/${name} - ${digest(row.id).slice(0, 10)}.md`
}

function properties(row: VaultRow) {
	return {
		'agent-memory': true,
		'memory-id': row.id,
		type: 'memory',
		title: row.subject,
		summary: row.summary,
		category: row.category,
		status: row.status,
		tags: JSON.parse(row.tags_json) as Array<string>,
		sources: JSON.parse(row.source_uris_json) as Array<string>,
		'dedupe-key': row.dedupe_key,
		created: row.created_at,
		updated: row.updated_at,
		deleted: row.deleted_at,
	}
}

export function renderNote(
	row: VaultRow,
	related: Array<string>,
	previous?: string,
) {
	if (row.details.includes(start) || row.details.includes(end))
		throw new Error('Reserved memory block marker')
	const block = `${start}\n${row.details}\n${end}`
	const fields = properties(row)
	if (previous === undefined) {
		return `---\n${stringify({ ...fields, related })}---\n\n${block}\n`
	}
	const match = header.exec(previous)
	if (!match || !previous.includes(start) || !previous.includes(end))
		throw new Error('Not a managed memory')
	const doc = parseDocument(match[1]!)
	for (const [key, field] of Object.entries(fields)) doc.set(key, field)
	const links = new Set([
		...strings(doc.toJS({ maxAliasCount: 10 }).related),
		...related,
	])
	if (links.size) doc.set('related', [...links])
	const body = previous.slice(match[0].length)
	return `---\n${doc.toString()}---\n${body.slice(0, body.indexOf(start))}${block}${body.slice(body.indexOf(end) + end.length)}`
}

export function optIn(
	text: string,
	id: string,
	aliases: Array<string>,
	summary: string,
) {
	const match = header.exec(text)
	if (!match && /^\uFEFF?---\r?\n/.test(text))
		throw new Error('Unclosed frontmatter')
	const doc = parseDocument(match?.[1] || '{}')
	const fields = {
		'agent-memory': true,
		'memory-id': id,
		'memory-keywords': aliases,
		'memory-summary': summary,
	}
	if (doc.errors.length || Object.keys(fields).some((key) => doc.has(key)))
		throw new Error('Review existing memory properties before linking')
	// Append properties without reformatting the project's original YAML or body.
	const existing = match ? match[1] + '\n' : ''
	return (
		'---\n' +
		existing +
		stringify(fields) +
		'---\n' +
		text.slice(match?.[0].length ?? 0)
	)
}

export type Note = VaultEntry & {
	path: string
	aliases: Array<string>
	text: string
}
export function parseNote(
	owner: OwnerId,
	path: string,
	text: string,
	modified: Date,
): Note | null {
	const match = header.exec(text)
	if (!match || !match[1]!.includes('agent-memory')) return null
	const doc = parseDocument(match[1]!)
	if (doc.errors.length) throw new Error('Invalid memory frontmatter')
	const f = doc.toJS({ maxAliasCount: 10 }) as Record<string, unknown>
	if (f?.['agent-memory'] !== true) return null
	const body = text.slice(match[0].length)
	const explicitId = value(f['memory-id'])
	const id = explicitId ?? `note-${digest(path)}`
	if (!/^[\w-]{1,128}$/.test(id)) throw new Error('Invalid memory-id')
	const managed = Boolean(
		explicitId &&
		path.startsWith(`${folder}/`) &&
		f.type === 'memory' &&
		body.includes(start) &&
		body.includes(end),
	)
	const first = body.indexOf(start),
		last = body.indexOf(end)
	if (
		managed &&
		(last < first ||
			first !== body.lastIndexOf(start) ||
			last !== body.lastIndexOf(end))
	)
		throw new Error('Invalid memory block')
	const subject = value(f.title) ?? basename(path, '.md')
	const details = managed
		? body.slice(first + start.length, last).trim()
		: body.trim()
	const status = (managed ? f.status : f['memory-status']) ?? 'active'
	if (status !== 'active' && status !== 'archived' && status !== 'deleted')
		throw new Error('Invalid memory status')
	const updated = value(f.updated) ?? modified.toISOString()
	const uri = `obsidian://open?file=${encodeURIComponent(path)}`
	const sources = managed ? strings(f.sources) : [uri]
	if (sources.some((s) => s.length > 2048 || !URL.canParse(s)))
		throw new Error('Invalid memory source')
	return {
		path,
		text,
		managed,
		revision: digest(text),
		aliases: [
			...strings(f.aliases),
			...strings(f['memory-keywords']),
			...strings(f.related),
		],
		row: {
			user_id: owner,
			id,
			status,
			subject,
			category: value(f.category) ?? (managed ? null : 'project'),
			// Never auto-surface a private excerpt from an existing document.
			summary: (
				value(f['memory-summary']) ??
				value(f.summary) ??
				`Read [[${path.slice(0, -3)}]] in Obsidian.`
			).slice(0, 500),
			details,
			tags_json: JSON.stringify(strings(f.tags)),
			source_uris_json: JSON.stringify(sources),
			dedupe_key: value(f['dedupe-key']),
			created_at: value(f.created) ?? updated,
			updated_at: managed ? updated : modified.toISOString(),
			last_accessed_at: null,
			deleted_at: status === 'deleted' ? (value(f.deleted) ?? updated) : null,
		},
	}
}

// Only link opted-in notes, using full vault paths even for duplicate titles.
export function relatedLinks(row: VaultRow, notes: Iterable<Note>) {
	const content = ` ${[
		row.subject,
		row.summary,
		row.details,
		...JSON.parse(row.tags_json),
	]
		.join(' ')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')} `
	const links = new Set<string>()
	for (const note of notes) {
		if (
			note.row.id === row.id ||
			note.row.status !== 'active' ||
			/[[\]#|^]/.test(note.path)
		)
			continue
		const name = note.row.subject
			.toLowerCase()
			.replace(/[^\p{L}\p{N}]+/gu, ' ')
			.trim()
		if (name.length >= 3 && content.includes(` ${name} `))
			links.add(`[[${note.path.slice(0, -3)}]]`)
	}
	return [...links].slice(0, 10)
}
