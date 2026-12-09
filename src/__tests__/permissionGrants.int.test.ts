import request from 'supertest';
import { app } from '../app';
import { MS_PER_SECOND, SECONDS_PER_HOUR } from '../constants';
import {
	createApplicationForm,
	createPermissionGrant,
	getDatabase,
	hasApplicationFormPermission,
	hasChangemakerPermission,
	hasDataProviderPermission,
	hasFunderPermission,
	hasOpportunityPermission,
	hasProposalPermission,
	hasSourcePermission,
	loadTableMetrics,
	removeSource,
} from '../database';
import {
	expectTimestamp,
	expectArray,
	expectNumber,
} from '../test/asymettricMatchers';
import {
	createTestChangemaker,
	createTestDataProvider,
	createTestEphemeralAuthContext,
	createTestFunder,
	createTestOpportunity,
	createTestPermissionGrant,
	createTestProposal,
	createTestSource,
	createTestUser,
} from '../test/factories';
import {
	mockJwt as authHeader,
	mockJwtWithAdminRole as adminUserAuthHeader,
} from '../test/mockJwt';
import {
	getAuthContext,
	getTestAuthContext,
	getTestUserKeycloakUserId,
	loadTestUser,
} from '../test/utils';
import {
	nonNullKeycloakIdToString,
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	stringToKeycloakId,
} from '../types';
const agent = request.agent(app);

const testUserKeycloakUserId = nonNullKeycloakIdToString(
	getTestUserKeycloakUserId(),
);

