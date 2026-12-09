SELECT drop_function('auth_context_keycloak_organization_ids');

CREATE FUNCTION auth_context_keycloak_organization_ids(
	auth_context_id text
) RETURNS TABLE (keycloak_organization_id uuid) AS $$
	SELECT organization.keycloak_organization_id
	FROM ephemeral_auth_context_organizations organization
	INNER JOIN ephemeral_auth_contexts auth_context
		ON organization.auth_context_id = auth_context.token_id
	WHERE organization.auth_context_id
			= auth_context_keycloak_organization_ids.auth_context_id
		AND NOT is_expired(auth_context.not_after);
$$ LANGUAGE sql STABLE;
