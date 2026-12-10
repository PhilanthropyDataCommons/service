import { ajv } from '../ajv';
import { InputValidationError } from '../errors';
import { coerceQuery } from '../coercion';
import type { JSONSchemaType } from 'ajv';
import type { Request } from 'express';

interface SelfGrantedParameters {
	selfGranted: boolean | undefined;
}

const selfGrantedParametersQuerySchema: JSONSchemaType<SelfGrantedParameters> =
	{
		type: 'object',
		properties: {
			selfGranted: {
				type: 'boolean',
				nullable: true,
			},
		},
		required: [],
	};

const isSelfGrantedParametersQuery = ajv.compile(
	selfGrantedParametersQuerySchema,
);

const extractSelfGrantedParameters = ({
	query,
}: Pick<Request, 'query'>): SelfGrantedParameters => {
	const coercedQuery = coerceQuery(query);
	if (!isSelfGrantedParametersQuery(coercedQuery)) {
		throw new InputValidationError(
			'Invalid selfGranted parameter.',
			isSelfGrantedParametersQuery.errors ?? [],
		);
	}
	return {
		selfGranted: coercedQuery.selfGranted,
	};
};

export { extractSelfGrantedParameters };
