/** @jsxImportSource @emotion/react */
import type { CSSObject } from '@emotion/react'
import {
	type McpClientAccessPolicy,
	mcpClientPolicyIsRestrictive,
} from '@kody-internal/shared/mcp-client-access.ts'
import type { McpClientAccessOptions } from '#universal/loader-data.ts'
import {
	colors,
	radius,
	spacing,
	typography,
} from '#universal/styles/tokens.ts'
import { Button } from '../components/button.tsx'
import { Checkbox, Radio } from '../components/choice-controls.tsx'

/**
 * Per-connection access editor (self-host fork). One OAuth client = one agent
 * install. Each gate is "Full access" or "Only these"; nothing is restricted
 * until the owner saves.
 */

export type McpClientAccessDraft = Omit<McpClientAccessPolicy, 'clientId'>

export function createAccessDraft(
	policy: McpClientAccessPolicy | null | undefined,
): McpClientAccessDraft {
	return {
		packageMode: policy?.packageMode ?? 'all',
		allowedPackageIds: [...(policy?.allowedPackageIds ?? [])],
		domainMode: policy?.domainMode ?? 'all',
		allowedDomains: [...(policy?.allowedDomains ?? [])],
		credentialMode: policy?.credentialMode ?? 'all',
		allowedSecretNames: [...(policy?.allowedSecretNames ?? [])],
		allowedIntegrations: [...(policy?.allowedIntegrations ?? [])],
		allowedSecretProviders: [...(policy?.allowedSecretProviders ?? [])],
	}
}

/** One-line summary for the collapsed connection row. */
export function summarizeAccess(
	policy: McpClientAccessPolicy | null | undefined,
): string {
	if (!policy || !mcpClientPolicyIsRestrictive(policy)) return 'Full access'
	const parts: Array<string> = []
	if (policy.packageMode === 'allowlist') {
		parts.push(`${policy.allowedPackageIds.length} package(s)`)
	}
	if (policy.domainMode === 'allowlist') {
		parts.push(`${policy.allowedDomains.length} extra domain(s)`)
	}
	if (policy.credentialMode === 'allowlist') {
		const count =
			policy.allowedSecretNames.length +
			policy.allowedIntegrations.length +
			policy.allowedSecretProviders.length
		parts.push(`${count} credential(s)`)
	}
	return `Restricted: ${parts.join(', ')}`
}

function toggle(list: Array<string>, value: string) {
	return list.includes(value)
		? list.filter((entry) => entry !== value)
		: [...list, value]
}

type ModeKey = 'packageMode' | 'domainMode' | 'credentialMode'

export type AccessEditorProps = {
	clientId: string
	label: string
	options: McpClientAccessOptions
	draft: McpClientAccessDraft
	saving: boolean
	onDraftChange: (draft: McpClientAccessDraft) => void
	onSave: () => void
	onReset: () => void
}

