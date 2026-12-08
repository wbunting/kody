import type { McpRegistrationAgent } from '#mcp/mcp-registration-agent.ts'
import { runMcpToolWithClientAccess } from '#worker/mcp-client-access/service.ts'

import {
	searchTool,
	searchToolInputSchema,
	searchToolOutputSchema,
	type SearchToolArgs,
} from './search-tool-definition.ts'
import { runSearchTool } from './search-tool-runner.ts'
import { callerOrgSessionAnalyticsEnabled } from '#worker/session-analytics/consent.ts'
import { memoryContextInputFieldFor } from './tool-call-context.ts'
import { buildKodyToolIcons } from './tool-icons.ts'

export async function registerSearchTool(agent: McpRegistrationAgent) {
	const icons = buildKodyToolIcons(agent.getCallerContext().baseUrl)
	const sessionAnalyticsEnabled = await callerOrgSessionAnalyticsEnabled(
		agent.getEnv(),
		agent.getCallerContext(),
	)
	agent.server.registerTool(
		searchTool.name,
		{
			title: searchTool.title,
			description: searchTool.description,
			inputSchema: {
				...searchToolInputSchema,
				memoryContext: memoryContextInputFieldFor(sessionAnalyticsEnabled),
			},
			outputSchema: searchToolOutputSchema,
			annotations: searchTool.annotations,
			...(icons ? { icons } : {}),
		},
		async (args: SearchToolArgs) =>
			runMcpToolWithClientAccess(agent, (scopedAgent) =>
				runSearchTool({
					env: scopedAgent.getEnv(),
					callerContext: scopedAgent.getCallerContext(),
					args,
					mcpAgent: scopedAgent,
					waitUntil: scopedAgent.waitUntil?.bind(scopedAgent),
				}),
			),
	)
}
