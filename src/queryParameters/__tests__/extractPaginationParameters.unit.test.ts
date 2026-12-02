import { extractPaginationParameters } from '..';
import { InputValidationError } from '../../errors';
import { MAX_PAGE_SIZE } from '../../constants';

describe('extractPaginationParameters', () => {
	it('should return default values according to documented defaults', () => {
		const paginationParameters = extractPaginationParameters({
			query: {},
		});
		expect(paginationParameters).toEqual({
			page: 1,
			count: 10,
		});
	});

	it('should override default values when provided', () => {
		const paginationParameters = extractPaginationParameters({
			query: {
				_page: '42',
				_count: '7',
			},
		});
		expect(paginationParameters).toEqual({
			page: 42,
			count: 7,
		});
	});

	it('should throw an error when strings that parse to NaN are provided', () => {
		expect(() =>
			extractPaginationParameters({
				query: {
					_page: 'forty two',
					_count: 'banana',
				},
			}),
		).toThrow(InputValidationError);
	});

	it('should throw an error when strings that parse to floats are provided', () => {
		expect(() =>
			extractPaginationParameters({
				query: {
					_page: '42.6',
					_count: '7.7',
				},
			}),
		).toThrow(InputValidationError);
	});

	it('should accept a count equal to the maximum page size', () => {
		const paginationParameters = extractPaginationParameters({
			query: {
				_count: String(MAX_PAGE_SIZE),
			},
		});
		expect(paginationParameters).toEqual({
			page: 1,
			count: MAX_PAGE_SIZE,
		});
	});

	it('should throw an error when the count exceeds the maximum page size', () => {
		expect(() =>
			extractPaginationParameters({
				query: {
					_count: String(MAX_PAGE_SIZE + 1),
				},
			}),
		).toThrow(InputValidationError);
	});

	it('should accept a count up to a custom maximum', () => {
		const paginationParameters = extractPaginationParameters(
			{
				query: {
					_count: String(MAX_PAGE_SIZE + 1),
				},
			},
			{ maxCount: MAX_PAGE_SIZE + 1 },
		);
		expect(paginationParameters).toEqual({
			page: 1,
			count: MAX_PAGE_SIZE + 1,
		});
	});

	it('should throw an error when the count exceeds a custom maximum', () => {
		expect(() =>
			extractPaginationParameters(
				{
					query: {
						_count: '6',
					},
				},
				{ maxCount: 5 },
			),
		).toThrow(InputValidationError);
	});
});
