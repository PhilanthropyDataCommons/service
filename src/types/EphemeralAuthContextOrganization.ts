import type { KeycloakId } from './KeycloakId';
import type { Writable } from './Writable';

interface EphemeralAuthContextOrganization {
	readonly ephemeralAuthContextTokenId: string;
	readonly keycloakOrganizationId: KeycloakId;
	readonly createdAt: string;
}

type InternallyWritableEphemeralAuthContextOrganization =
	Writable<EphemeralAuthContextOrganization> &
		Pick<
			EphemeralAuthContextOrganization,
			'ephemeralAuthContextTokenId' | 'keycloakOrganizationId'
		>;

export {
	type EphemeralAuthContextOrganization,
	type InternallyWritableEphemeralAuthContextOrganization,
};
