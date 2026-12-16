import { v4 as uuidv4 } from 'uuid';
import { MS_PER_SECOND, SECONDS_PER_HOUR } from '../../constants';
import {
	createEphemeralAuthContextOrganization,
	createOrUpdateEphemeralAuthContext,
} from '../../database';
import { allNoLeaks } from '../../promises';
import { getTestUserKeycloakUserId } from '../utils';
import type { TinyPg } from 'tinypg';
import type {
	AuthContext,
	EphemeralAuthContext,
	InternallyWritableEphemeralAuthContext,
	KeycloakId,
} from '../../types';

const createTestEphemeralAuthContext = async (
	db: TinyPg,
	authContext: AuthContext | null,
	overrideValues?: Partial<InternallyWritableEphemeralAuthContext>,
	keycloakOrganizationIds: KeycloakId[] = [],
): Promise<EphemeralAuthContext> => {
	const defaultValues: InternallyWritableEphemeralAuthContext = {
		tokenId: `testToken:${uuidv4()}`,
		userKeycloakUserId: getTestUserKeycloakUserId(),
		notAfter: new Date(
			Date.now() + SECONDS_PER_HOUR * MS_PER_SECOND,
		).toISOString(),
	};
	const { item } = await createOrUpdateEphemeralAuthContext(db, authContext, {
		...defaultValues,
		...overrideValues,
	});
	await allNoLeaks(
		keycloakOrganizationIds.map(
			async (keycloakOrganizationId) =>
				await createEphemeralAuthContextOrganization(db, authContext, {
					ephemeralAuthContextTokenId: item.tokenId,
					keycloakOrganizationId,
				}),
		),
	);
	return item;
};

export { createTestEphemeralAuthContext };
