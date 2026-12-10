import request from 'supertest';
import { app } from '../app';
import {
	getDatabase,
	createChangemakerFieldValueBatch,
	createChangemakerFieldValue,
	createEphemeralUserGroupAssociation,
	loadPermissionGrantBundle,
	loadSystemUser,
	createPermissionGrant,
} from '../database';
import {
	expectArrayContaining,
	expectNumber,
	expectObjectContaining,
	expectString,
	expectTimestamp,
} from '../test/asymettricMatchers';
import {
	createTestBaseField,
	createTestChangemaker,
	createTestFile,
	createTestSource,
} from '../test/factories';
import { NO_LIMIT, NO_OFFSET } from '../constants';
import { getAuthContext, loadTestUser } from '../test/utils';
import {
	mockJwt as authHeader,
	mockJwtWithAdminRole as adminUserAuthHeader,
} from '../test/mockJwt';
import {
	BaseFieldCategory,
	BaseFieldDataType,
	BaseFieldSensitivityClassification,
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	stringToKeycloakId,
} from '../types';

describe('POST /changemakerFieldValues', () => {
	it('Successfully creates a changemaker field value', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(201);

		expect(result.body).toMatchObject({
			id: expectNumber(),
			changemakerId: changemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch.id,
			value: 'Test value',
			goodAsOf: '2024-01-01T00:00:00+00:00',
			isValid: true,
			createdAt: expectTimestamp(),
		});
	});

	it('grants the creator a manage permission on the new changemaker field value', async () => {
		const db = getDatabase();
		const systemUser = await loadSystemUser(db, null);
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);
		const changemaker = await createTestChangemaker(db, testUserAuthContext);
		const baseField = await createTestBaseField(db, null);
		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});
		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: null,
			},
		);
		await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Self-grant value',
				goodAsOf: '2024-01-01T00:00:00Z',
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
					contextEntityType: 'changemakerFieldValue',
					scope: ['any'],
					verbs: ['manage'],
				}),
			]),
		);
	});

	it('Allows multiple values for same changemaker+field+batch combination', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		// Create first value
		await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'First value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(201);

		// Create second value with same changemaker+field+batch
		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Second value',
				goodAsOf: '2024-02-01T00:00:00Z',
			})
			.expect(201);

		expect(result.body).toMatchObject({
			value: 'Second value',
			goodAsOf: '2024-02-01T00:00:00+00:00',
		});
	});

	it('Returns 400 when request body is invalid', async () => {
		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(authHeader)
			.send({
				// Missing required fields
				value: 'Test value',
			})
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'InputValidationError',
		});
	});

	it('Returns 400 when changemakerId is not an integer', async () => {
		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(authHeader)
			.send({
				changemakerId: 'not-a-number',
				baseFieldShortCode: 'test',
				batchId: 1,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'InputValidationError',
		});
	});

	it('Accepts null for goodAsOf', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: null,
			})
			.expect(201);

		expect(result.body).toMatchObject({
			id: expectNumber(),
			changemakerId: changemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch.id,
			value: 'Test value',
			goodAsOf: null,
			isValid: true,
			createdAt: expectTimestamp(),
		});
	});

	it('Returns 401 when not authenticated', async () => {
		await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.send({
				changemakerId: 1,
				baseFieldShortCode: 'test',
				batchId: 1,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(401);
	});

	it('Returns 403 when user can view the changemaker but lacks create permission on changemakerFieldValue', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		// No permissions granted to test user

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(authHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(403);

		expect(result.body).toMatchObject({
			name: 'ForbiddenError',
			message:
				'Authenticated user does not have permission to create field values for the specified changemaker.',
		});
	});

	it('Allows non-admin user with create permission on changemakerFieldValue to create', async () => {
		const db = getDatabase();
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		// Grant create permission on changemakerFieldValue scope
		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
			changemakerId: changemaker.id,
			scope: [PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE],
			verbs: [PermissionGrantVerb.CREATE],
		});

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(authHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value from permissioned user',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(201);

		expect(result.body).toMatchObject({
			id: expectNumber(),
			changemakerId: changemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch.id,
			value: 'Test value from permissioned user',
			isValid: true,
		});
	});

	it('returns the file when the batch creator created the file', async () => {
		const db = getDatabase();
		const testUserAuthContext = getAuthContext(await loadTestUser(db), true);
		const changemaker = await createTestChangemaker(db, testUserAuthContext);
		const baseField = await createTestBaseField(db, null, {
			dataType: BaseFieldDataType.FILE,
		});
		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});
		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{ sourceId: source.id, notes: null },
		);
		const file = await createTestFile(db, testUserAuthContext);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: file.id.toString(),
				goodAsOf: null,
			})
			.expect(201);

		expect(result.body).toMatchObject({
			value: file.id.toString(),
			file: expectObjectContaining({
				id: file.id,
				downloadUrl: expectString(),
			}),
		});
	});

	it('does not return a file created by someone other than the batch creator', async () => {
		const db = getDatabase();
		const systemUserAuthContext = getAuthContext(
			await loadSystemUser(db, null),
		);
		const testUserAuthContext = getAuthContext(await loadTestUser(db), true);
		const changemaker = await createTestChangemaker(db, testUserAuthContext);
		const baseField = await createTestBaseField(db, null, {
			dataType: BaseFieldDataType.FILE,
		});
		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});
		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{ sourceId: source.id, notes: null },
		);
		const otherUsersFile = await createTestFile(db, systemUserAuthContext);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: otherUsersFile.id.toString(),
				goodAsOf: null,
			})
			.expect(201);

		expect(result.body).toMatchObject({
			value: otherUsersFile.id.toString(),
			file: null,
		});
	});

	it('Returns 404 when base field does not exist', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: 'nonexistent_field',
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(404);

		expect(result.body).toMatchObject({
			name: 'NotFoundError',
			message: expectString(),
		});
	});

	it('Returns 422 when base field is not organization category', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const proposalField = await createTestBaseField(db, null, {
			category: BaseFieldCategory.PROJECT,
			sensitivityClassification: BaseFieldSensitivityClassification.PUBLIC,
		});

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: proposalField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(422);

		expect(result.body).toMatchObject({
			name: 'UnprocessableEntityError',
		});
	});

	it('Returns 422 when base field is forbidden', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const forbiddenField = await createTestBaseField(db, null, {
			sensitivityClassification: BaseFieldSensitivityClassification.FORBIDDEN,
		});

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: forbiddenField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(422);

		expect(result.body).toMatchObject({
			name: 'UnprocessableEntityError',
		});
	});

	it('Returns 404 when batch does not exist', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: 99999,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(404);

		expect(result.body).toMatchObject({
			name: 'NotFoundError',
			message: expectString(),
		});
	});

	it('Returns 404 when changemaker does not exist', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const result = await request(app)
			.post('/changemakerFieldValues')
			.type('application/json')
			.set(adminUserAuthHeader)
			.send({
				changemakerId: 99999,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				goodAsOf: '2024-01-01T00:00:00Z',
			})
			.expect(404);

		expect(result.body).toMatchObject({
			name: 'NotFoundError',
			message: expectString(),
		});
	});
});

