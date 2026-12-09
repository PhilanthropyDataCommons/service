SELECT exists(
	SELECT 1
	FROM auth_context_keycloak_organization_ids(:authContextId)
	WHERE keycloak_organization_id = :keycloakOrganizationId::uuid
) AS "hasOrganizationMembership";
