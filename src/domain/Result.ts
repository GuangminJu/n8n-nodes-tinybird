export type BoundaryErrorCode =
	| 'MISSING_TOKEN'
	| 'INVALID_TOKEN'
	| 'MISSING_BASE_URL'
	| 'INVALID_BASE_URL'
	| 'INVALID_RESOURCE_NAME'
	| 'INVALID_SQL_QUERY'
	| 'INVALID_EVENT_PAYLOAD'
	| 'INVALID_PIPE_PARAMETERS'
	| 'INVALID_OPERATION'
	| 'INVALID_RETURN_MODE';

export interface BoundaryError {
	readonly code: BoundaryErrorCode;
	readonly field: string;
	readonly message: string;
}

export type Result<T, E = BoundaryError> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
	return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
	return { ok: false, error };
}

export function boundaryError(
	code: BoundaryErrorCode,
	field: string,
	message: string,
): BoundaryError {
	return { code, field, message };
}

export function assertUnreachable(value: never): never {
	throw new Error(`Unhandled discriminated union member: ${String(value)}`);
}
