DELETE FROM initiatives
WHERE id = :initiativeId
RETURNING initiative_to_json(initiatives) AS object;
