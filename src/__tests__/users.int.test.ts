import request from 'supertest';
import { app } from '../app';
import {
	createPermissionGrant,
	createUserSyncTask,
	getDatabase,
	loadSystemUser,
	loadTableMetrics,
	loadUserByKeycloakUserId,
} from '../database';
import {
	getMockJwt,
	mockJwt as authHeader,
	mockJwtWithAdminRole as authHeaderWithAdminRole,
	mockJwtWithRealmManagementManageUsersRole as authHeaderWithManageUsersRole,
	mockJwtWithRealmManagementQueryUsersRole as authHeaderWithQueryUsersRole,
	mockJwtWithRealmManagementViewUsersRole as authHeaderWithViewUsersRole,
	mockJwtWithUnrelatedRealmManagementRole as authHeaderWithUnrelatedRealmManagementRole,
} from '../test/mockJwt';
import {
	getAuthContext,
	getTestAuthContext,
	getTestUserKeycloakUserId,
	loadTestUser,
} from '../test/utils';
import {
	createTestChangemaker,
	createTestFunder,
	createTestOrganization,
	createTestUser,
} from '../test/factories';
import {
	expectNumber,
	expectString,
	expectTimestamp,
} from '../test/asymettricMatchers';
import {
	keycloakIdToString,
	nonNullKeycloakIdToString,
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	stringToKeycloakId,
	TaskStatus,
} from '../types';
import type { User } from '../types';

const SYNC_JWT_SCOPE = 'openid kc-admin-api';

const viewUsersSyncAuthHeader = getMockJwt({
	sub: nonNullKeycloakIdToString(getTestUserKeycloakUserId()),
	scope: SYNC_JWT_SCOPE,
	realmManagementRoles: ['view-users'],
});

const manageUsersSyncAuthHeader = getMockJwt({
	sub: nonNullKeycloakIdToString(getTestUserKeycloakUserId()),
	scope: SYNC_JWT_SCOPE,
	realmManagementRoles: ['manage-users'],
});

