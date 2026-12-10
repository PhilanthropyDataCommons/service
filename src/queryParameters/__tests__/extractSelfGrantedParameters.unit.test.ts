import { extractSelfGrantedParameters } from '..';
import { InputValidationError } from '../../errors';

describe('extractSelfGrantedParameters', () => {
	it('should return undefined when no selfGranted parameter is provided', () => {
		const parameters = extractSelfGrantedParameters({
			query: {},
		});
		expect(parameters).toEqual({
			selfGranted: undefined,
		});
	});

	it('should return true when selfGranted=true is provided', () => {
		const parameters = extractSelfGrantedParameters({
			query: {
				selfGranted: 'true',
			},
		});
		expect(parameters).toEqual({
			selfGranted: true,
		});
	});

	it('should return false when selfGranted=false is provided', () => {
		const parameters = extractSelfGrantedParameters({
			query: {
				selfGranted: 'false',
			},
		});
		expect(parameters).toEqual({
			selfGranted: false,
		});
	});

	it('should throw an error when a non-boolean string is provided', () => {
		expect(() =>
			extractSelfGrantedParameters({
				query: {
					selfGranted: 'banana',
				},
			}),
		).toThrow(InputValidationError);
	});

	it('should throw an error when a numeric value is provided', () => {
		expect(() =>
			extractSelfGrantedParameters({
				query: {
					selfGranted: '1',
				},
			}),
		).toThrow(InputValidationError);
	});

	it('should throw an error when an empty string is provided', () => {
		expect(() =>
			extractSelfGrantedParameters({
				query: {
					selfGranted: '',
				},
			}),
		).toThrow(InputValidationError);
	});
});
