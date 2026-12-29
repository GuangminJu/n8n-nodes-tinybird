import { NdjsonPayload } from '../domain/NdjsonPayload';
import { PipeParameters, type PipeParameterEntry } from '../domain/PipeParameters';
import { ResourceName } from '../domain/ResourceName';
import { boundaryError, err, ok, type BoundaryError, type Result } from '../domain/Result';
import { SqlQuery } from '../domain/SqlQuery';

export type ReturnMode = 'fullResponse' | 'rows';

export type TinybirdOperation =
	| {
			readonly kind: 'events.ingest';
			readonly datasource: ResourceName;
			readonly payload: NdjsonPayload;
			readonly wait: boolean;
	  }
	| {
			readonly kind: 'pipes.query';
			readonly pipe: ResourceName;
			readonly parameters: PipeParameters;
			readonly returnMode: ReturnMode;
	  }
	| {
			readonly kind: 'sql.query';
			readonly sql: SqlQuery;
			readonly appendFormatJson: boolean;
			readonly returnMode: ReturnMode;
	  }
	| {
			readonly kind: 'datasources.list';
			readonly splitItems: boolean;
	  }
	| {
			readonly kind: 'datasources.get';
			readonly datasource: ResourceName;
	  };

export interface NodeParameterReader {
	get(name: string, fallback?: unknown): unknown;
}

function parseReturnMode(raw: unknown): Result<ReturnMode, BoundaryError> {
	if (raw === undefined || raw === null || raw === '' || raw === 'fullResponse') {
		return ok('fullResponse');
	}
	if (raw === 'rows') {
		return ok('rows');
	}
	return err(
		boundaryError(
			'INVALID_RETURN_MODE',
			'returnMode',
			`Unsupported return mode "${String(raw)}". Expected "fullResponse" or "rows".`,
		),
	);
}

function parseBooleanFlag(raw: unknown, defaultValue: boolean): boolean {
	if (typeof raw === 'boolean') {
		return raw;
	}
	return defaultValue;
}

function extractFixedCollectionEntries(raw: unknown): Result<PipeParameters, BoundaryError> {
	if (raw === undefined || raw === null || raw === '') {
		return ok(PipeParameters.empty());
	}

	if (typeof raw !== 'object' || Array.isArray(raw)) {
		return err(
			boundaryError(
				'INVALID_PIPE_PARAMETERS',
				'parametersUi',
				'Pipe parameters collection must be an object.',
			),
		);
	}

	const container = raw as Record<string, unknown>;
	const rawList = container.parameter;
	if (rawList === undefined || rawList === null) {
		return ok(PipeParameters.empty());
	}

	if (!Array.isArray(rawList)) {
		return err(
			boundaryError(
				'INVALID_PIPE_PARAMETERS',
				'parametersUi',
				'Pipe parameters collection entries must be an array.',
			),
		);
	}

	const entries: PipeParameterEntry[] = [];
	for (const item of rawList) {
		if (typeof item !== 'object' || item === null || Array.isArray(item)) {
			return err(
				boundaryError(
					'INVALID_PIPE_PARAMETERS',
					'parametersUi',
					'Each pipe parameter entry must be an object with name and value.',
				),
			);
		}
		const pair = item as Record<string, unknown>;
		if (typeof pair.name !== 'string') {
			return err(
				boundaryError(
					'INVALID_PIPE_PARAMETERS',
					'parametersUi',
					'Each pipe parameter entry must include a string name.',
				),
			);
		}
		entries.push({ name: pair.name, value: pair.value });
	}

	return PipeParameters.parseEntries(entries, 'parametersUi');
}

