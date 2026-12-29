import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { IExecuteFunctions, INode, INodeExecutionData } from 'n8n-workflow';
import { parseTinybirdCredentials } from '../src/boundary/CredentialsParser';
import { parseTinybirdOperation } from '../src/boundary/OperationParser';
import {
	TINYBIRD_CREDENTIAL_NAME,
	TinybirdApi,
} from '../src/credentials/TinybirdApi.credentials';
import { TINYBIRD_REGIONS } from '../src/domain/BaseUrl';
import { Tinybird } from '../src/nodes/Tinybird/Tinybird.node';
import { startMockTinybirdServer, type MockTinybirdServer } from './mockTinybirdServer';

interface MockExecuteOptions {
	credentials: Record<string, unknown>;
	items: Array<Record<string, unknown>>;
	continueOnFail?: boolean;
}

function createMockExecuteContext(options: MockExecuteOptions): IExecuteFunctions {
	const node: INode = {
		id: 'tinybird-test-node',
		name: 'Tinybird',
		type: 'n8n-nodes-tinybird.tinybird',
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};

	const inputData: INodeExecutionData[] = options.items.map(() => ({ json: {} }));

	return {
		getNode: () => node,
		getInputData: () => inputData,
		getCredentials: async (type: string) => {
			assert.equal(type, TINYBIRD_CREDENTIAL_NAME);
			return options.credentials;
		},
		getNodeParameter: (name: string, itemIndex: number, fallback?: unknown) => {
			const params = options.items[itemIndex] ?? {};
			if (Object.prototype.hasOwnProperty.call(params, name)) {
				return params[name];
			}
			return fallback;
		},
		continueOnFail: () => options.continueOnFail ?? false,
	} as unknown as IExecuteFunctions;
}

