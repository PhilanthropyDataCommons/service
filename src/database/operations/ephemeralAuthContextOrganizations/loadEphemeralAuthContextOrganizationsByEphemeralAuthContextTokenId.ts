import { generateLoadBundleOperation } from '../generators';
import type { EphemeralAuthContextOrganization } from '../../../types';

const loadEphemeralAuthContextOrganizationsByEphemeralAuthContextTokenId =
	generateLoadBundleOperation<
		EphemeralAuthContextOrganization,
		[ephemeralAuthContextTokenId: string]
	>('ephemeralAuthContextOrganizations.selectByEphemeralAuthContextTokenId', [
		'ephemeralAuthContextTokenId',
	]);

export { loadEphemeralAuthContextOrganizationsByEphemeralAuthContextTokenId };
