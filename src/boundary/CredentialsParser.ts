import { ApiToken } from '../domain/ApiToken';
import { BaseUrl } from '../domain/BaseUrl';
import { boundaryError, err, ok, type BoundaryError, type Result } from '../domain/Result';

export interface ParsedTinybirdCredentials {
	readonly baseUrl: BaseUrl;
	readonly token: ApiToken;
}

export function parseTinybirdCredentials(
	raw: unknown,
): Result<ParsedTinybirdCredentials, BoundaryError> {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		return err(
			boundaryError('MISSING_TOKEN', 'credentials', 'Tinybird API credentials are required.'),
		);
	}

	const record = raw as Record<string, unknown>;
	const tokenResult = ApiToken.parse(record.token, 'token');
	if (!tokenResult.ok) {
		return tokenResult;
	}

	const regionValue = record.region;
	let baseUrlResult: Result<BaseUrl, BoundaryError>;

	if (regionValue === 'custom') {
		baseUrlResult = BaseUrl.parse(record.baseUrl, 'baseUrl');
	} else if (typeof regionValue === 'string' && regionValue.trim().length > 0) {
		baseUrlResult = BaseUrl.parse(regionValue, 'region');
	} else {
		baseUrlResult = BaseUrl.parse(record.baseUrl, 'baseUrl');
	}

	if (!baseUrlResult.ok) {
		return baseUrlResult;
	}

	return ok({
		baseUrl: baseUrlResult.value,
		token: tokenResult.value,
	});
}