describe('TinybirdApi credential & Tinybird n8n node', () => {
	let mockServer: MockTinybirdServer;
	const node = new Tinybird();
	const credential = new TinybirdApi();

	before(async () => {
		mockServer = await startMockTinybirdServer();
	});

	beforeEach(() => {
		mockServer.requests.length = 0;
	});

	after(async () => {
		await mockServer.close();
	});

	it('declares usableAsTool: true, valid metadata, and all 10 official region options + custom', () => {
		assert.equal(node.description.name, 'tinybird');
		assert.equal(node.description.usableAsTool, true);
		assert.equal(node.description.icon, 'file:tinybird.svg');
		assert.equal(node.description.credentials?.[0]?.name, 'tinybirdApi');

		assert.equal(credential.name, 'tinybirdApi');
		const regionProp = credential.properties.find((p) => p.name === 'region');
		assert.ok(regionProp && 'options' in regionProp && Array.isArray(regionProp.options));
		assert.equal(regionProp.options.length, TINYBIRD_REGIONS.length + 1);
		assert.equal(credential.test.request.url, '/v0/datasources');
	});

	it('executes Events ingest (single & batch NDJSON) through Tinybird.execute()', async () => {
		const ctx = createMockExecuteContext({
			credentials: {
				token: mockServer.validToken,
				region: 'custom',
				baseUrl: mockServer.baseUrl,
			},
			items: [
				{
					resource: 'event',
					operation: 'ingest',
					datasourceName: 'page_views',
					inputMode: 'single',
					eventData: JSON.stringify({
						timestamp: '2026-12-29 12:00:00',
						pathname: '/pricing',
					}),
					wait: true,
				},
				{
					resource: 'event',
					operation: 'ingest',
					datasourceName: 'page_views',
					inputMode: 'batch',
					eventsData:
						'{"timestamp":"2026-12-29 12:01:00","pathname":"/a"}\n{"timestamp":"2026-12-29 12:01:01","pathname":"/b"}',
					wait: false,
				},
			],
		});

		const [outputs] = await node.execute.call(ctx);
		assert.equal(outputs?.length, 2);
		assert.deepEqual(outputs?.[0]?.json, {
			successful_rows: 1,
			quarantined_rows: 0,
			datasource: 'page_views',
			sent_rows: 1,
		});
		assert.deepEqual(outputs?.[0]?.pairedItem, { item: 0 });
		assert.deepEqual(outputs?.[1]?.json, {
			successful_rows: 2,
			quarantined_rows: 0,
			datasource: 'page_views',
			sent_rows: 2,
		});
		assert.deepEqual(outputs?.[1]?.pairedItem, { item: 1 });
	});

	it('executes Pipes query (fields mode + JSON mode + rows return mode)', async () => {
		const ctx = createMockExecuteContext({
			credentials: {
				token: mockServer.validToken,
				region: 'custom',
				baseUrl: mockServer.baseUrl,
			},
			items: [
				{
					resource: 'pipe',
					operation: 'query',
					pipeName: 'top_pages',
					parametersMode: 'fields',
					parametersUi: {
						parameter: [
							{ name: 'start_date', value: '2026-12-29 00:00:00' },
							{ name: 'limit', value: '5' },
						],
					},
					returnMode: 'fullResponse',
				},
				{
					resource: 'pipe',
					operation: 'query',
					pipeName: 'top_pages',
					parametersMode: 'json',
					parametersJson: '{"tags":["a","b"],"filter":{"tier":"pro"}}',
					returnMode: 'rows',
				},
			],
		});

		const [outputs] = await node.execute.call(ctx);
		assert.equal(outputs?.length, 3);
		assert.equal(outputs?.[0]?.json.rows, 2);
		assert.deepEqual(outputs?.[0]?.pairedItem, { item: 0 });
		assert.equal(outputs?.[1]?.json.pathname, '/pricing');
		assert.deepEqual(outputs?.[1]?.pairedItem, { item: 1 });
		assert.equal(outputs?.[2]?.json.pathname, '/docs/api');
		assert.deepEqual(outputs?.[2]?.pairedItem, { item: 1 });
	});

	it('executes SQL query (JSON rows mode and raw TSV mode)', async () => {
		const ctx = createMockExecuteContext({
			credentials: {
				token: mockServer.validToken,
				region: 'custom',
				baseUrl: mockServer.baseUrl,
			},
			items: [
				{
					resource: 'sql',
					operation: 'query',
					sqlQuery: 'SELECT pathname, count() AS views FROM page_views GROUP BY pathname',
					appendFormatJson: true,
					returnMode: 'rows',
				},
				{
					resource: 'sql',
					operation: 'query',
					sqlQuery: 'SELECT pathname, count() AS views FROM page_views GROUP BY pathname',
					appendFormatJson: false,
					returnMode: 'fullResponse',
				},
			],
		});

		const [outputs] = await node.execute.call(ctx);
		assert.equal(outputs?.length, 3);
		assert.deepEqual(outputs?.[0]?.json, { pathname: '/pricing', views: 42 });
		assert.deepEqual(outputs?.[1]?.json, { pathname: '/docs/api', views: 19 });
		assert.deepEqual(outputs?.[2]?.json, {
			format: 'text',
			raw: '/pricing\t42\n/docs/api\t19\n',
		});
	});

	it('executes Datasources list (envelope + splitItems) and get', async () => {
		const ctx = createMockExecuteContext({
			credentials: {
				token: mockServer.validToken,
				region: 'custom',
				baseUrl: mockServer.baseUrl,
			},
			items: [
				{ resource: 'datasource', operation: 'list', splitItems: false },
				{ resource: 'datasource', operation: 'list', splitItems: true },
				{ resource: 'datasource', operation: 'get', datasourceName: 'checkout_events' },
			],
		});

		const [outputs] = await node.execute.call(ctx);
		assert.equal(outputs?.length, 4);
		assert.equal(Array.isArray(outputs?.[0]?.json.datasources), true);
		assert.equal(outputs?.[1]?.json.name, 'page_views');
		assert.equal(outputs?.[2]?.json.name, 'checkout_events');
		assert.equal(outputs?.[3]?.json.id, 't_efdc62b5e67142bd9bf9a7f113a34353');
	});

	it('never leaks secret token in continueOnFail output or thrown NodeOperationError', async () => {
		const ctxContinue = createMockExecuteContext({
			credentials: {
				token: mockServer.validToken,
				region: 'custom',
				baseUrl: mockServer.baseUrl,
			},
			continueOnFail: true,
			items: [
				{
					resource: 'event',
					operation: 'ingest',
					datasourceName: 'echo_secret_error',
					inputMode: 'single',
					eventData: '{"ok":true}',
					wait: true,
				},
				{
					resource: 'pipe',
					operation: 'query',
					pipeName: '../invalid',
					parametersMode: 'fields',
				},
			],
		});

		const [outputs] = await node.execute.call(ctxContinue);
		assert.equal(outputs?.length, 2);
		const serialized = JSON.stringify(outputs);
		assert.equal(serialized.includes(mockServer.validToken), false);
		assert.equal(outputs?.[0]?.json.statusCode, 500);
		assert.match(String(outputs?.[0]?.json.error), /\[REDACTED\]/);
		assert.equal(outputs?.[1]?.json.code, 'INVALID_RESOURCE_NAME');

		const ctxThrow = createMockExecuteContext({
			credentials: {
				token: mockServer.validToken,
				region: 'custom',
				baseUrl: mockServer.baseUrl,
			},
			continueOnFail: false,
			items: [
				{
					resource: 'pipe',
					operation: 'query',
					pipeName: 'echo_secret_pipe',
					parametersMode: 'fields',
				},
			],
		});

		await assert.rejects(
			() => node.execute.call(ctxThrow),
			(err: unknown) => {
				assert.ok(err instanceof Error);
				assert.equal(err.message.includes(mockServer.validToken), false);
				assert.match(err.message, /\[REDACTED\]/);
				return true;
			},
		);
	});

	it('validates examples/tinybird-realtime-analytics-workflow.json executes cleanly against mock server', async () => {
		const workflowPath = resolve(
			__dirname,
			'..',
			'..',
			'examples',
			'tinybird-realtime-analytics-workflow.json',
		);
		const workflow = JSON.parse(readFileSync(workflowPath, 'utf8')) as {
			name: string;
			nodes: Array<{
				name: string;
				type: string;
				typeVersion: number;
				parameters: Record<string, unknown>;
				credentials?: Record<string, unknown>;
			}>;
			connections: Record<string, unknown>;
		};

		const tinybirdNodes = workflow.nodes.filter(
			(n) => n.type === 'n8n-nodes-tinybird.tinybird',
		);
		assert.equal(tinybirdNodes.length, 5);

		for (const wfNode of tinybirdNodes) {
			assert.equal(wfNode.typeVersion, 1);
			assert.ok(wfNode.credentials && 'tinybirdApi' in wfNode.credentials);

			const ctx = createMockExecuteContext({
				credentials: {
					token: mockServer.validToken,
					region: 'custom',
					baseUrl: mockServer.baseUrl,
				},
				items: [wfNode.parameters],
			});
			const [outputs] = await node.execute.call(ctx);
			assert.ok(outputs && outputs.length >= 1, `Workflow node "${wfNode.name}" produced no output`);
		}
	});

	it('enforces boundary parsing on credentials and operations', () => {
		const presetCreds = parseTinybirdCredentials({
			token: mockServer.validToken,
			region: 'https://api.us-east.tinybird.co',
		});
		assert.equal(presetCreds.ok, true);
		if (presetCreds.ok) {
			assert.equal(presetCreds.value.baseUrl.asString(), 'https://api.us-east.tinybird.co');
		}

		const badCustomCreds = parseTinybirdCredentials({
			token: mockServer.validToken,
			region: 'custom',
			baseUrl: '',
		});
		assert.equal(badCustomCreds.ok, false);
		if (!badCustomCreds.ok) {
			assert.equal(badCustomCreds.error.code, 'MISSING_BASE_URL');
		}

		const badOp = parseTinybirdOperation({
			get(name: string) {
				if (name === 'resource') return 'unknown';
				return undefined;
			},
		});
		assert.equal(badOp.ok, false);
		if (!badOp.ok) {
			assert.equal(badOp.error.code, 'INVALID_OPERATION');
		}
	});

	it('satisfies zero-runtime-dependency n8n community node package contract', () => {
		const repoRoot = resolve(__dirname, '..', '..');
		const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as {
			name: string;
			keywords: string[];
			dependencies?: Record<string, string>;
			n8n: { n8nNodesApiVersion: number; credentials: string[]; nodes: string[] };
		};

		assert.equal(pkg.name, 'n8n-nodes-tinybird');
		assert.equal(pkg.dependencies, undefined);
		assert.equal(pkg.keywords.includes('n8n-community-node-package'), true);
		assert.equal(pkg.n8n.n8nNodesApiVersion, 1);

		for (const relPath of [...pkg.n8n.credentials, ...pkg.n8n.nodes]) {
			assert.equal(existsSync(resolve(repoRoot, relPath)), true, `Missing build artifact: ${relPath}`);
		}
		assert.equal(existsSync(resolve(repoRoot, 'dist/nodes/Tinybird/tinybird.svg')), true);
		assert.equal(existsSync(resolve(repoRoot, 'README.md')), false);
	});
});