describe('/permissionGrants', () => {
	describe('GET /', () => {
		it('requires authentication', async () => {
			await agent.get('/permissionGrants').expect(401);
		});

		it('returns an empty list for a non-admin without any manage permissions', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get('/permissionGrants')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				entries: [],
				total: 0,
			});
		});

		it('returns only grants whose context entity the non-admin can manage', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const manageableChangemaker = await createTestChangemaker(
				db,
				authContext,
			);
			const unmanageableChangemaker = await createTestChangemaker(
				db,
				authContext,
			);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: manageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const visibleGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: manageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: unmanageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/permissionGrants')
				.set(authHeader)
				.expect(200);

			expect(response.body).toMatchObject({
				total: 2,
				entries: [
					expect.objectContaining({
						id: visibleGrant.id,
						changemakerId: manageableChangemaker.id,
					}),
					expect.objectContaining({
						changemakerId: manageableChangemaker.id,
						verbs: ['manage'],
					}),
				],
			});
		});

		it('returns an empty list when no permission grants exist', async () => {
			const response = await agent
				.get('/permissionGrants')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				entries: [],
				total: 0,
			});
		});

		it('returns all permission grants for an admin user', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);
			const expectedCreatedByUser = await loadTestUser(db);

			const response = await agent
				.get('/permissionGrants')
				.set(adminUserAuthHeader)
				.expect(200);

			expect(response.body).toMatchObject({
				entries: [
					{
						id: permissionGrant.id,
						granteeType: 'user',
						granteeUserKeycloakUserId: testUserKeycloakUserId,
						granteeKeycloakOrganizationId: null,
						contextEntityType: 'changemaker',
						changemakerId: expectNumber(),
						scope: ['changemaker'],
						verbs: ['view'],
						createdBy: testUserKeycloakUserId,
						createdByUser: expectedCreatedByUser,
						createdAt: expectTimestamp(),
					},
				],
				total: 1,
			});
		});

		it('supports pagination', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			await createTestPermissionGrant(db, authContext);
			const funder = await createTestFunder(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.EDIT],
			});

			await agent
				.get('/permissionGrants?_page=1&_count=1')
				.set(adminUserAuthHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toMatchObject({
						entries: [
							{
								id: expectNumber(),
							},
						],
						total: 2,
					});
				});
		});

		it('filters by changemaker', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const matchingChangemaker = await createTestChangemaker(db, authContext);
			const otherChangemaker = await createTestChangemaker(db, authContext);
			const matchingGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: matchingChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: otherChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get(`/permissionGrants?changemaker=${matchingChangemaker.id}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [
					{ id: matchingGrant.id, changemakerId: matchingChangemaker.id },
				],
			});
		});

		it('filters by funder', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const matchingGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get(`/permissionGrants?funder=${funder.shortCode}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: matchingGrant.id, funderShortCode: funder.shortCode }],
			});
		});

		it('filters by data provider', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const dataProvider = await createTestDataProvider(db, authContext);
			const matchingGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: dataProvider.shortCode,
				scope: [PermissionGrantEntityType.DATA_PROVIDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get(`/permissionGrants?dataProvider=${dataProvider.shortCode}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [
					{
						id: matchingGrant.id,
						dataProviderShortCode: dataProvider.shortCode,
					},
				],
			});
		});

		it('filters by proposal', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const proposal = await createTestProposal(db, authContext);
			const matchingGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.PROPOSAL,
				proposalId: proposal.id,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get(`/permissionGrants?proposal=${proposal.id}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: matchingGrant.id, proposalId: proposal.id }],
			});
		});

		it('filters by grantee type', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const userGroupGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: stringToKeycloakId(
					'47d406ad-5e50-42d4-88f1-f87947a3e314',
				),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get('/permissionGrants?granteeType=userGroup')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: userGroupGrant.id, granteeType: 'userGroup' }],
			});
		});

		it('filters by verb, matching grants that include the verb', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const multiVerbGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW, PermissionGrantVerb.EDIT],
			});
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const response = await agent
				.get('/permissionGrants?verb=edit')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: multiVerbGrant.id, verbs: ['view', 'edit'] }],
			});
		});

		it('applies multiple filters together', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const otherChangemaker = await createTestChangemaker(db, authContext);
			const matchingGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			// Same changemaker, different verb: excluded by the verb filter.
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			// Matching verb, different changemaker: excluded by the changemaker filter.
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: otherChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get(`/permissionGrants?changemaker=${changemaker.id}&verb=view`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: matchingGrant.id }],
			});
		});

		it('returns an empty bundle when a filter matches nothing', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get('/permissionGrants?verb=delete')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({ entries: [], total: 0 });
		});

		it('returns an empty bundle when combined filters match nothing', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get(
					`/permissionGrants?changemaker=${changemaker.id}&granteeType=userGroup`,
				)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({ entries: [], total: 0 });
		});

		it('composes filters with pagination', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.EDIT],
			});
			await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get(`/permissionGrants?funder=${funder.shortCode}&_count=1&_page=1`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 2,
				entries: [{ id: expectNumber() }],
			});
		});

		it('filters by context entity type', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			await createTestPermissionGrant(db, authContext);
			const funderGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/permissionGrants?contextEntityType=funder')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: funderGrant.id, contextEntityType: 'funder' }],
			});
		});

		it('filters by scope, matching grants whose scope includes the entity type', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const sourceScopedGrant = await createTestPermissionGrant(
				db,
				authContext,
				{
					granteeType: PermissionGrantGranteeType.USER,
					granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
					contextEntityType: PermissionGrantEntityType.FUNDER,
					funderShortCode: funder.shortCode,
					scope: [
						PermissionGrantEntityType.FUNDER,
						PermissionGrantEntityType.SOURCE,
					],
					verbs: [PermissionGrantVerb.VIEW],
				},
			);

			const response = await agent
				.get('/permissionGrants?scope=source')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: sourceScopedGrant.id, scope: ['funder', 'source'] }],
			});
		});

		it('filters by creator', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const otherUser = await createTestUser(db, null);
			const testUserGrant = await createTestPermissionGrant(db, authContext);
			const otherUserGrant = await createTestPermissionGrant(
				db,
				getAuthContext(otherUser),
			);

			const otherUserResponse = await agent
				.get(
					`/permissionGrants?createdBy=${nonNullKeycloakIdToString(otherUser.keycloakUserId)}`,
				)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(otherUserResponse.body).toMatchObject({
				total: 1,
				entries: [{ id: otherUserGrant.id }],
			});

			const meResponse = await agent
				.get('/permissionGrants?createdBy=me')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(meResponse.body).toMatchObject({
				total: 1,
				entries: [{ id: testUserGrant.id }],
			});
		});

		it('filters by grantee user', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const granteeUser = await createTestUser(db, null);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext);
			const granteeUserGrant = await createTestPermissionGrant(
				db,
				authContext,
				{
					granteeType: PermissionGrantGranteeType.USER,
					granteeUserKeycloakUserId: granteeUser.keycloakUserId,
					contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
					changemakerId: changemaker.id,
					scope: [PermissionGrantEntityType.CHANGEMAKER],
					verbs: [PermissionGrantVerb.VIEW],
				},
			);

			const response = await agent
				.get(
					`/permissionGrants?granteeUser=${nonNullKeycloakIdToString(granteeUser.keycloakUserId)}`,
				)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: granteeUserGrant.id }],
			});
		});

		it('filters by grantee user when given me', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const otherUser = await createTestUser(db, null);
			const changemaker = await createTestChangemaker(db, authContext);
			const testUserGrant = await createTestPermissionGrant(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: otherUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/permissionGrants?granteeUser=me')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [
					{
						id: testUserGrant.id,
						granteeUserKeycloakUserId: testUserKeycloakUserId,
					},
				],
			});
		});

		it('filters by grantee organization', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const organizationId = '0d9f7d93-2b7e-4f63-9c2a-4b5c7a1e8f10';
			await createTestPermissionGrant(db, authContext);
			const organizationGrant = await createTestPermissionGrant(
				db,
				authContext,
				{
					granteeType: PermissionGrantGranteeType.USER_GROUP,
					granteeKeycloakOrganizationId: stringToKeycloakId(organizationId),
					contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
					changemakerId: changemaker.id,
					scope: [PermissionGrantEntityType.CHANGEMAKER],
					verbs: [PermissionGrantVerb.VIEW],
				},
			);

			const response = await agent
				.get(`/permissionGrants?granteeOrganization=${organizationId}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [
					{
						id: organizationGrant.id,
						granteeKeycloakOrganizationId: organizationId,
					},
				],
			});
		});

		it('filters by whether a permission grant is self-granted', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const otherUser = await createTestUser(db, null);
			const changemaker = await createTestChangemaker(db, authContext);
			const selfGrant = await createTestPermissionGrant(db, authContext);
			const otherUserGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: otherUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const notSelfGrantedResponse = await agent
				.get('/permissionGrants?selfGranted=false')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(notSelfGrantedResponse.body).toMatchObject({
				total: 1,
				entries: [{ id: otherUserGrant.id }],
			});

			const selfGrantedResponse = await agent
				.get('/permissionGrants?selfGranted=true')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(selfGrantedResponse.body).toMatchObject({
				total: 1,
				entries: [{ id: selfGrant.id }],
			});

			const unfilteredResponse = await agent
				.get('/permissionGrants')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(unfilteredResponse.body).toMatchObject({
				total: 2,
				entries: [{ id: otherUserGrant.id }, { id: selfGrant.id }],
			});
		});

		it('returns 400 when selfGranted is not a boolean', async () => {
			await agent
				.get('/permissionGrants?selfGranted=banana')
				.set(adminUserAuthHeader)
				.expect(400);
		});

		it('orders by id descending when no sort is provided', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const olderGrant = await createTestPermissionGrant(db, authContext);
			const newerGrant = await createTestPermissionGrant(db, authContext);

			const response = await agent
				.get('/permissionGrants')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				entries: [{ id: newerGrant.id }, { id: olderGrant.id }],
			});
		});

		it('sorts by id and by creation time in either direction', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const olderGrant = await createTestPermissionGrant(db, authContext);
			const newerGrant = await createTestPermissionGrant(db, authContext);

			const ascendingIdResponse = await agent
				.get('/permissionGrants?_sort=id')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(ascendingIdResponse.body).toMatchObject({
				entries: [{ id: olderGrant.id }, { id: newerGrant.id }],
			});

			const descendingIdResponse = await agent
				.get('/permissionGrants?_sort=-id')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(descendingIdResponse.body).toMatchObject({
				entries: [{ id: newerGrant.id }, { id: olderGrant.id }],
			});

			const ascendingCreatedAtResponse = await agent
				.get('/permissionGrants?_sort=createdAt')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(ascendingCreatedAtResponse.body).toMatchObject({
				entries: [{ id: olderGrant.id }, { id: newerGrant.id }],
			});

			const descendingCreatedAtResponse = await agent
				.get('/permissionGrants?_sort=-createdAt')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(descendingCreatedAtResponse.body).toMatchObject({
				entries: [{ id: newerGrant.id }, { id: olderGrant.id }],
			});
		});

		it('sorts by context entity type alphabetically in either direction', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const funderGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const changemakerGrant = await createTestPermissionGrant(db, authContext);

			const ascendingResponse = await agent
				.get('/permissionGrants?_sort=contextEntityType')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(ascendingResponse.body).toMatchObject({
				entries: [{ id: changemakerGrant.id }, { id: funderGrant.id }],
			});

			const descendingResponse = await agent
				.get('/permissionGrants?_sort=-contextEntityType')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(descendingResponse.body).toMatchObject({
				entries: [{ id: funderGrant.id }, { id: changemakerGrant.id }],
			});
		});

		it('sorts by grantee type alphabetically in either direction', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const userGroupGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: stringToKeycloakId(
					'0d9f7d93-2b7e-4f63-9c2a-4b5c7a1e8f10',
				),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const userGrant = await createTestPermissionGrant(db, authContext);

			const ascendingResponse = await agent
				.get('/permissionGrants?_sort=granteeType')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(ascendingResponse.body).toMatchObject({
				entries: [{ id: userGrant.id }, { id: userGroupGrant.id }],
			});

			const descendingResponse = await agent
				.get('/permissionGrants?_sort=-granteeType')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(descendingResponse.body).toMatchObject({
				entries: [{ id: userGroupGrant.id }, { id: userGrant.id }],
			});
		});

		it('sorts by creator name in either direction with unnamed creators last', async () => {
			const db = getDatabase();
			const alphaUser = await createTestUser(db, null, {
				keycloakUserName: 'alpha',
			});
			const bravoUser = await createTestUser(db, null, {
				keycloakUserName: 'bravo',
			});
			const unnamedUser = await createTestUser(db, null, {
				keycloakUserName: null,
			});
			const bravoGrant = await createTestPermissionGrant(
				db,
				getAuthContext(bravoUser),
			);
			const unnamedGrant = await createTestPermissionGrant(
				db,
				getAuthContext(unnamedUser),
			);
			const alphaGrant = await createTestPermissionGrant(
				db,
				getAuthContext(alphaUser),
			);

			const ascendingResponse = await agent
				.get('/permissionGrants?_sort=createdByUserName')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(ascendingResponse.body).toMatchObject({
				entries: [
					{ id: alphaGrant.id },
					{ id: bravoGrant.id },
					{ id: unnamedGrant.id },
				],
			});

			const descendingResponse = await agent
				.get('/permissionGrants?_sort=-createdByUserName')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(descendingResponse.body).toMatchObject({
				entries: [
					{ id: bravoGrant.id },
					{ id: alphaGrant.id },
					{ id: unnamedGrant.id },
				],
			});
		});

		it('breaks sort ties by id descending so pages are stable', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const olderGrant = await createTestPermissionGrant(db, authContext);
			const newerGrant = await createTestPermissionGrant(db, authContext);

			const firstPageResponse = await agent
				.get('/permissionGrants?_sort=contextEntityType&_page=1&_count=1')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(firstPageResponse.body).toMatchObject({
				total: 2,
				entries: [{ id: newerGrant.id }],
			});

			const secondPageResponse = await agent
				.get('/permissionGrants?_sort=contextEntityType&_page=2&_count=1')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(secondPageResponse.body).toMatchObject({
				total: 2,
				entries: [{ id: olderGrant.id }],
			});
		});

		it('only filters and sorts grants whose context entity the non-admin can manage', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const manageableChangemaker = await createTestChangemaker(
				db,
				authContext,
			);
			const unmanageableChangemaker = await createTestChangemaker(
				db,
				authContext,
			);
			const manageGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: manageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: unmanageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get('/permissionGrants?contextEntityType=changemaker&_sort=id')
				.set(authHeader)
				.expect(200);
			expect(response.body).toMatchObject({
				total: 1,
				entries: [{ id: manageGrant.id }],
			});
		});

		it('returns 400 if an invalid sort is provided', async () => {
			const response = await agent
				.get('/permissionGrants?_sort=--id')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if an invalid contextEntityType filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?contextEntityType=bogus')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if an invalid scope filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?scope=bogus')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if an invalid grantee user filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?granteeUser=not-a-uuid')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if an invalid granteeType filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?granteeType=bogus')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if an invalid verb filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?verb=destroy')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if a non-numeric changemaker filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?changemaker=foo')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if an invalid data provider filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?dataProvider=bad!code')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});

		it('returns 400 if more than one context entity filter is provided', async () => {
			const response = await agent
				.get('/permissionGrants?changemaker=1&funder=someFunder')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(response.body).toMatchObject({ name: 'InputValidationError' });
		});
	});

	describe('GET /:permissionGrantId', () => {
		it('requires authentication', async () => {
			await agent.get('/permissionGrants/1').expect(401);
		});

		it('returns 404 to a non-admin without manage permission on the context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);
			await agent
				.get(`/permissionGrants/${permissionGrant.id}`)
				.set(authHeader)
				.expect(404);
		});

		it('allows non-admin with manage permission on the context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const targetGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.get(`/permissionGrants/${targetGrant.id}`)
				.set(authHeader)
				.expect(200);

			expect(response.body).toMatchObject({
				id: targetGrant.id,
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
			});
		});

		it('returns exactly one permission grant by id', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);
			const expectedCreatedByUser = await loadTestUser(db);

			const response = await agent
				.get(`/permissionGrants/${permissionGrant.id}`)
				.set(adminUserAuthHeader)
				.expect(200);

			expect(response.body).toMatchObject({
				id: permissionGrant.id,
				granteeType: 'user',
				granteeUserKeycloakUserId: testUserKeycloakUserId,
				granteeKeycloakOrganizationId: null,
				contextEntityType: 'changemaker',
				changemakerId: expectNumber(),
				scope: ['changemaker'],
				verbs: ['view'],
				createdBy: testUserKeycloakUserId,
				createdByUser: expectedCreatedByUser,
				createdAt: expectTimestamp(),
			});
		});

		it('returns 400 bad request when id is a letter', async () => {
			const result = await agent
				.get('/permissionGrants/a')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when id is a number greater than 2^32-1', async () => {
			const result = await agent
				.get('/permissionGrants/555555555555555555555555555555')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 404 when id is not found', async () => {
			await agent
				.get('/permissionGrants/9001')
				.set(adminUserAuthHeader)
				.expect(404);
		});
	});

	describe('POST /', () => {
		it('requires authentication', async () => {
			await agent.post('/permissionGrants').expect(401);
		});

		it('returns 403 to a non-admin who has no permission on the context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(403);
		});

		it('returns 403 to a non-admin with view but not manage permission on the context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(403);
		});

		it.each([
			[PermissionGrantEntityType.CHANGEMAKER, 'changemakerId', 9001],
			[PermissionGrantEntityType.FUNDER, 'funderShortCode', 'foo'],
			[PermissionGrantEntityType.DATA_PROVIDER, 'dataProviderShortCode', 'foo'],
			[PermissionGrantEntityType.OPPORTUNITY, 'opportunityId', 9001],
			[PermissionGrantEntityType.PROPOSAL, 'proposalId', 9001],
			[PermissionGrantEntityType.PROPOSAL_VERSION, 'proposalVersionId', 9001],
			[PermissionGrantEntityType.APPLICATION_FORM, 'applicationFormId', 9001],
			[
				PermissionGrantEntityType.APPLICATION_FORM_FIELD,
				'applicationFormFieldId',
				9001,
			],
			[
				PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
				'proposalFieldValueId',
				9001,
			],
			[PermissionGrantEntityType.SOURCE, 'sourceId', 9001],
			[PermissionGrantEntityType.BULK_UPLOAD, 'bulkUploadTaskId', 9001],
			[
				PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE,
				'changemakerFieldValueId',
				9001,
			],
			[PermissionGrantEntityType.TERMINOLOGY_SET, 'terminologySetId', 9001],
			[PermissionGrantEntityType.INITIATIVE, 'initiativeId', 9001],
			[
				PermissionGrantEntityType.INITIATIVE_FIELD_VALUE,
				'initiativeFieldValueId',
				9001,
			],
		] as Array<[PermissionGrantEntityType, string, number | string]>)(
			'returns 404 to a non-admin when the %s context entity does not exist',
			async (contextEntityType, keyName, keyValue) => {
				const result = await agent
					.post('/permissionGrants')
					.type('application/json')
					.set(authHeader)
					.send({
						granteeType: 'user',
						granteeUserKeycloakUserId: testUserKeycloakUserId,
						contextEntityType,
						[keyName]: keyValue,
						scope: [contextEntityType],
						verbs: ['view'],
					})
					.expect(404);
				expect(result.body).toMatchObject({
					name: 'NotFoundError',
				});
			},
		);

		it.each([
			[PermissionGrantEntityType.FUNDER, 'funderShortCode', createTestFunder],
			[
				PermissionGrantEntityType.DATA_PROVIDER,
				'dataProviderShortCode',
				createTestDataProvider,
			],
		] as const)(
			'returns 403 to a non-admin who can view but not manage an existing %s context entity',
			async (contextEntityType, keyName, createTestEntity) => {
				const db = getDatabase();
				const authContext = await getTestAuthContext(db);
				const entity = await createTestEntity(db, authContext);
				await agent
					.post('/permissionGrants')
					.type('application/json')
					.set(authHeader)
					.send({
						granteeType: 'user',
						granteeUserKeycloakUserId: testUserKeycloakUserId,
						contextEntityType,
						[keyName]: entity.shortCode,
						scope: [contextEntityType],
						verbs: ['view'],
					})
					.expect(403);
			},
		);

		it('returns 403 to a non-admin who can view but not manage an existing opportunity context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const opportunity = await createTestOpportunity(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
				opportunityId: opportunity.id,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'opportunity',
					opportunityId: opportunity.id,
					scope: ['opportunity'],
					verbs: ['view'],
				})
				.expect(403);
		});

		it('returns 403 to a non-admin who can view but not manage an existing proposal context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const proposal = await createTestProposal(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.PROPOSAL,
				proposalId: proposal.id,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'proposal',
					proposalId: proposal.id,
					scope: ['proposal'],
					verbs: ['view'],
				})
				.expect(403);
		});

		it('returns 403 to a non-admin who can view but not manage an existing source context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const source = await createTestSource(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: source.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'source',
					sourceId: source.id,
					scope: ['source'],
					verbs: ['view'],
				})
				.expect(403);
		});

		it('allows non-admin with manage permission to create a grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(201);

			expect(result.body).toMatchObject({
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				verbs: ['view'],
			});
		});

		it('creates and returns a permission grant for a user', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const before = await loadTableMetrics(db, 'permission_grants');
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view', 'edit'],
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'permission_grants');
			const expectedCreatedByUser = await loadTestUser(db);

			expect(result.body).toMatchObject({
				id: expectNumber(),
				granteeType: 'user',
				granteeUserKeycloakUserId: testUserKeycloakUserId,
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				scope: ['changemaker'],
				verbs: ['view', 'edit'],
				createdBy: testUserKeycloakUserId,
				createdByUser: expectedCreatedByUser,
				createdAt: expectTimestamp(),
			});
			expect(after.count).toEqual(before.count + 1);
		});

		it('creates and returns a permission grant for a user group', async () => {
			const db = getDatabase();
			const userGroupKeycloakId = '47d406ad-5e50-42d4-88f1-f87947a3e314';
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const before = await loadTableMetrics(db, 'permission_grants');
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'userGroup',
					granteeKeycloakOrganizationId: userGroupKeycloakId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['funder'],
					verbs: ['view', 'create'],
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'permission_grants');
			const expectedCreatedByUser = await loadTestUser(db);

			expect(result.body).toMatchObject({
				id: expectNumber(),
				granteeType: 'userGroup',
				granteeKeycloakOrganizationId: userGroupKeycloakId,
				contextEntityType: 'funder',
				funderShortCode: funder.shortCode,
				scope: ['funder'],
				verbs: ['view', 'create'],
				createdBy: testUserKeycloakUserId,
				createdByUser: expectedCreatedByUser,
				createdAt: expectTimestamp(),
			});
			expect(after.count).toEqual(before.count + 1);
		});

		it('creates a grant with source scope on a funder context', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['source'],
					verbs: ['create'],
				})
				.expect(201);
			expect(result.body).toMatchObject({
				contextEntityType: 'funder',
				funderShortCode: funder.shortCode,
				scope: ['source'],
				verbs: ['create'],
			});
		});

		it('creates a grant with source scope on a changemaker context', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['source'],
					verbs: ['view'],
				})
				.expect(201);
			expect(result.body).toMatchObject({
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				scope: ['source'],
				verbs: ['view'],
			});
		});

		it('creates a grant with source scope on a dataProvider context', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const dataProvider = await createTestDataProvider(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'dataProvider',
					dataProviderShortCode: dataProvider.shortCode,
					scope: ['source'],
					verbs: ['create'],
				})
				.expect(201);
			expect(result.body).toMatchObject({
				contextEntityType: 'dataProvider',
				dataProviderShortCode: dataProvider.shortCode,
				scope: ['source'],
				verbs: ['create'],
			});
		});

		it('creates a permission grant for a user not in the users table', async () => {
			const db = getDatabase();
			const arbitraryUserKeycloakUserId =
				'b4e46c13-0abc-4a7e-9d72-a1b2c3d4e5f6';
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: arbitraryUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(201);
			const expectedCreatedByUser = await loadTestUser(db);

			expect(result.body).toMatchObject({
				id: expectNumber(),
				granteeType: 'user',
				granteeUserKeycloakUserId: arbitraryUserKeycloakUserId,
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				scope: ['changemaker'],
				verbs: ['view'],
				createdBy: testUserKeycloakUserId,
				createdByUser: expectedCreatedByUser,
				createdAt: expectTimestamp(),
			});
		});

		it('returns 422 when referenced entity does not exist', async () => {
			await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: 9999,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(422);
		});

		it('returns 400 bad request when granteeType is missing', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when granteeType is invalid', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'invalid',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when granteeUserKeycloakUserId is missing', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when granteeUserKeycloakUserId is not a valid UUID', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: 'not-a-valid-uuid',
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when contextEntityType is missing', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when contextEntityType is invalid', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'invalidEntityType',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when contextEntityType is `any`', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'any',
					scope: ['any'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
			});
		});

		it('returns 400 bad request when FK field for contextEntityType is missing', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when scope is missing', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when scope is empty', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: [],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when scope contains invalid entity type', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['invalidEntityType'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when scope contains entity type not allowed for context', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['funder'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when scope contains mix of allowed and disallowed types', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker', 'funder'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when verbs is missing', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when verbs is empty', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: [],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when verbs contains invalid verb', async () => {
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['invalidVerb'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('creates and returns a permission grant with conditions', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['proposalFieldValue'],
					verbs: ['view'],
					conditions: {
						proposalFieldValue: {
							property: 'baseFieldCategory',
							operator: 'in',
							value: ['budget', 'project'],
						},
					},
				})
				.expect(201);
			const expectedCreatedByUser = await loadTestUser(db);

			expect(result.body).toMatchObject({
				id: expectNumber(),
				granteeType: 'user',
				granteeUserKeycloakUserId: testUserKeycloakUserId,
				contextEntityType: 'funder',
				funderShortCode: funder.shortCode,
				scope: ['proposalFieldValue'],
				verbs: ['view'],
				conditions: {
					proposalFieldValue: {
						property: 'baseFieldCategory',
						operator: 'in',
						value: ['budget', 'project'],
					},
				},
				createdBy: testUserKeycloakUserId,
				createdByUser: expectedCreatedByUser,
				createdAt: expectTimestamp(),
			});
		});

		it('creates and returns a permission grant with initiativeFieldValue conditions', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['initiativeFieldValue'],
					verbs: ['view'],
					conditions: {
						initiativeFieldValue: {
							property: 'baseFieldCategory',
							operator: 'in',
							value: ['budget', 'project'],
						},
					},
				})
				.expect(201);

			expect(result.body).toMatchObject({
				id: expectNumber(),
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				scope: ['initiativeFieldValue'],
				verbs: ['view'],
				conditions: {
					initiativeFieldValue: {
						property: 'baseFieldCategory',
						operator: 'in',
						value: ['budget', 'project'],
					},
				},
			});
		});

		it('creates a permission grant with null conditions', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['proposalFieldValue'],
					verbs: ['view'],
					conditions: null,
				})
				.expect(201);

			expect(result.body).toMatchObject({
				conditions: null,
			});
		});

		it('creates a permission grant with in operator condition', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['proposalFieldValue'],
					verbs: ['view'],
					conditions: {
						proposalFieldValue: {
							property: 'baseFieldCategory',
							operator: 'in',
							value: ['budget'],
						},
					},
				})
				.expect(201);

			expect(result.body).toMatchObject({
				conditions: {
					proposalFieldValue: {
						property: 'baseFieldCategory',
						operator: 'in',
						value: ['budget'],
					},
				},
			});
		});

		it('returns 400 when conditions has invalid property name', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['proposalFieldValue'],
					verbs: ['view'],
					conditions: {
						proposalFieldValue: {
							property: 'invalidField',
							operator: 'in',
							value: ['budget'],
						},
					},
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 when conditions has invalid operator', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['proposalFieldValue'],
					verbs: ['view'],
					conditions: {
						proposalFieldValue: {
							property: 'baseFieldCategory',
							operator: 'notIn',
							value: ['budget'],
						},
					},
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 when condition key is not in scope', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const result = await agent
				.post('/permissionGrants')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['funder'],
					verbs: ['view'],
					conditions: {
						proposalFieldValue: {
							property: 'baseFieldCategory',
							operator: 'in',
							value: ['budget'],
						},
					},
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
			});
		});

		describe('authenticatedUsers grantee type', () => {
			it('creates and returns a grant with both grantee key fields null', async () => {
				const db = getDatabase();
				const authContext = await getTestAuthContext(db);
				const changemaker = await createTestChangemaker(db, authContext);
				const before = await loadTableMetrics(db, 'permission_grants');
				const result = await agent
					.post('/permissionGrants')
					.type('application/json')
					.set(adminUserAuthHeader)
					.send({
						granteeType: 'authenticatedUsers',
						contextEntityType: 'changemaker',
						changemakerId: changemaker.id,
						scope: ['changemaker'],
						verbs: ['view'],
					})
					.expect(201);
				const after = await loadTableMetrics(db, 'permission_grants');

				expect(result.body).toMatchObject({
					id: expectNumber(),
					granteeType: 'authenticatedUsers',
					granteeUserKeycloakUserId: null,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				});
				expect(after.count).toEqual(before.count + 1);
			});

			it('returns 400 when grantee key field is included', async () => {
				const db = getDatabase();
				const authContext = await getTestAuthContext(db);
				const changemaker = await createTestChangemaker(db, authContext);
				await agent
					.post('/permissionGrants')
					.type('application/json')
					.set(adminUserAuthHeader)
					.send({
						granteeType: 'authenticatedUsers',
						granteeUserKeycloakUserId: testUserKeycloakUserId,
						contextEntityType: 'changemaker',
						changemakerId: changemaker.id,
						scope: ['changemaker'],
						verbs: ['view'],
					})
					.expect(400);
			});

			it('grants permission to an arbitrary authenticated user', async () => {
				const db = getDatabase();
				const adminAuthContext = await getTestAuthContext(db, true);
				const funder = await createTestFunder(db, adminAuthContext);
				await createPermissionGrant(db, adminAuthContext, {
					granteeType: PermissionGrantGranteeType.AUTHENTICATED_USERS,
					contextEntityType: PermissionGrantEntityType.FUNDER,
					funderShortCode: funder.shortCode,
					scope: [PermissionGrantEntityType.FUNDER],
					verbs: [PermissionGrantVerb.VIEW],
				});

				const arbitraryUser = await loadTestUser(db);
				const arbitraryUserAuthContext = getAuthContext(arbitraryUser);

				const allowed = await hasFunderPermission(
					db,
					arbitraryUserAuthContext,
					{
						funderShortCode: funder.shortCode,
						permission: PermissionGrantVerb.VIEW,
						scope: PermissionGrantEntityType.FUNDER,
					},
				);
				expect(allowed).toBe(true);
			});

			it('propagates through context inheritance (funder grant covers application form)', async () => {
				const db = getDatabase();
				const adminAuthContext = await getTestAuthContext(db, true);
				const funder = await createTestFunder(db, adminAuthContext);
				const opportunity = await createTestOpportunity(db, adminAuthContext, {
					funderShortCode: funder.shortCode,
				});
				const applicationForm = await createApplicationForm(
					db,
					adminAuthContext,
					{
						opportunityId: opportunity.id,
						name: 'test form',
					},
				);
				await createPermissionGrant(db, adminAuthContext, {
					granteeType: PermissionGrantGranteeType.AUTHENTICATED_USERS,
					contextEntityType: PermissionGrantEntityType.FUNDER,
					funderShortCode: funder.shortCode,
					scope: [PermissionGrantEntityType.APPLICATION_FORM],
					verbs: [PermissionGrantVerb.VIEW],
				});

				const arbitraryUser = await loadTestUser(db);
				const arbitraryUserAuthContext = getAuthContext(arbitraryUser);

				const allowed = await hasApplicationFormPermission(
					db,
					arbitraryUserAuthContext,
					{
						applicationFormId: applicationForm.id,
						permission: PermissionGrantVerb.VIEW,
						scope: PermissionGrantEntityType.APPLICATION_FORM,
					},
				);
				expect(allowed).toBe(true);
			});

			it('does not enable permission for unauthenticated requests', async () => {
				const db = getDatabase();
				const adminAuthContext = await getTestAuthContext(db, true);
				const funder = await createTestFunder(db, adminAuthContext);
				await createPermissionGrant(db, adminAuthContext, {
					granteeType: PermissionGrantGranteeType.AUTHENTICATED_USERS,
					contextEntityType: PermissionGrantEntityType.FUNDER,
					funderShortCode: funder.shortCode,
					scope: [PermissionGrantEntityType.FUNDER],
					verbs: [PermissionGrantVerb.VIEW],
				});

				await agent.get('/permissionGrants').expect(401);
			});
		});

		describe('allFunders grantee type', () => {
			it('creates and returns a grant with both grantee key fields null', async () => {
				const db = getDatabase();
				const authContext = await getTestAuthContext(db);
				const changemaker = await createTestChangemaker(db, authContext);
				const before = await loadTableMetrics(db, 'permission_grants');
				const result = await agent
					.post('/permissionGrants')
					.type('application/json')
					.set(adminUserAuthHeader)
					.send({
						granteeType: 'allFunders',
						contextEntityType: 'changemaker',
						changemakerId: changemaker.id,
						scope: ['changemaker'],
						verbs: ['view'],
					})
					.expect(201);
				const after = await loadTableMetrics(db, 'permission_grants');

				expect(result.body).toMatchObject({
					id: expectNumber(),
					granteeType: 'allFunders',
					granteeUserKeycloakUserId: null,
					granteeKeycloakOrganizationId: null,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				});
				expect(after.count).toEqual(before.count + 1);
			});

			it('returns 400 when grantee key field is included', async () => {
				const db = getDatabase();
				const authContext = await getTestAuthContext(db);
				const changemaker = await createTestChangemaker(db, authContext);
				await agent
					.post('/permissionGrants')
					.type('application/json')
					.set(adminUserAuthHeader)
					.send({
						granteeType: 'allFunders',
						granteeKeycloakOrganizationId: testUserKeycloakUserId,
						contextEntityType: 'changemaker',
						changemakerId: changemaker.id,
						scope: ['changemaker'],
						verbs: ['view'],
					})
					.expect(400);
			});

			const anHourFromNow = (): string =>
				new Date(Date.now() + SECONDS_PER_HOUR * MS_PER_SECOND).toISOString();

			const anHourAgo = (): string =>
				new Date(Date.now() - SECONDS_PER_HOUR * MS_PER_SECOND).toISOString();

			const canViewChangemakerViaAllFundersGrant = async (
				userGroupKeycloakOrganizationId: string,
				notAfter: string,
				funderKeycloakOrganizationId: string | null,
			): Promise<boolean> => {
				const db = getDatabase();
				const adminAuthContext = await getTestAuthContext(db, true);
				const changemaker = await createTestChangemaker(db, adminAuthContext);
				await createTestFunder(db, adminAuthContext, {
					keycloakOrganizationId:
						funderKeycloakOrganizationId === null
							? null
							: stringToKeycloakId(funderKeycloakOrganizationId),
				});
				await createPermissionGrant(db, adminAuthContext, {
					granteeType: PermissionGrantGranteeType.ALL_FUNDERS,
					contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
					changemakerId: changemaker.id,
					scope: [PermissionGrantEntityType.CHANGEMAKER],
					verbs: [PermissionGrantVerb.VIEW],
				});
				const testUser = await loadTestUser(db);
				const { tokenId } = await createTestEphemeralAuthContext(
					db,
					null,
					{ userKeycloakUserId: testUser.keycloakUserId, notAfter },
					[stringToKeycloakId(userGroupKeycloakOrganizationId)],
				);
				const authContext = {
					...getAuthContext(testUser),
					authContextId: tokenId,
				};
				return await hasChangemakerPermission(db, authContext, {
					changemakerId: changemaker.id,
					permission: PermissionGrantVerb.VIEW,
					scope: PermissionGrantEntityType.CHANGEMAKER,
				});
			};

			it('grants permission to a member of a funder user group', async () => {
				const funderOrgId = '4a7b0c1e-8f3d-4e2a-9b6c-1d2e3f4a5b6c';
				const allowed = await canViewChangemakerViaAllFundersGrant(
					funderOrgId,
					anHourFromNow(),
					funderOrgId,
				);
				expect(allowed).toBe(true);
			});

			it('does not grant permission to a member of a non-funder user group', async () => {
				const allowed = await canViewChangemakerViaAllFundersGrant(
					'5b8c1d2f-9a4e-4f3b-8c7d-2e3f4a5b6c7d',
					anHourFromNow(),
					null,
				);
				expect(allowed).toBe(false);
			});

			it('does not grant permission when the auth context listing the funder user group has expired', async () => {
				const funderOrgId = '6c9d2e3a-0b5f-4a4c-9d8e-3f4a5b6c7d8e';
				const allowed = await canViewChangemakerViaAllFundersGrant(
					funderOrgId,
					anHourAgo(),
					funderOrgId,
				);
				expect(allowed).toBe(false);
			});
		});
	});

	describe('PUT /:permissionGrantId', () => {
		it('requires authentication', async () => {
			await agent.put('/permissionGrants/1').expect(401);
		});

		it('returns 404 to a non-admin without manage permission on the existing context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(404);
		});

		it('rejects non-admin who can manage the existing entity but not the proposed entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const manageableChangemaker = await createTestChangemaker(
				db,
				authContext,
			);
			const unmanageableChangemaker = await createTestChangemaker(
				db,
				authContext,
			);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: manageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: manageableChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: unmanageableChangemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(403);
		});

		it('returns 404 to a non-admin when the proposed context entity does not exist', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const result = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: 9001,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(404);
			expect(result.body).toMatchObject({
				name: 'NotFoundError',
			});
		});

		it('allows non-admin with manage permission to update a grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(authHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view', 'edit'],
				})
				.expect(200);

			expect(response.body).toMatchObject({
				id: permissionGrant.id,
				verbs: ['view', 'edit'],
			});
		});

		it('updates and returns the permission grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const expectedCreatedByUser = await loadTestUser(db);

			const response = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view', 'edit'],
				})
				.expect(200);

			expect(response.body).toMatchObject({
				id: permissionGrant.id,
				granteeType: 'user',
				granteeUserKeycloakUserId: testUserKeycloakUserId,
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				scope: ['changemaker'],
				verbs: ['view', 'edit'],
				createdBy: testUserKeycloakUserId,
				createdByUser: expectedCreatedByUser,
				createdAt: expectTimestamp(),
			});
		});

		it('updates the context entity of a permission grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const funder = await createTestFunder(db, authContext);

			const response = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['funder'],
					verbs: ['view'],
				})
				.expect(200);

			expect(response.body).toMatchObject({
				id: permissionGrant.id,
				granteeType: 'user',
				granteeUserKeycloakUserId: testUserKeycloakUserId,
				contextEntityType: 'funder',
				funderShortCode: funder.shortCode,
				scope: ['funder'],
				verbs: ['view'],
			});
		});

		it('updates the grantee of a permission grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const userGroupKeycloakId = '47d406ad-5e50-42d4-88f1-f87947a3e314';

			const response = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'userGroup',
					granteeKeycloakOrganizationId: userGroupKeycloakId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(200);

			expect(response.body).toMatchObject({
				id: permissionGrant.id,
				granteeType: 'userGroup',
				granteeKeycloakOrganizationId: userGroupKeycloakId,
				contextEntityType: 'changemaker',
				changemakerId: changemaker.id,
				scope: ['changemaker'],
				verbs: ['view'],
			});
		});

		it('updates conditions on a permission grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const funder = await createTestFunder(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL_FIELD_VALUE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'funder',
					funderShortCode: funder.shortCode,
					scope: ['proposalFieldValue'],
					verbs: ['view'],
					conditions: {
						proposalFieldValue: {
							property: 'baseFieldCategory',
							operator: 'in',
							value: ['budget'],
						},
					},
				})
				.expect(200);

			expect(response.body).toMatchObject({
				id: permissionGrant.id,
				conditions: {
					proposalFieldValue: {
						property: 'baseFieldCategory',
						operator: 'in',
						value: ['budget'],
					},
				},
			});
		});

		it('does not create a new row when updating', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const before = await loadTableMetrics(db, 'permission_grants');

			await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view', 'edit'],
				})
				.expect(200);

			const after = await loadTableMetrics(db, 'permission_grants');
			expect(after.count).toEqual(before.count);
		});

		it('returns 400 bad request when id is a letter', async () => {
			const result = await agent
				.put('/permissionGrants/a')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: 1,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when body is invalid', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);

			const result = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'invalid',
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when scope is not valid for context entity type', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const result = await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['funder'],
					verbs: ['view'],
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
			});
		});

		it('returns 404 when id is not found', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await agent
				.put('/permissionGrants/9001')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: changemaker.id,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(404);
		});

		it('returns 422 when referenced entity does not exist', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);

			await agent
				.put(`/permissionGrants/${permissionGrant.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					granteeType: 'user',
					granteeUserKeycloakUserId: testUserKeycloakUserId,
					contextEntityType: 'changemaker',
					changemakerId: 9999,
					scope: ['changemaker'],
					verbs: ['view'],
				})
				.expect(422);
		});
	});

	describe('DELETE /:permissionGrantId', () => {
		it('requires authentication', async () => {
			await agent.delete('/permissionGrants/1').expect(401);
		});

		it('returns 404 to a non-admin without manage permission on the context entity', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);
			await agent
				.delete(`/permissionGrants/${permissionGrant.id}`)
				.set(authHeader)
				.expect(404);
		});

		it('allows non-admin with manage permission to delete a grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});
			const permissionGrant = await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const before = await loadTableMetrics(db, 'permission_grants');

			await agent
				.delete(`/permissionGrants/${permissionGrant.id}`)
				.set(authHeader)
				.expect(204);

			const after = await loadTableMetrics(db, 'permission_grants');
			expect(after.count).toEqual(before.count - 1);
		});

		it('deletes exactly one permission grant', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const permissionGrant = await createTestPermissionGrant(db, authContext);
			const before = await loadTableMetrics(db, 'permission_grants');

			await agent
				.delete(`/permissionGrants/${permissionGrant.id}`)
				.set(adminUserAuthHeader)
				.expect(204);

			const after = await loadTableMetrics(db, 'permission_grants');
			expect(after.count).toEqual(before.count - 1);
		});

		it('cascades deletion when the referenced entity is deleted', async () => {
			const db = getDatabase();
			const authContext = await getTestAuthContext(db);
			const changemaker = await createTestChangemaker(db, authContext);
			const source = await createTestSource(db, authContext, {
				changemakerId: changemaker.id,
			});
			await createTestPermissionGrant(db, authContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: getTestUserKeycloakUserId(),
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: source.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const before = await loadTableMetrics(db, 'permission_grants');

			await removeSource(db, null, source.id);

			const after = await loadTableMetrics(db, 'permission_grants');
			expect(after.count).toEqual(before.count - 1);
		});

		it('returns 400 bad request when id is a letter', async () => {
			const result = await agent
				.delete('/permissionGrants/a')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when id is a number greater than 2^32-1', async () => {
			const result = await agent
				.delete('/permissionGrants/555555555555555555555555555555')
				.set(adminUserAuthHeader)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 404 when id is not found', async () => {
			await agent
				.delete('/permissionGrants/9001')
				.set(adminUserAuthHeader)
				.expect(404);
		});
	});
});

