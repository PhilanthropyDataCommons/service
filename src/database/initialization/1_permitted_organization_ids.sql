SELECT drop_function('permitted_organization_ids');

-- Returns the Keycloak organization ids connected to the acting user: the
-- organizations recorded for the auth context, plus the organizations
-- of changemakers, data providers, and funders on which the user holds
-- `view` (a `manage` grant satisfies any verb check).
CREATE FUNCTION permitted_organization_ids(
	auth_context_id text,
	user_is_admin boolean
) RETURNS TABLE (organization_id uuid) AS $$
	SELECT auth_context_organizations.keycloak_organization_id
	FROM auth_context_keycloak_organization_ids(
		permitted_organization_ids.auth_context_id
	) AS auth_context_organizations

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
