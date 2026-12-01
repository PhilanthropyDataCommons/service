SELECT drop_function('organization_to_json');

CREATE FUNCTION organization_to_json(
	keycloak_id uuid,
	auth_context_id text,
	auth_context_is_administrator boolean,
	auth_context_can_view_organizations_in_keycloak boolean,
	auth_context_can_view_users_in_keycloak boolean
)
RETURNS jsonb AS $$
DECLARE
  changemaker_json JSONB := NULL::JSONB;
  data_provider_json JSONB := NULL::JSONB;
  funder_json JSONB := NULL::JSONB;
  members_json JSONB := '[]'::JSONB;
  former_members_json JSONB := '[]'::JSONB;
  is_organization_stored BOOLEAN := FALSE;
  is_organization_visible BOOLEAN;
  is_caller_member BOOLEAN;
  caller_holds_view_on_linked_changemaker BOOLEAN;
  caller_holds_view_on_linked_data_provider BOOLEAN;
  caller_holds_view_on_linked_funder BOOLEAN;
  can_see_members BOOLEAN;
  can_see_former_members BOOLEAN;
  organization_name TEXT;
  organization_disabled_at TIMESTAMPTZ;
BEGIN
  SELECT
    changemaker_to_json(changemakers.*, NULL, NULL, NULL, TRUE, TRUE),
    TRUE
  INTO
    changemaker_json,
    caller_holds_view_on_linked_changemaker
  FROM changemakers
  INNER JOIN permitted_changemaker_ids(
    auth_context_id,
    auth_context_is_administrator,
    'view',
    'changemaker'
  ) AS permitted_changemakers ON changemakers.id = permitted_changemakers.id
  WHERE changemakers.keycloak_organization_id = keycloak_id
  LIMIT 1;

  caller_holds_view_on_linked_changemaker
    := coalesce(caller_holds_view_on_linked_changemaker, FALSE);

  SELECT
    data_provider_to_json(data_providers.*),
    TRUE
  INTO
    data_provider_json,
    caller_holds_view_on_linked_data_provider
  FROM data_providers
  INNER JOIN permitted_data_provider_short_codes(
    auth_context_id,
    auth_context_is_administrator,
    'view',
    'dataProvider'
  ) AS permitted_data_providers
    ON data_providers.short_code = permitted_data_providers.short_code
  WHERE data_providers.keycloak_organization_id = keycloak_id
  LIMIT 1;

  caller_holds_view_on_linked_data_provider
    := coalesce(caller_holds_view_on_linked_data_provider, FALSE);

  SELECT
    funder_to_json(funders.*, NULL),
    TRUE
  INTO
    funder_json,
    caller_holds_view_on_linked_funder
  FROM funders
  INNER JOIN permitted_funder_short_codes(
    auth_context_id,
    auth_context_is_administrator,
    'view',
    'funder'
  ) AS permitted_funders ON funders.short_code = permitted_funders.short_code
  WHERE funders.keycloak_organization_id = keycloak_id
  LIMIT 1;

  caller_holds_view_on_linked_funder
    := coalesce(caller_holds_view_on_linked_funder, FALSE);

  SELECT
    count(*) > 0,
    max(organizations.keycloak_organization_name),
    max(organizations.disabled_at)
  INTO
    is_organization_stored,
    organization_name,
    organization_disabled_at
  FROM organizations
  WHERE organizations.keycloak_organization_id = keycloak_id;

  is_caller_member := EXISTS (
    SELECT 1
    FROM ephemeral_user_group_associations AS associations
    WHERE associations.user_keycloak_user_id
        = auth_context_user_keycloak_user_id(auth_context_id)
      AND associations.user_group_keycloak_organization_id = keycloak_id
      AND NOT is_expired(associations.not_after)
  );

  is_organization_visible :=
    coalesce(auth_context_is_administrator, false)
    OR coalesce(auth_context_can_view_organizations_in_keycloak, false)
    OR is_caller_member;

  can_see_former_members :=
    (
      coalesce(auth_context_is_administrator, false)
      OR coalesce(auth_context_can_view_organizations_in_keycloak, false)
    )
    AND (
      coalesce(auth_context_is_administrator, false)
      OR coalesce(auth_context_can_view_users_in_keycloak, false)
    );

  can_see_members :=
    can_see_former_members
    OR is_caller_member
    OR caller_holds_view_on_linked_changemaker
    OR caller_holds_view_on_linked_data_provider
    OR caller_holds_view_on_linked_funder;

  IF can_see_members AND is_organization_stored THEN
    SELECT coalesce(
      jsonb_agg(
        user_to_json(users.*)
        ORDER BY memberships.created_at
      ),
      '[]'::jsonb
    )
    INTO members_json
    FROM user_organization_memberships AS memberships
    LEFT JOIN users ON users.keycloak_user_id
      = memberships.user_keycloak_user_id
    WHERE memberships.organization_keycloak_id = keycloak_id
      AND memberships.disabled_at IS NULL
      AND (
        can_see_former_members
        OR users.disabled_at IS NULL
      );
  END IF;

  IF can_see_former_members AND is_organization_stored THEN
    SELECT coalesce(
      jsonb_agg(
        user_to_json(users.*)
        ORDER BY memberships.disabled_at
      ),
      '[]'::jsonb
    )
    INTO former_members_json
    FROM user_organization_memberships AS memberships
    LEFT JOIN users ON users.keycloak_user_id
      = memberships.user_keycloak_user_id
    WHERE memberships.organization_keycloak_id = keycloak_id
      AND memberships.disabled_at IS NOT NULL;
  END IF;

  RETURN
    CASE WHEN is_organization_visible AND is_organization_stored
      OR changemaker_json IS NOT NULL
      OR data_provider_json IS NOT NULL
      OR funder_json IS NOT NULL
    THEN
      jsonb_build_object(
        'keycloakOrganizationId', keycloak_id,
        'keycloakOrganizationName', organization_name,
        'disabledAt', organization_disabled_at,
        'changemaker', changemaker_json,
        'dataProvider', data_provider_json,
        'funder', funder_json,
        'members', members_json,
        'formerMembers', former_members_json
      )
    END CASE;
END;
$$ LANGUAGE plpgsql;