describe('GET /changemakerFieldValues', () => {
	it('Returns paginated field values for admin user', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const firstValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'First value',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		const secondValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Second value',
				isValid: true,
				goodAsOf: '2024-02-01T00:00:00Z',
			},
		);

		const result = await request(app)
			.get('/changemakerFieldValues')
			.set(adminUserAuthHeader)
			.expect(200);

		expect(result.body).toStrictEqual({
			total: 2,
			entries: [secondValue, firstValue],
		});
	});

	it('Only returns field values for changemakers user has view permission on', async () => {
		const db = getDatabase();
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const visibleChangemaker = await createTestChangemaker(
			db,
			testUserAuthContext,
			{
				name: 'Visible Organization',
			},
		);

		const hiddenChangemaker = await createTestChangemaker(
			db,
			testUserAuthContext,
			{
				name: 'Hidden Organization',
			},
		);

		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
			changemakerId: visibleChangemaker.id,
			scope: [
				PermissionGrantEntityType.CHANGEMAKER,
				PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE,
			],
			verbs: [PermissionGrantVerb.VIEW],
		});

		const baseField = await createTestBaseField(db, null);

		const visibleSource = await createTestSource(db, testUserAuthContext, {
			changemakerId: visibleChangemaker.id,
		});

		const hiddenSource = await createTestSource(db, testUserAuthContext, {
			changemakerId: hiddenChangemaker.id,
		});

		const visibleBatch = await createChangemakerFieldValueBatch(
			db,
			systemUserAuthContext,
			{
				sourceId: visibleSource.id,
				notes: 'Visible batch',
			},
		);

		const hiddenBatch = await createChangemakerFieldValueBatch(
			db,
			systemUserAuthContext,
			{
				sourceId: hiddenSource.id,
				notes: 'Hidden batch',
			},
		);

		const visibleValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: visibleChangemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: visibleBatch.id,
				value: 'Visible value',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		await createChangemakerFieldValue(db, null, {
			changemakerId: hiddenChangemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: hiddenBatch.id,
			value: 'Hidden value',
			isValid: true,
			goodAsOf: '2024-02-01T00:00:00Z',
		});

		const result = await request(app)
			.get('/changemakerFieldValues')
			.set(authHeader)
			.expect(200);

		expect(result.body).toStrictEqual({
			total: 1,
			entries: [visibleValue],
		});
	});

	it('Returns empty entries when user has no permissions', async () => {
		const db = getDatabase();
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser, true);
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		await createChangemakerFieldValue(db, null, {
			changemakerId: changemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch.id,
			value: 'Test value',
			isValid: true,
			goodAsOf: '2024-01-01T00:00:00Z',
		});

		// Also create a userGroup permission grant with an EXPIRED association
		// to verify that expired associations don't grant access
		const expiredOrgId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER_GROUP,
			granteeKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
			contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
			changemakerId: changemaker.id,
			scope: [PermissionGrantEntityType.CHANGEMAKER],
			verbs: [PermissionGrantVerb.VIEW],
		});
		await createEphemeralUserGroupAssociation(db, null, {
			userKeycloakUserId: testUser.keycloakUserId,
			userGroupKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
			notAfter: new Date(Date.now() - 3600000).toISOString(), // Expired 1 hour ago
		});

		const result = await request(app)
			.get('/changemakerFieldValues')
			.set(authHeader)
			.expect(200);

		expect(result.body).toStrictEqual({
			total: 0,
			entries: [],
		});
	});

	it('Filters by changemakerFieldValueBatch', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch1 = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'First batch',
			},
		);

		const batch2 = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Second batch',
			},
		);

		const valueInBatch1 = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch1.id,
				value: 'Value in batch 1',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		await createChangemakerFieldValue(db, null, {
			changemakerId: changemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch2.id,
			value: 'Value in batch 2',
			isValid: true,
			goodAsOf: '2024-02-01T00:00:00Z',
		});

		const result = await request(app)
			.get(`/changemakerFieldValues?changemakerFieldValueBatch=${batch1.id}`)
			.set(adminUserAuthHeader)
			.expect(200);

		expect(result.body).toStrictEqual({
			total: 1,
			entries: [valueInBatch1],
		});
	});

	it('Filters by changemaker', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker1 = await createTestChangemaker(db, testUserAuthContext, {
			name: 'First Organization',
		});

		const changemaker2 = await createTestChangemaker(db, testUserAuthContext, {
			name: 'Second Organization',
		});

		const baseField = await createTestBaseField(db, null);

		const source1 = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker1.id,
		});

		const source2 = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker2.id,
		});

		const batch1 = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source1.id,
				notes: 'Batch 1',
			},
		);

		const batch2 = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source2.id,
				notes: 'Batch 2',
			},
		);

		const valueForChangemaker1 = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker1.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch1.id,
				value: 'Value for changemaker 1',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		await createChangemakerFieldValue(db, null, {
			changemakerId: changemaker2.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch2.id,
			value: 'Value for changemaker 2',
			isValid: true,
			goodAsOf: '2024-02-01T00:00:00Z',
		});

		const result = await request(app)
			.get(`/changemakerFieldValues?changemaker=${changemaker1.id}`)
			.set(adminUserAuthHeader)
			.expect(200);

		expect(result.body).toStrictEqual({
			total: 1,
			entries: [valueForChangemaker1],
		});
	});

	it('Filters by both changemakerFieldValueBatch and changemaker', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch1 = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'First batch',
			},
		);

		const batch2 = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Second batch',
			},
		);

		const targetValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch1.id,
				value: 'Target value',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		await createChangemakerFieldValue(db, null, {
			changemakerId: changemaker.id,
			baseFieldShortCode: baseField.shortCode,
			batchId: batch2.id,
			value: 'Other value',
			isValid: true,
			goodAsOf: '2024-02-01T00:00:00Z',
		});

		const result = await request(app)
			.get(
				`/changemakerFieldValues?changemakerFieldValueBatch=${batch1.id}&changemaker=${changemaker.id}`,
			)
			.set(adminUserAuthHeader)
			.expect(200);

		expect(result.body).toStrictEqual({
			total: 1,
			entries: [targetValue],
		});
	});

	it('Returns 400 for invalid changemakerFieldValueBatch parameter', async () => {
		const result = await request(app)
			.get('/changemakerFieldValues?changemakerFieldValueBatch=not-a-number')
			.set(authHeader)
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'InputValidationError',
		});
	});

	it('Returns 401 when not authenticated', async () => {
		await request(app).get('/changemakerFieldValues').expect(401);
	});
});