describe('`any` scope semantics', () => {
	const expectAllTrue = async (
		checks: Array<Promise<boolean>>,
	): Promise<void> => {
		const results = await Promise.all(checks);
		results.forEach((result) => {
			expect(result).toBe(true);
		});
	};

	it('satisfies any scope check on a funder grant', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const funder = await createTestFunder(db, testUserAuthContext);

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		await expectAllTrue([
			hasFunderPermission(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.FUNDER,
			}),
			hasFunderPermission(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.OPPORTUNITY,
			}),
			hasFunderPermission(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.PROPOSAL,
			}),
			hasFunderPermission(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
			}),
		]);
	});

	it('satisfies any scope check on a changemaker grant', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		await expectAllTrue([
			hasChangemakerPermission(db, testUserAuthContext, {
				changemakerId: changemaker.id,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.CHANGEMAKER,
			}),
			hasChangemakerPermission(db, testUserAuthContext, {
				changemakerId: changemaker.id,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.PROPOSAL,
			}),
			hasChangemakerPermission(db, testUserAuthContext, {
				changemakerId: changemaker.id,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE,
			}),
		]);
	});

	it('does not extend `any` scope to a different context', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const ownedFunder = await createTestFunder(db, testUserAuthContext);
		const otherFunder = await createTestFunder(db, testUserAuthContext);

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: ownedFunder.shortCode,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		expect(
			await hasFunderPermission(db, testUserAuthContext, {
				funderShortCode: otherFunder.shortCode,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.FUNDER,
			}),
		).toBe(false);
	});

	it('does not satisfy a verb that is not in the grant', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const funder = await createTestFunder(db, testUserAuthContext);

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		expect(
			await hasFunderPermission(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
				permission: PermissionGrantVerb.EDIT,
				scope: PermissionGrantEntityType.FUNDER,
			}),
		).toBe(false);
	});

	it('combined with `manage` grants every verb on every scope', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const funder = await createTestFunder(db, testUserAuthContext);

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.MANAGE],
			})
			.expect(201);

		await expectAllTrue(
			[
				PermissionGrantVerb.VIEW,
				PermissionGrantVerb.CREATE,
				PermissionGrantVerb.EDIT,
				PermissionGrantVerb.DELETE,
				PermissionGrantVerb.REFERENCE,
			].flatMap((verb) => [
				hasFunderPermission(db, testUserAuthContext, {
					funderShortCode: funder.shortCode,
					permission: verb,
					scope: PermissionGrantEntityType.FUNDER,
				}),
				hasFunderPermission(db, testUserAuthContext, {
					funderShortCode: funder.shortCode,
					permission: verb,
					scope: PermissionGrantEntityType.OPPORTUNITY,
				}),
				hasFunderPermission(db, testUserAuthContext, {
					funderShortCode: funder.shortCode,
					permission: verb,
					scope: PermissionGrantEntityType.PROPOSAL,
				}),
			]),
		);
	});

	it('extends to opportunities inherited from a funder', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const funder = await createTestFunder(db, testUserAuthContext);
		const opportunity = await createTestOpportunity(db, testUserAuthContext, {
			funderShortCode: funder.shortCode,
		});

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		expect(
			await hasOpportunityPermission(db, testUserAuthContext, {
				opportunityId: opportunity.id,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.OPPORTUNITY,
			}),
		).toBe(true);
	});

	it('extends to sources inherited from a data provider', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const dataProvider = await createTestDataProvider(db, testUserAuthContext);
		const source = await createTestSource(db, testUserAuthContext, {
			dataProviderShortCode: dataProvider.shortCode,
		});

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: dataProvider.shortCode,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		await expectAllTrue([
			hasDataProviderPermission(db, testUserAuthContext, {
				dataProviderShortCode: dataProvider.shortCode,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.DATA_PROVIDER,
			}),
			hasSourcePermission(db, testUserAuthContext, {
				sourceId: source.id,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.SOURCE,
			}),
		]);
	});

	it('extends to a proposal inherited from an opportunity', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser);
		const opportunity = await createTestOpportunity(db, testUserAuthContext);
		const proposal = await createTestProposal(db, testUserAuthContext, {
			externalId: 'any-scope-inherited-proposal',
			opportunityId: opportunity.id,
		});

		await agent
			.post('/permissionGrants')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
				opportunityId: opportunity.id,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			})
			.expect(201);

		expect(
			await hasProposalPermission(db, testUserAuthContext, {
				proposalId: proposal.id,
				permission: PermissionGrantVerb.VIEW,
				scope: PermissionGrantEntityType.PROPOSAL,
			}),
		).toBe(true);
	});
});
