import type { ApiToken } from '../domain/ApiToken';
import { err, ok, type Result } from '../domain/Result';

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const TINYBIRD_TOKEN_PATTERN = /\bp\.eyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?\b/g;
const QUERY_TOKEN_PATTERN = /([?&]token=)[^&\s"']+/gi;

export interface TinybirdApiErrorDetails {
	readonly statusCode: number;
	readonly message: string;
	readonly documentation?: string;
}

export function sanitizeSecretText(input: string, token?: ApiToken): string {
	let sanitized = token ? token.redact(input) : input;
	sanitized = sanitized.replace(BEARER_PATTERN, 'Bearer [REDACTED]');
	sanitized = sanitized.replace(TINYBIRD_TOKEN_PATTERN, '[REDACTED]');
	sanitized = sanitized.replace(QUERY_TOKEN_PATTERN, '$1[REDACTED]');
	return sanitized;
}

export function parseTinybirdError(
	statusCode: number,
	statusText: string,
	rawBody: string,
	token?: ApiToken,
): TinybirdApiErrorDetails {
	const sanitizedBody = sanitizeSecretText(rawBody.trim(), token);

	if (sanitizedBody.length > 0) {
		try {
			const parsed = JSON.parse(sanitizedBody) as Record<string, unknown>;
			if (typeof parsed === 'object' && parsed !== null && typeof parsed.error === 'string') {
				const message = sanitizeSecretText(parsed.error, token);
				const documentation =
					typeof parsed.documentation === 'string'
						? sanitizeSecretText(parsed.documentation, token)
						: undefined;
				return {
					statusCode,
					message: `Tinybird API error (${statusCode}): ${message}`,
					documentation,
				};
			}
		} catch {
			// Fall through to plain-text error formatting below.
		}

		const snippet = sanitizedBody.length > 500 ? `${sanitizedBody.slice(0, 500)}...` : sanitizedBody;
		return {
			statusCode,
			message: `Tinybird API error (${statusCode}): ${snippet}`,
		};
	}

	const label = statusText.trim().length > 0 ? ` ${sanitizeSecretText(statusText, token)}` : '';
	return {
		statusCode,
		message: `Tinybird API error (${statusCode}${label})`,
	};
}

export function parseTinybirdSuccessResponse(
	statusCode: number,
	rawBody: string,
	contentType: string | null,
	expectJson: boolean,
	token?: ApiToken,
): Result<Record<string, unknown>, TinybirdApiErrorDetails> {
	const trimmed = rawBody.trim();
	if (trimmed.length === 0) {
		return ok({});
	}

	const looksJson =
		expectJson ||
		(contentType !== null && contentType.toLowerCase().includes('json')) ||
		trimmed.startsWith('{') ||
		trimmed.startsWith('[');

	if (!looksJson) {
		return ok({
			format: 'text',
			raw: rawBody,
		});
	}

	try {
		const parsed = JSON.parse(trimmed) as unknown;
		if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
			return ok(parsed as Record<string, unknown>);
		}
		return ok({ data: parsed });
	} catch {
		if (!expectJson) {
			return ok({
				format: 'text',
				raw: rawBody,
			});
		}

		const snippet = sanitizeSecretText(
			trimmed.length > 200 ? `${trimmed.slice(0, 200)}...` : trimmed,
			token,
		);
		return err({
			statusCode,
			message: `Tinybird API returned invalid JSON (status ${statusCode}): ${snippet}`,
		});
	}
}
