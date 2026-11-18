WITH
	candidate_entries AS NOT MATERIALIZED (
		SELECT ephemeral_auth_context_organizations.*
		FROM ephemeral_auth_context_organizations
		WHERE
			ephemeral_auth_context_organizations.auth_context_id
			= :ephemeralAuthContextTokenId::text
	),

	entry_count AS (
		SELECT count(*) AS total FROM candidate_entries
	)

SELECT
	entry_count.total,
	ephemeral_auth_context_organization_to_json(
		candidate_entries.*::ephemeral_auth_context_organizations
	) AS object
FROM entry_count
	LEFT JOIN candidate_entries ON TRUE;
