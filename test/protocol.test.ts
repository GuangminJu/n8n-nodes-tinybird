import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiToken } from '../src/domain/ApiToken';
import { BaseUrl } from '../src/domain/BaseUrl';
import { NdjsonPayload } from '../src/domain/NdjsonPayload';
import { PipeParameters } from '../src/domain/PipeParameters';
import { ResourceName } from '../src/domain/ResourceName';
import { SqlQuery } from '../src/domain/SqlQuery';
import {
	buildEventsIngestRequest,
	buildGetDatasourceRequest,
	buildListDatasourcesRequest,
	buildPipeQueryRequest,
	buildSqlQueryRequest,
} from '../src/protocol/RequestSpec';
import {
	parseTinybirdError,
	parseTinybirdSuccessResponse,
	sanitizeSecretText,
} from '../src/protocol/ResponseParser';

function unwrap<T>(res: { ok: true; value: T } | { ok: false; error: unknown }): T {
	assert.equal(res.ok, true);
	if (!res.ok) throw new Error('Expected ok');
	return res.value;
}

describe('Tinybird v0 RequestSpec builders', () => {
	const baseUrl = unwrap(BaseUrl.parse('https://api.tinybird.co'));

	it('builds POST /v0/events with NDJSON content type and optional wait=true', () => {
		const ds = unwrap(ResourceName.parse('page_views', 'datasourceName'));
		const payload = unwrap(NdjsonPayload.parseSingle({ a: 1 }));

		const asyncSpec = buildEventsIngestRequest(baseUrl, ds, payload, false);
		assert.equal(asyncSpec.method, 'POST');
		assert.equal(asyncSpec.url, 'https://api.tinybird.co/v0/events?name=page_views');
		assert.equal(asyncSpec.headers['Content-Type'], 'application/x-ndjson');
		assert.equal(asyncSpec.body, '{"a":1}');

		const syncSpec = buildEventsIngestRequest(baseUrl, ds, payload, true);
		assert.equal(syncSpec.url, 'https://api.tinybird.co/v0/events?name=page_views&wait=true');
	});

	it('builds GET /v0/pipes/{pipe}.json with encoded params', () => {
		const pipe = unwrap(ResourceName.parse('top_pages', 'pipeName'));
		const params = unwrap(
			PipeParameters.parseJsonOrObject({
				limit: 5,
				tags: ['a', 'b'],
				meta: { nested: true },
			}),
		);

		const spec = buildPipeQueryRequest(baseUrl, pipe, params);
		assert.equal(spec.method, 'GET');
		const url = new URL(spec.url);
		assert.equal(url.pathname, '/v0/pipes/top_pages.json');
		assert.equal(url.searchParams.get('limit'), '5');
		assert.deepEqual(url.searchParams.getAll('tags'), ['a', 'b']);
		assert.equal(url.searchParams.get('meta'), '{"nested":true}');
	});

	it('builds POST /v0/sql with text/plain body and FORMAT JSON handling', () => {
		const sql = unwrap(SqlQuery.parse('SELECT 1 AS ok'));
		const spec = buildSqlQueryRequest(baseUrl, sql, true);
		assert.equal(spec.method, 'POST');
		assert.equal(spec.url, 'https://api.tinybird.co/v0/sql');
		assert.equal(spec.headers['Content-Type'], 'text/plain');
		assert.equal(spec.body, 'SELECT 1 AS ok FORMAT JSON');
	});

	it('builds GET /v0/datasources and GET /v0/datasources/{name}', () => {
		const listSpec = buildListDatasourcesRequest(baseUrl);
		assert.equal(listSpec.method, 'GET');
		assert.equal(listSpec.url, 'https://api.tinybird.co/v0/datasources');

		const ds = unwrap(ResourceName.parse('page_views', 'datasourceName'));
		const getSpec = buildGetDatasourceRequest(baseUrl, ds);
		assert.equal(getSpec.method, 'GET');
		assert.equal(getSpec.url, 'https://api.tinybird.co/v0/datasources/page_views');
	});
});

describe('ResponseParser & secret redaction', () => {
	const rawSecret = 'p.eyJ1IjogIjEyMyJ9.secret_sig_abc';
	const token = unwrap(ApiToken.parse(rawSecret));

	it('scrubs exact token, Bearer headers, p.eyJ tokens, and query token params', () => {
		const text = `Auth failed: Bearer ${rawSecret}, alt Bearer other_tok_999, inline p.eyJ2IjogMX0.xyz123, url https://api.tinybird.co/v0/sql?token=secret_q&foo=1`;
		const scrubbed = sanitizeSecretText(text, token);
		assert.equal(scrubbed.includes(rawSecret), false);
		assert.equal(scrubbed.includes('other_tok_999'), false);
		assert.equal(scrubbed.includes('p.eyJ2IjogMX0.xyz123'), false);
		assert.equal(scrubbed.includes('secret_q'), false);
		assert.equal(scrubbed.includes('foo=1'), true);
	});

	it('parses Tinybird JSON error envelopes and redacts echoed tokens', () => {
		const body = JSON.stringify({
			error: `Token Bearer ${rawSecret} rejected`,
			documentation: 'https://www.tinybird.co/docs/api-reference',
		});
		const parsed = parseTinybirdError(401, 'Unauthorized', body, token);
		assert.equal(parsed.statusCode, 401);
		assert.equal(parsed.message.includes(rawSecret), false);
		assert.match(parsed.message, /Tinybird API error \(401\): Token Bearer \[REDACTED\] rejected/);
		assert.equal(parsed.documentation, 'https://www.tinybird.co/docs/api-reference');
	});

	it('handles non-JSON TSV text responses for SQL queries cleanly', () => {
		const parsed = parseTinybirdSuccessResponse(
			200,
			'/pricing\t42\n',
			'text/tab-separated-values',
			false,
			token,
		);
		assert.equal(parsed.ok, true);
		if (parsed.ok) {
			assert.deepEqual(parsed.value, {
				format: 'text',
				raw: '/pricing\t42\n',
			});
		}
	});
});
