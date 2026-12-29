import { boundaryError, err, ok, type BoundaryError, type Result } from './Result';

const VALID_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

export class ResourceName {
	private readonly value: string;

	private constructor(value: string) {
		this.value = value;
	}

	static parse(raw: unknown, field: string): Result<ResourceName, BoundaryError> {
		if (typeof raw !== 'string') {
			return err(boundaryError('INVALID_RESOURCE_NAME', field, `${field} must be a non-empty string.`));
		}

		const trimmed = raw.trim();
		if (trimmed.length === 0) {
			return err(boundaryError('INVALID_RESOURCE_NAME', field, `${field} cannot be empty.`));
		}

		if (trimmed.includes('..') || !VALID_NAME_PATTERN.test(trimmed)) {
			return err(
				boundaryError(
					'INVALID_RESOURCE_NAME',
					field,
					`${field} must contain only letters, digits, underscores, hyphens, or single dots (no slashes, spaces, or traversal sequences).`,
				),
			);
		}

		return ok(new ResourceName(trimmed));
	}

	asString(): string {
		return this.value;
	}

	encoded(): string {
		return encodeURIComponent(this.value);
	}
}
