import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { parseTinybirdCredentials } from '../../boundary/CredentialsParser';
import {
	parseTinybirdOperation,
	type NodeParameterReader,
	type ReturnMode,
	type TinybirdOperation,
} from '../../boundary/OperationParser';
import { TINYBIRD_CREDENTIAL_NAME } from '../../credentials/TinybirdApi.credentials';
import { assertUnreachable } from '../../domain/Result';
import { sanitizeSecretText } from '../../protocol/ResponseParser';
import { TinybirdClient, TinybirdHttpError } from '../../transport/TinybirdClient';
import { tinybirdNodeProperties } from './TinybirdDescription';

function createItemParameterReader(
	context: IExecuteFunctions,
	itemIndex: number,
): NodeParameterReader {
	return {
		get(name: string, fallback?: unknown): unknown {
			try {
				return context.getNodeParameter(name, itemIndex, fallback as never);
			} catch {
				return fallback;
			}
		},
	};
}

function toExecutionItems(
	response: Record<string, unknown>,
	returnMode: ReturnMode,
	itemIndex: number,
): INodeExecutionData[] {
	if (returnMode === 'rows' && Array.isArray(response.data)) {
		return response.data.map((row) => ({
			json:
				typeof row === 'object' && row !== null && !Array.isArray(row)
					? (row as IDataObject)
					: ({ value: row } as IDataObject),
			pairedItem: { item: itemIndex },
		}));
	}

	return [
		{
			json: response as IDataObject,
			pairedItem: { item: itemIndex },
		},
	];
}

async function runOperation(
	client: TinybirdClient,
	operation: TinybirdOperation,
	itemIndex: number,
): Promise<INodeExecutionData[]> {
	switch (operation.kind) {
		case 'events.ingest': {
			const result = await client.ingestEvents(
				operation.datasource,
				operation.payload,
				operation.wait,
			);
			return [
				{
					json: {
						...result,
						datasource: operation.datasource.asString(),
						sent_rows: operation.payload.rowCount(),
					} as IDataObject,
					pairedItem: { item: itemIndex },
				},
			];
		}

		case 'pipes.query': {
			const result = await client.queryPipe(operation.pipe, operation.parameters);
			return toExecutionItems(result, operation.returnMode, itemIndex);
		}

		case 'sql.query': {
			const result = await client.querySql(operation.sql, operation.appendFormatJson);
			return toExecutionItems(result, operation.returnMode, itemIndex);
		}

		case 'datasources.list': {
			const result = await client.listDatasources();
			if (operation.splitItems && Array.isArray(result.datasources)) {
				return result.datasources.map((entry) => ({
					json:
						typeof entry === 'object' && entry !== null && !Array.isArray(entry)
							? (entry as IDataObject)
							: ({ value: entry } as IDataObject),
					pairedItem: { item: itemIndex },
				}));
			}
			return [
				{
					json: result as IDataObject,
					pairedItem: { item: itemIndex },
				},
			];
		}

		case 'datasources.get': {
			const result = await client.getDatasource(operation.datasource);
			return [
				{
					json: result as IDataObject,
					pairedItem: { item: itemIndex },
				},
			];
		}

		default:
			return assertUnreachable(operation);
	}
}

export class Tinybird implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Tinybird',
		name: 'tinybird',
		icon: 'file:tinybird.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Ingest NDJSON events, query published Pipes, run ClickHouse SQL, and inspect Datasources via the Tinybird v0 REST API',
		defaults: {
			name: 'Tinybird',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: TINYBIRD_CREDENTIAL_NAME,
				required: true,
			},
		],
		properties: tinybirdNodeProperties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const rawCredentials = await this.getCredentials(TINYBIRD_CREDENTIAL_NAME);
		const credentialsResult = parseTinybirdCredentials(rawCredentials);
		if (!credentialsResult.ok) {
			const safeMessage = sanitizeSecretText(credentialsResult.error.message);
			throw new NodeOperationError(this.getNode(), safeMessage);
		}

		const client = new TinybirdClient({
			baseUrl: credentialsResult.value.baseUrl,
			token: credentialsResult.value.token,
		});

		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
			try {
				const reader = createItemParameterReader(this, itemIndex);
				const operationResult = parseTinybirdOperation(reader);
				if (!operationResult.ok) {
					const safeMessage = client.redactErrorMessage(operationResult.error.message);
					if (this.continueOnFail()) {
						returnData.push({
							json: {
								error: safeMessage,
								code: operationResult.error.code,
								field: operationResult.error.field,
							},
							pairedItem: { item: itemIndex },
						});
						continue;
					}
					throw new NodeOperationError(this.getNode(), safeMessage, { itemIndex });
				}

				const outputs = await runOperation(client, operationResult.value, itemIndex);
				returnData.push(...outputs);
			} catch (error) {
				const safeMessage = client.redactErrorMessage(error);
				if (this.continueOnFail()) {
					const errorPayload: IDataObject = { error: safeMessage };
					if (error instanceof TinybirdHttpError) {
						errorPayload.statusCode = error.statusCode;
						if (error.documentation) {
							errorPayload.documentation = error.documentation;
						}
					}
					returnData.push({
						json: errorPayload,
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), safeMessage, { itemIndex });
				}
				throw new NodeOperationError(this.getNode(), safeMessage, { itemIndex });
			}
		}

		return [returnData];
	}
}
