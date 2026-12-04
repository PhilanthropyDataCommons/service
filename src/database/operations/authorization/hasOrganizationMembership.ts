import { getAuthContextIdFromAuthContext } from '../../../types';
import type { AuthIdentityAndRole, KeycloakId } from '../../../types';
import type { TinyPg } from 'tinypg';

interface HasOrganizationMembershipResult {
	hasOrganizationMembership: boolean;
}

const hasOrganizationMembership = async (
	db: Pick<TinyPg, 'sql'>,
	authContext: AuthIdentityAndRole | null,
	keycloakOrganizationId: KeycloakId,
): Promise<boolean> => {
	const authContextId = getAuthContextIdFromAuthContext(authContext);
	const {
		rows: [row],
	} = await db.sql<HasOrganizationMembershipResult>(
		'authorization.hasOrganizationMembership',
		{ authContextId, keycloakOrganizationId },
	);
	return row?.hasOrganizationMembership ?? false;
};

export { hasOrganizationMembership };
