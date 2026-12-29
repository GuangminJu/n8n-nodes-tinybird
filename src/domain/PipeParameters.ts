import { boundaryError, err, ok, type BoundaryError, type Result } from './Result';

const VALID_PARAM_KEY_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;

export interface PipeParameterEntry {
	readonly name: string;
	readonly value: unknown;
}

function serializeScalarParam(
	key: string,
	value: unknown,
	field: string,
): Result<string, BoundaryError> {
	if (value instanceof Date) {
		return err(
			boundaryError(
				'INVALID_PIPE_PARAMETERS',
				field,
				`Date values are not supported for query parameter "${key}". Pass a string in YYYY-MM-DD HH:MM:SS format (or YYYY-MM-DD HH:MM:SS.sss for DateTime64).`,
			),
		);
	}

	if (typeof value === 'string') {
		return ok(value);
	}

	if (typeof value === 'boolean' || typeof value === 'bigint') {
		return ok(String(value));
	}

	if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			return err(
				boundaryError(
					'INVALID_PIPE_PARAMETERS',
					field,
					`Query parameter "${key}" must be a finite number.`,
				),
			);
		}
		return ok(String(value));
	}

	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		try {
			return ok(JSON.stringify(value));
		} catch {
			return err(
				boundaryError(
					'INVALID_PIPE_PARAMETERS',
					field,
					`Query parameter "${key}" could not be serialized to JSON.`,
				),
			);
		}
	}

	return err(
		boundaryError(
			'INVALID_PIPE_PARAMETERS',
			field,
			`Query parameter "${key}" has unsupported value type "${typeof value}".`,
		),
	);
}

export class PipeParameters {
	private readonly queryEntries: ReadonlyArray<readonly [string, string]>;

	private constructor(queryEntries: ReadonlyArray<readonly [string, string]>) {
		this.queryEntries = queryEntries;
	}

	static empty(): PipeParameters {
		return new PipeParameters([]);
	}

	static parseEntries(
		rawEntries: ReadonlyArray<PipeParameterEntry>,
		field = 'parameters',
	): Result<PipeParameters, BoundaryError> {
		const normalized: Array<readonly [string, string]> = [];

		for (const entry of rawEntries) {
			const trimmedKey = entry.name.trim();
			if (!VALID_PARAM_KEY_PATTERN.test(trimmedKey)) {
				return err(
					boundaryError(
						'INVALID_PIPE_PARAMETERS',
						field,
						`Invalid query parameter name "${entry.name}". Use letters, digits, underscores, dots, or hyphens.`,
					),
				);
			}

			if (entry.value === undefined || entry.value === null) {
				continue;
			}

			if (Array.isArray(entry.value)) {
				for (const item of entry.value) {
					if (item === undefined || item === null) {
						continue;
					}
					const serialized = serializeScalarParam(trimmedKey, item, field);
					if (!serialized.ok) {
						return serialized;
					}
					normalized.push([trimmedKey, serialized.value] as const);
				}
				continue;
			}

			const serialized = serializeScalarParam(trimmedKey, entry.value, field);
			if (!serialized.ok) {
				return serialized;
			}
			normalized.push([trimmedKey, serialized.value] as const);
		}

		return ok(new PipeParameters(normalized));
	}

	static parseJsonOrObject(
		raw: unknown,
		field = 'parametersJson',
	): Result<PipeParameters, BoundaryError> {
		if (raw === undefined || raw === null) {
			return ok(PipeParameters.empty());
		}

		let parsed: unknown = raw;
		if (typeof raw === 'string') {
			const trimmed = raw.trim();
			if (trimmed.length === 0) {
				return ok(PipeParameters.empty());
			}
			try {
				parsed = JSON.parse(trimmed);
			} catch (parseErr) {
				return err(
					boundaryError(
						'INVALID_PIPE_PARAMETERS',
						field,
						`Pipe parameters must be valid JSON: ${(parseErr as Error).message}`,
					),
				);
			}
		}

		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
			return err(
				boundaryError(
					'INVALID_PIPE_PARAMETERS',
					field,
					'Pipe parameters must be a JSON object mapping parameter names to values.',
				),
			);
		}

		const entries: PipeParameterEntry[] = Object.entries(parsed as Record<string, unknown>).map(
			([name, value]) => ({ name, value }),
		);
		return PipeParameters.parseEntries(entries, field);
	}

	entries(): ReadonlyArray<readonly [string, string]> {
		return this.queryEntries;
	}

	isEmpty(): boolean {
		return this.queryEntries.length === 0;
	}
}
