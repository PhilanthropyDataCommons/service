DELETE FROM opportunities
WHERE id = :opportunityId
RETURNING opportunity_to_json(
	opportunities,
	:authContextId,
	:authContextIsAdministrator
) AS object;
