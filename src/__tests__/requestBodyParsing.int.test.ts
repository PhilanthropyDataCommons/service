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

	it('returns 413 content too large when the body exceeds the size limit', async () => {
		const result = await agent
			.post('/sources')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({ label: 'x'.repeat(200_000) })
			.expect(413);
		expect(result.body).toMatchObject({
			name: 'PayloadTooLargeError',
			details: expectArray(),
		});
	});
});