describe('/users', () => {
	describe('GET /', () => {
		it('requires authentication', async () => {
			await request(app).get('/users').expect(401);
		});

		it('returns the user associated with the requesting user', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			await createTestUser(db, null);

			const response = await request(app)
				.get('/users')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						...testUser,
						createdAt: expectTimestamp(),
					},
				],
			});
		});

		it('does not clear disabled_at when the request token was issued before the account was disabled', async () => {
			const db = getDatabase();
			const testUser = await createTestUser(db, null);
			await db.query(
				"UPDATE users SET disabled_at = now() - interval '1 day' WHERE keycloak_user_id = :keycloakUserId",
				{ keycloakUserId: testUser.keycloakUserId },
			);
			const twoDaysAgo = Math.round(new Date().getTime() / 1000) - 172800;
			const preDisableToken = getMockJwt({
				sub: nonNullKeycloakIdToString(testUser.keycloakUserId),
				iat: twoDaysAgo,
			});

			await request(app).get('/users').set(preDisableToken).expect(200);

			const userAfterRequest = await loadUserByKeycloakUserId(
				db,
				null,
				testUser.keycloakUserId,
			);
			expect(userAfterRequest.disabledAt).not.toBeNull();
		});

		it('clears disabled_at when the request token was issued after the account was disabled', async () => {
			const db = getDatabase();
			const testUser = await createTestUser(db, null);
			await db.query(
				"UPDATE users SET disabled_at = now() - interval '1 day' WHERE keycloak_user_id = :keycloakUserId",
				{ keycloakUserId: testUser.keycloakUserId },
			);
			const postDisableToken = getMockJwt({
				sub: nonNullKeycloakIdToString(testUser.keycloakUserId),
			});

			await request(app).get('/users').set(postDisableToken).expect(200);

			const userAfterRequest = await loadUserByKeycloakUserId(
				db,
				null,
				testUser.keycloakUserId,
			);
			expect(userAfterRequest.disabledAt).toBeNull();
		});

		it('returns all users when the caller carries the pdc-admin realm role but no realm-management user role', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const testUser = await loadTestUser(db);
			const anotherUser = await createTestUser(db, null);
			const { count: userCount } = await loadTableMetrics(db, 'users');

			const response = await request(app)
				.get('/users')
				.set(authHeaderWithAdminRole)
				.expect(200);
			expect(response.body).toEqual({
				total: userCount,
				entries: [anotherUser, testUser, systemUser],
			});
		});

		it('returns all users when the caller carries the query-users realm-management role', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const testUser = await loadTestUser(db);
			const anotherUser = await createTestUser(db, null);
			const { count: userCount } = await loadTableMetrics(db, 'users');

			const response = await request(app)
				.get('/users')
				.set(authHeaderWithQueryUsersRole)
				.expect(200);
			expect(response.body).toEqual({
				total: userCount,
				entries: [anotherUser, testUser, systemUser],
			});
		});

		it('returns all users when the caller carries the view-users realm-management role', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const testUser = await loadTestUser(db);
			const anotherUser = await createTestUser(db, null);
			const { count: userCount } = await loadTableMetrics(db, 'users');

			const response = await request(app)
				.get('/users')
				.set(authHeaderWithViewUsersRole)
				.expect(200);
			expect(response.body).toEqual({
				total: userCount,
				entries: [anotherUser, testUser, systemUser],
			});
		});

		it('returns all users when the caller carries the manage-users realm-management role', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const testUser = await loadTestUser(db);
			const anotherUser = await createTestUser(db, null);
			const { count: userCount } = await loadTableMetrics(db, 'users');

			const response = await request(app)
				.get('/users')
				.set(authHeaderWithManageUsersRole)
				.expect(200);
			expect(response.body).toEqual({
				total: userCount,
				entries: [anotherUser, testUser, systemUser],
			});
		});

		it('returns a specific user when a keycloakUserId is provided', async () => {
			const db = getDatabase();
			const anotherUser = await createTestUser(db, null);

			const response = await request(app)
				.get(
					`/users?keycloakUserId=${keycloakIdToString(anotherUser.keycloakUserId)}`,
				)
				.set(authHeaderWithQueryUsersRole)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [anotherUser],
			});
		});

		it('returns 400 when an invalid keycloakUserId is provided', async () => {
			await request(app)
				.get(`/users?keycloakUserId=thisisnotauuid`)
				.set(authHeaderWithQueryUsersRole)
				.expect(400);
		});

		it('returns according to pagination parameters', async () => {
			const db = getDatabase();
			const createdUsers = await Array.from(Array(20)).reduce<Promise<User[]>>(
				async (p) => {
					const acc = await p;
					const user = await createTestUser(db, null);
					return [...acc, user];
				},
				Promise.resolve([]),
			);
			const { count: userCount } = await loadTableMetrics(db, 'users');

			const response = await request(app)
				.get('/users')
				.query({
					_page: 2,
					_count: 5,
				})
				.set(authHeaderWithQueryUsersRole)
				.expect(200);
			expect(response.body).toEqual({
				total: userCount,
				entries: [
					createdUsers[14],
					createdUsers[13],
					createdUsers[12],
					createdUsers[11],
					createdUsers[10],
				],
			});
		});

		it('returns users holding live memberships in organizations I belong to', async () => {
			const db = getDatabase();
			const organization = await createTestOrganization(db, {
				keycloakOrganizationName: 'Colleaguedome',
			});
			const colleague = await createTestUser(db, null, {
				keycloakUserName: 'Colleague Casey',
			});
			const viewer = await createTestUser(db, null);
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt);',
				{
					userKeycloakUserId: colleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-01T00:00:00Z',
				},
			);
			const memberAuthHeader = getMockJwt({
				sub: nonNullKeycloakIdToString(viewer.keycloakUserId),
				organizations: {
					fooOrganization: { id: organization.keycloakOrganizationId },
				},
			});

			const response = await request(app)
				.get('/users')
				.set(memberAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 2,
				entries: [
					{
						keycloakUserId: viewer.keycloakUserId,
						keycloakUserName: 'Moe',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
					{
						keycloakUserId: colleague.keycloakUserId,
						keycloakUserName: 'Colleague Casey',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
				],
			});
		});

		it('does not return Keycloak-disabled users to callers connected only through organizations', async () => {
			const db = getDatabase();
			const organization = await createTestOrganization(db, {
				keycloakOrganizationName: 'Disableddome',
			});
			const disabledColleague = await createTestUser(db, null, {
				keycloakUserName: 'Disabled Dora',
			});
			await db.query(
				"UPDATE users SET disabled_at = now() - interval '1 day' WHERE keycloak_user_id = :keycloakUserId",
				{ keycloakUserId: disabledColleague.keycloakUserId },
			);
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt);',
				{
					userKeycloakUserId: disabledColleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-02T00:00:00Z',
				},
			);
			const viewer = await createTestUser(db, null);
			const memberAuthHeader = getMockJwt({
				sub: nonNullKeycloakIdToString(viewer.keycloakUserId),
				organizations: {
					fooOrganization: { id: organization.keycloakOrganizationId },
				},
			});

			const response = await request(app)
				.get('/users')
				.set(memberAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						keycloakUserId: viewer.keycloakUserId,
						keycloakUserName: 'Moe',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
				],
			});

			const systemUser = await loadSystemUser(db, null);
			const testUser = await loadTestUser(db);
			const { count: userCount } = await loadTableMetrics(db, 'users');
			const adminResponse = await request(app)
				.get('/users')
				.set(authHeaderWithAdminRole)
				.expect(200);
			expect(adminResponse.body).toEqual({
				total: userCount,
				entries: [
					{
						keycloakUserId: viewer.keycloakUserId,
						keycloakUserName: 'Moe',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
					{
						keycloakUserId: disabledColleague.keycloakUserId,
						keycloakUserName: 'Disabled Dora',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: expectTimestamp(),
					},
					testUser,
					systemUser,
				],
			});
		});

		it('returns members of organizations with linked changemakers I can view', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const organization = await createTestOrganization(db, {
				keycloakOrganizationName: 'Changemakerdome',
			});
			const expectedChangemaker = await createTestChangemaker(
				db,
				systemUserAuthContext,
				{
					keycloakOrganizationId: stringToKeycloakId(
						organization.keycloakOrganizationId,
					),
				},
			);
			const colleague = await createTestUser(db, null, {
				keycloakUserName: 'Colleague Casey',
			});
			const viewer = await createTestUser(db, null);
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt);',
				{
					userKeycloakUserId: colleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-03T00:00:00Z',
				},
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: viewer.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: expectedChangemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await request(app)
				.get('/users')
				.set(
					getMockJwt({ sub: nonNullKeycloakIdToString(viewer.keycloakUserId) }),
				)
				.expect(200);
			expect(response.body).toEqual({
				total: 2,
				entries: [
					{
						keycloakUserId: viewer.keycloakUserId,
						keycloakUserName: 'Moe',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
					{
						keycloakUserId: colleague.keycloakUserId,
						keycloakUserName: 'Colleague Casey',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
				],
			});
		});

		it('does not return users whose membership was disabled', async () => {
			const db = getDatabase();
			const organization = await createTestOrganization(db, {
				keycloakOrganizationName: 'Formerdome',
			});
			const liveColleague = await createTestUser(db, null, {
				keycloakUserName: 'Live Larry',
			});
			const formerColleague = await createTestUser(db, null, {
				keycloakUserName: 'Former Felix',
			});
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt);',
				{
					userKeycloakUserId: liveColleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-06T00:00:00Z',
				},
			);
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at, disabled_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt, :disabledAt);',
				{
					userKeycloakUserId: formerColleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-06T00:00:00Z',
					disabledAt: '4024-02-07T00:00:00Z',
				},
			);
			const viewer = await createTestUser(db, null);
			const memberAuthHeader = getMockJwt({
				sub: nonNullKeycloakIdToString(viewer.keycloakUserId),
				organizations: {
					fooOrganization: { id: organization.keycloakOrganizationId },
				},
			});

			const listResponse = await request(app)
				.get('/users')
				.set(memberAuthHeader)
				.expect(200);
			expect(listResponse.body).toEqual({
				total: 2,
				entries: [
					{
						keycloakUserId: viewer.keycloakUserId,
						keycloakUserName: 'Moe',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
					{
						keycloakUserId: liveColleague.keycloakUserId,
						keycloakUserName: 'Live Larry',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
				],
			});

			const byIdResponse = await request(app)
				.get(
					`/users?keycloakUserId=${keycloakIdToString(
						formerColleague.keycloakUserId,
					)}`,
				)
				.set(memberAuthHeader)
				.expect(200);
			expect(byIdResponse.body).toEqual({
				total: 0,
				entries: [],
			});
		});

		it('returns members of organizations with a manage grant held on a linked entity', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const organization = await createTestOrganization(db, {
				keycloakOrganizationName: 'Managefunderdome',
			});
			const expectedFunder = await createTestFunder(db, systemUserAuthContext, {
				shortCode: 'managefunderdome',
				keycloakOrganizationId: organization.keycloakOrganizationId,
			});
			const colleague = await createTestUser(db, null, {
				keycloakUserName: 'Colleague Casey',
			});
			const viewer = await createTestUser(db, null);
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt);',
				{
					userKeycloakUserId: colleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-05T00:00:00Z',
				},
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: viewer.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: expectedFunder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const response = await request(app)
				.get('/users')
				.set(
					getMockJwt({ sub: nonNullKeycloakIdToString(viewer.keycloakUserId) }),
				)
				.expect(200);
			expect(response.body).toEqual({
				total: 2,
				entries: [
					{
						keycloakUserId: viewer.keycloakUserId,
						keycloakUserName: 'Moe',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
					{
						keycloakUserId: colleague.keycloakUserId,
						keycloakUserName: 'Colleague Casey',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
				],
			});
		});

		it('returns a specific fellow member by keycloakUserId but not unconnected users', async () => {
			const db = getDatabase();
			const organization = await createTestOrganization(db, {
				keycloakOrganizationName: 'Lookupdome',
			});
			const colleague = await createTestUser(db, null, {
				keycloakUserName: 'Colleague Casey',
			});
			const outsider = await createTestUser(db, null, {
				keycloakUserName: 'Outsider Olive',
			});
			const viewer = await createTestUser(db, null);
			await db.query(
				'INSERT INTO user_organization_memberships (user_keycloak_user_id, organization_keycloak_id, synced_from_keycloak_at) VALUES (:userKeycloakUserId, :organizationKeycloakId, :syncedFromKeycloakAt);',
				{
					userKeycloakUserId: colleague.keycloakUserId,
					organizationKeycloakId: organization.keycloakOrganizationId,
					syncedFromKeycloakAt: '4024-02-04T00:00:00Z',
				},
			);
			const memberAuthHeader = getMockJwt({
				sub: nonNullKeycloakIdToString(viewer.keycloakUserId),
				organizations: {
					fooOrganization: { id: organization.keycloakOrganizationId },
				},
			});

			const response = await request(app)
				.get(
					`/users?keycloakUserId=${keycloakIdToString(colleague.keycloakUserId)}`,
				)
				.set(memberAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						keycloakUserId: colleague.keycloakUserId,
						keycloakUserName: 'Colleague Casey',
						createdAt: expectTimestamp(),
						syncedFromKeycloakAt: null,
						disabledAt: null,
					},
				],
			});

			const outsiderResponse = await request(app)
				.get(
					`/users?keycloakUserId=${keycloakIdToString(outsider.keycloakUserId)}`,
				)
				.set(memberAuthHeader)
				.expect(200);
			expect(outsiderResponse.body).toEqual({
				total: 0,
				entries: [],
			});
		});
	});

	describe('POST /users/sync', () => {
		it('requires authentication', async () => {
			await request(app).post('/users/sync').expect(401);
		});

		it('returns 403 when the caller carries no realm-management user roles', async () => {
			await request(app).post('/users/sync').set(authHeader).expect(403);
		});

		it('returns 403 when the caller carries only an unrelated realm-management role', async () => {
			await request(app)
				.post('/users/sync')
				.set(authHeaderWithUnrelatedRealmManagementRole)
				.expect(403);
		});

		it('returns 403 when the caller carries only the query-users realm-management role', async () => {
			// query-users alone cannot see the whole realm, so absence is not evidence of deletion.
			await request(app)
				.post('/users/sync')
				.set(authHeaderWithQueryUsersRole)
				.expect(403);
		});

		it('returns 403 when the token lacks the kc-admin-api scope even with sufficient roles', async () => {
			const response = await request(app)
				.post('/users/sync')
				.set(
					getMockJwt({
						sub: '77777777-7777-4777-8777-777777777777',
						scope: 'openid',
						realmManagementRoles: ['view-users'],
					}),
				)
				.expect(403);
			expect(response.body).toMatchObject({
				name: 'ForbiddenError',
				message:
					'Your token must carry the kc-admin-api scope for the Keycloak Admin REST API to accept it.',
			});
		});

		it('creates a pending user sync task when the caller carries the view-users realm-management role', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);

			const response = await request(app)
				.post('/users/sync')
				.set(viewUsersSyncAuthHeader)
				.expect(201);
			expect(response.body).toEqual({
				id: expectNumber(),
				status: 'pending',
				statusUpdatedAt: expectTimestamp(),
				details: null,
				createdAt: expectTimestamp(),
				createdBy: keycloakIdToString(testUser.keycloakUserId),
			} satisfies Record<string, unknown>);
		});

		it('creates a pending user sync task when the caller carries the view-users realm-management role', async () => {
			await request(app)
				.post('/users/sync')
				.set(viewUsersSyncAuthHeader)
				.expect(201);
		});

		it('creates a pending user sync task when the caller carries the manage-users realm-management role', async () => {
			await request(app)
				.post('/users/sync')
				.set(manageUsersSyncAuthHeader)
				.expect(201);
		});

		it('enqueues the sync job atomically with the task row', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);

			await request(app)
				.post('/users/sync')
				.set(viewUsersSyncAuthHeader)
				.expect(201);

			// The task row and its job commit together: the job is visible as
			// soon as the task is, joined back through the payload.
			const { rows: jobRows } = await db.query<{
				attempts: number;
				maxAttempts: number;
				createdBy: string;
				status: string;
			}>(
				`SELECT
					jobs.attempts AS attempts,
					jobs.max_attempts AS "maxAttempts",
					queues.queue_name AS "queueName",
					task.created_by AS "createdBy",
					task.status AS status
				FROM graphile_worker._private_jobs AS jobs
				JOIN graphile_worker._private_job_queues AS queues ON queues.id = jobs.job_queue_id
				JOIN graphile_worker._private_tasks AS tasks ON tasks.id = jobs.task_id
				JOIN user_sync_tasks AS task ON task.id::text = jobs.payload ->> 'userSyncTaskId'
				WHERE tasks.identifier = 'syncUsersFromKeycloak'`,
			);
			expect(jobRows).toEqual([
				{
					attempts: 0,
					maxAttempts: 1,
					queueName: 'sync_users_or_orgs_from_keycloak',
					createdBy: keycloakIdToString(testUser.keycloakUserId),
					status: 'pending',
				},
			]);
		});
	});

	describe('GET /users/sync/:userSyncTaskId', () => {
		it('requires authentication', async () => {
			await request(app).get('/users/sync/1').expect(401);
		});

		it('returns 400 when the userSyncTaskId is not a valid id', async () => {
			await request(app)
				.get('/users/sync/notanumber')
				.set(authHeaderWithQueryUsersRole)
				.expect(400);
		});

		it('returns the task for the requester', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const userSyncTask = await createUserSyncTask(
				db,
				await getTestAuthContext(db),
				{ status: TaskStatus.PENDING },
			);

			const response = await request(app)
				.get(`/users/sync/${userSyncTask.id}`)
				.set(authHeaderWithQueryUsersRole)
				.expect(200);
			expect(response.body).toEqual({
				id: userSyncTask.id,
				status: 'pending',
				statusUpdatedAt: expectTimestamp(),
				details: null,
				createdAt: expectTimestamp(),
				createdBy: keycloakIdToString(testUser.keycloakUserId),
			} satisfies Record<string, unknown>);
		});

		it('returns 404 for a task requested by a different, non-administrator caller', async () => {
			const db = getDatabase();
			const userSyncTask = await createUserSyncTask(
				db,
				await getTestAuthContext(db),
				{ status: TaskStatus.PENDING },
			);
			const authHeaderForAnotherUser = getMockJwt({
				sub: '22222222-2222-4222-8222-222222222222',
			});

			await request(app)
				.get(`/users/sync/${userSyncTask.id}`)
				.set(authHeaderForAnotherUser)
				.expect(404);
		});

		it('returns the task for an administrator', async () => {
			const db = getDatabase();
			const userSyncTask = await createUserSyncTask(
				db,
				await getTestAuthContext(db),
				{ status: TaskStatus.PENDING },
			);
			const authHeaderForAnotherAdministrator = getMockJwt({
				sub: '33333333-3333-4333-8333-333333333333',
				roles: ['pdc-admin'],
			});

			const response = await request(app)
				.get(`/users/sync/${userSyncTask.id}`)
				.set(authHeaderForAnotherAdministrator)
				.expect(200);
			expect(response.body).toEqual({
				id: userSyncTask.id,
				status: 'pending',
				statusUpdatedAt: expectTimestamp(),
				details: null,
				createdAt: expectTimestamp(),
				createdBy: expectString(),
			} satisfies Record<string, unknown>);
		});
	});
});
