import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
	readonly method: string;
	readonly pathname: string;
	readonly searchParams: URLSearchParams;
	readonly headers: IncomingMessage['headers'];
	readonly body: string;
}

export interface MockTinybirdServer {
	readonly baseUrl: string;
	readonly validToken: string;
	readonly requests: RecordedRequest[];
	close(): Promise<void>;
}

const VALID_TOKEN = 'p.eyJ1IjogIjAwMDAwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMSIsICJpZCI6ICJ0b2tlbl90ZXN0In0.mock_sig_98765';
const FORBIDDEN_TOKEN = 'p.eyJ1IjogImZvcmJpZGRlbiJ9.mock_forbidden_sig';

function readBody(req: IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
		req.on('error', reject);
	});
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
	const json = JSON.stringify(payload);
	res.writeHead(statusCode, {
		'Content-Type': 'application/json; charset=utf-8',
		'Content-Length': Buffer.byteLength(json),
	});
	res.end(json);
}

function sendText(res: ServerResponse, statusCode: number, text: string): void {
	res.writeHead(statusCode, {
		'Content-Type': 'text/tab-separated-values; charset=utf-8',
		'Content-Length': Buffer.byteLength(text),
	});
	res.end(text);
}

export async function startMockTinybirdServer(): Promise<MockTinybirdServer> {
	const requests: RecordedRequest[] = [];
	const datasources = new Map<string, Record<string, unknown>>([
		[
			'page_views',
			{
				id: 't_bd1c62b5e67142bd9bf9a7f113a2b6ea',
				name: 'page_views',
				description: 'Web analytics page views',
				engine: {
					engine: 'MergeTree',
					sorting_key: 'pathname, timestamp',
					partition_key: 'toYYYYMM(timestamp)',
				},
				columns: [
					{ name: 'timestamp', type: 'DateTime', nullable: false },
					{ name: 'pathname', type: 'String', nullable: false },
					{ name: 'user_id', type: 'String', nullable: false },
					{ name: 'duration_ms', type: 'UInt32', nullable: false },
				],
				statistics: {
					bytes: 4096,
					row_count: 120,
				},
			},
		],
		[
			'checkout_events',
			{
				id: 't_efdc62b5e67142bd9bf9a7f113a34353',
				name: 'checkout_events',
				description: 'Checkout funnel telemetry',
				engine: {
					engine: 'MergeTree',
					sorting_key: 'timestamp',
				},
				columns: [
					{ name: 'timestamp', type: 'DateTime', nullable: false },
					{ name: 'order_id', type: 'String', nullable: false },
					{ name: 'amount_cents', type: 'UInt64', nullable: false },
				],
				statistics: {
					bytes: 1024,
					row_count: 15,
				},
			},
		],
	]);

	const server: Server = createServer(async (req, res) => {
		const url = new URL(req.url ?? '/', 'http://127.0.0.1');
		const body = await readBody(req);
		requests.push({
			method: req.method ?? 'GET',
			pathname: url.pathname,
			searchParams: url.searchParams,
			headers: req.headers,
			body,
		});

		const authHeader = req.headers.authorization;
		if (!authHeader || !authHeader.startsWith('Bearer ')) {
			sendJson(res, 401, {
				error: 'Invalid or missing Auth Token',
				documentation: 'https://www.tinybird.co/docs/api-reference/overview',
			});
			return;
		}

		const presentedToken = authHeader.slice('Bearer '.length);
		if (presentedToken === FORBIDDEN_TOKEN) {
			sendJson(res, 403, {
				error: 'Provided token lacks required scope',
			});
			return;
		}

		if (presentedToken !== VALID_TOKEN) {
			sendJson(res, 401, {
				error: `Unauthorized token rejected: ${authHeader}`,
			});
			return;
		}

		// POST /v0/events
		if (req.method === 'POST' && url.pathname === '/v0/events') {
			const name = url.searchParams.get('name');
			if (!name) {
				sendJson(res, 400, { error: 'Missing required query parameter: name' });
				return;
			}
			if (name === 'echo_secret_error') {
				sendJson(res, 500, {
					error: `Upstream ingest failed while using ${authHeader} for ${name}?token=${presentedToken}`,
				});
				return;
			}
			if (name === 'rate_limited_ds') {
				sendJson(res, 429, { error: 'Rate limit exceeded' });
				return;
			}
			if (!datasources.has(name)) {
				sendJson(res, 404, { error: `Datasource '${name}' not found` });
				return;
			}

			const lines = body
				.split('\n')
				.map((line) => line.trim())
				.filter((line) => line.length > 0);
			let quarantined = 0;
			for (const line of lines) {
				const parsed = JSON.parse(line) as Record<string, unknown>;
				if (parsed.__quarantine === true) {
					quarantined += 1;
				}
			}

			const wait = url.searchParams.get('wait') === 'true';
			sendJson(res, wait ? 200 : 202, {
				successful_rows: lines.length - quarantined,
				quarantined_rows: quarantined,
			});
			return;
		}

		// GET /v0/pipes/{pipe}.json
		if (req.method === 'GET' && url.pathname.startsWith('/v0/pipes/') && url.pathname.endsWith('.json')) {
			const pipeName = decodeURIComponent(
				url.pathname.slice('/v0/pipes/'.length, -'.json'.length),
			);

			if (pipeName === 'missing_pipe') {
				sendJson(res, 404, { error: `Pipe '${pipeName}' not found` });
				return;
			}

			if (pipeName === 'echo_secret_pipe') {
				sendText(res, 502, `Gateway error forwarding ${authHeader}`);
				return;
			}

			if (pipeName === 'slow_pipe') {
				await new Promise((resolve) => setTimeout(resolve, 250));
			}

			const echoedParams: Record<string, unknown> = {};
			for (const key of new Set(url.searchParams.keys())) {
				const values = url.searchParams.getAll(key);
				echoedParams[key] = values.length === 1 ? values[0] : values;
			}

			sendJson(res, 200, {
				meta: [
					{ name: 'pathname', type: 'String' },
					{ name: 'views', type: 'UInt64' },
				],
				data: [
					{ pathname: '/pricing', views: 42, params: echoedParams },
					{ pathname: '/docs/api', views: 19, params: echoedParams },
				],
				rows: 2,
				statistics: {
					elapsed: 0.0021,
					rows_read: 61,
					bytes_read: 2048,
				},
			});
			return;
		}

		// POST /v0/sql
		if (req.method === 'POST' && url.pathname === '/v0/sql') {
			if (body.includes('SYNTAX_ERR')) {
				sendJson(res, 400, {
					error: 'Code: 62. DB::Exception: Syntax error near SYNTAX_ERR',
				});
				return;
			}

			if (/\bFORMAT\s+JSON\b/i.test(body)) {
				sendJson(res, 200, {
					meta: [
						{ name: 'pathname', type: 'String' },
						{ name: 'views', type: 'UInt64' },
					],
					data: [
						{ pathname: '/pricing', views: 42 },
						{ pathname: '/docs/api', views: 19 },
					],
					rows: 2,
					statistics: {
						elapsed: 0.0014,
						rows_read: 61,
						bytes_read: 1024,
					},
				});
				return;
			}

			sendText(res, 200, '/pricing\t42\n/docs/api\t19\n');
			return;
		}

		// GET /v0/datasources
		if (req.method === 'GET' && url.pathname === '/v0/datasources') {
			sendJson(res, 200, {
				datasources: Array.from(datasources.values()),
			});
			return;
		}

		// GET /v0/datasources/{name}
		if (req.method === 'GET' && url.pathname.startsWith('/v0/datasources/')) {
			const name = decodeURIComponent(url.pathname.slice('/v0/datasources/'.length));
			const found = datasources.get(name);
			if (!found) {
				sendJson(res, 404, { error: `Datasource '${name}' not found` });
				return;
			}
			sendJson(res, 200, found);
			return;
		}

		sendJson(res, 404, { error: `Unknown endpoint ${req.method} ${url.pathname}` });
	});

	await new Promise<void>((resolve) => {
		server.listen(0, '127.0.0.1', () => resolve());
	});

	const address = server.address() as AddressInfo;
	return {
		baseUrl: `http://127.0.0.1:${address.port}`,
		validToken: VALID_TOKEN,
		requests,
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((err) => (err ? reject(err) : resolve()));
			}),
	};
}

export { FORBIDDEN_TOKEN };
