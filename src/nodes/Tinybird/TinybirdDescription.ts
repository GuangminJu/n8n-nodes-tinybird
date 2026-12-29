import type { INodeProperties } from 'n8n-workflow';

export const tinybirdNodeProperties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Datasource',
				value: 'datasource',
			},
			{
				name: 'Event',
				value: 'event',
			},
			{
				name: 'Pipe',
				value: 'pipe',
			},
			{
				name: 'SQL',
				value: 'sql',
			},
		],
		default: 'event',
	},

	// -------------------- Event Operations --------------------
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['event'],
			},
		},
		options: [
			{
				name: 'Ingest',
				value: 'ingest',
				action: 'Ingest events via NDJSON',
				description: 'Stream a single JSON event or a batch of NDJSON events via POST /v0/events',
			},
		],
		default: 'ingest',
	},
	{
		displayName: 'Datasource Name',
		name: 'datasourceName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'events',
		displayOptions: {
			show: {
				resource: ['event'],
				operation: ['ingest'],
			},
		},
		description: 'Target Tinybird datasource name to append events into',
	},
	{
		displayName: 'Input Mode',
		name: 'inputMode',
		type: 'options',
		displayOptions: {
			show: {
				resource: ['event'],
				operation: ['ingest'],
			},
		},
		options: [
			{
				name: 'Single Event (JSON Object)',
				value: 'single',
			},
			{
				name: 'Batch (JSON Array or NDJSON)',
				value: 'batch',
			},
		],
		default: 'single',
		description: 'Whether to ingest one JSON object or a batch array / newline-delimited JSON string',
	},
	{
		displayName: 'Event Data (JSON)',
		name: 'eventData',
		type: 'json',
		required: true,
		default: '{\n  "timestamp": "2026-01-01 00:00:00",\n  "event_name": "page_view"\n}',
		displayOptions: {
			show: {
				resource: ['event'],
				operation: ['ingest'],
				inputMode: ['single'],
			},
		},
		description: 'Single JSON object to serialize as NDJSON and send to POST /v0/events',
	},
	{
		displayName: 'Events Data (JSON Array or NDJSON)',
		name: 'eventsData',
		type: 'string',
		typeOptions: {
			rows: 6,
		},
		required: true,
		default: '[\n  { "timestamp": "2026-01-01 00:00:00", "event_name": "page_view" }\n]',
		displayOptions: {
			show: {
				resource: ['event'],
				operation: ['ingest'],
				inputMode: ['batch'],
			},
		},
		description: 'JSON array of event objects or newline-delimited JSON (NDJSON) rows to ingest in one request',
	},
	{
		displayName: 'Wait for Commit',
		name: 'wait',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: {
				resource: ['event'],
				operation: ['ingest'],
			},
		},
		description:
			'Whether to pass wait=true so Tinybird waits for database write acknowledgment (HTTP 200) instead of returning asynchronously (HTTP 202)',
	},

	// -------------------- Pipe Operations --------------------
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['pipe'],
			},
		},
		options: [
			{
				name: 'Query',
				value: 'query',
				action: 'Query a published pipe',
				description: 'Query a Tinybird Pipe JSON endpoint via GET /v0/pipes/{pipe}.json',
			},
		],
		default: 'query',
	},
	{
		displayName: 'Pipe Name',
		name: 'pipeName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'top_pages',
		displayOptions: {
			show: {
				resource: ['pipe'],
				operation: ['query'],
			},
		},
		description: 'Name of the published Tinybird Pipe endpoint (without .json)',
	},
	{
		displayName: 'Parameters Input Mode',
		name: 'parametersMode',
		type: 'options',
		displayOptions: {
			show: {
				resource: ['pipe'],
				operation: ['query'],
			},
		},
		options: [
			{
				name: 'Key-Value Fields',
				value: 'fields',
			},
			{
				name: 'JSON Object',
				value: 'json',
			},
		],
		default: 'fields',
		description: 'How to specify query parameters for the Tinybird Pipe endpoint',
	},
	{
		displayName: 'Query Parameters',
		name: 'parametersUi',
		type: 'fixedCollection',
		typeOptions: {
			multipleValues: true,
		},
		placeholder: 'Add Parameter',
		default: {},
		displayOptions: {
			show: {
				resource: ['pipe'],
				operation: ['query'],
				parametersMode: ['fields'],
			},
		},
		options: [
			{
				displayName: 'Parameter',
				name: 'parameter',
				values: [
					{
						displayName: 'Name',
						name: 'name',
						type: 'string',
						default: '',
						required: true,
						description: 'Pipe query parameter name',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
						description: 'Pipe query parameter value',
					},
				],
			},
		],
	},
	{
		displayName: 'Parameters (JSON)',
		name: 'parametersJson',
		type: 'json',
		default: '{}',
		displayOptions: {
			show: {
				resource: ['pipe'],
				operation: ['query'],
				parametersMode: ['json'],
			},
		},
		description:
			'JSON object of query parameters (arrays emit repeated query params; nested objects are JSON-stringified)',
	},
	{
		displayName: 'Return Mode',
		name: 'returnMode',
		type: 'options',
		displayOptions: {
			show: {
				resource: ['pipe'],
				operation: ['query'],
			},
		},
		options: [
			{
				name: 'Full Response (Data, Meta & Statistics)',
				value: 'fullResponse',
			},
			{
				name: 'Rows as Individual Items',
				value: 'rows',
			},
		],
		default: 'fullResponse',
		description: 'Whether to output the full Tinybird JSON envelope or one n8n item per returned row',
	},

	// -------------------- SQL Operations --------------------
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['sql'],
			},
		},
		options: [
			{
				name: 'Query',
				value: 'query',
				action: 'Execute a SQL query',
				description: 'Run an ad-hoc ClickHouse SQL query via POST /v0/sql',
			},
		],
		default: 'query',
	},
	{
		displayName: 'SQL Query',
		name: 'sqlQuery',
		type: 'string',
		typeOptions: {
			rows: 6,
		},
		required: true,
		default: 'SELECT 1 AS value',
		displayOptions: {
			show: {
				resource: ['sql'],
				operation: ['query'],
			},
		},
		description: 'ClickHouse SQL query to execute against your Tinybird workspace',
	},
	{
		displayName: 'Append FORMAT JSON',
		name: 'appendFormatJson',
		type: 'boolean',
		default: true,
		displayOptions: {
			show: {
				resource: ['sql'],
				operation: ['query'],
			},
		},
		description:
			'Whether to automatically append FORMAT JSON when no trailing FORMAT clause is present so Tinybird returns structured JSON instead of TSV',
	},
	{
		displayName: 'Return Mode',
		name: 'returnMode',
		type: 'options',
		displayOptions: {
			show: {
				resource: ['sql'],
				operation: ['query'],
			},
		},
		options: [
			{
				name: 'Full Response (Data, Meta & Statistics)',
				value: 'fullResponse',
			},
			{
				name: 'Rows as Individual Items',
				value: 'rows',
			},
		],
		default: 'fullResponse',
		description: 'Whether to output the full Tinybird response or one n8n item per row in data[]',
	},

	// -------------------- Datasource Operations --------------------
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['datasource'],
			},
		},
		options: [
			{
				name: 'Get',
				value: 'get',
				action: 'Get a datasource',
				description: 'Fetch metadata, schema columns, and engine details via GET /v0/datasources/{name}',
			},
			{
				name: 'List',
				value: 'list',
				action: 'List datasources',
				description: 'List all datasources in the workspace via GET /v0/datasources',
			},
		],
		default: 'list',
	},
	{
		displayName: 'Datasource Name',
		name: 'datasourceName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'events',
		displayOptions: {
			show: {
				resource: ['datasource'],
				operation: ['get'],
			},
		},
		description: 'Name or ID of the Tinybird datasource to inspect',
	},
	{
		displayName: 'Split Into Individual Items',
		name: 'splitItems',
		type: 'boolean',
		default: false,
		displayOptions: {
			show: {
				resource: ['datasource'],
				operation: ['list'],
			},
		},
		description: 'Whether to emit one n8n item per datasource instead of a single { datasources } object',
	},
];
