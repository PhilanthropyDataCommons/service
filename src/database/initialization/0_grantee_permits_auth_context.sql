SELECT drop_function('grantee_permits_auth_context');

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
			AND grantee_permits_auth_context.grantee_keycloak_organization_id IN (
				SELECT auth_context_organizations.keycloak_organization_id
				FROM auth_context_keycloak_organization_ids(
					grantee_permits_auth_context.auth_context_id
				) AS auth_context_organizations
			)
		)
		OR (
			grantee_type = 'allFunders'
			AND EXISTS (
				SELECT 1
				FROM auth_context_keycloak_organization_ids(
					grantee_permits_auth_context.auth_context_id
				) AS auth_context_organizations
				INNER JOIN funders
					ON auth_context_organizations.keycloak_organization_id
						= funders.keycloak_organization_id
			)
		);
$$ LANGUAGE sql STABLE;
