/**
 * Org id and person id stamped onto new MCP OAuth grants (props + metadata).
 * Public surfaces show slugs; these ids are the internal grant binding
 * (ADR 0064). `personId` names the person the grant acts as without relying
 * on `userId` doubling as the personal org id.
 */
export function grantBindingFields(input: {
	orgId: string
	personId: string
}): {
	props: { orgId: string; personId: string }
	metadata: { orgId: string; personId: string }
} {
	const binding = { orgId: input.orgId, personId: input.personId }
	return {
		props: { ...binding },
		metadata: { ...binding },
	}
}

function readOrgIdField(value: unknown, key: 'orgId'): string | null {
	if (!value || typeof value !== 'object') return null
	const orgId = (value as { orgId?: unknown })[key]
	if (typeof orgId !== 'string') return null
	const trimmed = orgId.trim()
	return trimmed.length > 0 ? trimmed : null
}

export function readOrgIdFromGrantProps(props: unknown): string | null {
	return readOrgIdField(props, 'orgId')
}

export function readOrgIdFromGrantMetadata(metadata: unknown): string | null {
	return readOrgIdField(metadata, 'orgId')
}

/**
 * Permanent: self-hosted instances may hold pre-org OAuth grants whose props
 * only carry `userId`. Prefer `props.orgId`, falling back to `props.userId`.
 */
export function readOrgIdFromGrantPropsOrUserId(props: unknown): string | null {
	const stamped = readOrgIdFromGrantProps(props)
	if (stamped) return stamped
	if (!props || typeof props !== 'object') return null
	const userId = (props as { userId?: unknown }).userId
	if (typeof userId !== 'string') return null
	const trimmed = userId.trim()
	return trimmed.length > 0 ? trimmed : null
}

/**
 * Permanent: self-hosted instances may hold pre-org OAuth grants whose metadata
 * lacks `orgId`. Prefer `metadata.orgId`, falling back to the grant's `userId`.
 */
export function readOrgIdFromGrantMetadataOrUserId(input: {
	metadata: unknown
	userId: string
}): string | null {
	const stamped = readOrgIdFromGrantMetadata(input.metadata)
	if (stamped) return stamped
	const userId = input.userId.trim()
	return userId.length > 0 ? userId : null
}

/**
 * Backfill `orgId` onto pre-org grants on token exchange (`orgId = props.orgId ?? props.userId`).
 */
export function stampOrgIdOnTokenExchange(input: {
	props?: unknown
}): { newProps: Record<string, unknown> } | undefined {
	const props = input.props
	if (!props || typeof props !== 'object') return
	const record = props as Record<string, unknown>
	const stamped = readOrgIdFromGrantProps(record)
	const orgId = readOrgIdFromGrantPropsOrUserId(record)
	if (!orgId || stamped === orgId) return
	return { newProps: { ...record, orgId } }
}

export function grantMatchesConsentOrg(input: {
	metadata: unknown
	userId: string
	orgId: string
}): boolean {
	const bound = readOrgIdFromGrantMetadataOrUserId({
		metadata: input.metadata,
		userId: input.userId,
	})
	return bound === input.orgId
}

/**
 * Grants stamped with a retired connection profile were narrowed to that
 * profile's resources. Connection profiles no longer exist, so such a grant
 * is refused rather than widened to the whole person.
 */
export function grantHasRetiredConnectionProfile(props: unknown): boolean {
	if (!props || typeof props !== 'object') return false
	const value = (props as { connectionProfileName?: unknown })
		.connectionProfileName
	return typeof value === 'string' && value.trim().length > 0
}
