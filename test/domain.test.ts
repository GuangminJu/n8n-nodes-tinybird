import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inspect } from 'node:util';
import { ApiToken } from '../src/domain/ApiToken';
import { BaseUrl, TINYBIRD_REGIONS } from '../src/domain/BaseUrl';
import { NdjsonPayload } from '../src/domain/NdjsonPayload';
import { PipeParameters } from '../src/domain/PipeParameters';
import { ResourceName } from '../src/domain/ResourceName';
import { SqlQuery } from '../src/domain/SqlQuery';

describe('ApiToken (opaque #value secret wrapper)', () => {
	const rawSecret = 'p.eyJ1IjogIjEyMyJ9.super_secret_sig_xyz';

	it('never exposes raw secret via String, JSON.stringify, Object.keys, or util.inspect', () => {
		const parsed = ApiToken.parse(rawSecret);
		assert.equal(parsed.ok, true);
		if (!parsed.ok) return;

		const token = parsed.value;
		assert.equal(String(token), '[REDACTED]');
		assert.equal(`${token}`, '[REDACTED]');
		assert.equal(JSON.stringify({ token }), '{"token":"[REDACTED]"}');
		assert.equal(inspect(token), '[REDACTED]');
		assert.equal(inspect({ token }).includes(rawSecret), false);
		assert.deepEqual(Object.keys(token), []);
		assert.deepEqual(Object.getOwnPropertyNames(token), []);
		assert.equal(token.matches(rawSecret), true);
		assert.equal(token.matches('p.wrong'), false);
		assert.equal(token.toAuthorizationHeader(), `Bearer ${rawSecret}`);
	});

	it('redacts raw and URL-encoded occurrences of the secret', () => {
		const parsed = ApiToken.parse(rawSecret);
		assert.equal(parsed.ok, true);
		if (!parsed.ok) return;

		const leaked = `Failed with ${rawSecret} and query=${encodeURIComponent(rawSecret)}`;
		const cleaned = parsed.value.redact(leaked);
		assert.equal(cleaned.includes(rawSecret), false);
		assert.equal(cleaned.includes(encodeURIComponent(rawSecret)), false);
		assert.equal(cleaned, 'Failed with [REDACTED] and query=[REDACTED]');
	});

	it('rejects empty, non-string, whitespace, and header-injection tokens', () => {
		assert.equal(ApiToken.parse('').ok, false);
		assert.equal(ApiToken.parse('   ').ok, false);
		assert.equal(ApiToken.parse(null).ok, false);
		assert.equal(ApiToken.parse('p.abc\r\nX-Injected: 1').ok, false);
		assert.equal(ApiToken.parse('p.abc def').ok, false);
	});
});

describe('BaseUrl & Region catalog', () => {
	it('parses all 10 official Tinybird Cloud regions without error', () => {
		assert.equal(TINYBIRD_REGIONS.length, 10);
		for (const region of TINYBIRD_REGIONS) {
			const parsed = BaseUrl.parse(region.baseUrl);
			assert.equal(parsed.ok, true, `Region ${region.key} failed to parse`);
		}
	});

	it('normalizes trailing slashes and resolves endpoints cleanly', () => {
		const parsed = BaseUrl.parse('https://api.us-east.tinybird.co///');
		assert.equal(parsed.ok, true);
		if (!parsed.ok) return;

		assert.equal(parsed.value.asString(), 'https://api.us-east.tinybird.co');
		assert.equal(
			parsed.value.resolveEndpoint('/v0/events', [
				['name', 'page_views'],
				['wait', 'true'],
			]),
			'https://api.us-east.tinybird.co/v0/events?name=page_views&wait=true',
		);
	});

	it('rejects non-HTTP schemes, embedded credentials, query strings, and fragments', () => {
		assert.equal(BaseUrl.parse('ftp://api.tinybird.co').ok, false);
		assert.equal(BaseUrl.parse('https://user:pass@api.tinybird.co').ok, false);
		assert.equal(BaseUrl.parse('https://api.tinybird.co?token=abc').ok, false);
		assert.equal(BaseUrl.parse('https://api.tinybird.co#frag').ok, false);
		assert.equal(BaseUrl.parse('not-a-url').ok, false);
	});
});

describe('ResourceName', () => {
	it('accepts valid Tinybird identifiers and blocks path traversal / injection', () => {
		const valid = ResourceName.parse('top_pages_v1.0', 'pipeName');
		assert.equal(valid.ok, true);
		if (valid.ok) {
			assert.equal(valid.value.asString(), 'top_pages_v1.0');
		}

		assert.equal(ResourceName.parse('', 'pipeName').ok, false);
		assert.equal(ResourceName.parse('../tokens', 'pipeName').ok, false);
		assert.equal(ResourceName.parse('a/b', 'pipeName').ok, false);
		assert.equal(ResourceName.parse('pipe?token=1', 'pipeName').ok, false);
		assert.equal(ResourceName.parse('pipe name', 'pipeName').ok, false);
	});
});

