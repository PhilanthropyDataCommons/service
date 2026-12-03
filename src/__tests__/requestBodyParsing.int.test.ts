import request from 'supertest';
import { app } from '../app';
import { expectArray } from '../test/asymettricMatchers';
import { mockJwtWithAdminRole as adminUserAuthHeader } from '../test/mockJwt';

const agent = request.agent(app);

describe('request body parsing', () => {
	it('returns 400 bad request when the body is not valid JSON', async () => {
		const result = await agent
			.post('/sources')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send('{"label": "Example Corp",')
			.expect(400);
		expect(result.body).toMatchObject({
			name: 'SyntaxError',
			details: expectArray(),
		});
	});
});
