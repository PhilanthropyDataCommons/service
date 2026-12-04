SELECT drop_function('permitted_organization_ids');

-- Returns the Keycloak organization ids connected to the acting user: the
-- organizations the user belongs to per their token, plus the organizations
-- of changemakers, data providers, and funders on which the user holds
-- `view` (a `manage` grant satisfies any verb check).
CREATE FUNCTION permitted_organization_ids(
	auth_context_id text,
	user_is_admin boolean
) RETURNS TABLE (organization_id uuid) AS $$
	SELECT ephemeral_user_group_associations.user_group_keycloak_organization_id
	FROM ephemeral_user_group_associations
	WHERE ephemeral_user_group_associations.user_keycloak_user_id
			= auth_context_user_keycloak_user_id(
				permitted_organization_ids.auth_context_id
			)
		AND NOT is_expired(ephemeral_user_group_associations.not_after)

	UNION

	SELECT changemakers.keycloak_organization_id
	FROM changemakers
	INNER JOIN permitted_changemaker_ids(
		permitted_organization_ids.auth_context_id,
		permitted_organization_ids.user_is_admin,
		'view',
		'changemaker'
	) AS permitted_changemakers
		ON changemakers.id = permitted_changemakers.id
	WHERE changemakers.keycloak_organization_id IS NOT NULL

	UNION

	SELECT data_providers.keycloak_organization_id
	FROM data_providers
	INNER JOIN permitted_data_provider_short_codes(
		permitted_organization_ids.auth_context_id,
		permitted_organization_ids.user_is_admin,
		'view',
		'dataProvider'
	) AS permitted_data_providers
		ON data_providers.short_code
			= permitted_data_providers.short_code
	WHERE data_providers.keycloak_organization_id IS NOT NULL

	UNION

	SELECT funders.keycloak_organization_id
	FROM funders
	INNER JOIN permitted_funder_short_codes(
		permitted_organization_ids.auth_context_id,
		permitted_organization_ids.user_is_admin,
		'view',
		'funder'
	) AS permitted_funders
		ON funders.short_code = permitted_funders.short_code
	WHERE funders.keycloak_organization_id IS NOT NULL;
$$ LANGUAGE sql STABLE;
