// Private protocol between a self-hosted worker and its in-process vault binding.
import type { OwnerId } from './owner-person-ids.ts'

export type VaultRow = {
	id: string
	user_id: OwnerId
	category: string | null
	status: 'active' | 'archived' | 'deleted'
	subject: string
	summary: string
	details: string
	tags_json: string
	source_uris_json: string
	dedupe_key: string | null
	created_at: string
	updated_at: string
	last_accessed_at: string | null
	deleted_at: string | null
}

export type VaultEntry = { row: VaultRow; revision: string; managed: boolean }
export type VaultRequest =
	| { op: 'get'; id: string }
	| { op: 'save'; row: VaultRow; revision: string | null }
	| { op: 'remove'; id: string; revision: string }
	| {
			op: 'list'
			includeDeleted?: boolean
			afterId?: string
			limit?: number
			metadataOnly?: boolean
	  }
	| {
			op: 'search'
			query: string
			ids?: Array<string>
			category: string | null
			includeDeleted?: boolean
			limit: number
			conversationId?: string
	  }
	| { op: 'ack'; conversationId: string; ids: Array<string> }

export type VaultHits = {
	hits: Array<{ row: VaultRow; score: number; managed: boolean }>
	suppressedCount: number
}
