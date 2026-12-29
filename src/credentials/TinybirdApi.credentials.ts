import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { DEFAULT_TINYBIRD_BASE_URL, TINYBIRD_REGIONS } from '../domain/BaseUrl';

export const TINYBIRD_CREDENTIAL_NAME = 'tinybirdApi';

export class TinybirdApi implements ICredentialType {
	name = TINYBIRD_CREDENTIAL_NAME;

	displayName = 'Tinybird API';

	documentationUrl = 'https://www.tinybird.co/docs/api-reference/overview';

	properties: INodeProperties[] = [
		{
			displayName: 'Auth Token',
			name: 'token',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			required: true,
			placeholder: 'p.eyJ...',
			description:
				'Tinybird Auth Token with scopes matching your operations (e.g. DATASOURCES:APPEND, PIPES:READ, DATASOURCES:READ). Sent as a Bearer token.',
		},
		{
			displayName: 'Region',
			name: 'region',
			type: 'options',
			default: DEFAULT_TINYBIRD_BASE_URL,
			options: [
				...TINYBIRD_REGIONS.map((region) => ({
					name: region.label,
					value: region.baseUrl,
				})),
				{
					name: 'Custom Base URL (Dedicated / Local)',
					value: 'custom',
				},
			],
			description: 'Tinybird Cloud region hosting your workspace, or Custom for dedicated/local deployments',
		},
		{
			displayName: 'Custom Base URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'https://api.tinybird.co',
			displayOptions: {
				show: {
					region: ['custom'],
				},
			},
			description: 'Custom Tinybird API base URL (e.g. http://localhost:7181 for Tinybird Local)',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.token}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.region === "custom" ? $credentials.baseUrl : $credentials.region}}',
			url: '/v0/datasources',
			method: 'GET',
		},
	};
}
