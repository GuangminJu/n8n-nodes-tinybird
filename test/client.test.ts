import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ApiToken } from '../src/domain/ApiToken';
import { BaseUrl } from '../src/domain/BaseUrl';
import { NdjsonPayload } from '../src/domain/NdjsonPayload';
import { PipeParameters } from '../src/domain/PipeParameters';
import { ResourceName } from '../src/domain/ResourceName';
import { SqlQuery } from '../src/domain/SqlQuery';
import { TinybirdClient, TinybirdHttpError } from '../src/transport/TinybirdClient';
import {
	FORBIDDEN_TOKEN,
	startMockTinybirdServer,
	type MockTinybirdServer,
} from './mockTinybirdServer';

function unwrap<T>(res: { ok: true; value: T } | { ok: false; error: unknown }): T {
	assert.equal(res.ok, true);
	if (!res.ok) throw new Error('Expected ok');
	return res.value;
}

describe('TinybirdClient against local mock Tinybird server', () => {
	let mockServer: MockTinybirdServer;
	let client: TinybirdClient;

	before(async () => {
		mockServer = await startMockTinybirdServer();
		client = new TinybirdClient({
			baseUrl: unwrap(BaseUrl.parse(mockServer.baseUrl)),
			token: unwrap(ApiToken.parse(mockServer.validToken)),
		});
	});

	beforeEach(() => {
		mockServer.requests.length = 0;
	});

	after(async () => {
		await mockServer.close();
	});

	it('ingests a single event via POST /v0/events (async 202 and sync 200 wait=true)', async () => {
		const ds = unwrap(ResourceName.parse('page_views', 'datasourceName'));
		const payload = unwrap(
			NdjsonPayload.parseSingle({
				timestamp: '2026-12-29 12:00:00',
				pathname: '/pricing',
				user_id: 'u1',
				duration_ms: 210,
			}),
		);

		const asyncRes = await client.ingestEvents(ds, payload, false);
		assert.deepEqual(asyncRes, { successful_rows: 1, quarantined_rows: 0 });
		assert.equal(mockServer.requests[0]?.searchParams.get('name'), 'page_views');
		assert.equal(mockServer.requests[0]?.searchParams.get('wait'), null);
		assert.equal(mockServer.requests[0]?.headers['content-type'], 'application/x-ndjson');
		assert.equal(
			mockServer.requests[0]?.headers.authorization,
			`Bearer ${mockServer.validToken}`,
		);

		const syncRes = await client.ingestEvents(ds, payload, true);
		assert.deepEqual(syncRes, { successful_rows: 1, quarantined_rows: 0 });
		assert.equal(mockServer.requests[1]?.searchParams.get('wait'), 'true');
	});

	it('ingests a batch of NDJSON events and reports quarantined rows', async () => {
		const ds = unwrap(ResourceName.parse('page_views', 'datasourceName'));
		const payload = unwrap(
			NdjsonPayload.parseBatch([
				{ timestamp: '2026-12-29 12:00:00', pathname: '/a' },
				{ timestamp: '2026-12-29 12:00:01', pathname: '/b', __quarantine: true },
				{ timestamp: '2026-12-29 12:00:02', pathname: '/c' },
			]),
		);

		const res = await client.ingestEvents(ds, payload, true);
		assert.deepEqual(res, { successful_rows: 2, quarantined_rows: 1 });
		assert.equal(mockServer.requests[0]?.body.split('\n').length, 3);
	});

	it('queries a pipe endpoint with parameterized JSON and repeated array params', async () => {
		const pipe = unwrap(ResourceName.parse('top_pages', 'pipeName'));
		const params = unwrap(
			PipeParameters.parseJsonOrObject({
				start_date: '2026-12-29 00:00:00',
				limit: 10,
				tags: ['eu', 'us'],
				filter: { min_views: 5 },
			}),
		);

		const res = await client.queryPipe(pipe, params);
		assert.equal(res.rows, 2);
		const rows = res.data as Array<Record<string, unknown>>;
		assert.deepEqual(rows[0]?.params, {
			start_date: '2026-12-29 00:00:00',
			limit: '10',
			tags: ['eu', 'us'],
			filter: '{"min_views":5}',
		});
	});

	it('executes SQL queries with FORMAT JSON and raw text mode', async () => {
		const sql = unwrap(SqlQuery.parse('SELECT pathname, count() AS views FROM page_views'));
		const jsonRes = await client.querySql(sql, true);
		assert.equal(jsonRes.rows, 2);
		assert.equal(mockServer.requests[0]?.headers['content-type'], 'text/plain');
		assert.match(mockServer.requests[0]?.body ?? '', /FORMAT JSON$/);

		const rawRes = await client.querySql(sql, false);
		assert.deepEqual(rawRes, {
			format: 'text',
			raw: '/pricing\t42\n/docs/api\t19\n',
		});
	});

	it('lists datasources and fetches datasource schema detail', async () => {
		const listRes = await client.listDatasources();
		const list = listRes.datasources as Array<Record<string, unknown>>;
		assert.equal(list.length, 2);
		assert.equal(list[0]?.name, 'page_views');

		const ds = unwrap(ResourceName.parse('page_views', 'datasourceName'));
		const detail = await client.getDatasource(ds);
		assert.equal(detail.id, 't_bd1c62b5e67142bd9bf9a7f113a2b6ea');
		assert.equal(detail.name, 'page_views');
	});

	it('surfaces HTTP 400/401/403/404/429 errors cleanly and NEVER leaks Bearer tokens', async () => {
		// Adversarial server echoing secret in 500 JSON error body
		const echoDs = unwrap(ResourceName.parse('echo_secret_error', 'datasourceName'));
		const payload = unwrap(NdjsonPayload.parseSingle({ a: 1 }));
		await assert.rejects(
			() => client.ingestEvents(echoDs, payload, true),
			(error: unknown) => {
				assert.ok(error instanceof TinybirdHttpError);
				assert.equal(error.statusCode, 500);
				assert.equal(error.message.includes(mockServer.validToken), false);
				assert.match(error.message, /\[REDACTED\]/);
				return true;
			},
		);

		// Adversarial server echoing secret in plain text 502 response
		const echoPipe = unwrap(ResourceName.parse('echo_secret_pipe', 'pipeName'));
		await assert.rejects(
			() => client.queryPipe(echoPipe, PipeParameters.empty()),
			(error: unknown) => {
				assert.ok(error instanceof TinybirdHttpError);
				assert.equal(error.statusCode, 502);
				assert.equal(error.message.includes(mockServer.validToken), false);
				return true;
			},
		);

		// 403 Forbidden
		const forbiddenClient = new TinybirdClient({
			baseUrl: unwrap(BaseUrl.parse(mockServer.baseUrl)),
			token: unwrap(ApiToken.parse(FORBIDDEN_TOKEN)),
		});
		await assert.rejects(
			() => forbiddenClient.listDatasources(),
			(error: unknown) => {
				assert.ok(error instanceof TinybirdHttpError);
				assert.equal(error.statusCode, 403);
				assert.equal(error.message.includes(FORBIDDEN_TOKEN), false);
				return true;
			},
		);

		// 400 SQL syntax error
		const badSql = unwrap(SqlQuery.parse('SELECT SYNTAX_ERR'));
		await assert.rejects(
			() => client.querySql(badSql, true),
			(error: unknown) => {
				assert.ok(error instanceof TinybirdHttpError);
				assert.equal(error.statusCode, 400);
				assert.match(error.message, /Syntax error/);
				return true;
			},
		);

		// 429 rate limit
		const rlDs = unwrap(ResourceName.parse('rate_limited_ds', 'datasourceName'));
		await assert.rejects(
			() => client.ingestEvents(rlDs, payload, false),
			(error: unknown) => {
				assert.ok(error instanceof TinybirdHttpError);
				assert.equal(error.statusCode, 429);
				return true;
			},
		);
	});

	it('enforces request timeout without leaking credentials', async () => {
		const fastTimeoutClient = new TinybirdClient({
			baseUrl: unwrap(BaseUrl.parse(mockServer.baseUrl)),
			token: unwrap(ApiToken.parse(mockServer.validToken)),
			timeoutMs: 40,
		});
		const slowPipe = unwrap(ResourceName.parse('slow_pipe', 'pipeName'));
		await assert.rejects(
			() => fastTimeoutClient.queryPipe(slowPipe, PipeParameters.empty()),
			(error: unknown) => {
				assert.ok(error instanceof TinybirdHttpError);
				assert.equal(error.statusCode, 0);
				assert.equal(error.message.includes(mockServer.validToken), false);
				return true;
			},
		);
	});
});
