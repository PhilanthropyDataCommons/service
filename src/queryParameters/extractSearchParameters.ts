import { ajv } from '../ajv';
import { InputValidationError } from '../errors';
import type { JSONSchemaType } from 'ajv';
import type { Request } from 'express';

interface SearchParameters {
	search: string | undefined;
}

interface SearchParametersQuery {
	_content: string | undefined;
}

const searchParametersQuerySchema: JSONSchemaType<SearchParametersQuery> = {
	type: 'object',
	properties: {
		_content: {
			type: 'string',
			nullable: true,
		},
	},
	required: [],
};

const isSearchParametersQuery = ajv.compile(searchParametersQuerySchema);

// The search string is passed to `websearch_to_tsquery` as-is, so it must not
// be serialized or coerced: wrapping it in quotes would turn every search into
// a phrase search and disable the `or`, `-`, and quoting syntax.
export const extractSearchParameters = ({
	query,
}: Pick<Request, 'query'>): SearchParameters => {
	if (!isSearchParametersQuery(query)) {
		throw new InputValidationError(
			'Invalid search parameters.',
			isSearchParametersQuery.errors ?? [],
		);
	}
	return {
		search: query._content,
	};
};
