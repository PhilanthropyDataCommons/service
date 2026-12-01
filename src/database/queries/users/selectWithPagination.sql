WITH
	candidate_entries AS MATERIALIZED (
		SELECT users.*
		FROM users
		WHERE
			CASE
				WHEN :keycloakUserId::uuid IS NULL THEN
					TRUE
				ELSE
					users.keycloak_user_id = :keycloakUserId
			END
			AND CASE
				WHEN :authContextId::text IS NULL THEN
					TRUE
				ELSE
					(
						users.keycloak_user_id
						= auth_context_user_keycloak_user_id(:authContextId)
						OR :authContextIsAdministrator::boolean
						OR :authContextCanViewUsersInKeycloak::boolean
						OR (
							users.disabled_at IS NULL
							AND EXISTS (
								SELECT 1
								FROM user_organization_memberships
								WHERE
									user_organization_memberships.user_keycloak_user_id
									= users.keycloak_user_id
									AND user_organization_memberships.disabled_at
									IS NULL
									AND user_organization_memberships.organization_keycloak_id
									IN (
										SELECT permitted_organization_ids.organization_id
										FROM permitted_organization_ids(
											:authContextId,
											:authContextIsAdministrator
										)
									)
							)
						)
					)
			END
		GROUP BY users.keycloak_user_id
	),

	entry_count AS (
		SELECT count(*) AS total FROM candidate_entries
	),

	page AS (
		SELECT candidate_entries.*
		FROM candidate_entries
		ORDER BY created_at DESC
		LIMIT :limit OFFSET :offset
	),

	paginated_entries AS (
		SELECT user_to_json(page.*::users) AS object
		FROM page
		ORDER BY created_at DESC
	)

SELECT
	paginated_entries.object,
	entry_count.total
FROM entry_count
	LEFT JOIN paginated_entries ON TRUE;
