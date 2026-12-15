import request from 'supertest';
import { app } from '../app';
import {
	getDatabase,
	createEphemeralUserGroupAssociation,
	loadPermissionGrantBundle,
	loadSystemSource,
	loadTableMetrics,
	loadSystemUser,
	createProposalVersion,
	createApplicationForm,
	createPermissionGrant,
} from '../database';
import { loadUnifiedAuditLogBundle } from '../database/operations/unifiedAuditLogs';
import {
	expectArray,
	expectArrayContaining,
	expectObjectContaining,
	expectString,
	expectTimestamp,
} from '../test/asymettricMatchers';
import {
	createTestChangemaker,
	createTestDataProvider,
	createTestFunder,
	createTestOpportunity,
	createTestProposal,
	createTestSource,
} from '../test/factories';
import { NO_LIMIT, NO_OFFSET } from '../constants';
import {
	getAuthContext,
	getTestAuthContext,
	loadTestUser,
} from '../test/utils';
import {
	mockJwt as authHeader,
	mockJwtWithAdminRole as adminUserAuthHeader,
} from '../test/mockJwt';
import {
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	PostgresErrorCode,
	stringToKeycloakId,
} from '../types';
const agent = request.agent(app);

describe('/sources', () => {
	describe('GET /', () => {
		it('requires authentication', async () => {
			await agent.get('/sources').expect(401);
		});

		it('returns all sources for an administrator', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemSource = await loadSystemSource(db, null);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const source = await createTestSource(db, testUserAuthContext, {
				changemakerId: changemaker.id,
			});
			const response = await agent
				.get('/sources')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				entries: [
					{
						...source,
						changemaker: {
							id: changemaker.id,
							taxId: changemaker.taxId,
							name: changemaker.name,
							keycloakOrganizationId: null,
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
					},
					systemSource,
				],
				total: 2,
			});
		});

		it('returns no sources when the user has no view permission on any source', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestSource(db, testUserAuthContext);
			await agent.get('/sources').set(authHeader).expect(200, {
				entries: [],
				total: 0,
			});
		});

		it('returns only sources the user has view permission on via a direct grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const visibleSource = await createTestSource(db, testUserAuthContext);
			await createTestSource(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: visibleSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent.get('/sources').set(authHeader).expect(200);
			expect(response.body).toEqual({
				entries: [visibleSource],
				total: 1,
			});
		});

		it('returns sources the user has view permission on via an inherited changemaker grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const visibleChangemaker = await createTestChangemaker(
				db,
				testUserAuthContext,
			);
			const hiddenChangemaker = await createTestChangemaker(
				db,
				testUserAuthContext,
			);
			const visibleSource = await createTestSource(db, testUserAuthContext, {
				changemakerId: visibleChangemaker.id,
			});
			await createTestSource(db, testUserAuthContext, {
				changemakerId: hiddenChangemaker.id,
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: visibleChangemaker.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent.get('/sources').set(authHeader).expect(200);
			expect(response.body).toEqual({
				entries: [visibleSource],
				total: 1,
			});
		});

		it('returns sources the user has view permission on via an inherited funder grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const visibleFunder = await createTestFunder(db, testUserAuthContext);
			const hiddenFunder = await createTestFunder(db, testUserAuthContext);
			const visibleSource = await createTestSource(db, testUserAuthContext, {
				funderShortCode: visibleFunder.shortCode,
			});
			await createTestSource(db, testUserAuthContext, {
				funderShortCode: hiddenFunder.shortCode,
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: visibleFunder.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent.get('/sources').set(authHeader).expect(200);
			expect(response.body).toEqual({
				entries: [visibleSource],
				total: 1,
			});
		});

		it('returns sources the user has view permission on via an inherited data provider grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const visibleDataProvider = await createTestDataProvider(
				db,
				testUserAuthContext,
			);
			const hiddenDataProvider = await createTestDataProvider(
				db,
				testUserAuthContext,
			);
			const visibleSource = await createTestSource(db, testUserAuthContext, {
				dataProviderShortCode: visibleDataProvider.shortCode,
			});
			await createTestSource(db, testUserAuthContext, {
				dataProviderShortCode: hiddenDataProvider.shortCode,
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: visibleDataProvider.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent.get('/sources').set(authHeader).expect(200);
			expect(response.body).toEqual({
				entries: [visibleSource],
				total: 1,
			});
		});
	});

	describe('GET /:id', () => {
		it('requires authentication', async () => {
			await agent.get('/sources/1').expect(401);
		});

		it('returns the source to an administrator', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const source = await createTestSource(db, testUserAuthContext, {
				changemakerId: changemaker.id,
			});

			const response = await agent
				.get(`/sources/${source.id}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				...source,
				changemaker: {
					id: changemaker.id,
					taxId: changemaker.taxId,
					name: changemaker.name,
					keycloakOrganizationId: null,
					createdAt: expectTimestamp(),
					createdBy: testUser.keycloakUserId,
				},
			});
		});

		it('returns the source to a user with a direct view grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: source.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get(`/sources/${source.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(source);
		});

		it('returns the source to a user with an inherited changemaker view grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const source = await createTestSource(db, testUserAuthContext, {
				changemakerId: changemaker.id,
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get(`/sources/${source.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(source);
		});

		it('returns 400 bad request when id is a letter', async () => {
			const result = await agent.get('/sources/a').set(authHeader).expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when id is a number greater than 2^32-1', async () => {
			const result = await agent
				.get('/sources/555555555555555555555555555555')
				.set(authHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 404 when id is not found', async () => {
			await agent.get('/sources/9001').set(adminUserAuthHeader).expect(404);
		});

		it('returns 404 when the user does not have view permission on the source', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);
			await agent.get(`/sources/${source.id}`).set(authHeader).expect(404);
		});
	});

	describe('POST /', () => {
		it('requires authentication', async () => {
			await agent.post('/sources').expect(401);
		});

		it('creates and returns exactly one changemaker source for an admin user', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
					changemakerId: changemaker.id,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'sources');
			expect(before.count).toEqual(1);
			// Source response includes a shallow changemaker (no fields/fiscalSponsors)
			expect(result.body).toMatchObject({
				id: 2,
				label: 'Example Corp',
				changemakerId: changemaker.id,
				changemaker: {
					id: changemaker.id,
					taxId: changemaker.taxId,
					name: changemaker.name,
					keycloakOrganizationId: null,
					createdAt: expectTimestamp(),
				},
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(2);
		});

		it('grants the creator a manage permission on the new source', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Self-grant source',
					changemakerId: changemaker.id,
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
				undefined,
				NO_LIMIT,
				NO_OFFSET,
			);
			expect(grants.entries).toEqual(
				expectArrayContaining([
					expectObjectContaining({
						granteeType: 'user',
						granteeUserKeycloakUserId: testUser.keycloakUserId,
						contextEntityType: 'source',
						scope: ['any'],
						verbs: ['manage'],
					}),
				]),
			);
		});

		it('returns 409 conflict when label is not unique on changemaker foreign key', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createTestSource(db, testUserAuthContext, {
				label: 'Example Corp',
				changemakerId: changemaker.id,
			});
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
					changemakerId: changemaker.id,
				})
				.expect(409);
			expect(result.body).toMatchObject({
				name: 'DatabaseError',
				details: [
					{
						code: PostgresErrorCode.UNIQUE_VIOLATION,
					},
				],
			});
		});

		it('returns 409 conflict when label is not unique on data provider foreign key', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const dataProvider = await createTestDataProvider(
				db,
				testUserAuthContext,
			);
			await createTestSource(db, testUserAuthContext, {
				label: 'Example Corp',
				dataProviderShortCode: dataProvider.shortCode,
			});
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
					dataProviderShortCode: dataProvider.shortCode,
				})
				.expect(409);
			expect(result.body).toMatchObject({
				name: 'DatabaseError',
				details: [
					{
						code: PostgresErrorCode.UNIQUE_VIOLATION,
					},
				],
			});
		});

		it('returns 409 conflict when label is not unique on funder foreign key', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const funder = await createTestFunder(db, testUserAuthContext);
			await createTestSource(db, testUserAuthContext, {
				label: 'Example Corp',
				funderShortCode: funder.shortCode,
			});
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
					funderShortCode: funder.shortCode,
				})
				.expect(409);
			expect(result.body).toMatchObject({
				name: 'DatabaseError',
				details: [
					{
						code: PostgresErrorCode.UNIQUE_VIOLATION,
					},
				],
			});
		});

		it('creates and returns exactly one changemaker source for a user with create source permissions on that changemaker', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.CREATE],
			});
			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					changemakerId: changemaker.id,
				});
			expect(result.status).toEqual(201);
			const after = await loadTableMetrics(db, 'sources');
			// Source response includes a shallow changemaker (no fields/fiscalSponsors)
			expect(result.body).toMatchObject({
				id: 2,
				label: 'Example Corp',
				changemakerId: changemaker.id,
				changemaker: {
					id: changemaker.id,
					taxId: changemaker.taxId,
					name: changemaker.name,
				},
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(before.count + 1);
		});

		it('returns 403 if the user does not have create source permission on the changemaker', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.CREATE],
			});

			// Also create a userGroup permission grant with CREATE|source but an EXPIRED association
			// to verify that expired associations don't grant access
			const expiredOrgId = 'eeeeeeee-1111-2222-3333-444444444444';
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createEphemeralUserGroupAssociation(db, null, {
				userKeycloakUserId: testUser.keycloakUserId,
				userGroupKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				notAfter: new Date(Date.now() - 3600000).toISOString(), // Expired 1 hour ago
			});

			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					changemakerId: changemaker.id,
				})
				.expect(403);
			const after = await loadTableMetrics(db, 'sources');
			expect(result.body).toEqual({
				details: [{ name: 'ForbiddenError' }],
				message:
					'Authenticated user does not have permission to create a source for the specified changemaker.',
				name: 'ForbiddenError',
			});
			expect(after.count).toEqual(before.count);
		});

		it('creates and returns exactly one funder source for an admin user', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const funder = await createTestFunder(db, testUserAuthContext);
			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
					funderShortCode: funder.shortCode,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'sources');
			expect(before.count).toEqual(1);
			expect(result.body).toMatchObject({
				id: 2,
				label: 'Example Corp',
				funderShortCode: funder.shortCode,
				funder,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(2);
		});

		it('creates and returns exactly one funder source for a user with create source permissions on that funder', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const funder = await createTestFunder(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.CREATE],
			});
			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					funderShortCode: funder.shortCode,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'sources');
			expect(result.body).toMatchObject({
				id: 2,
				label: 'Example Corp',
				funderShortCode: funder.shortCode,
				funder,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(before.count + 1);
		});

		it('returns 403 if the user does not have create source permission on the funder', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const funder = await createTestFunder(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.CREATE],
			});

			// Also create a userGroup permission grant with CREATE|source but an EXPIRED association
			// to verify that expired associations don't grant access
			const expiredOrgId = 'ffffffff-1111-2222-3333-444444444444';
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createEphemeralUserGroupAssociation(db, null, {
				userKeycloakUserId: testUser.keycloakUserId,
				userGroupKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				notAfter: new Date(Date.now() - 3600000).toISOString(), // Expired 1 hour ago
			});

			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					funderShortCode: funder.shortCode,
				})
				.expect(403);
			const after = await loadTableMetrics(db, 'sources');
			expect(result.body).toEqual({
				details: [{ name: 'ForbiddenError' }],
				message:
					'Authenticated user does not have permission to create a source for the specified funder.',
				name: 'ForbiddenError',
			});
			expect(after.count).toEqual(before.count);
		});

		it('creates and returns exactly one data provider source for an admin user', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const dataProvider = await createTestDataProvider(
				db,
				testUserAuthContext,
			);
			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
					dataProviderShortCode: dataProvider.shortCode,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'sources');
			expect(before.count).toEqual(1);
			expect(result.body).toMatchObject({
				id: 2,
				label: 'Example Corp',
				dataProviderShortCode: dataProvider.shortCode,
				dataProvider,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(2);
		});

		it('creates and returns exactly one data provider source for a user with create source permissions on the data provider', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const dataProvider = await createTestDataProvider(
				db,
				testUserAuthContext,
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: dataProvider.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.CREATE],
			});
			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					dataProviderShortCode: dataProvider.shortCode,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'sources');
			expect(result.body).toMatchObject({
				id: 2,
				label: 'Example Corp',
				dataProviderShortCode: dataProvider.shortCode,
				dataProvider,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
			expect(after.count).toEqual(before.count + 1);
		});

		it('returns 403 if the user does not have create source permission on the data provider', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const dataProvider = await createTestDataProvider(
				db,
				testUserAuthContext,
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: dataProvider.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			// Also create a userGroup permission grant with CREATE|source but an EXPIRED association
			// to verify that expired associations don't grant access
			const expiredOrgId = '11111111-aaaa-bbbb-cccc-dddddddddddd';
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: dataProvider.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createEphemeralUserGroupAssociation(db, null, {
				userKeycloakUserId: testUser.keycloakUserId,
				userGroupKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
				notAfter: new Date(Date.now() - 3600000).toISOString(), // Expired 1 hour ago
			});

			const before = await loadTableMetrics(db, 'sources');
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					dataProviderShortCode: dataProvider.shortCode,
				})
				.expect(403);
			const after = await loadTableMetrics(db, 'sources');
			expect(result.body).toEqual({
				details: [{ name: 'ForbiddenError' }],
				message:
					'Authenticated user does not have permission to create a source for the specified data provider.',
				name: 'ForbiddenError',
			});
			expect(after.count).toEqual(before.count);
		});

		it('returns 404 when the specified funder does not exist', async () => {
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					funderShortCode: 'doesnotexist',
				})
				.expect(404);
			expect(result.body).toMatchObject({
				name: 'NotFoundError',
				message: expectString(),
			});
		});

		it('returns 404 when the specified data provider does not exist', async () => {
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					dataProviderShortCode: 'doesnotexist',
				})
				.expect(404);
			expect(result.body).toMatchObject({
				name: 'NotFoundError',
				message: expectString(),
			});
		});

		it('returns 404 when the specified changemaker does not exist', async () => {
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(authHeader)
				.send({
					label: 'Example Corp',
					changemakerId: 999999,
				})
				.expect(404);
			expect(result.body).toMatchObject({
				name: 'NotFoundError',
				message: expectString(),
			});
		});

		it('returns 400 bad request when no label sent', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					changemakerId: changemaker.id,
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when no related entity is sent', async () => {
			const result = await agent
				.post('/sources')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					label: 'Example Corp',
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});
	});

	describe('PATCH /:sourceId', () => {
		it('requires authentication', async () => {
			await agent.patch('/sources/1').expect(401);
		});

		it('returns 400 when id is not numeric', async () => {
			const result = await agent
				.patch('/sources/not_a_valid_id')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ label: 'Renamed Source' })
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 when the body is empty', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);

			const result = await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 when the body contains an unwritable attribute', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);
			const funder = await createTestFunder(db, testUserAuthContext);

			const result = await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ funderShortCode: funder.shortCode })
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 404 when the source does not exist', async () => {
			await agent
				.patch('/sources/9001')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ label: 'Renamed Source' })
				.expect(404);
		});

		it('updates the label for an administrator', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const adminUserAuthContext = getAuthContext(testUser, true);
			const source = await createTestSource(db, adminUserAuthContext, {
				label: 'Original Source',
			});

			const result = await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ label: 'Renamed Source' })
				.expect(200);
			expect(result.body).toEqual({
				...source,
				label: 'Renamed Source',
			});
		});

		it('returns 404 when a non-admin caller cannot view the source', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);

			await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(authHeader)
				.send({ label: 'Renamed Source' })
				.expect(404);
		});

		it('returns 403 when a non-admin caller can view but lacks edit permission', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: source.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(authHeader)
				.send({ label: 'Renamed Source' })
				.expect(403);
		});

		it('updates the label when a non-admin caller has a direct edit grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext, {
				label: 'Original Source',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: source.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW, PermissionGrantVerb.EDIT],
			});

			const result = await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(authHeader)
				.send({ label: 'Renamed Source' })
				.expect(200);
			expect(result.body).toEqual({
				...source,
				label: 'Renamed Source',
			});
		});

		it('updates the label when a non-admin caller has an inherited funder edit grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const funder = await createTestFunder(db, testUserAuthContext);
			const source = await createTestSource(db, testUserAuthContext, {
				label: 'Original Source',
				funderShortCode: funder.shortCode,
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW, PermissionGrantVerb.EDIT],
			});

			const result = await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(authHeader)
				.send({ label: 'Renamed Source' })
				.expect(200);
			expect(result.body).toEqual({
				...source,
				label: 'Renamed Source',
			});
		});

		it('returns 409 conflict when the new label is not unique for the owner', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createTestSource(db, testUserAuthContext, {
				label: 'Existing Source',
				changemakerId: changemaker.id,
			});
			const source = await createTestSource(db, testUserAuthContext, {
				label: 'Original Source',
				changemakerId: changemaker.id,
			});

			const result = await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ label: 'Existing Source' })
				.expect(409);
			expect(result.body).toMatchObject({
				name: 'DatabaseError',
				details: [
					{
						code: PostgresErrorCode.UNIQUE_VIOLATION,
					},
				],
			});
		});

		it('records the acting user in the audit log', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const source = await createTestSource(db, testUserAuthContext);

			await agent
				.patch(`/sources/${source.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ label: 'Renamed Source' })
				.expect(200);

			const auditLogs = await loadUnifiedAuditLogBundle(
				db,
				await getTestAuthContext(db),
				NO_LIMIT,
				NO_OFFSET,
			);
			expect(auditLogs.entries).toContainEqual(
				expectObjectContaining({
					operation: 'Called query sources.updateById',
					userKeycloakUserId: testUser.keycloakUserId,
					userIsAdministrator: true,
				}),
			);
		});
	});

	describe('DELETE /:sourceId', () => {
		it('requires authentication', async () => {
			await agent.delete('/sources/:sourceId').expect(401);
		});

		it('requires administrator role', async () => {
			await agent.delete('/sources/1').set(authHeader).expect(403);
		});

		it('deletes exactly one source that has no proposals associated with it', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const localSource = await createTestSource(db, testUserAuthContext);
			const before = await loadTableMetrics(db, 'sources');

			await agent
				.delete(`/sources/${localSource.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.expect(200);

			const after = await loadTableMetrics(db, 'sources');

			expect(before.count).toEqual(2);
			expect(after.count).toEqual(1);
		});

		it('Returns 422 Unprocessable Content when it tries to delete a source that is associated with a proposal', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const localSource = await createTestSource(db, testUserAuthContext);
			const opportunity = await createTestOpportunity(db, testUserAuthContext);
			const proposal = await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity.id,
			});
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);
			await createProposalVersion(db, systemUserAuthContext, {
				proposalId: proposal.id,
				applicationFormId: applicationForm.id,
				sourceId: localSource.id,
			});
			const before = await loadTableMetrics(db, 'sources');

			await agent
				.delete(`/sources/${localSource.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.expect(422);

			const after = await loadTableMetrics(db, 'sources');

			expect(before.count).toEqual(after.count);
		});
	});
});
