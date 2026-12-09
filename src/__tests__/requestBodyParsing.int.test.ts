import request from 'supertest';
import { app } from '../app';
import { expectString } from '../test/asymettricMatchers';
import { mockJwt as authHeader } from '../test/mockJwt';

const agent = request.agent(app);

describe('request body parsing', () => {
	it('returns 400 bad request when the body is not valid JSON', async () => {
		const result = await agent
			.post('/sources')
			.type('application/json')
			.set(authHeader)
			.send('{"label": "Example Corp",')
			.expect(400);
		expect(result.body).toEqual({
			name: 'SyntaxError',
			message: expectString(),
			details: [{ type: 'entity.parse.failed' }],
		});
	});

	it('returns 413 content too large when the body exceeds the size limit', async () => {
		await agent
			.post('/sources')
			.type('application/json')
			.set(authHeader)
			.send({ label: 'x'.repeat(200_000) })
			.expect(413);
	});

	it('returns 415 unsupported media type when the body charset is unsupported', async () => {
		await agent
			.post('/sources')
			.set('Content-Type', 'application/json; charset=latin1')
			.set(authHeader)
			.send('{"label": "Example Corp"}')
			.expect(415);
	});

	it('returns 415 unsupported media type when the body content encoding is unsupported', async () => {
		await agent
			.post('/sources')
			.type('application/json')
			.set('Content-Encoding', 'bogus')
			.set(authHeader)
			.send('{"label": "Example Corp"}')
			.expect(415);
	});

	it('returns 413 content too large when a form body has too many parameters', async () => {
		await agent
			.post('/sources')
			.type('form')
			.set(authHeader)
			.send(Array.from({ length: 1001 }, (_, i) => `p${i}=1`).join('&'))
			.expect(413);
	});

	it('returns 400 bad request when a form body is nested too deeply', async () => {
		await agent
			.post('/sources')
			.type('form')
			.set(authHeader)
			.send(`label${'[a]'.repeat(40)}=Example`)
			.expect(400);
	});
});
