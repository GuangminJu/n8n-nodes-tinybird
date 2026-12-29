import { boundaryError, err, ok, type BoundaryError, type Result } from './Result';

export interface TinybirdRegionOption {
	readonly key: string;
	readonly label: string;
	readonly provider: 'gcp' | 'aws';
	readonly region: string;
	readonly baseUrl: string;
}

export const DEFAULT_TINYBIRD_BASE_URL = 'https://api.tinybird.co';

// Live Tinybird Cloud regional api_host catalog verified via GET https://api.tinybird.co/v0/regions.
export const TINYBIRD_REGIONS: readonly TinybirdRegionOption[] = [
	{
		key: 'eu_shared',
		label: 'GCP Europe West 3 (Frankfurt) — api.tinybird.co',
		provider: 'gcp',
		region: 'europe-west3',
		baseUrl: 'https://api.tinybird.co',
	},
	{
		key: 'us_east',
		label: 'GCP US East 4 (Virginia) — api.us-east.tinybird.co',
		provider: 'gcp',
		region: 'us-east4',
		baseUrl: 'https://api.us-east.tinybird.co',
	},
	{
		key: 'gcp-europe-west2',
		label: 'GCP Europe West 2 (London) — api.europe-west2.gcp.tinybird.co',
		provider: 'gcp',
		region: 'europe-west2',
		baseUrl: 'https://api.europe-west2.gcp.tinybird.co',
	},
	{
		key: 'gcp-northamerica-northeast2',
		label: 'GCP North America Northeast 2 (Toronto) — api.northamerica-northeast2.gcp.tinybird.co',
		provider: 'gcp',
		region: 'northamerica-northeast2',
		baseUrl: 'https://api.northamerica-northeast2.gcp.tinybird.co',
	},
	{
		key: 'us-east-aws',
		label: 'AWS US East 1 (N. Virginia) — api.us-east.aws.tinybird.co',
		provider: 'aws',
		region: 'us-east-1',
		baseUrl: 'https://api.us-east.aws.tinybird.co',
	},
	{
		key: 'aws-us-west-2',
		label: 'AWS US West 2 (Oregon) — api.us-west-2.aws.tinybird.co',
		provider: 'aws',
		region: 'us-west-2',
		baseUrl: 'https://api.us-west-2.aws.tinybird.co',
	},
	{
		key: 'aws-eu-central-1',
		label: 'AWS EU Central 1 (Frankfurt) — api.eu-central-1.aws.tinybird.co',
		provider: 'aws',
		region: 'eu-central-1',
		baseUrl: 'https://api.eu-central-1.aws.tinybird.co',
	},
	{
		key: 'aws-eu-west-1',
		label: 'AWS EU West 1 (Ireland) — api.eu-west-1.aws.tinybird.co',
		provider: 'aws',
		region: 'eu-west-1',
		baseUrl: 'https://api.eu-west-1.aws.tinybird.co',
	},
	{
		key: 'aws-ap-east',
		label: 'AWS AP East 1 (Hong Kong) — api.ap-east-1.aws.tinybird.co',
		provider: 'aws',
		region: 'ap-east-1',
		baseUrl: 'https://api.ap-east-1.aws.tinybird.co',
	},
	{
		key: 'aws-ap-southeast-2',
		label: 'AWS AP Southeast 2 (Sydney) — api.ap-southeast-2.aws.tinybird.co',
		provider: 'aws',
		region: 'ap-southeast-2',
		baseUrl: 'https://api.ap-southeast-2.aws.tinybird.co',
	},
] as const;

export class BaseUrl {
	private readonly normalized: string;

	private constructor(normalized: string) {
		this.normalized = normalized;
	}

	static parse(raw: unknown, field = 'baseUrl'): Result<BaseUrl, BoundaryError> {
		if (typeof raw !== 'string' || raw.trim().length === 0) {
			return err(boundaryError('MISSING_BASE_URL', field, 'Tinybird Base URL is required.'));
		}

		const trimmed = raw.trim();
		let parsed: URL;
		try {
			parsed = new URL(trimmed);
		} catch {
			return err(
				boundaryError(
					'INVALID_BASE_URL',
					field,
					`Tinybird Base URL "${trimmed}" is not a valid URL.`,
				),
			);
		}

		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			return err(
				boundaryError(
					'INVALID_BASE_URL',
					field,
					'Tinybird Base URL must use http:// or https:// protocol.',
				),
			);
		}

		if (parsed.username !== '' || parsed.password !== '') {
			return err(
				boundaryError(
					'INVALID_BASE_URL',
					field,
					'Tinybird Base URL must not include embedded credentials.',
				),
			);
		}

		if (parsed.search !== '' || parsed.hash !== '') {
			return err(
				boundaryError(
					'INVALID_BASE_URL',
					field,
					'Tinybird Base URL must not include query parameters or fragments.',
				),
			);
		}

		const cleanPath = parsed.pathname.replace(/\/+$/, '');
		return ok(new BaseUrl(`${parsed.origin}${cleanPath}`));
	}

	asString(): string {
		return this.normalized;
	}

	resolveEndpoint(
		relativePath: string,
		queryEntries: ReadonlyArray<readonly [string, string]> = [],
	): string {
		const pathWithSlash = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
		const url = new URL(`${this.normalized}${pathWithSlash}`);
		for (const [key, value] of queryEntries) {
			url.searchParams.append(key, value);
		}
		return url.toString();
	}
}
