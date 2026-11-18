SELECT drop_function('grantee_permits_auth_context');

-- Returns TRUE when the grant's grantee covers the auth context
-- `auth_context_id` — either because the grant is to all authenticated users,
-- directly to the context's user, to a user group the context's token lists,
-- or to all funders and the context's token lists a user group associated with
-- a funder. An expired context is covered only by grants to all authenticated
-- users.
CREATE FUNCTION grantee_permits_auth_context(
	grantee_type permission_grant_grantee_type_t,
	grantee_user_keycloak_user_id uuid,
	grantee_keycloak_organization_id uuid,
	auth_context_id text
) RETURNS boolean AS $$
	SELECT grantee_type = 'authenticatedUsers'
		OR (
			grantee_type = 'user'
			AND grantee_user_keycloak_user_id
				= auth_context_user_keycloak_user_id(
					grantee_permits_auth_context.auth_context_id
				)
		)
		OR (
			grantee_type = 'userGroup'
			AND EXISTS (
				SELECT 1
				FROM ephemeral_auth_context_organizations organization
				INNER JOIN ephemeral_auth_contexts auth_context
					ON organization.auth_context_id = auth_context.token_id
				WHERE organization.auth_context_id
						= grantee_permits_auth_context.auth_context_id
					AND organization.keycloak_organization_id
						= grantee_permits_auth_context.grantee_keycloak_organization_id
					AND NOT is_expired(auth_context.not_after)
			)
		)
		OR (
			grantee_type = 'allFunders'
			AND EXISTS (
				SELECT 1
				FROM ephemeral_auth_context_organizations organization
				INNER JOIN ephemeral_auth_contexts auth_context
					ON organization.auth_context_id = auth_context.token_id
				INNER JOIN funders
					ON organization.keycloak_organization_id
						= funders.keycloak_organization_id
				WHERE organization.auth_context_id
						= grantee_permits_auth_context.auth_context_id
					AND NOT is_expired(auth_context.not_after)
			)
		);
$$ LANGUAGE sql STABLE;