export function parseTinybirdOperation(
	reader: NodeParameterReader,
): Result<TinybirdOperation, BoundaryError> {
	const resource = reader.get('resource');
	const operation = reader.get('operation');

	if (resource === 'event') {
		if (operation !== 'ingest') {
			return err(
				boundaryError(
					'INVALID_OPERATION',
					'operation',
					`Unsupported operation "${String(operation)}" for resource "event".`,
				),
			);
		}

		const datasourceResult = ResourceName.parse(reader.get('datasourceName'), 'datasourceName');
		if (!datasourceResult.ok) {
			return datasourceResult;
		}

		const inputMode = reader.get('inputMode', 'single');
		let payloadResult: Result<NdjsonPayload, BoundaryError>;
		if (inputMode === 'single') {
			payloadResult = NdjsonPayload.parseSingle(reader.get('eventData'), 'eventData');
		} else if (inputMode === 'batch') {
			payloadResult = NdjsonPayload.parseBatch(reader.get('eventsData'), 'eventsData');
		} else {
			return err(
				boundaryError(
					'INVALID_EVENT_PAYLOAD',
					'inputMode',
					`Unsupported event input mode "${String(inputMode)}". Expected "single" or "batch".`,
				),
			);
		}

		if (!payloadResult.ok) {
			return payloadResult;
		}

		return ok({
			kind: 'events.ingest',
			datasource: datasourceResult.value,
			payload: payloadResult.value,
			wait: parseBooleanFlag(reader.get('wait', false), false),
		});
	}

	if (resource === 'pipe') {
		if (operation !== 'query') {
			return err(
				boundaryError(
					'INVALID_OPERATION',
					'operation',
					`Unsupported operation "${String(operation)}" for resource "pipe".`,
				),
			);
		}

		const pipeResult = ResourceName.parse(reader.get('pipeName'), 'pipeName');
		if (!pipeResult.ok) {
			return pipeResult;
		}

		const parametersMode = reader.get('parametersMode', 'fields');
		let parametersResult: Result<PipeParameters, BoundaryError>;
		if (parametersMode === 'fields') {
			parametersResult = extractFixedCollectionEntries(reader.get('parametersUi'));
		} else if (parametersMode === 'json') {
			parametersResult = PipeParameters.parseJsonOrObject(
				reader.get('parametersJson'),
				'parametersJson',
			);
		} else {
			return err(
				boundaryError(
					'INVALID_PIPE_PARAMETERS',
					'parametersMode',
					`Unsupported parameters mode "${String(parametersMode)}". Expected "fields" or "json".`,
				),
			);
		}

		if (!parametersResult.ok) {
			return parametersResult;
		}

		const returnModeResult = parseReturnMode(reader.get('returnMode', 'fullResponse'));
		if (!returnModeResult.ok) {
			return returnModeResult;
		}

		return ok({
			kind: 'pipes.query',
			pipe: pipeResult.value,
			parameters: parametersResult.value,
			returnMode: returnModeResult.value,
		});
	}

	if (resource === 'sql') {
		if (operation !== 'query') {
			return err(
				boundaryError(
					'INVALID_OPERATION',
					'operation',
					`Unsupported operation "${String(operation)}" for resource "sql".`,
				),
			);
		}

		const sqlResult = SqlQuery.parse(reader.get('sqlQuery'), 'sqlQuery');
		if (!sqlResult.ok) {
			return sqlResult;
		}

		const returnModeResult = parseReturnMode(reader.get('returnMode', 'fullResponse'));
		if (!returnModeResult.ok) {
			return returnModeResult;
		}

		return ok({
			kind: 'sql.query',
			sql: sqlResult.value,
			appendFormatJson: parseBooleanFlag(reader.get('appendFormatJson', true), true),
			returnMode: returnModeResult.value,
		});
	}

	if (resource === 'datasource') {
		if (operation === 'list') {
			return ok({
				kind: 'datasources.list',
				splitItems: parseBooleanFlag(reader.get('splitItems', false), false),
			});
		}

		if (operation === 'get') {
			const datasourceResult = ResourceName.parse(reader.get('datasourceName'), 'datasourceName');
			if (!datasourceResult.ok) {
				return datasourceResult;
			}
			return ok({
				kind: 'datasources.get',
				datasource: datasourceResult.value,
			});
		}

		return err(
			boundaryError(
				'INVALID_OPERATION',
				'operation',
				`Unsupported operation "${String(operation)}" for resource "datasource".`,
			),
		);
	}

	return err(
		boundaryError(
			'INVALID_OPERATION',
			'resource',
			`Unsupported resource "${String(resource)}". Expected "event", "pipe", "sql", or "datasource".`,
		),
	);
}
