SELECT exists(
	SELECT 1
	FROM ephemeral_user_group_associations
	WHERE
		user_keycloak_user_id
		= auth_context_user_keycloak_user_id(:authContextId)
		AND user_group_keycloak_organization_id = :keycloakOrganizationId::uuid
		AND NOT is_expired(not_after)
) AS "hasOrganizationMembership";
