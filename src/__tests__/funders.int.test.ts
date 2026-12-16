import request from 'supertest';
import { app } from '../app';
import {
	getDatabase,
	loadFunder,
	loadPermissionGrantBundle,
	loadTableMetrics,
	loadSystemFunder,
	createOrUpdateFunderCollaborativeMember,
	loadSystemUser,
	createFunderCollaborativeInvitation,
	loadFunderCollaborativeMember,
	createPermissionGrant,
} from '../database';
import { NO_LIMIT, NO_OFFSET } from '../constants';
import {
	ALL_VERBS,
	getAuthContext,
	getFullPermissionsMap,
	loadTestUser,
	getTestUserKeycloakUserId,
} from '../test/utils';
import {
	expectArray,
	expectArrayContaining,
	expectObjectContaining,
	expectTimestamp,
} from '../test/asymettricMatchers';
import { createTestFunder } from '../test/factories';
import {
	mockJwt as authHeader,
	mockJwtWithAdminRole as adminUserAuthHeader,
	getMockJwtWithOrganizations,
	mockOrgId,
} from '../test/mockJwt';
import {
	FunderCollaborativeInvitationStatus,
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
} from '../types';
import type { TinyPg } from 'tinypg';
import type { AuthContext } from '../types';

const FULL_FUNDER_PERMISSIONS = getFullPermissionsMap(
	PermissionGrantEntityType.FUNDER,
);

const createTestFunders = async (
	db: TinyPg,
	authContext: AuthContext,
	{
		theFundFund,
		theFoundationFoundation,
		theFundersWhoFund,
		theFundingFathers,
		theFunnyFunders,
		theFungibleFund,
	}: {
		theFundFund: boolean;
		theFoundationFoundation: boolean;
		theFundersWhoFund: boolean;
		theFundingFathers: boolean;
		theFunnyFunders: boolean;
		theFungibleFund: boolean;
	},
) => {
	await createTestFunder(db, authContext, {
		shortCode: 'theFundFund',
		name: 'The Fund Fund',
		isCollaborative: theFundFund,
	});
	await createTestFunder(db, authContext, {
		shortCode: 'theFoundationFoundation',
		name: 'The Foundation Foundation',
		isCollaborative: theFoundationFoundation,
	});
	await createTestFunder(db, authContext, {
		shortCode: 'theFundersWhoFund',
		name: 'The Funders Who Fund',
		isCollaborative: theFundersWhoFund,
	});
	await createTestFunder(db, authContext, {
		shortCode: 'theFundingFathers',
		name: 'The Funding Fathers',
		isCollaborative: theFundingFathers,
	});
	await createTestFunder(db, authContext, {
		shortCode: 'theFunnyFunders',
		name: 'The Funny Funders',
		isCollaborative: theFunnyFunders,
	});
	await createTestFunder(db, authContext, {
		shortCode: 'theFungibleFund',
		name: 'The Fungible Fund',
		isCollaborative: theFungibleFund,
	});
};

const agent = request.agent(app);

