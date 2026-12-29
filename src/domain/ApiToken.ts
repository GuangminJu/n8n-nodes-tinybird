import { boundaryError, err, ok, type BoundaryError, type Result } from './Result';

const REDACTED_MARKER = '[REDACTED]';
const INSPECT_CUSTOM_SYMBOL = Symbol.for('nodejs.util.inspect.custom');
const CONTROL_OR_WHITESPACE_PATTERN = /[\s\u0000-\u001F\u007F]/;

export class ApiToken {
	readonly #value: string;

	private constructor(value: string) {
		this.#value = value;
	}

	static parse(raw: unknown, field = 'token'): Result<ApiToken, BoundaryError> {
		if (typeof raw !== 'string') {
			return err(boundaryError('MISSING_TOKEN', field, 'Tinybird Auth Token is required.'));
		}

		if (raw.trim().length === 0) {
			return err(boundaryError('MISSING_TOKEN', field, 'Tinybird Auth Token cannot be empty.'));
		}

		if (CONTROL_OR_WHITESPACE_PATTERN.test(raw)) {
			return err(
				boundaryError(
					'INVALID_TOKEN',
					field,
					'Tinybird Auth Token must not contain whitespace or control characters.',
				),
			);
		}

		return ok(new ApiToken(raw));
	}

	// Only invoked at the HTTP transport wire boundary when constructing Authorization headers.
	toAuthorizationHeader(): string {
		return `Bearer ${this.#value}`;
	}

	matches(candidate: string): boolean {
		if (candidate.length !== this.#value.length) {
			return false;
		}
		let diff = 0;
		for (let i = 0; i < this.#value.length; i += 1) {
			diff |= this.#value.charCodeAt(i) ^ candidate.charCodeAt(i);
		}
		return diff === 0;
	}

	redact(input: string): string {
		if (input.length === 0) {
			return input;
		}
		let sanitized = input.split(this.#value).join(REDACTED_MARKER);
		const encoded = encodeURIComponent(this.#value);
		if (encoded !== this.#value) {
			sanitized = sanitized.split(encoded).join(REDACTED_MARKER);
		}
		return sanitized;
	}

	toString(): string {
		return REDACTED_MARKER;
	}

	toJSON(): string {
		return REDACTED_MARKER;
	}

	[INSPECT_CUSTOM_SYMBOL](): string {
		return REDACTED_MARKER;
	}
}
