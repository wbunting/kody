import { env as workerEnv } from 'cloudflare:workers'
import {
	resolveEntitlementLimit,
	resolveEntitlementLimits,
	resolvePlanLimit,
	resolvePlanLimits,
	resolveWeeklyEntitlementLimit,
	type CreditWalletState,
	type EntitlementLadder,
	type EntitlementResource,
	type PlanLimits,
	type PlanName,
	type UserEntitlement,
} from '#universal/plans.ts'

export type SelfhostPolicyEnv = {
	PLAN_LIMITS?: string | undefined
	EXECUTE_CALL_LIMIT?: string | undefined
}

/** Operator-only deployment policy, never a caller-controlled option. */
export function arePlanLimitsDisabled(
	env: SelfhostPolicyEnv = workerEnv as SelfhostPolicyEnv,
): boolean {
	return env.PLAN_LIMITS?.trim().toLowerCase() === 'off'
}

/**
 * `EXECUTE_CALL_LIMIT=off` disables enforcement of hosted execute caps (daily
 * and weekly) for private/self-hosted deployments. Usage is still counted so
 * usage surfaces stay accurate.
 */
export function isExecuteCallLimitDisabled(
	env: SelfhostPolicyEnv = workerEnv as SelfhostPolicyEnv,
): boolean {
	return env.EXECUTE_CALL_LIMIT?.trim().toLowerCase() === 'off'
}

/** JSON/RPC-safe ceiling; Infinity would serialize to null. */
export const unlimitedPlanCeiling = Number.MAX_SAFE_INTEGER

function toUnlimitedPlanLimits(limits: PlanLimits): PlanLimits {
	return Object.fromEntries(
		Object.entries(limits).map(([key]) => [
			key,
			key === 'minJobIntervalMs'
				? 0
				: key.endsWith('PerWeek')
					? null
					: key === 'maxEmailMessageBytes'
						? 768 * 1024
						: unlimitedPlanCeiling,
		]),
	) as PlanLimits
}

export function resolveDeploymentPlanLimits(
	plan: PlanName,
	ladder: EntitlementLadder = 'public',
	creditWallet: CreditWalletState = 'none',
	seats = 1,
	env?: SelfhostPolicyEnv,
): PlanLimits {
	const limits = resolvePlanLimits(plan, ladder, creditWallet, seats)
	if (!arePlanLimitsDisabled(env)) return limits
	return toUnlimitedPlanLimits(limits)
}

export function resolveDeploymentPlanLimit(
	plan: PlanName,
	resource: EntitlementResource,
	ladder: EntitlementLadder = 'public',
	creditWallet: CreditWalletState = 'none',
	seats = 1,
	env?: SelfhostPolicyEnv,
): number {
	if (!arePlanLimitsDisabled(env)) {
		return resolvePlanLimit(plan, resource, ladder, creditWallet, seats)
	}
	return resource === 'email_message_bytes' ? 768 * 1024 : unlimitedPlanCeiling
}

export function resolveDeploymentEntitlementLimits(
	entitlement: UserEntitlement,
	now: Date = new Date(),
	env?: SelfhostPolicyEnv,
): PlanLimits {
	const limits = resolveEntitlementLimits(entitlement, now)
	if (!arePlanLimitsDisabled(env)) return limits
	return toUnlimitedPlanLimits(limits)
}

export function resolveDeploymentEntitlementLimit(
	entitlement: UserEntitlement,
	resource: EntitlementResource,
	now: Date = new Date(),
	env?: SelfhostPolicyEnv,
): number {
	if (!arePlanLimitsDisabled(env)) {
		return resolveEntitlementLimit(entitlement, resource, now)
	}
	return resource === 'email_message_bytes' ? 768 * 1024 : unlimitedPlanCeiling
}

export function resolveDeploymentWeeklyEntitlementLimit(
	entitlement: UserEntitlement,
	resource: EntitlementResource,
	now: Date = new Date(),
	env?: SelfhostPolicyEnv,
): number | null {
	if (arePlanLimitsDisabled(env)) return null
	return resolveWeeklyEntitlementLimit(entitlement, resource, now)
}