export function ConnectionAccessEditor({
	clientId,
	label,
	options,
	draft,
	saving,
	onDraftChange,
	onSave,
	onReset,
}: AccessEditorProps) {
	function setMode(key: ModeKey, mode: 'all' | 'allowlist') {
		onDraftChange({ ...draft, [key]: mode })
	}

	function renderModeRadios(input: { key: ModeKey; name: string }) {
		return (
			<div css={{ display: 'flex', gap: spacing.md, flexWrap: 'wrap' }}>
				{(['all', 'allowlist'] as const).map((mode) => (
					<label key={mode} css={inlineLabelCss}>
						<Radio
							name={`${input.name}-${clientId}`}
							data-testid={`access-${input.name}-${mode}`}
							checked={draft[input.key] === mode}
							disabled={saving}
							onChange={() => setMode(input.key, mode)}
						/>
						<span>{mode === 'all' ? 'Full access' : 'Only these'}</span>
					</label>
				))}
			</div>
		)
	}

	function renderCheckList(input: {
		testId: string
		items: Array<{
			value: string
			label: string
			hint?: string
			locked?: boolean
		}>
		selected: Array<string>
		onToggle: (value: string) => void
		empty: string
	}) {
		if (input.items.length === 0) {
			return <p css={hintCss}>{input.empty}</p>
		}
		return (
			<div css={checkGridCss} data-testid={input.testId}>
				{input.items.map((item) => (
					<label key={item.value} css={inlineLabelCss}>
						<Checkbox
							value={item.value}
							checked={item.locked || input.selected.includes(item.value)}
							disabled={saving || item.locked}
							onChange={() => input.onToggle(item.value)}
						/>
						<span>
							<code css={{ fontSize: typography.fontSize.sm }}>
								{item.label}
							</code>
							{item.hint ? <span css={hintCss}> — {item.hint}</span> : null}
						</span>
					</label>
				))}
			</div>
		)
	}

	const credentialItems = [
		...options.secrets.map((secret) => ({
			value: `secret:${secret.name}`,
			label: secret.name,
			hint: secret.description || 'user secret',
		})),
		...options.integrations.map((integration) => ({
			value: `integration:${integration.name}`,
			label: integration.name,
			hint: 'integration',
		})),
		...options.secretProviders.map((provider) => ({
			value: `provider:${provider.name}`,
			label: provider.name,
			hint: 'secret provider',
		})),
	]
	const selectedCredentials = [
		...draft.allowedSecretNames.map((name) => `secret:${name}`),
		...draft.allowedIntegrations.map((name) => `integration:${name}`),
		...draft.allowedSecretProviders.map((name) => `provider:${name}`),
	]

	function toggleCredential(value: string) {
		const [kind, ...rest] = value.split(':')
		const name = rest.join(':')
		if (kind === 'secret') {
			onDraftChange({
				...draft,
				allowedSecretNames: toggle(draft.allowedSecretNames, name),
			})
		} else if (kind === 'integration') {
			onDraftChange({
				...draft,
				allowedIntegrations: toggle(draft.allowedIntegrations, name),
			})
		} else if (kind === 'provider') {
			onDraftChange({
				...draft,
				allowedSecretProviders: toggle(draft.allowedSecretProviders, name),
			})
		}
	}

	return (
		<section
			data-testid="connection-access-editor"
			data-client-id={clientId}
			aria-label={`Access for ${label}`}
			css={editorCss}
		>
			<fieldset css={fieldsetCss}>
				<legend css={legendCss}>Packages</legend>
				<p css={hintCss}>
					Saved packages this agent can import, invoke, or see in search.
					Allowed packages keep their own dependencies.
				</p>
				{renderModeRadios({ key: 'packageMode', name: 'packages' })}
				{draft.packageMode === 'allowlist'
					? renderCheckList({
							testId: 'access-package-list',
							items: options.packages.map((pkg) => ({
								value: pkg.id,
								label: pkg.name,
								hint: pkg.description,
							})),
							selected: draft.allowedPackageIds,
							onToggle: (value) =>
								onDraftChange({
									...draft,
									allowedPackageIds: toggle(draft.allowedPackageIds, value),
								}),
							empty:
								'No saved packages yet. With none selected this agent can run ad hoc code only.',
						})
					: null}
			</fieldset>

			<fieldset css={fieldsetCss}>
				<legend css={legendCss}>Credentials</legend>
				<p css={hintCss}>
					User secrets, integrations, and secret providers any code in this
					agent&apos;s runs may use — including package code. This is the hard
					boundary for posting to outside services.
				</p>
				{renderModeRadios({ key: 'credentialMode', name: 'credentials' })}
				{draft.credentialMode === 'allowlist'
					? renderCheckList({
							testId: 'access-credential-list',
							items: credentialItems,
							selected: selectedCredentials,
							onToggle: toggleCredential,
							empty: 'No user secrets or integrations yet.',
						})
					: null}
			</fieldset>

			<fieldset css={fieldsetCss}>
				<legend css={legendCss}>Kody capabilities</legend>
				<p css={hintCss}>
					Built-in capability domains (and remote MCP servers). Search, execute,
					memories, and guides always stay on.
				</p>
				{renderModeRadios({ key: 'domainMode', name: 'domains' })}
				{draft.domainMode === 'allowlist'
					? renderCheckList({
							testId: 'access-domain-list',
							items: options.domains.map((domain) => ({
								value: domain.name,
								label: domain.name,
								hint: domain.description,
								locked: domain.locked,
							})),
							selected: draft.allowedDomains,
							onToggle: (value) =>
								onDraftChange({
									...draft,
									allowedDomains: toggle(draft.allowedDomains, value),
								}),
							empty: 'No capability domains available.',
						})
					: null}
			</fieldset>

			<div css={{ display: 'flex', gap: spacing.sm, flexWrap: 'wrap' }}>
				<Button
					type="button"
					size="sm"
					data-testid="save-connection-access"
					disabled={saving}
					onClick={onSave}
				>
					{saving ? 'Saving…' : 'Save access'}
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					data-testid="reset-connection-access"
					disabled={saving}
					onClick={onReset}
				>
					Restore full access
				</Button>
			</div>
		</section>
	)
}

const editorCss: CSSObject = {
	display: 'grid',
	gap: spacing.md,
	padding: spacing.md,
	border: `1px solid ${colors.border}`,
	borderRadius: radius.md,
	marginTop: spacing.sm,
}

const fieldsetCss: CSSObject = {
	display: 'grid',
	gap: spacing.xs,
	border: 'none',
	padding: 0,
	margin: 0,
	minWidth: 0,
}

const legendCss: CSSObject = {
	fontWeight: typography.fontWeight.medium,
	color: colors.text,
	padding: 0,
	marginBottom: spacing.xs,
}

const hintCss: CSSObject = {
	color: colors.textMuted,
	fontSize: typography.fontSize.sm,
	margin: 0,
}

const inlineLabelCss: CSSObject = {
	display: 'flex',
	gap: spacing.xs,
	alignItems: 'baseline',
	fontSize: typography.fontSize.sm,
}

const checkGridCss: CSSObject = {
	display: 'grid',
	gap: spacing.xs,
	maxHeight: '18rem',
	overflowY: 'auto',
	paddingInlineStart: spacing.sm,
}