describe('GET /changemakerFieldValues/:fieldValueId', () => {
	it('Returns a specific field value for admin user', async () => {
		const db = getDatabase();
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const fieldValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		const result = await request(app)
			.get(`/changemakerFieldValues/${fieldValue.id}`)
			.set(adminUserAuthHeader)
			.expect(200);

		expect(result.body).toStrictEqual(fieldValue);
	});

	it('Returns field value when user has view permission on changemaker', async () => {
		const db = getDatabase();
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser);
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER,
			granteeUserKeycloakUserId: testUser.keycloakUserId,
			contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
			changemakerId: changemaker.id,
			scope: [
				PermissionGrantEntityType.CHANGEMAKER,
				PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE,
			],
			verbs: [PermissionGrantVerb.VIEW],
		});

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			systemUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const fieldValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		const result = await request(app)
			.get(`/changemakerFieldValues/${fieldValue.id}`)
			.set(authHeader)
			.expect(200);

		expect(result.body).toStrictEqual(fieldValue);
	});

	it('Returns 404 when user lacks view permission on changemaker', async () => {
		const db = getDatabase();
		const systemUser = await loadSystemUser(db, null);
		const systemUserAuthContext = getAuthContext(systemUser, true);
		const testUser = await loadTestUser(db);
		const testUserAuthContext = getAuthContext(testUser, true);

		const changemaker = await createTestChangemaker(db, testUserAuthContext);

		const baseField = await createTestBaseField(db, null);

		const source = await createTestSource(db, testUserAuthContext, {
			changemakerId: changemaker.id,
		});

		const batch = await createChangemakerFieldValueBatch(
			db,
			testUserAuthContext,
			{
				sourceId: source.id,
				notes: 'Test batch',
			},
		);

		const fieldValue = await createChangemakerFieldValue(
			db,
			testUserAuthContext,
			{
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'Test value',
				isValid: true,
				goodAsOf: '2024-01-01T00:00:00Z',
			},
		);

		// Also create a userGroup permission grant with an EXPIRED association
		// to verify that expired associations don't grant access
		const expiredOrgId = 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff';
		await createPermissionGrant(db, systemUserAuthContext, {
			granteeType: PermissionGrantGranteeType.USER_GROUP,
			granteeKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
			contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
			changemakerId: changemaker.id,
			scope: [PermissionGrantEntityType.CHANGEMAKER],
			verbs: [PermissionGrantVerb.VIEW],
		});
		await createEphemeralUserGroupAssociation(db, null, {
			userKeycloakUserId: testUser.keycloakUserId,
			userGroupKeycloakOrganizationId: stringToKeycloakId(expiredOrgId),
			notAfter: new Date(Date.now() - 3600000).toISOString(), // Expired 1 hour ago
		});

		const result = await request(app)
			.get(`/changemakerFieldValues/${fieldValue.id}`)
			.set(authHeader)
			.expect(404);

		expect(result.body).toMatchObject({
			name: 'NotFoundError',
		});
	});

	it('Returns 404 when field value does not exist', async () => {
		const result = await request(app)
			.get('/changemakerFieldValues/999999')
			.set(adminUserAuthHeader)
			.expect(404);

		expect(result.body).toMatchObject({
			name: 'NotFoundError',
		});
	});

	it('Returns 400 when fieldValueId is not a valid integer', async () => {
		const result = await request(app)
			.get('/changemakerFieldValues/not-a-number')
			.set(authHeader)
			.expect(400);

		expect(result.body).toMatchObject({
			name: 'InputValidationError',
		});
	});

	it('Returns 401 when not authenticated', async () => {
		await request(app).get('/changemakerFieldValues/1').expect(401);
	});
});
