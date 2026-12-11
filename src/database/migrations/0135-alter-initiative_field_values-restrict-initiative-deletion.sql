ALTER TABLE initiative_field_values
DROP CONSTRAINT initiative_field_values_initiative_id_fkey,
ADD CONSTRAINT initiative_field_values_initiative_id_fkey
FOREIGN KEY (initiative_id) REFERENCES initiatives (id) ON DELETE NO ACTION;
