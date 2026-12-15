import { extractSearchParameters } from '..';
import { InputValidationError } from '../../errors';

describe('extractSearchParameters', () => {
	it('should return undefined when no _content parameter is provided', () => {
		const parameters = extractSearchParameters({
			query: {},
		});
		expect(parameters).toEqual({
			search: undefined,
		});
	});

	it('should return a single word unchanged', () => {
		const parameters = extractSearchParameters({
			query: {
				_content: 'garden',
			},
		});
		expect(parameters).toEqual({
			search: 'garden',
		});
	});

	it('should return web search syntax unchanged', () => {
		const parameters = extractSearchParameters({
			query: {
				_content: '"community garden" or solar -foundation',
			},
		});
		expect(parameters).toEqual({
			search: '"community garden" or solar -foundation',
		});
	});

	it('should not escape backslashes', () => {
		const parameters = extractSearchParameters({
			query: {
				_content: 'path\\to',
			},
		});
		expect(parameters).toEqual({
			search: 'path\\to',
		});
	});

	it('should return numeric strings as strings', () => {
		const parameters = extractSearchParameters({
			query: {
				_content: '2024',
			},
		});
		expect(parameters).toEqual({
			search: '2024',
		});
	});

	it('should return an empty string unchanged', () => {
		const parameters = extractSearchParameters({
			query: {
				_content: '',
			},
		});
		expect(parameters).toEqual({
			search: '',
		});
	});

	it('should throw an error when _content is provided more than once', () => {
		expect(() =>
			extractSearchParameters({
				query: {
					_content: ['garden', 'solar'],
				},
			}),
		).toThrow(InputValidationError);
	});

	it('should throw an error when _content is an object', () => {
		expect(() =>
			extractSearchParameters({
				query: {
					_content: { name: 'garden' },
				},
			}),
		).toThrow(InputValidationError);
	});
});
