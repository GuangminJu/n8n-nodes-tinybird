import { boundaryError, err, ok, type BoundaryError, type Result } from './Result';

const TRAILING_FORMAT_PATTERN = /\bFORMAT\s+[A-Za-z][A-Za-z0-9_]*$/i;

export class SqlQuery {
	private readonly text: string;

	private constructor(text: string) {
		this.text = text;
	}

	static parse(raw: unknown, field = 'sql'): Result<SqlQuery, BoundaryError> {
		if (typeof raw !== 'string') {
			return err(boundaryError('INVALID_SQL_QUERY', field, 'SQL query must be a non-empty string.'));
		}

		if (raw.includes('\u0000')) {
			return err(
				boundaryError('INVALID_SQL_QUERY', field, 'SQL query must not contain NUL bytes.'),
			);
		}

		const trimmed = raw.trim();
		if (trimmed.length === 0) {
			return err(boundaryError('INVALID_SQL_QUERY', field, 'SQL query cannot be empty.'));
		}

		return ok(new SqlQuery(trimmed));
	}

	raw(): string {
		return this.text;
	}

	forExecution(appendFormatJson: boolean): string {
		if (!appendFormatJson) {
			return this.text;
		}

		const withoutTrailingSemicolons = this.text.replace(/[\s;]+$/, '');
		if (TRAILING_FORMAT_PATTERN.test(withoutTrailingSemicolons)) {
			return this.text;
		}

		return `${withoutTrailingSemicolons} FORMAT JSON`;
	}
}
