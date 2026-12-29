import type { ApiToken } from '../domain/ApiToken';
import type { BaseUrl } from '../domain/BaseUrl';
import type { NdjsonPayload } from '../domain/NdjsonPayload';
import type { PipeParameters } from '../domain/PipeParameters';
import type { ResourceName } from '../domain/ResourceName';
import type { SqlQuery } from '../domain/SqlQuery';
import {
	buildEventsIngestRequest,
	buildGetDatasourceRequest,
	buildListDatasourcesRequest,
	buildPipeQueryRequest,
	buildSqlQueryRequest,
	type RequestSpec,
} from '../protocol/RequestSpec';
import {
	parseTinybirdError,
	parseTinybirdSuccessResponse,
	sanitizeSecretText,
} from '../protocol/ResponseParser';

const DEFAULT_TIMEOUT_MS = 30_000;

export interface TinybirdClientConfig {
	readonly baseUrl: BaseUrl;
	readonly token: ApiToken;
	readonly fetchFn?: typeof fetch;
	readonly timeoutMs?: number;
}

export class TinybirdHttpError extends Error {
	readonly statusCode: number;
	readonly documentation?: string;

	constructor(message: string, statusCode: number, documentation?: string) {
		super(message);
		this.name = 'TinybirdHttpError';
		this.statusCode = statusCode;
		this.documentation = documentation;
	}
}

export class TinybirdClient {
	private readonly baseUrl: BaseUrl;
	private readonly token: ApiToken;
	private readonly fetchFn: typeof fetch;
	private readonly timeoutMs: number;

	constructor(config: TinybirdClientConfig) {
		this.baseUrl = config.baseUrl;
		this.token = config.token;
		this.fetchFn = config.fetchFn ?? globalThis.fetch;
		this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	}

	async ingestEvents(
		datasource: ResourceName,
		payload: NdjsonPayload,
		wait: boolean,
	): Promise<Record<string, unknown>> {
		const spec = buildEventsIngestRequest(this.baseUrl, datasource, payload, wait);
		return this.execute(spec);
	}

	async queryPipe(
		pipe: ResourceName,
		parameters: PipeParameters,
	): Promise<Record<string, unknown>> {
		const spec = buildPipeQueryRequest(this.baseUrl, pipe, parameters);
		return this.execute(spec);
	}

	async querySql(
		sql: SqlQuery,
		appendFormatJson: boolean,
	): Promise<Record<string, unknown>> {
		const spec = buildSqlQueryRequest(this.baseUrl, sql, appendFormatJson);
		return this.execute(spec);
	}

	async listDatasources(): Promise<Record<string, unknown>> {
		const spec = buildListDatasourcesRequest(this.baseUrl);
		return this.execute(spec);
	}

	async getDatasource(datasource: ResourceName): Promise<Record<string, unknown>> {
		const spec = buildGetDatasourceRequest(this.baseUrl, datasource);
		return this.execute(spec);
	}

	redactErrorMessage(error: unknown): string {
		const raw = error instanceof Error ? error.message : String(error);
		return sanitizeSecretText(raw, this.token);
	}

	private async execute(spec: RequestSpec): Promise<Record<string, unknown>> {
		const headers: Record<string, string> = {
			...spec.headers,
			Authorization: this.token.toAuthorizationHeader(),
		};

		let response: Response;
		try {
			response = await this.fetchFn(spec.url, {
				method: spec.method,
				headers,
				body: spec.body,
				signal: AbortSignal.timeout(this.timeoutMs),
			});
		} catch (networkErr) {
			const rawMessage =
				networkErr instanceof Error ? networkErr.message : String(networkErr);
			throw new TinybirdHttpError(
				`Tinybird request failed: ${sanitizeSecretText(rawMessage, this.token)}`,
				0,
			);
		}

		const rawBody = await response.text();
		if (!response.ok) {
			const details = parseTinybirdError(
				response.status,
				response.statusText,
				rawBody,
				this.token,
			);
			throw new TinybirdHttpError(details.message, details.statusCode, details.documentation);
		}

		const parsed = parseTinybirdSuccessResponse(
			response.status,
			rawBody,
			response.headers.get('content-type'),
			spec.expectJson,
			this.token,
		);
		if (!parsed.ok) {
			throw new TinybirdHttpError(
				parsed.error.message,
				parsed.error.statusCode,
				parsed.error.documentation,
			);
		}

		return parsed.value;
	}
}
