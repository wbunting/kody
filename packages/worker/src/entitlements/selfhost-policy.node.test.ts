import { afterEach, expect, test } from 'vitest'
import { env as workerEnv } from 'cloudflare:workers'
import {
	arePlanLimitsDisabled,
	isExecuteCallLimitDisabled,
	resolveDeploymentPlanLimit,
	resolveDeploymentPlanLimits,
	unlimitedPlanCeiling,
} from './selfhost-policy.ts'
import { unenforcedEntitlementResources } from './service.ts'

const mutableWorkerEnv = workerEnv as unknown as Record<
	string,
	string | undefined
>

afterEach(() => {
	delete mutableWorkerEnv.PLAN_LIMITS
	delete mutableWorkerEnv.EXECUTE_CALL_LIMIT
})

test('isExecuteCallLimitDisabled and arePlanLimitsDisabled only accept off', () => {
	expect(isExecuteCallLimitDisabled({ EXECUTE_CALL_LIMIT: 'off' })).toBe(true)
	expect(isExecuteCallLimitDisabled({ EXECUTE_CALL_LIMIT: ' OFF ' })).toBe(true)
	expect(isExecuteCallLimitDisabled({ EXECUTE_CALL_LIMIT: 'true' })).toBe(false)
	expect(isExecuteCallLimitDisabled({})).toBe(false)

	expect(arePlanLimitsDisabled({ PLAN_LIMITS: 'off' })).toBe(true)
	expect(arePlanLimitsDisabled({ PLAN_LIMITS: ' OFF ' })).toBe(true)
	expect(arePlanLimitsDisabled({ PLAN_LIMITS: 'true' })).toBe(false)
	expect(arePlanLimitsDisabled({})).toBe(false)
})

test('PLAN_LIMITS=off raises plan quotas while keeping technical MIME cap', () => {
	mutableWorkerEnv.PLAN_LIMITS = 'off'
	expect(resolveDeploymentPlanLimit('free', 'outbound_fetches_per_day')).toBe(
		unlimitedPlanCeiling,
	)
	expect(resolveDeploymentPlanLimit('free', 'email_message_bytes')).toBe(
		768 * 1024,
	)
	const limits = resolveDeploymentPlanLimits('free')
	expect(limits.minJobIntervalMs).toBe(0)
	expect(limits.maxEmailMessageBytes).toBe(768 * 1024)
	expect(limits.maxOutboundFetchesPerDay).toBe(unlimitedPlanCeiling)
	expect(limits.maxExecuteUniqueWorkersPerWeek).toBeNull()
})

test('saved_packages is uncapped in self-hosted fork', () => {
	expect(unenforcedEntitlementResources.has('saved_packages')).toBe(true)
})
