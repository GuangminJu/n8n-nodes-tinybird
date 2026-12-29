import type { BaseUrl } from '../domain/BaseUrl';
import type { NdjsonPayload } from '../domain/NdjsonPayload';
import type { PipeParameters } from '../domain/PipeParameters';
import type { ResourceName } from '../domain/ResourceName';
import type { SqlQuery } from '../domain/SqlQuery';

export type HttpMethod = 'GET' | 'POST';

export interface RequestSpec {
	readonly method: HttpMethod;
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body?: string;
	readonly expectJson: boolean;
}

export function buildEventsIngestRequest(
	baseUrl: BaseUrl,
	datasource: ResourceName,
	payload: NdjsonPayload,
	wait: boolean,
): RequestSpec {
	const query: Array<readonly [string, string]> = [['name', datasource.asString()]];
	if (wait) {
		query.push(['wait', 'true']);
	}

	return {
		method: 'POST',
		url: baseUrl.resolveEndpoint('/v0/events', query),
		headers: {
			'Content-Type': 'application/x-ndjson',
			Accept: 'application/json',
		},
		body: payload.body(),
		expectJson: true,
	};
}

export function buildPipeQueryRequest(
	baseUrl: BaseUrl,
	pipe: ResourceName,
	parameters: PipeParameters,
): RequestSpec {
	return {
		method: 'GET',
		url: baseUrl.resolveEndpoint(`/v0/pipes/${pipe.encoded()}.json`, parameters.entries()),
		headers: {
			Accept: 'application/json',
		},
		expectJson: true,
	};
}

export function buildSqlQueryRequest(
	baseUrl: BaseUrl,
	sql: SqlQuery,
	appendFormatJson: boolean,
): RequestSpec {
	return {
		method: 'POST',
		url: baseUrl.resolveEndpoint('/v0/sql'),
		headers: {
			'Content-Type': 'text/plain',
			Accept: 'application/json, text/plain',
		},
		body: sql.forExecution(appendFormatJson),
		expectJson: false,
	};
}

export function buildListDatasourcesRequest(baseUrl: BaseUrl): RequestSpec {
	return {
		method: 'GET',
		url: baseUrl.resolveEndpoint('/v0/datasources'),
		headers: {
			Accept: 'application/json',
		},
		expectJson: true,
	};
}

export function buildGetDatasourceRequest(
	baseUrl: BaseUrl,
	datasource: ResourceName,
): RequestSpec {
	return {
		method: 'GET',
		url: baseUrl.resolveEndpoint(`/v0/datasources/${datasource.encoded()}`),
		headers: {
			Accept: 'application/json',
		},
		expectJson: true,
	};
}
