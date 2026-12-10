WITH
	deleted_application_form_fields AS (
		DELETE FROM application_form_fields
		WHERE application_form_id = :applicationFormId
	)

DELETE FROM application_forms
WHERE id = :applicationFormId
RETURNING application_form_to_json(application_forms) AS object;