describe('/funders', () => {
	describe('GET /', () => {
		it('requires authentication', async () => {
			await agent.get('/funders').expect(401);
		});

		it('returns all funders present in the database', async () => {
			const db = getDatabase();
			const systemFunder = await loadSystemFunder(db, null);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFoundationFoundation',
				name: 'The Foundation Foundation',
			});

			const response = await agent.get('/funders').set(authHeader).expect(200);
			expect(response.body).toEqual({
				entries: [
					{
						shortCode: 'theFoundationFoundation',
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						name: 'The Foundation Foundation',
						keycloakOrganizationId: null,
						isCollaborative: false,
						defaultTerminologySetId: null,
						permissions: {},
					},
					{
						shortCode: 'theFundFund',
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						name: 'The Fund Fund',
						keycloakOrganizationId: null,
						isCollaborative: false,
						defaultTerminologySetId: null,
						permissions: {},
					},
					systemFunder,
				],
				total: 3,
			});
		});

		it('returns a subset of funders when search is provided', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'greenFund',
				name: 'Green Environment Fund',
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'techGrants',
				name: 'Tech Innovation Grants',
			});

			const response = await agent
				.get('/funders?_content=environment')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						shortCode: 'greenFund',
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						name: 'Green Environment Fund',
						keycloakOrganizationId: null,
						isCollaborative: false,
						defaultTerminologySetId: null,
						permissions: {},
					},
				],
			});
		});

		it('returns no funders when search does not match', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'greenFund',
				name: 'Green Environment Fund',
			});

			const response = await agent
				.get('/funders?_content=xyznonexistent')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 0,
				entries: [],
			});
		});

		it('returns only collaborative funders when isCollaborative=true is provided', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'collabA',
				name: 'Collaborative A',
				isCollaborative: true,
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'collabB',
				name: 'Collaborative B',
				isCollaborative: true,
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'soloFund',
				name: 'Solo Fund',
				isCollaborative: false,
			});

			const response = await agent
				.get('/funders?isCollaborative=true')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 2,
				entries: expectArrayContaining([
					expectObjectContaining({
						shortCode: 'collabA',
						isCollaborative: true,
					}),
					expectObjectContaining({
						shortCode: 'collabB',
						isCollaborative: true,
					}),
				]),
			});
		});

		it('returns only non-collaborative funders when isCollaborative=false is provided', async () => {
			const db = getDatabase();
			const systemFunder = await loadSystemFunder(db, null);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'collabA',
				name: 'Collaborative A',
				isCollaborative: true,
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'soloFund',
				name: 'Solo Fund',
				isCollaborative: false,
			});

			const response = await agent
				.get('/funders?isCollaborative=false')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 2,
				entries: expectArrayContaining([
					expectObjectContaining({
						shortCode: 'soloFund',
						isCollaborative: false,
					}),
					expectObjectContaining({
						shortCode: systemFunder.shortCode,
						isCollaborative: false,
					}),
				]),
			});
		});

		it('combines isCollaborative and search filters', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'greenCollab',
				name: 'Green Collaborative',
				isCollaborative: true,
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'greenFund',
				name: 'Green Fund',
				isCollaborative: false,
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'climateCollab',
				name: 'Climate Collaborative',
				isCollaborative: true,
			});

			const response = await agent
				.get('/funders?isCollaborative=true&_content=green')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					expectObjectContaining({
						shortCode: 'greenCollab',
						isCollaborative: true,
					}),
				],
			});
		});

		it('returns a collaborative funder when search matches a member funder name', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const collaborative = await createTestFunder(db, testUserAuthContext, {
				shortCode: 'climateCollab',
				name: 'Climate Collaborative',
				isCollaborative: true,
			});
			const memberFunder = await createTestFunder(db, testUserAuthContext, {
				shortCode: 'solarFund',
				name: 'Solar Energy Fund',
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'unrelatedFund',
				name: 'Unrelated Fund',
			});
			await createOrUpdateFunderCollaborativeMember(db, systemUserAuthContext, {
				funderCollaborativeShortCode: collaborative.shortCode,
				memberFunderShortCode: memberFunder.shortCode,
			});

			const response = await agent
				.get('/funders?_content=solar')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 2,
				entries: expectArrayContaining([
					expectObjectContaining({
						shortCode: 'solarFund',
						name: 'Solar Energy Fund',
					}),
					expectObjectContaining({
						shortCode: 'climateCollab',
						name: 'Climate Collaborative',
					}),
				]),
			});
		});
	});

	describe('GET /:shortCode', () => {
		it('requires authentication', async () => {
			await agent.get('/funders/foo').expect(401);
		});

		it('returns exactly one funder selected by short code', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFoundationFoundation',
				name: 'The Foundation Foundation',
				keycloakOrganizationId: '0de87edc-be40-11ef-8249-0312f1b87538',
			});

			const response = await agent
				.get(`/funders/theFoundationFoundation`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toStrictEqual({
				shortCode: 'theFoundationFoundation',
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				name: 'The Foundation Foundation',
				keycloakOrganizationId: '0de87edc-be40-11ef-8249-0312f1b87538',
				isCollaborative: false,
				defaultTerminologySetId: null,
				permissions: {},
			});
		});

		it('returns 404 when short code is not found', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFoundationFoundation',
				name: 'The Foundation Foundation',
			});
			await agent.get('/funders/foo').set(authHeader).expect(404);
		});

		it('resolves the permissions of a direct user grant', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(authHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				shortCode: 'theFundFund',
				permissions: {
					funder: [PermissionGrantVerb.VIEW],
				},
			});
		});

		it('resolves user group permissions only for tokens that name the user group', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const grantedOrganizationId = 'a5e9dbe6-7d9c-4f4c-9e99-ad4d7ab16f55';
			const otherOrganizationId = 'b6fae0f7-8ead-405d-8faa-be5e8bc27066';
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: grantedOrganizationId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const grantedOrganizationAuthHeader = getMockJwtWithOrganizations([
				grantedOrganizationId,
			]);
			const otherOrganizationAuthHeader = getMockJwtWithOrganizations([
				otherOrganizationId,
			]);

			const grantedResponse = await agent
				.get('/funders/theFundFund')
				.set(grantedOrganizationAuthHeader)
				.expect(200);
			const otherResponse = await agent
				.get('/funders/theFundFund')
				.set(otherOrganizationAuthHeader)
				.expect(200);
			const grantedAgainResponse = await agent
				.get('/funders/theFundFund')
				.set(grantedOrganizationAuthHeader)
				.expect(200);

			expect(grantedResponse.body).toMatchObject({
				permissions: { funder: [PermissionGrantVerb.VIEW] },
			});
			expect(otherResponse.body).toEqual(
				expectObjectContaining({ permissions: {} }),
			);
			expect(grantedAgainResponse.body).toMatchObject({
				permissions: { funder: [PermissionGrantVerb.VIEW] },
			});
		});

		it('resolves no user group permissions for a token without organizations', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const grantedOrganizationId = 'c7a1f108-9fbe-416e-9abb-cf6f9cd38177';
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: grantedOrganizationId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await agent
				.get('/funders/theFundFund')
				.set(getMockJwtWithOrganizations([grantedOrganizationId]))
				.expect(200);

			const response = await agent
				.get('/funders/theFundFund')
				.set(getMockJwtWithOrganizations([]))
				.expect(200);

			expect(response.body).toEqual(
				expectObjectContaining({ permissions: {} }),
			);
		});

		it('resolves direct user permissions for tokens naming any user group', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const firstResponse = await agent
				.get('/funders/theFundFund')
				.set(
					getMockJwtWithOrganizations(['d8b2a219-a0cf-427f-8bcc-d0a0ade49288']),
				)
				.expect(200);
			const secondResponse = await agent
				.get('/funders/theFundFund')
				.set(
					getMockJwtWithOrganizations(['e9c3b32a-b1d0-4380-9cdd-e1b1bef5a399']),
				)
				.expect(200);

			expect(firstResponse.body).toMatchObject({
				permissions: { funder: [PermissionGrantVerb.VIEW] },
			});
			expect(secondResponse.body).toMatchObject({
				permissions: { funder: [PermissionGrantVerb.VIEW] },
			});
		});

		it('expands a manage verb to every verb in resolved permissions', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(authHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				permissions: {
					funder: ALL_VERBS,
				},
			});
		});

		it('expands an any scope to every native scope in resolved permissions', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(authHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				permissions: getFullPermissionsMap(PermissionGrantEntityType.FUNDER, [
					PermissionGrantVerb.VIEW,
				]),
			});
		});

		it('resolves permissions granted via user group membership', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: mockOrgId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.EDIT],
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(authHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				permissions: {
					funder: [PermissionGrantVerb.EDIT],
				},
			});
		});

		it('resolves permissions granted to all authenticated users', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.AUTHENTICATED_USERS,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(authHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				permissions: {
					funder: [PermissionGrantVerb.VIEW],
				},
			});
		});

		it('excludes scopes restricted by grant conditions from resolved permissions', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [
					PermissionGrantEntityType.FUNDER,
					PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
				],
				verbs: [PermissionGrantVerb.VIEW],
				conditions: {
					[PermissionGrantEntityType.PROPOSAL_FIELD_VALUE]: {
						property: 'baseFieldCategory',
						operator: 'in',
						value: ['project'],
					},
				},
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({
					permissions: {
						funder: [PermissionGrantVerb.VIEW],
					},
				}),
			);
		});

		it('resolves every verb at every native scope for administrators', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
			});

			const response = await agent
				.get('/funders/theFundFund')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				permissions: FULL_FUNDER_PERMISSIONS,
			});
		});
	});

	describe('PUT /:shortCode', () => {
		it('requires authentication', async () => {
			await agent.put('/funders/foo').expect(401);
		});

		it('requires administrator role', async () => {
			await agent.put('/funders/foo').set(authHeader).expect(403);
		});

		it('creates and returns exactly one funder', async () => {
			const db = getDatabase();
			const before = await loadTableMetrics(db, 'funders');
			const result = await agent
				.put('/funders/firework')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: '🎆', isCollaborative: false })
				.expect(201);
			const after = await loadTableMetrics(db, 'funders');
			expect(result.body).toMatchObject({
				shortCode: 'firework',
				name: '🎆',
				createdAt: expectTimestamp(),
				createdBy: getTestUserKeycloakUserId(),
				isCollaborative: false,
			});
			expect(after.count).toEqual(before.count + 1);
		});

		it('allows all alphanumeric, _, and - in the short name', async () => {
			await agent
				.put('/funders/Firework_-foo42')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: '🎆', isCollaborative: false })
				.expect(201);
		});

		it('updates an existing funder and no others', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'firework',
				name: 'boring text-based firework',
			});
			const anotherFunderBefore = await createTestFunder(
				db,
				testUserAuthContext,
				{
					shortCode: 'anotherFirework',
					name: 'another boring text based firework',
				},
			);
			const before = await loadTableMetrics(db, 'data_providers');
			const result = await agent
				.put('/funders/firework')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: '🎆', isCollaborative: false })
				.expect(200);
			const after = await loadTableMetrics(db, 'data_providers');
			const anotherFunderAfter = await loadFunder(db, null, 'anotherFirework');
			expect(result.body).toStrictEqual({
				shortCode: 'firework',
				name: '🎆',
				keycloakOrganizationId: null,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				isCollaborative: false,
				defaultTerminologySetId: null,
				permissions: FULL_FUNDER_PERMISSIONS,
			});
			expect(after.count).toEqual(before.count);
			expect(anotherFunderAfter).toEqual(anotherFunderBefore);
		});

		it('returns 201 on first PUT and 200 on subsequent PUT to the same shortCode', async () => {
			await agent
				.put('/funders/repeatable')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: 'first', isCollaborative: false })
				.expect(201);
			const second = await agent
				.put('/funders/repeatable')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: 'second', isCollaborative: false })
				.expect(200);
			expect(second.body).toMatchObject({
				shortCode: 'repeatable',
				name: 'second',
			});
		});

		it('grants the creator a manage permission on the new funder', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			await agent
				.put('/funders/self_grant_funder')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: 'Self-grant Funder', isCollaborative: false })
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
						granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
						contextEntityType: 'funder',
						funderShortCode: 'self_grant_funder',
						scope: ['any'],
						verbs: ['manage'],
					}),
				]),
			);
		});

		it('does not grant a permission when the PUT updates an existing funder', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'existing_funder',
			});
			const before = await loadPermissionGrantBundle(
				db,
				systemUserAuthContext,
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
			await agent
				.put('/funders/existing_funder')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: 'Renamed', isCollaborative: false })
				.expect(200);
			const after = await loadPermissionGrantBundle(
				db,
				systemUserAuthContext,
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
			expect(after.total).toEqual(before.total);
		});

		it('returns 400 bad request when no name is sent', async () => {
			const result = await agent
				.put('/funders/firework')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ noTitleHere: '👎' })
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when disallowed characters are included', async () => {
			const db = getDatabase();
			const before = await loadTableMetrics(db, 'funders');
			await agent
				.put('/funders/my funder')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ name: '🎆' })
				.expect(400);
			const after = await loadTableMetrics(db, 'funders');
			expect(after.count).toEqual(before.count);
		});
	});
	describe('/funders/:funderShortCode/members', () => {
		describe('GET /', () => {
			it('requires authentication', async () => {
				await agent.get('/funders/foo/members').expect(401);
			});

			it('throws a 400 error if the funder short code is invalid', async () => {
				await agent
					.get('/funders/!!!!!!!/members')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('returns 404 when the funder does not exist', async () => {
				await agent
					.get('/funders/theFundFund/members')
					.set(authHeader)
					.expect(404);
			});

			it('returns all members of a collaborative funder', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});

				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFoundationFoundation',
				});
				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFundersWhoFund',
				});
				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFundingFathers',
				});
				const response = await agent
					.get('/funders/theFundFund/members')
					.set(authHeader)
					.expect(200);
				expect(response.body).toEqual({
					entries: [
						{
							funderCollaborativeShortCode: 'theFundFund',
							memberFunderShortCode: 'theFundingFathers',
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
						{
							funderCollaborativeShortCode: 'theFundFund',
							memberFunderShortCode: 'theFundersWhoFund',
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
						{
							funderCollaborativeShortCode: 'theFundFund',
							memberFunderShortCode: 'theFoundationFoundation',
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
					],
					total: 3,
				});
			});
		});

		describe('GET /funders/:funderShortCode/members/:memberFunderShortCode', () => {
			it('requires authentication', async () => {
				await agent
					.get('/funders/theFundFund/members/theFoundationFoundation')
					.expect(401);
			});

			it('throws a 400 error if the funder short code is invalid', async () => {
				await agent
					.get('/funders/!!!!!!!/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('throws a 400 error if the member funder short code is invalid', async () => {
				await agent
					.get('/funders/theFundFund/members/!!!!!!!')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('returns 404 when the funder does not exist', async () => {
				await agent
					.get('/funders/theFundFund/members/theFoundationFoundation')
					.set(authHeader)
					.expect(404);
			});

			it('returns exactly one funder collaborative member selected by short code', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});
				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFoundationFoundation',
				});

				const response = await agent
					.get('/funders/theFundFund/members/theFoundationFoundation')
					.set(authHeader)
					.expect(200);

				expect(response.body).toMatchObject({
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFoundationFoundation',
					createdAt: expectTimestamp(),
					createdBy: testUser.keycloakUserId,
				});
			});
			it('throws a 404 when the funder collaborative member does not exist', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});
				const response = await agent
					.get('/funders/theFundFund/members/theFoundationFoundation')
					.set(authHeader)
					.expect(404);
				expect(response.body).toMatchObject({
					name: 'NotFoundError',
					details: expectArray(),
				});
			});
		});
		describe('POST /funders/:funderShortCode/members/:memberFunderShortCode', () => {
			it('requires authentication', async () => {
				await agent
					.post('/funders/theFundFund/members/theFoundationFoundation')
					.expect(401);
			});

			it('requires administrator role', async () => {
				await agent
					.post('/funders/theFundFund/members/theFoundationFoundation')
					.set(authHeader)
					.expect(403);
			});

			it('throws a 400 error if the funder short code is invalid', async () => {
				await agent
					.post('/funders/!!!!!!!/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('throws a 400 error if the member funder short code is invalid', async () => {
				await agent
					.post('/funders/theFundFund/members/!!!!!!!')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('creates and returns exactly one funder collaborative member', async () => {
				const db = getDatabase();
				const adminUser = await loadTestUser(db);
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});
				const response = await agent
					.post('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(201);
				expect(response.body).toMatchObject({
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFoundationFoundation',
					createdAt: expectTimestamp(),
					createdBy: adminUser.keycloakUserId,
				});
			});

			it('returns 201 on first POST and 200 on subsequent POST for the same member', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});
				await agent
					.post('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(201);
				await agent
					.post('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(200);
			});

			it('returns 400 when the funder is not collaborative', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: false,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});
				const response = await agent
					.post('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(400);
				expect(response.body).toMatchObject({
					name: 'DatabaseError',
					details: expectArray(),
				});
			});
		});

		describe('DELETE /funders/:funderShortCode/members/:memberFunderShortCode', () => {
			it('requires authentication', async () => {
				await agent
					.delete('/funders/theFundFund/members/theFoundationFoundation')
					.expect(401);
			});

			it('requires administrator role', async () => {
				await agent
					.delete('/funders/theFundFund/members/theFoundationFoundation')
					.set(authHeader)
					.expect(403);
			});

			it('throws a 400 error if the funder short code is invalid', async () => {
				await agent
					.delete('/funders/!!!!!!!/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('throws a 400 error if the member funder short code is invalid', async () => {
				await agent
					.delete('/funders/theFundFund/members/!!!!!!!')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('deletes and returns exactly one funder collaborative member', async () => {
				const db = getDatabase();
				const adminUser = await loadTestUser(db);
				const adminUserAuthContext = getAuthContext(adminUser);
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});

				await createOrUpdateFunderCollaborativeMember(
					db,
					adminUserAuthContext,
					{
						funderCollaborativeShortCode: 'theFundFund',
						memberFunderShortCode: 'theFoundationFoundation',
					},
				);
				const response = await agent
					.delete('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(200);
				expect(response.body).toMatchObject({
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFoundationFoundation',
					createdAt: expectTimestamp(),
					createdBy: adminUser.keycloakUserId,
				});
				const getResponse = await agent
					.get('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(404);
				expect(getResponse.body).toMatchObject({
					name: 'NotFoundError',
					details: expectArray(),
				});
			});
			it('throws a 404 when the funder collaborative member does not exist', async () => {
				const response = await agent
					.delete('/funders/theFundFund/members/theFoundationFoundation')
					.set(adminUserAuthHeader)
					.expect(404);
				expect(response.body).toMatchObject({
					name: 'NotFoundError',
					details: expectArray(),
				});
			});
		});
	});
	describe('/funders/:funderShortCode/collaboratives', () => {
		describe('GET /', () => {
			it('requires authentication', async () => {
				await agent.get('/funders/foo/collaboratives').expect(401);
			});

			it('throws a 400 error if the funder short code is invalid', async () => {
				await agent
					.get('/funders/!!!!!!!/collaboratives')
					.set(adminUserAuthHeader)
					.expect(400);
			});

			it('returns 404 when the funder does not exist', async () => {
				await agent
					.get('/funders/theFoundationFoundation/collaboratives')
					.set(authHeader)
					.expect(404);
			});

			it('returns all collaboratives that a funder is a member of', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: true,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});

				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFundersWhoFund',
				});
				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFoundationFoundation',
					memberFunderShortCode: 'theFundersWhoFund',
				});
				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFundingFathers',
				});
				const response = await agent
					.get('/funders/theFundersWhoFund/collaboratives')
					.set(adminUserAuthHeader)
					.expect(200);
				expect(response.body).toEqual({
					entries: [
						{
							funderCollaborativeShortCode: 'theFoundationFoundation',
							memberFunderShortCode: 'theFundersWhoFund',
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
						{
							funderCollaborativeShortCode: 'theFundFund',
							memberFunderShortCode: 'theFundersWhoFund',
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
					],
					total: 2,
				});
			});

			it('returns collaboratives to an authenticated user without any permission on the funder', async () => {
				const db = getDatabase();
				const testUser = await loadTestUser(db);
				const testUserAuthContext = getAuthContext(testUser);
				await createTestFunders(db, testUserAuthContext, {
					theFundFund: true,
					theFoundationFoundation: false,
					theFundersWhoFund: false,
					theFundingFathers: false,
					theFunnyFunders: false,
					theFungibleFund: false,
				});
				await createOrUpdateFunderCollaborativeMember(db, testUserAuthContext, {
					funderCollaborativeShortCode: 'theFundFund',
					memberFunderShortCode: 'theFoundationFoundation',
				});

				const response = await agent
					.get('/funders/theFoundationFoundation/collaboratives')
					.set(authHeader)
					.expect(200);
				expect(response.body).toEqual({
					entries: [
						{
							funderCollaborativeShortCode: 'theFundFund',
							memberFunderShortCode: 'theFoundationFoundation',
							createdAt: expectTimestamp(),
							createdBy: testUser.keycloakUserId,
						},
					],
					total: 1,
				});
			});
		});
	});
	describe('POST /:shortCode/invitations/sent/:invitedFunderShortCode', () => {
		it('requires authentication', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunders(db, testUserAuthContext, {
				theFundFund: true,
				theFoundationFoundation: false,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: false,
			});
			await agent
				.post('/funders/theFundFund/invitations/sent/theFoundationFoundation')
				.expect(401);
		});

		it('throws a 400 error if the funder collaborative short code is invalid', async () => {
			await agent
				.post('/funders/!!!!!!!/invitations/sent/theFoundationFoundation')
				.set(adminUserAuthHeader)
				.expect(400);
		});
		it('throws a 400 error if the invited funder short code is invalid', async () => {
			await agent
				.post('/funders/theFundFund/invitations/sent/!!!!!!!')
				.set(adminUserAuthHeader)
				.expect(400);
		});

		it('requires MANAGE permission on the funder', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
				isCollaborative: true,
			});
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFoundationFoundation',
				name: 'The Foundation Foundation',
			});

			const result = await agent
				.post('/funders/theFundFund/invitations/sent/theFoundationFoundation')
				.type('application/json')
				.send({})
				.set(authHeader)
				.expect(403);

			expect(result.body).toMatchObject({
				message:
					'Authenticated user does not have permission to perform this action.',
				details: expectArray(),
			});
		});

		it('requires MANAGE permission through a token that names the granted user group', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const grantedOrganizationId = 'e3c7b9c4-5b7a-4d2a-9c77-8b2b5e9f4d33';
			const otherOrganizationId = 'f4d8cad5-6c8b-4e3b-8d88-9c3c6fa05e44';
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFundFund',
				isCollaborative: true,
			});
			await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'theFoundationFoundation',
				isCollaborative: false,
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: grantedOrganizationId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const grantedOrganizationAuthHeader = getMockJwtWithOrganizations([
				grantedOrganizationId,
			]);
			const otherOrganizationAuthHeader = getMockJwtWithOrganizations([
				otherOrganizationId,
			]);
			const invitationPath =
				'/funders/theFundFund/invitations/sent/theFoundationFoundation';

			await agent
				.post(invitationPath)
				.type('application/json')
				.send({})
				.set(grantedOrganizationAuthHeader)
				.expect(201);
			await agent
				.post(invitationPath)
				.type('application/json')
				.send({})
				.set(otherOrganizationAuthHeader)
				.expect(403);
			await agent
				.post(invitationPath)
				.type('application/json')
				.send({})
				.set(grantedOrganizationAuthHeader)
				.expect(200);
		});

		it('creates an invitation to a non-collaborative funder from a collaborative funder, and returns it', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			await createTestFunders(db, testUserAuthContext, {
				theFundFund: false,
				theFoundationFoundation: true,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: false,
			});

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFoundationFoundation',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const result = await agent
				.post('/funders/theFoundationFoundation/invitations/sent/theFundFund')
				.type('application/json')
				.send({})
				.set(authHeader)
				.expect(201);
			expect(result.body).toMatchObject({
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
				createdAt: expectTimestamp(),
			});
		});
		it('returns 201 on first invitation and 200 on a subsequent re-invitation', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunders(db, testUserAuthContext, {
				theFundFund: true,
				theFoundationFoundation: false,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: false,
			});
			await agent
				.post('/funders/theFundFund/invitations/sent/theFoundationFoundation')
				.type('application/json')
				.send({})
				.set(adminUserAuthHeader)
				.expect(201);
			await agent
				.post('/funders/theFundFund/invitations/sent/theFoundationFoundation')
				.type('application/json')
				.send({})
				.set(adminUserAuthHeader)
				.expect(200);
		});
		it('returns a 400 error when the source funder is not collaborative', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunders(db, testUserAuthContext, {
				theFundFund: false,
				theFoundationFoundation: false,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: false,
			});
			const result = await agent
				.post('/funders/theFundFund/invitations/sent/theFoundationFoundation')
				.type('application/json')
				.send({})
				.set(adminUserAuthHeader)
				.expect(400);

			expect(result.body).toMatchObject({
				message: 'A constraint was violated.',
				details: expectArray(),
			});
		});
		it('returns a 400 bad request error when the invited funder is collaborative', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunders(db, testUserAuthContext, {
				theFundFund: true,
				theFoundationFoundation: true,
				theFundersWhoFund: false,
				theFundingFathers: true,
				theFunnyFunders: false,
				theFungibleFund: false,
			});
			const result = await agent
				.post('/funders/theFundFund/invitations/sent/theFoundationFoundation')
				.type('application/json')
				.send({})
				.set(adminUserAuthHeader)
				.expect(400);

			expect(result.body).toMatchObject({
				message: 'A constraint was violated.',
				details: expectArray(),
			});
		});
	});

	describe('GET /:shortCode/invitations/sent', () => {
		it('requires authentication', async () => {
			await agent.get('/funders/foo/invitations/sent').expect(401);
		});

		it('throws a 400 error if the funder short code is invalid', async () => {
			await agent
				.get('/funders/!!!!!!!/invitations/sent')
				.set(adminUserAuthHeader)
				.expect(400);
		});

		it('requires MANAGE permission on the funder', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
				isCollaborative: true,
			});

			const result = await agent
				.get('/funders/theFundFund/invitations/sent')
				.type('application/json')
				.set(authHeader)
				.expect(403);

			expect(result.body).toMatchObject({
				message:
					'Authenticated user does not have permission to perform this action.',
				details: expectArray(),
			});
		});

		it('returns all (and only) invitations sent by the funder when the user has MANAGE permission on the funder', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunders(db, testUserAuthContext, {
				theFundFund: true,
				theFoundationFoundation: true,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: false,
			});

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFundFund',
				invitedFunderShortCode: 'theFundingFathers',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});
			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFunnyFunders',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});
			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFundFund',
				invitedFunderShortCode: 'theFunnyFunders',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});

			const result = await agent
				.get('/funders/theFundFund/invitations/sent')
				.type('application/json')
				.set(authHeader)
				.expect(200);

			expect(result.body).toMatchObject({
				entries: [
					{
						funderCollaborativeShortCode: 'theFundFund',
						invitedFunderShortCode: 'theFunnyFunders',
						invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
						createdAt: expectTimestamp(),
					},
					{
						funderCollaborativeShortCode: 'theFundFund',
						invitedFunderShortCode: 'theFundingFathers',
						invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
						createdAt: expectTimestamp(),
					},
				],
				total: 2,
			});
		});
	});

	describe('GET /:shortCode/invitations/received', () => {
		it('requires authentication', async () => {
			await agent.get('/funders/foo/invitations/received').expect(401);
		});

		it('throws a 400 error if the funder short code is invalid', async () => {
			await agent
				.get('/funders/!!!!!!!/invitations/received')
				.set(adminUserAuthHeader)
				.expect(400);
		});

		it('requires MANAGE permission on the funder', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
				isCollaborative: true,
			});

			const result = await agent
				.get('/funders/theFundFund/invitations/received')
				.type('application/json')
				.set(authHeader)
				.expect(403);

			expect(result.body).toMatchObject({
				message:
					'Authenticated user does not have permission to perform this action.',
				details: expectArray(),
			});
		});

		it('returns all (and only) invitations received by the funder when the user has MANAGE permission on the funder', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);

			await createTestFunders(db, testUserAuthContext, {
				theFundFund: false,
				theFoundationFoundation: true,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: true,
			});

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});

			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFunnyFunders',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});

			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFungibleFund',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});

			const result = await agent
				.get('/funders/theFundFund/invitations/received')
				.type('application/json')
				.set(authHeader)
				.expect(200);

			expect(result.body).toMatchObject({
				entries: [
					{
						funderCollaborativeShortCode: 'theFungibleFund',
						invitedFunderShortCode: 'theFundFund',
						invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
						createdAt: expectTimestamp(),
					},
					{
						funderCollaborativeShortCode: 'theFoundationFoundation',
						invitedFunderShortCode: 'theFundFund',
						invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
						createdAt: expectTimestamp(),
					},
				],
				total: 2,
			});
		});
	});
	describe('PATCH /:shortCode/invitations/received/:invitationShortCode', () => {
		it('requires authentication', async () => {
			await agent.patch('/funders/foo/invitations/received/bar').expect(401);
		});

		it('throws a 400 error if the funder short code is invalid', async () => {
			await agent
				.patch('/funders/!!!!!!!/invitations/received/theFoundationFoundation')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					invitationStatus: FunderCollaborativeInvitationStatus.ACCEPTED,
				})
				.expect(400);
		});

		it('throws a 400 error if the invited funder short code is invalid', async () => {
			await agent
				.patch('/funders/theFundFund/invitations/received/!!!!!!!')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					invitationStatus: FunderCollaborativeInvitationStatus.ACCEPTED,
				})
				.expect(400);
		});

		it('requires MANAGE permission on the invited funder', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createTestFunder(db, testUserAuthContext, {
				shortCode: 'theFundFund',
				name: 'The Fund Fund',
				isCollaborative: true,
			});

			await agent
				.patch('/funders/theFundFund/invitations/received/bar')
				.type('application/json')
				.set(authHeader)
				.expect(403);
		});

		it('successfully updates the invitation status to accepted, and creates a funder collaborative member', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);

			await createTestFunders(db, testUserAuthContext, {
				theFundFund: false,
				theFoundationFoundation: true,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: false,
			});

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});

			const result = await agent
				.patch(
					'/funders/theFundFund/invitations/received/theFoundationFoundation',
				)
				.type('application/json')
				.send({
					invitationStatus: FunderCollaborativeInvitationStatus.ACCEPTED,
				})
				.set(authHeader)
				.expect(200);

			expect(result.body).toMatchObject({
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.ACCEPTED,
				createdAt: expectTimestamp(),
			});

			const generatedFunderCollaborativeMember =
				await loadFunderCollaborativeMember(
					db,
					null,
					'theFoundationFoundation',
					'theFundFund',
				);

			expect(generatedFunderCollaborativeMember).toMatchObject({
				funderCollaborativeShortCode: 'theFoundationFoundation',
				memberFunderShortCode: 'theFundFund',
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
			});
		});
		it('successfully updates the invitation status to rejected, and does not create a funder collaborative member', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);

			await createTestFunders(db, testUserAuthContext, {
				theFundFund: false,
				theFoundationFoundation: true,
				theFundersWhoFund: false,
				theFundingFathers: false,
				theFunnyFunders: false,
				theFungibleFund: true,
			});

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: 'theFundFund',
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			await createOrUpdateFunderCollaborativeMember(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFoundationFoundation',
				memberFunderShortCode: 'theFundingFathers',
			});

			await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
			});

			const result = await agent
				.patch(
					'/funders/theFundFund/invitations/received/theFoundationFoundation',
				)
				.type('application/json')
				.send({
					invitationStatus: FunderCollaborativeInvitationStatus.REJECTED,
				})
				.set(authHeader)
				.expect(200);

			expect(result.body).toMatchObject({
				funderCollaborativeShortCode: 'theFoundationFoundation',
				invitedFunderShortCode: 'theFundFund',
				invitationStatus: FunderCollaborativeInvitationStatus.REJECTED,
				createdAt: expectTimestamp(),
			});

			const tableMetrics = await loadTableMetrics(
				db,
				'funder_collaborative_invitations',
			);
			expect(tableMetrics.count).toEqual(1);
		});
	});
	it('throws a 400 error if the invitation status is updated after it has been accepted', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);

		await createTestFunders(db, testUserAuthContext, {
			theFundFund: false,
			theFoundationFoundation: true,
			theFundersWhoFund: false,
			theFundingFathers: false,
			theFunnyFunders: false,
			theFungibleFund: true,
		});

		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.FUNDER,
			funderShortCode: 'theFundFund',
			scope: [PermissionGrantEntityType.FUNDER],
			verbs: [PermissionGrantVerb.MANAGE],
		});

		await createOrUpdateFunderCollaborativeMember(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			memberFunderShortCode: 'theFundingFathers',
		});

		await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			invitedFunderShortCode: 'theFundFund',
			invitationStatus: FunderCollaborativeInvitationStatus.ACCEPTED,
		});

		const result = await agent
			.patch(
				'/funders/theFundFund/invitations/received/theFoundationFoundation',
			)
			.type('application/json')
			.send({
				invitationStatus: FunderCollaborativeInvitationStatus.REJECTED,
			})
			.set(authHeader)
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'DatabaseError',
			details: expectArray(),
		});
	});
	it('throws a 400 error if the invitation status is updated after it has rejected', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);

		await createTestFunders(db, testUserAuthContext, {
			theFundFund: false,
			theFoundationFoundation: true,
			theFundersWhoFund: false,
			theFundingFathers: false,
			theFunnyFunders: false,
			theFungibleFund: true,
		});

		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.FUNDER,
			funderShortCode: 'theFundFund',
			scope: [PermissionGrantEntityType.FUNDER],
			verbs: [PermissionGrantVerb.MANAGE],
		});

		await createOrUpdateFunderCollaborativeMember(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			memberFunderShortCode: 'theFundingFathers',
		});

		await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			invitedFunderShortCode: 'theFundFund',
			invitationStatus: FunderCollaborativeInvitationStatus.REJECTED,
		});

		const result = await agent
			.patch(
				'/funders/theFundFund/invitations/received/theFoundationFoundation',
			)
			.type('application/json')
			.send({
				invitationStatus: FunderCollaborativeInvitationStatus.ACCEPTED,
			})
			.set(authHeader)
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'DatabaseError',
			details: expectArray(),
		});
	});
	it('throws a 400 error if the invitation status is updated to an invalid value', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);

		await createTestFunders(db, testUserAuthContext, {
			theFundFund: false,
			theFoundationFoundation: true,
			theFundersWhoFund: false,
			theFundingFathers: false,
			theFunnyFunders: false,
			theFungibleFund: true,
		});

		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.FUNDER,
			funderShortCode: 'theFundFund',
			scope: [PermissionGrantEntityType.FUNDER],
			verbs: [PermissionGrantVerb.MANAGE],
		});

		await createOrUpdateFunderCollaborativeMember(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			memberFunderShortCode: 'theFundingFathers',
		});

		await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			invitedFunderShortCode: 'theFundFund',
			invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
		});

		const result = await agent
			.patch(
				'/funders/theFundFund/invitations/received/theFoundationFoundation',
			)
			.type('application/json')
			.send({
				invitationStatus: 'invalid status',
			})
			.set(authHeader)
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'InputValidationError',
			details: expectArray(),
		});
	});

	it('throws a 400 error if the invitation status is set to null', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);

		await createTestFunders(db, testUserAuthContext, {
			theFundFund: false,
			theFoundationFoundation: true,
			theFundersWhoFund: false,
			theFundingFathers: false,
			theFunnyFunders: false,
			theFungibleFund: true,
		});

		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.FUNDER,
			funderShortCode: 'theFundFund',
			scope: [PermissionGrantEntityType.FUNDER],
			verbs: [PermissionGrantVerb.MANAGE],
		});

		await createFunderCollaborativeInvitation(db, systemUserAuthContext, {
			funderCollaborativeShortCode: 'theFoundationFoundation',
			invitedFunderShortCode: 'theFundFund',
			invitationStatus: FunderCollaborativeInvitationStatus.PENDING,
		});

		const result = await agent
			.patch(
				'/funders/theFundFund/invitations/received/theFoundationFoundation',
			)
			.type('application/json')
			.send({
				invitationStatus: null,
			})
			.set(authHeader)
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'InputValidationError',
			details: expectArray(),
		});
	});
});
