import request from 'supertest';
import { app } from '../app';
import {
	createApplicationForm,
	getDatabase,
	createEphemeralUserGroupAssociation,
	loadPermissionGrantBundle,
	loadTableMetrics,
	loadSystemFunder,
	loadSystemOpportunity,
	createPermissionGrant,
	loadSystemUser,
} from '../database';
import {
	createTestFunder,
	createTestOpportunity,
	createTestProposal,
} from '../test/factories';
import { NO_LIMIT, NO_OFFSET } from '../constants';
import { getAuthContext, loadTestUser } from '../test/utils';
import {
	expectArray,
	expectArrayContaining,
	expectObjectContaining,
	expectString,
	expectTimestamp,
} from '../test/asymettricMatchers';
import {
	mockJwt as authHeader,
	mockJwtWithAdminRole as authHeaderWithAdminRole,
} from '../test/mockJwt';
import {
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	stringToKeycloakId,
} from '../types';
describe('/opportunities', () => {
	describe('GET /', () => {
		it('requires authentication', async () => {
			await request(app).get('/opportunities').expect(401);
		});

		it('returns the system opportunity when no other data is present', async () => {
			const db = getDatabase();
			const systemOpportunity = await loadSystemOpportunity(db, null);
			await request(app)
				.get('/opportunities')
				.set(authHeaderWithAdminRole)
				.expect(200, {
					entries: [systemOpportunity],
					total: 1,
				});
		});

		it('returns all opportunities present in the database for an admin user', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);

			const systemOpportunity = await loadSystemOpportunity(db, null);
			const opportunity1 = await createTestOpportunity(db, testUserAuthContext);
			const opportunity2 = await createTestOpportunity(db, testUserAuthContext);
			const response = await request(app)
				.get('/opportunities')
				.set(authHeaderWithAdminRole)
				.expect(200);
			expect(response.body).toEqual({
				entries: [systemOpportunity, opportunity1, opportunity2],
				total: 3,
			});
		});

		it('returns a subset of opportunities present in the database when a funder filter is provided', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, testUserAuthContext);

			await createTestOpportunity(db, testUserAuthContext);
			const testFunderOpportunity = await createTestOpportunity(
				db,
				testUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);

			const response = await request(app)
				.get(`/opportunities?funder=${testFunder.shortCode}`)
				.set(authHeaderWithAdminRole)
				.expect(200);

			expect(response.body).toEqual({
				total: 1,
				entries: [testFunderOpportunity],
			});
		});

		it('filters opportunities when the funder shortCode is numeric', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const numericShortCodeFunder = await createTestFunder(
				db,
				testUserAuthContext,
				{ shortCode: '12345' },
			);

			await createTestOpportunity(db, testUserAuthContext);
			const numericFunderOpportunity = await createTestOpportunity(
				db,
				testUserAuthContext,
				{ funderShortCode: numericShortCodeFunder.shortCode },
			);

			const response = await request(app)
				.get(`/opportunities?funder=${numericShortCodeFunder.shortCode}`)
				.set(authHeaderWithAdminRole)
				.expect(200);

			expect(response.body).toEqual({
				total: 1,
				entries: [numericFunderOpportunity],
			});
		});

		it('returns a 400 error if an invalid funder filter is provided', async () => {
			const response = await request(app)
				.get(`/opportunities?funder=\u{1F600}`)
				.set(authHeader)
				.expect(400);
			expect(response.body).toMatchObject({
				name: 'InputValidationError',
				message: expectString(),
			});
		});

		it('returns a 400 error if the funder filter is repeated', async () => {
			const response = await request(app)
				.get('/opportunities?funder=foo&funder=bar')
				.set(authHeader)
				.expect(400);
			expect(response.body).toMatchObject({
				name: 'InputValidationError',
				message: expectString(),
			});
		});

		it('returns only opportunities the user is allowed to view', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const visibleFunder = await loadSystemFunder(db, null);
			const systemOpportunity = await loadSystemOpportunity(db, null);
			const anotherFunder = await createTestFunder(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: visibleFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const visibleOpportunity = await createTestOpportunity(
				db,
				testUserAuthContext,
				{
					funderShortCode: visibleFunder.shortCode,
				},
			);
			await createTestOpportunity(db, testUserAuthContext, {
				funderShortCode: anotherFunder.shortCode,
			});
			const response = await request(app)
				.get('/opportunities')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				entries: [systemOpportunity, visibleOpportunity],
				total: 2,
			});
		});
	});

	describe('GET /:opportunityId', () => {
		it('requires authentication', async () => {
			await request(app).get('/opportunities/1').expect(401);
		});

		it('returns exactly one opportunity selected by id', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);

			await createTestOpportunity(db, testUserAuthContext);
			const secondOpportunity = await createTestOpportunity(
				db,
				testUserAuthContext,
			);
			await createTestOpportunity(db, testUserAuthContext);

			const response = await request(app)
				.get(`/opportunities/${secondOpportunity.id}`)
				.set(authHeaderWithAdminRole)
				.expect(200);
			expect(response.body).toEqual(secondOpportunity);
		});

		it('returns an opportunity when the user has funder permission', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const visibleFunder = await createTestFunder(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: visibleFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const opportunity = await createTestOpportunity(db, testUserAuthContext, {
				funderShortCode: visibleFunder.shortCode,
			});
			const response = await request(app)
				.get(`/opportunities/${opportunity.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(opportunity);
		});

		it('returns 400 bad request when id is a letter', async () => {
			const result = await request(app)
				.get('/opportunities/a')
				.set(authHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when id is a number greater than 2^32-1', async () => {
			const result = await request(app)
				.get('/opportunities/555555555555555555555555555555')
				.set(authHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 404 when id is not found', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestOpportunity(db, testUserAuthContext);
			await request(app)
				.get('/opportunities/9001')
				.set(authHeaderWithAdminRole)
				.expect(404);
		});

		it('returns 404 when the user does not have view permission', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const opportunity = await createTestOpportunity(db, testUserAuthContext);

			// Also create a userGroup permission grant with an EXPIRED association
			// to verify that expired associations don't grant access
			const expiredOrgId = 'cccccccc-1111-2222-3333-444444444444';
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
				opportunityId: opportunity.id,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createEphemeralUserGroupAssociation(db, null, {
				userKeycloakUserId: testUser.keycloakUserId,
				userGroupKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				notAfter: new Date(Date.now() - 3600000).toISOString(), // Expired 1 hour ago
			});

			await request(app)
				.get(`/opportunities/${opportunity.id}`)
				.set(authHeader)
				.expect(404);
		});
	});

	describe('POST /', () => {
		it('requires authentication', async () => {
			await request(app).post('/opportunities').expect(401);
		});

		it('creates and returns exactly one opportunity when create opportunity permission is set', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const systemFunder = await loadSystemFunder(db, null);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: systemFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.CREATE],
			});
			const before = await loadTableMetrics(db, 'opportunities');
			const result = await request(app)
				.post('/opportunities')
				.type('application/json')
				.set(authHeader)
				.send({
					title: '🎆',
					funderShortCode: systemFunder.shortCode,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'opportunities');
			expect(before.count).toEqual(1);
			expect(result.body).toMatchObject({
				id: 2,
				title: '🎆',
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(2);
		});

		it('grants the creator a manage permission on the new opportunity', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const systemFunder = await loadSystemFunder(db, null);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: systemFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await request(app)
				.post('/opportunities')
				.type('application/json')
				.set(authHeader)
				.send({
					title: 'Self-grant test',
					funderShortCode: systemFunder.shortCode,
				})
				.expect(201);
			const grants = await loadPermissionGrantBundle(
				db,
				getAuthContext(systemUser, true),
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				NO_LIMIT,
				NO_OFFSET,
			);
			expect(grants.entries).toEqual(
				expectArrayContaining([
					expectObjectContaining({
						granteeType: 'user',
						granteeUserKeycloakUserId: testUser.keycloakUserId,
						contextEntityType: 'opportunity',
						scope: ['any'],
						verbs: ['manage'],
					}),
				]),
			);
		});

		it('returns 403 forbidden if the user does not have create opportunity permission on the associated funder', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const systemFunder = await loadSystemFunder(db, null);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: systemFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: systemFunder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const before = await loadTableMetrics(db, 'opportunities');
			await request(app)
				.post('/opportunities')
				.type('application/json')
				.set(authHeader)
				.send({
					title: '🎆',
					funderShortCode: systemFunder.shortCode,
				})
				.expect(403);
			const after = await loadTableMetrics(db, 'opportunities');
			expect(before.count).toEqual(1);
			expect(after.count).toEqual(1);
		});

		it('returns 404 not found when the associated funder does not exist', async () => {
			await request(app)
				.post('/opportunities')
				.type('application/json')
				.set(authHeader)
				.send({
					title: '🎆',
					funderShortCode: 'thisFunderDoesNotExist',
				})
				.expect(404);
		});

		it('returns 400 bad request when no title sent', async () => {
			const db = getDatabase();
			const systemFunder = await loadSystemFunder(db, null);
			const result = await request(app)
				.post('/opportunities')
				.type('application/json')
				.set(authHeader)
				.send({ funderShortCode: systemFunder.shortCode })
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when no funderShortCode sent', async () => {
			const result = await request(app)
				.post('/opportunities')
				.type('application/json')
				.set(authHeader)
				.send({ title: '👎' })
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});
	});

	describe('DELETE /:opportunityId', () => {
		it('requires authentication', async () => {
			await request(app).delete('/opportunities/1').expect(401);
		});

		it('returns 400 when id is not numeric', async () => {
			const response = await request(app)
				.delete('/opportunities/not_a_valid_id')
				.set(authHeaderWithAdminRole)
				.expect(400);
			expect(response.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 404 when the opportunity does not exist', async () => {
			await request(app)
				.delete('/opportunities/9001')
				.set(authHeaderWithAdminRole)
				.expect(404);
		});

		it('returns 404 when a non-admin caller cannot view the opportunity', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);

			await request(app)
				.delete(`/opportunities/${opportunity.id}`)
				.set(authHeader)
				.expect(404);
		});

		it('returns 403 when a non-admin caller can view but lacks delete permission', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
				opportunityId: opportunity.id,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW, PermissionGrantVerb.EDIT],
			});
			const before = await loadTableMetrics(db, 'opportunities');

			await request(app)
				.delete(`/opportunities/${opportunity.id}`)
				.set(authHeader)
				.expect(403);

			const after = await loadTableMetrics(db, 'opportunities');
			expect(after.count).toEqual(before.count);
		});

		it('deletes the opportunity when a non-admin caller has delete permission', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
				opportunityId: opportunity.id,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW, PermissionGrantVerb.DELETE],
			});
			const { body: existing } = (await request(app)
				.get(`/opportunities/${opportunity.id}`)
				.set(authHeader)
				.expect(200)) as { body: unknown };
			const before = await loadTableMetrics(db, 'opportunities');

			const response = await request(app)
				.delete(`/opportunities/${opportunity.id}`)
				.set(authHeader)
				.expect(200);

			const after = await loadTableMetrics(db, 'opportunities');
			expect(response.body).toEqual(existing);
			expect(after.count).toEqual(before.count - 1);
			await request(app)
				.get(`/opportunities/${opportunity.id}`)
				.set(authHeaderWithAdminRole)
				.expect(404);
		});

		it('returns 422 and deletes nothing when the opportunity has a proposal', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity.id,
			});
			const opportunitiesBefore = await loadTableMetrics(db, 'opportunities');
			const proposalsBefore = await loadTableMetrics(db, 'proposals');

			const response = await request(app)
				.delete(`/opportunities/${opportunity.id}`)
				.set(authHeaderWithAdminRole)
				.expect(422);

			expect(response.body).toMatchObject({ name: 'DatabaseError' });
			expect((await loadTableMetrics(db, 'opportunities')).count).toEqual(
				opportunitiesBefore.count,
			);
			expect((await loadTableMetrics(db, 'proposals')).count).toEqual(
				proposalsBefore.count,
			);
		});

		it('returns 422 and deletes nothing when the opportunity has an application form', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			await createApplicationForm(db, systemUserAuthContext, {
				opportunityId: opportunity.id,
				name: null,
			});
			const opportunitiesBefore = await loadTableMetrics(db, 'opportunities');
			const applicationFormsBefore = await loadTableMetrics(
				db,
				'application_forms',
			);

			const response = await request(app)
				.delete(`/opportunities/${opportunity.id}`)
				.set(authHeaderWithAdminRole)
				.expect(422);

			expect(response.body).toMatchObject({ name: 'DatabaseError' });
			expect((await loadTableMetrics(db, 'opportunities')).count).toEqual(
				opportunitiesBefore.count,
			);
			expect((await loadTableMetrics(db, 'application_forms')).count).toEqual(
				applicationFormsBefore.count,
			);
		});
	});
});