describe('SqlQuery', () => {
	it('appends FORMAT JSON only when requested and no FORMAT clause already exists', () => {
		const plain = SqlQuery.parse('SELECT count() FROM page_views;');
		assert.equal(plain.ok, true);
		if (!plain.ok) return;

		assert.equal(plain.value.forExecution(true), 'SELECT count() FROM page_views FORMAT JSON');
		assert.equal(plain.value.forExecution(false), 'SELECT count() FROM page_views;');

		const customFormat = SqlQuery.parse('SELECT * FROM page_views FORMAT CSV');
		assert.equal(customFormat.ok, true);
		if (!customFormat.ok) return;
		assert.equal(customFormat.value.forExecution(true), 'SELECT * FROM page_views FORMAT CSV');
	});

	it('rejects blank queries and NUL bytes', () => {
		assert.equal(SqlQuery.parse('   ').ok, false);
		assert.equal(SqlQuery.parse('SELECT 1\u0000').ok, false);
	});
});

describe('NdjsonPayload', () => {
	it('serializes single event objects including BigInt and Map values', () => {
		const parsed = NdjsonPayload.parseSingle({
			timestamp: '2026-12-29 10:00:00',
			views: 42n,
			tags: new Map([['env', 'prod']]),
		});
		assert.equal(parsed.ok, true);
		if (!parsed.ok) return;

		assert.equal(parsed.value.rowCount(), 1);
		assert.deepEqual(JSON.parse(parsed.value.body()), {
			timestamp: '2026-12-29 10:00:00',
			views: '42',
			tags: { env: 'prod' },
		});
	});

	it('serializes batch arrays, JSON array strings, and raw NDJSON strings', () => {
		const fromArray = NdjsonPayload.parseBatch([
			{ event: 'a', n: 1 },
			{ event: 'b', n: 2 },
		]);
		assert.equal(fromArray.ok, true);
		if (fromArray.ok) {
			assert.equal(fromArray.value.rowCount(), 2);
			assert.equal(fromArray.value.body(), '{"event":"a","n":1}\n{"event":"b","n":2}');
		}

		const fromNdjson = NdjsonPayload.parseBatch('{"event":"a"}\n\n{"event":"b"}\n');
		assert.equal(fromNdjson.ok, true);
		if (fromNdjson.ok) {
			assert.equal(fromNdjson.value.rowCount(), 2);
			assert.equal(fromNdjson.value.body(), '{"event":"a"}\n{"event":"b"}');
		}
	});

	it('rejects Date objects, empty batches, arrays in single mode, and malformed NDJSON', () => {
		const dateRes = NdjsonPayload.parseSingle({ ts: new Date('2026-01-01T00:00:00Z') });
		assert.equal(dateRes.ok, false);
		if (!dateRes.ok) {
			assert.match(dateRes.error.message, /YYYY-MM-DD HH:MM:SS/);
		}

		assert.equal(NdjsonPayload.parseSingle([{ a: 1 }]).ok, false);
		assert.equal(NdjsonPayload.parseBatch([]).ok, false);
		assert.equal(NdjsonPayload.parseBatch('{"ok":1}\nnot-json').ok, false);
		assert.equal(NdjsonPayload.parseBatch([123]).ok, false);
	});
});

describe('PipeParameters', () => {
	it('serializes scalars, repeated array keys, and JSON-stringified objects while skipping nullish values', () => {
		const parsed = PipeParameters.parseJsonOrObject({
			start_date: '2026-12-29 00:00:00',
			limit: 25,
			tags: ['web', 'mobile'],
			filters: { country: 'US' },
			ignoredNull: null,
			ignoredUndefined: undefined,
		});
		assert.equal(parsed.ok, true);
		if (!parsed.ok) return;

		assert.deepEqual(parsed.value.entries(), [
			['start_date', '2026-12-29 00:00:00'],
			['limit', '25'],
			['tags', 'web'],
			['tags', 'mobile'],
			['filters', '{"country":"US"}'],
		]);
	});

	it('rejects Date values, invalid param names, and non-object JSON', () => {
		assert.equal(
			PipeParameters.parseEntries([{ name: 'since', value: new Date() }]).ok,
			false,
		);
		assert.equal(PipeParameters.parseEntries([{ name: 'bad key!', value: '1' }]).ok, false);
		assert.equal(PipeParameters.parseJsonOrObject('[1,2,3]').ok, false);
	});
});
