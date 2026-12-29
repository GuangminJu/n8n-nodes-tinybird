import { boundaryError, err, ok, type BoundaryError, type Result } from './Result';

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return false;
	}
	if (value instanceof Date || value instanceof Map || value instanceof Set || value instanceof RegExp) {
		return false;
	}
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

function normalizeEventValue(
	value: unknown,
	path: string,
	field: string,
	seen: WeakSet<object>,
): Result<unknown, BoundaryError> {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') {
		return ok(value);
	}

	if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			return err(
				boundaryError(
					'INVALID_EVENT_PAYLOAD',
					field,
					`Field "${path}" must be a finite number.`,
				),
			);
		}
		return ok(value);
	}

	if (typeof value === 'bigint') {
		return ok(value.toString());
	}

	if (value === undefined) {
		return ok(undefined);
	}

	if (value instanceof Date) {
		return err(
			boundaryError(
				'INVALID_EVENT_PAYLOAD',
				field,
				`Date values are not supported at "${path}". Pass strings in YYYY-MM-DD, YYYY-MM-DD HH:MM:SS, or YYYY-MM-DD HH:MM:SS.sss format.`,
			),
		);
	}

	if (typeof value === 'function' || typeof value === 'symbol') {
		return err(
			boundaryError(
				'INVALID_EVENT_PAYLOAD',
				field,
				`Unsupported value type "${typeof value}" at "${path}".`,
			),
		);
	}

	if (typeof value === 'object') {
		if (seen.has(value)) {
			return err(
				boundaryError(
					'INVALID_EVENT_PAYLOAD',
					field,
					`Circular reference detected at "${path}".`,
				),
			);
		}
		seen.add(value);

		if (Array.isArray(value)) {
			const normalizedArray: unknown[] = [];
			for (let idx = 0; idx < value.length; idx += 1) {
				const itemResult = normalizeEventValue(value[idx], `${path}[${idx}]`, field, seen);
				if (!itemResult.ok) {
					return itemResult;
				}
				normalizedArray.push(itemResult.value);
			}
			seen.delete(value);
			return ok(normalizedArray);
		}

		const sourceObj =
			value instanceof Map ? Object.fromEntries(value.entries()) : (value as Record<string, unknown>);
		const normalizedObj: Record<string, unknown> = {};
		for (const [key, entryValue] of Object.entries(sourceObj)) {
			const entryResult = normalizeEventValue(entryValue, `${path}.${key}`, field, seen);
			if (!entryResult.ok) {
				return entryResult;
			}
			if (entryResult.value !== undefined) {
				normalizedObj[key] = entryResult.value;
			}
		}
		seen.delete(value);
		return ok(normalizedObj);
	}

	return err(boundaryError('INVALID_EVENT_PAYLOAD', field, `Unsupported value at "${path}".`));
}

function serializeEventRow(
	row: unknown,
	rowIndex: number,
	field: string,
): Result<string, BoundaryError> {
	if (!isPlainObject(row)) {
		return err(
			boundaryError(
				'INVALID_EVENT_PAYLOAD',
				field,
				`Event row ${rowIndex + 1} must be a JSON object.`,
			),
		);
	}

	const normalized = normalizeEventValue(row, `row[${rowIndex}]`, field, new WeakSet<object>());
	if (!normalized.ok) {
		return normalized;
	}

	return ok(JSON.stringify(normalized.value));
}

export class NdjsonPayload {
	private readonly serialized: string;
	private readonly count: number;

	private constructor(serialized: string, count: number) {
		this.serialized = serialized;
		this.count = count;
	}

	static parseSingle(raw: unknown, field = 'eventData'): Result<NdjsonPayload, BoundaryError> {
		let candidate: unknown = raw;

		if (typeof raw === 'string') {
			const trimmed = raw.trim();
			if (trimmed.length === 0) {
				return err(
					boundaryError('INVALID_EVENT_PAYLOAD', field, 'Event JSON payload cannot be empty.'),
				);
			}
			try {
				candidate = JSON.parse(trimmed);
			} catch (parseErr) {
				return err(
					boundaryError(
						'INVALID_EVENT_PAYLOAD',
						field,
						`Event payload is not valid JSON: ${(parseErr as Error).message}`,
					),
				);
			}
		}

		if (Array.isArray(candidate)) {
			return err(
				boundaryError(
					'INVALID_EVENT_PAYLOAD',
					field,
					'Single event mode expects a JSON object, not an array. Switch input mode to Batch for arrays.',
				),
			);
		}

		const lineResult = serializeEventRow(candidate, 0, field);
		if (!lineResult.ok) {
			return lineResult;
		}

		return ok(new NdjsonPayload(lineResult.value, 1));
	}

	static parseBatch(raw: unknown, field = 'eventsData'): Result<NdjsonPayload, BoundaryError> {
		if (Array.isArray(raw)) {
			return NdjsonPayload.fromRowArray(raw, field);
		}

		if (typeof raw === 'string') {
			const trimmed = raw.trim();
			if (trimmed.length === 0) {
				return err(
					boundaryError('INVALID_EVENT_PAYLOAD', field, 'Batch events payload cannot be empty.'),
				);
			}

			if (trimmed.startsWith('[')) {
				let parsedArray: unknown;
				try {
					parsedArray = JSON.parse(trimmed);
				} catch (parseErr) {
					return err(
						boundaryError(
							'INVALID_EVENT_PAYLOAD',
							field,
							`Batch events JSON array is invalid: ${(parseErr as Error).message}`,
						),
					);
				}
				if (!Array.isArray(parsedArray)) {
					return err(
						boundaryError(
							'INVALID_EVENT_PAYLOAD',
							field,
							'Batch events payload must be a JSON array of objects or NDJSON lines.',
						),
					);
				}
				return NdjsonPayload.fromRowArray(parsedArray, field);
			}

			const rawLines = trimmed
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter((line) => line.length > 0);

			if (rawLines.length === 0) {
				return err(
					boundaryError('INVALID_EVENT_PAYLOAD', field, 'NDJSON payload must contain at least one row.'),
				);
			}

			const parsedRows: unknown[] = [];
			for (let idx = 0; idx < rawLines.length; idx += 1) {
				const line = rawLines[idx] as string;
				try {
					parsedRows.push(JSON.parse(line));
				} catch (parseErr) {
					return err(
						boundaryError(
							'INVALID_EVENT_PAYLOAD',
							field,
							`NDJSON line ${idx + 1} is not valid JSON: ${(parseErr as Error).message}`,
						),
					);
				}
			}

			return NdjsonPayload.fromRowArray(parsedRows, field);
		}

		return err(
			boundaryError(
				'INVALID_EVENT_PAYLOAD',
				field,
				'Batch events payload must be an array of JSON objects, a JSON array string, or NDJSON lines.',
			),
		);
	}

	private static fromRowArray(
		rows: readonly unknown[],
		field: string,
	): Result<NdjsonPayload, BoundaryError> {
		if (rows.length === 0) {
			return err(
				boundaryError('INVALID_EVENT_PAYLOAD', field, 'Batch events payload must contain at least one event.'),
			);
		}

		const lines: string[] = [];
		for (let idx = 0; idx < rows.length; idx += 1) {
			const lineResult = serializeEventRow(rows[idx], idx, field);
			if (!lineResult.ok) {
				return lineResult;
			}
			lines.push(lineResult.value);
		}

		return ok(new NdjsonPayload(lines.join('\n'), lines.length));
	}

	body(): string {
		return this.serialized;
	}

	rowCount(): number {
		return this.count;
	}
}
