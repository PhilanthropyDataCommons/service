import { MAX_PAGE_SIZE } from '../constants';
import { InputValidationError } from '../errors';
import { isPaginationParametersQuery } from '../types';
import { coerceQuery } from '../coercion';
import type { Request } from 'express';
import type { PaginationParameters } from '../types';

const DEFAULT_PAGE = 1;
const DEFAULT_COUNT = 10;

interface PaginationOptions {
	maxCount?: number;
}

export const extractPaginationParameters = (
	{ query }: Pick<Request, 'query'>,
	paginationOptions: PaginationOptions = {},
): PaginationParameters => {
	const { maxCount = MAX_PAGE_SIZE } = paginationOptions;
	const coercedQuery = coerceQuery(query);
	if (!isPaginationParametersQuery(coercedQuery)) {
		throw new InputValidationError(
			'Invalid pagination parameters.',
			isPaginationParametersQuery.errors ?? [],
		);
	}

	const count = coercedQuery._count ?? DEFAULT_COUNT;
	if (count > maxCount) {
		throw new InputValidationError('Invalid pagination parameters.', [
			{
				instancePath: '/_count',
				schemaPath: '#/properties/_count/maximum',
				keyword: 'maximum',
				params: { comparison: '<=', limit: maxCount },
				message: `must be <= ${maxCount}`,
			},
		]);
	}

	return {
		page: coercedQuery._page ?? DEFAULT_PAGE,
		count,
	};
};
