import { ajv } from '../ajv';
import type { JSONSchemaType } from 'ajv';

// This type is defined to fill a type void in body-parser, which provides
// express.json() and express.urlencoded() but does not export the error types
// it documents.
// See: https://github.com/expressjs/body-parser#errors
enum BodyParserErrorType {
	CHARSET_UNSUPPORTED = 'charset.unsupported',
	ENCODING_UNSUPPORTED = 'encoding.unsupported',
	ENTITY_PARSE_FAILED = 'entity.parse.failed',
	ENTITY_TOO_LARGE = 'entity.too.large',
	PARAMETERS_TOO_MANY = 'parameters.too.many',
	QUERYSTRING_PARSE_RANGE_ERROR = 'querystring.parse.rangeError',
	REQUEST_ABORTED = 'request.aborted',
	REQUEST_SIZE_INVALID = 'request.size.invalid',
}

interface BodyParserError {
	name: string;
	message: string;
	type: BodyParserErrorType;
}

const bodyParserErrorSchema: JSONSchemaType<BodyParserError> = {
	type: 'object',
	properties: {
		name: {
			type: 'string',
		},
		message: {
			type: 'string',
		},
		type: {
			type: 'string',
			enum: Object.values(BodyParserErrorType),
		},
	},
	required: ['name', 'message', 'type'],
};

const isBodyParserError = ajv.compile(bodyParserErrorSchema);

export {
	type BodyParserError,
	BodyParserErrorType,
	bodyParserErrorSchema,
	isBodyParserError,
};
