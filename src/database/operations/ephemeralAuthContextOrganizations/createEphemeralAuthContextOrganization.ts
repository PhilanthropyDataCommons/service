import { generateCreateItemOperation } from '../generators';
import type {
	EphemeralAuthContextOrganization,
	InternallyWritableEphemeralAuthContextOrganization,
} from '../../../types';

const createEphemeralAuthContextOrganization = generateCreateItemOperation<
	EphemeralAuthContextOrganization,
	InternallyWritableEphemeralAuthContextOrganization,
	[]
>(
	'ephemeralAuthContextOrganizations.insertOne',
	['ephemeralAuthContextTokenId', 'keycloakOrganizationId'],
	[],
);

export { createEphemeralAuthContextOrganization };
