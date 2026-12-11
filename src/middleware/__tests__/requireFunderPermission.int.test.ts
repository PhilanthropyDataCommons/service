import { requireFunderPermission } from '../requireFunderPermission';
import {
	ForbiddenError,
	InputValidationError,
	NotFoundError,
	UnauthorizedError,
} from '../../errors';
import {
	getDatabase,
	createPermissionGrant,
	loadSystemUser,
} from '../../database';
import {
	getAuthContext,
	getTestAuthContextId,
	getMockedUser,
	loadTestUser,
} from '../../test/utils';
import {
	createTestEphemeralAuthContext,
	createTestFunder,
} from '../../test/factories';
import { getMockRequest, getMockResponse } from '../../test/mockExpress';
import {
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	stringToKeycloakId,
} from '../../types';
import type { AuthenticatedRequest } from '../../types';

describe('requireFunderPermission', () => {
	it('calls next with an UnauthorizedError when request lacks AuthContext', (done) => {
		const req = getMockRequest();
		const res = getMockResponse();
		const nextMock = jest.fn((error: unknown) => {
			expect(error).toBeInstanceOf(UnauthorizedError);
			expect(error).toMatchObject({
				message: 'The request lacks an AuthContext.',
			});
			done();
		});

		void requireFunderPermission(PermissionGrantVerb.VIEW)(req, res, nextMock);
	});

	it('calls next without error when user is an administrator', (done) => {
		const req = getMockRequest() as AuthenticatedRequest;
		const res = getMockResponse();
		req.authContextId = getTestAuthContextId(getMockedUser());
		req.user = getMockedUser();
		req.role = {
			isAdministrator: true,
			canViewUsersInKeycloak: false,
			canViewOrganizationsInKeycloak: false,
		};
		req.params = { funderShortCode: 'test_funder' };
		const nextMock = jest.fn((error: unknown) => {
			expect(error).toBe(undefined);
			done();
		});

		void requireFunderPermission(PermissionGrantVerb.VIEW)(req, res, nextMock);
	});

	it('calls next with an InputValidationError when funderShortCode is invalid', (done) => {
		const req = getMockRequest() as AuthenticatedRequest;
		const res = getMockResponse();
		req.authContextId = getTestAuthContextId(getMockedUser());
		req.user = getMockedUser();
		req.role = {
			isAdministrator: false,
			canViewUsersInKeycloak: false,
			canViewOrganizationsInKeycloak: false,
		};
		req.params = { funderShortCode: 'invalid short code with spaces' };
		const nextMock = jest.fn((error: unknown) => {
			expect(error).toBeInstanceOf(InputValidationError);
			expect(error).toMatchObject({
				message: 'Invalid funderShortCode.',
			});
			done();
		});

		void requireFunderPermission(PermissionGrantVerb.VIEW)(req, res, nextMock);
	});

	it('calls next with a ForbiddenError when user lacks permission but can view the funder', (done) => {
		void (async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const unpermittedFunder = await createTestFunder(db, testUserAuthContext);

			const req = getMockRequest() as AuthenticatedRequest;
			const res = getMockResponse();
			req.authContextId = getTestAuthContextId(testUser);
			req.user = testUser;
			req.role = {
				isAdministrator: false,
				canViewUsersInKeycloak: false,
				canViewOrganizationsInKeycloak: false,
			};
			req.params = { funderShortCode: unpermittedFunder.shortCode };
			const nextMock = jest.fn((error: unknown) => {
				expect(error).toBeInstanceOf(ForbiddenError);
				expect(error).toMatchObject({
					message:
						'Authenticated user does not have permission to perform this action.',
				});
				done();
			});

			void requireFunderPermission(PermissionGrantVerb.EDIT)(
				req,
				res,
				nextMock,
			);
		})();
	});

	it('calls next with a NotFoundError when the funder does not exist', (done) => {
		void (async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);

			const req = getMockRequest() as AuthenticatedRequest;
			const res = getMockResponse();
			req.authContextId = getTestAuthContextId(testUser);
			req.user = testUser;
			req.role = {
				isAdministrator: false,
				canViewUsersInKeycloak: false,
				canViewOrganizationsInKeycloak: false,
			};
			req.params = { funderShortCode: 'nonexistentfunder' };
			const nextMock = jest.fn((error: unknown) => {
				expect(error).toBeInstanceOf(NotFoundError);
				done();
			});

			void requireFunderPermission(PermissionGrantVerb.EDIT)(
				req,
				res,
				nextMock,
			);
		})();
	});

	it('calls next without error when user has the required permission', (done) => {
		void (async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const permittedFunder = await createTestFunder(db, testUserAuthContext);

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: permittedFunder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.EDIT],
			});

			const req = getMockRequest() as AuthenticatedRequest;
			const res = getMockResponse();
			req.authContextId = getTestAuthContextId(testUser);
			req.user = testUser;
			req.role = {
				isAdministrator: false,
				canViewUsersInKeycloak: false,
				canViewOrganizationsInKeycloak: false,
			};
			req.params = { funderShortCode: permittedFunder.shortCode };
			const nextMock = jest.fn((error: unknown) => {
				expect(error).toBe(undefined);
				done();
			});

			void requireFunderPermission(PermissionGrantVerb.EDIT)(
				req,
				res,
				nextMock,
			);
		})();
	});

	it('calls next with a ForbiddenError when the auth context has expired', (done) => {
		void (async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const permittedFunder = await createTestFunder(db, testUserAuthContext);

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: permittedFunder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.EDIT],
			});
			await db.query(
				`UPDATE ephemeral_auth_contexts
				SET not_after = now() - interval '1 second'
				WHERE token_id = :tokenId;`,
				{ tokenId: getTestAuthContextId(testUser) },
			);

			const req = getMockRequest() as AuthenticatedRequest;
			const res = getMockResponse();
			req.authContextId = getTestAuthContextId(testUser);
			req.user = testUser;
			req.role = {
				isAdministrator: false,
				canViewUsersInKeycloak: false,
				canViewOrganizationsInKeycloak: false,
			};
			req.params = { funderShortCode: permittedFunder.shortCode };
			const nextMock = jest.fn((error: unknown) => {
				expect(error).toBeInstanceOf(ForbiddenError);
				done();
			});

			void requireFunderPermission(PermissionGrantVerb.EDIT)(
				req,
				res,
				nextMock,
			);
		})();
	});

	it('calls next with a ForbiddenError when the auth context listing the permitted user group has expired', (done) => {
		void (async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const permittedFunder = await createTestFunder(db, systemUserAuthContext);
			const organizationId = stringToKeycloakId(
				'0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
			);

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: organizationId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: permittedFunder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.EDIT],
			});
			const { tokenId } = await createTestEphemeralAuthContext(
				db,
				null,
				{
					userKeycloakUserId: testUser.keycloakUserId,
					notAfter: '2000-01-01T00:00:00.000Z',
				},
				[organizationId],
			);

			const req = getMockRequest() as AuthenticatedRequest;
			const res = getMockResponse();
			req.authContextId = tokenId;
			req.user = testUser;
			req.role = {
				isAdministrator: false,
				canViewUsersInKeycloak: false,
				canViewOrganizationsInKeycloak: false,
			};
			req.params = { funderShortCode: permittedFunder.shortCode };
			const nextMock = jest.fn((error: unknown) => {
				expect(error).toBeInstanceOf(ForbiddenError);
				done();
			});

			void requireFunderPermission(PermissionGrantVerb.EDIT)(
				req,
				res,
				nextMock,
			);
		})();
	});

	it('calls next with a ForbiddenError when user has a different permission than required', (done) => {
		void (async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const viewOnlyFunder = await createTestFunder(db, testUserAuthContext);

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: viewOnlyFunder.shortCode,
				scope: [PermissionGrantEntityType.FUNDER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const req = getMockRequest() as AuthenticatedRequest;
			const res = getMockResponse();
			req.authContextId = getTestAuthContextId(testUser);
			req.user = testUser;
			req.role = {
				isAdministrator: false,
				canViewUsersInKeycloak: false,
				canViewOrganizationsInKeycloak: false,
			};
			req.params = { funderShortCode: viewOnlyFunder.shortCode };
			const nextMock = jest.fn((error: unknown) => {
				expect(error).toBeInstanceOf(ForbiddenError);
				expect(error).toMatchObject({
					message:
						'Authenticated user does not have permission to perform this action.',
				});
				done();
			});

			void requireFunderPermission(PermissionGrantVerb.EDIT)(
				req,
				res,
				nextMock,
			);
		})();
	});
});
