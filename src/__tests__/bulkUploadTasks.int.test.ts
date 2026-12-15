import request from 'supertest';
import { app } from '../app';
import {
	getDatabase,
	createApplicationForm,
	createBulkUploadTask,
	loadPermissionGrantBundle,
	loadSystemSource,
	loadSystemUser,
	loadTableMetrics,
	createPermissionGrant,
} from '../database';
import {
	createTestDataProvider,
	createTestFile,
	createTestFunder,
	createTestOpportunity,
	createTestSource,
	createTestUser,
} from '../test/factories';
import { NO_LIMIT, NO_OFFSET } from '../constants';
import { getAuthContext, loadTestUser } from '../test/utils';
import {
	expectArray,
	expectArrayContaining,
	expectNumber,
	expectObject,
	expectObjectContaining,
	expectString,
	expectTimestamp,
} from '../test/asymettricMatchers';
import {
	mockJwt as authHeader,
	mockJwtWithoutSub as authHeaderWithNoSub,
	mockJwtWithAdminRole as authHeaderWithAdminRole,
} from '../test/mockJwt';
import {
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	TaskStatus,
	type WritableBulkUploadTask,
	keycloakIdToString,
} from '../types';

describe('/tasks/bulkUploads', () => {
	describe('GET /', () => {
		it('requires authentication', async () => {
			await request(app).get('/tasks/bulkUploads').expect(401);
		});

		it('requires a user', async () => {
			await request(app)
				.get('/tasks/bulkUploads')
				.set(authHeaderWithNoSub)
				.expect(401);
		});

		it('returns an empty Bundle when no data is present', async () => {
			await request(app).get('/tasks/bulkUploads').set(authHeader).expect(200, {
				total: 0,
				entries: [],
			});
		});

		it('returns all bulk upload tasks that the user is allowed to view', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const systemSource = await loadSystemSource(db, null);
			const visibleFunder = await createTestFunder(db, systemUserAuthContext);
			const anotherFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: visibleFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const firstProposalsDataFile = await createTestFile(
				db,
				testUserAuthContext,
			);
			const secondProposalsDataFile = await createTestFile(
				db,
				testUserAuthContext,
			);

			const firstOpportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: visibleFunder.shortCode,
				},
			);
			const firstApplicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: firstOpportunity.id,
					name: null,
				},
			);
			const secondOpportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: anotherFunder.shortCode,
				},
			);
			const secondApplicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: secondOpportunity.id,
					name: null,
				},
			);

			const visibleBulkUpload = await createBulkUploadTask(
				db,
				testUserAuthContext,
				{
					sourceId: systemSource.id,
					applicationFormId: firstApplicationForm.id,
					proposalsDataFileId: firstProposalsDataFile.id,
					attachmentsArchiveFileId: null,
					status: TaskStatus.PENDING,
				},
			);
			await createBulkUploadTask(db, testUserAuthContext, {
				sourceId: systemSource.id,
				applicationFormId: secondApplicationForm.id,
				proposalsDataFileId: secondProposalsDataFile.id,
				attachmentsArchiveFileId: null,
				status: TaskStatus.COMPLETED,
			});

			await request(app)
				.get('/tasks/bulkUploads')
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 1,
						entries: [visibleBulkUpload],
					});
				});
		});

		it('returns all bulk uploads for administrative users', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const anotherUser = await createTestUser(db, null);
			const anotherUserAuthContext = getAuthContext(anotherUser);
			const firstProposal = await createTestFile(db, testUserAuthContext);
			const secondProposal = await createTestFile(db, testUserAuthContext);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const firstBulkUploadTask = await createBulkUploadTask(
				db,
				testUserAuthContext,
				{
					sourceId: systemSource.id,
					applicationFormId: applicationForm.id,
					proposalsDataFileId: firstProposal.id,
					attachmentsArchiveFileId: null,
					status: TaskStatus.PENDING,
				},
			);
			const secondBulkUploadTask = await createBulkUploadTask(
				db,
				anotherUserAuthContext,
				{
					sourceId: systemSource.id,
					applicationFormId: applicationForm.id,
					proposalsDataFileId: secondProposal.id,
					attachmentsArchiveFileId: null,
					status: TaskStatus.COMPLETED,
				},
			);

			await request(app)
				.get('/tasks/bulkUploads')
				.set(authHeaderWithAdminRole)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 2,
						entries: [secondBulkUploadTask, firstBulkUploadTask],
					});
				});
		});

		it('returns upload tasks for specified createdBy user', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const anotherUser = await createTestUser(db, null);
			const anotherUserAuthContext = getAuthContext(anotherUser);
			const firstProposalsFile = await createTestFile(db, testUserAuthContext);
			const secondProposalsFile = await createTestFile(
				db,
				anotherUserAuthContext,
			);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			await createBulkUploadTask(db, testUserAuthContext, {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: firstProposalsFile.id,
				attachmentsArchiveFileId: null,
				status: TaskStatus.PENDING,
			});
			const visibleBulkUploadTask = await createBulkUploadTask(
				db,
				anotherUserAuthContext,
				{
					sourceId: systemSource.id,
					applicationFormId: applicationForm.id,
					proposalsDataFileId: secondProposalsFile.id,
					attachmentsArchiveFileId: null,
					status: TaskStatus.COMPLETED,
				},
			);

			await request(app)
				.get(
					`/tasks/bulkUploads?createdBy=${keycloakIdToString(anotherUser.keycloakUserId)}`,
				)
				.set(authHeaderWithAdminRole)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 1,
						entries: [visibleBulkUploadTask],
					});
				});
		});

		it('returns upload tasks for the admin user when createdBy is set to me as an admin', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const anotherUser = await createTestUser(db, null);
			const anotherUserAuthContext = getAuthContext(anotherUser);
			const firstProposalsFile = await createTestFile(db, testUserAuthContext);
			const secondProposalsFile = await createTestFile(
				db,
				anotherUserAuthContext,
			);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const visibleBulkUploadTask = await createBulkUploadTask(
				db,
				testUserAuthContext,
				{
					sourceId: systemSource.id,
					applicationFormId: applicationForm.id,
					proposalsDataFileId: firstProposalsFile.id,
					attachmentsArchiveFileId: null,
					status: TaskStatus.PENDING,
				},
			);
			await createBulkUploadTask(db, anotherUserAuthContext, {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: secondProposalsFile.id,
				attachmentsArchiveFileId: null,
				status: TaskStatus.COMPLETED,
			});

			await request(app)
				.get(`/tasks/bulkUploads?createdBy=me`)
				.set(authHeaderWithAdminRole)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 1,
						entries: [visibleBulkUploadTask],
					});
				});
		});

		it('supports pagination', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const bulkUploadTasks = (
				await Promise.all(
					Array.from(Array(20)).map(async () => {
						const proposalsDataFile = await createTestFile(
							db,
							testUserAuthContext,
						);
						return await createBulkUploadTask(db, testUserAuthContext, {
							sourceId: systemSource.id,
							applicationFormId: applicationForm.id,
							proposalsDataFileId: proposalsDataFile.id,
							attachmentsArchiveFileId: null,
							status: TaskStatus.COMPLETED,
						});
					}),
				)
			).sort((a, b) => a.id - b.id);

			await request(app)
				.get('/tasks/bulkUploads')
				.query({
					_page: 2,
					_count: 5,
				})
				.set(authHeaderWithAdminRole)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 20,
						entries: [
							bulkUploadTasks[14],
							bulkUploadTasks[13],
							bulkUploadTasks[12],
							bulkUploadTasks[11],
							bulkUploadTasks[10],
						],
					});
				});
		});
	});

	describe('POST /', () => {
		it('requires authentication', async () => {
			await request(app).post('/tasks/bulkUploads/').expect(401);
		});

		it('requires a user', async () => {
			await request(app)
				.post('/tasks/bulkUploads/')
				.set(authHeaderWithNoSub)
				.expect(401);
		});

		it('creates exactly one bulk upload task', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: systemSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.REFERENCE],
			});
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: WritableBulkUploadTask = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: proposalsDataFile.id,
				attachmentsArchiveFileId: null,
			};
			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(201);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');
			const expectedCreatedByUser = await loadTestUser(db);

			expect(before.count).toEqual(0);
			expect(result.body).toEqual({
				id: expectNumber(),
				logs: [],
				sourceId: systemSource.id,
				source: systemSource,
				applicationFormId: applicationForm.id,
				applicationForm: expectObject(),

				proposalsDataFileId: expectNumber(),
				proposalsDataFile,
				attachmentsArchiveFileId: null,
				attachmentsArchiveFile: null,
				status: 'pending',
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				createdByUser: expectedCreatedByUser,
			});
			expect(after.count).toEqual(1);
		});

		it('grants the creator a manage permission on the new bulk upload task', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: systemSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.REFERENCE],
			});
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);
			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);
			await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send({
					sourceId: systemSource.id,
					applicationFormId: applicationForm.id,
					proposalsDataFileId: proposalsDataFile.id,
					attachmentsArchiveFileId: null,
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
						contextEntityType: 'bulkUpload',
						scope: ['any'],
						verbs: ['manage'],
					}),
				]),
			);
		});

		it('creates a bulk upload task with attachments archive file', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: systemSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.REFERENCE],
			});
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);
			const attachmentsArchiveFile = await createTestFile(
				db,
				testUserAuthContext,
			);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send({
					sourceId: systemSource.id,
					applicationFormId: applicationForm.id,
					proposalsDataFileId: proposalsDataFile.id,
					attachmentsArchiveFileId: attachmentsArchiveFile.id,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');
			const expectedCreatedByUser = await loadTestUser(db);

			expect(before.count).toEqual(0);
			expect(result.body).toEqual({
				id: expectNumber(),
				sourceId: systemSource.id,
				source: systemSource,
				applicationFormId: applicationForm.id,
				applicationForm: expectObject(),

				proposalsDataFileId: expectNumber(),
				proposalsDataFile,
				attachmentsArchiveFileId: expectNumber(),
				attachmentsArchiveFile,
				status: 'pending',
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				createdByUser: expectedCreatedByUser,
				logs: [],
			});
			expect(after.count).toEqual(1);
		});

		it('returns 403 forbidden when the user can view the source but lacks reference permission', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: systemSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.VIEW],
			});
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: WritableBulkUploadTask = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: proposalsDataFile.id,
				attachmentsArchiveFileId: null,
			};
			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(403);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');

			expect(before.count).toEqual(0);
			expect(result.body).toEqual({
				details: [{ name: 'ForbiddenError' }],
				message:
					'Authenticated user does not have permission to reference the specified source.',
				name: 'ForbiddenError',
			});
			expect(after.count).toEqual(0);
		});

		it('allows creation when reference permission on the source is inherited from the source data provider', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			const dataProvider = await createTestDataProvider(
				db,
				systemUserAuthContext,
			);
			const dataProviderSource = await createTestSource(
				db,
				systemUserAuthContext,
				{
					dataProviderShortCode: dataProvider.shortCode,
				},
			);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.DATA_PROVIDER,
				dataProviderShortCode: dataProvider.shortCode,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.REFERENCE],
			});
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: WritableBulkUploadTask = {
				sourceId: dataProviderSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: proposalsDataFile.id,
				attachmentsArchiveFileId: null,
			};
			await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(201);
		});

		it('returns 403 forbidden when the user can view the application form but does not have create proposal permission for the associated opportunity', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: WritableBulkUploadTask = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: proposalsDataFile.id,
				attachmentsArchiveFileId: null,
			};
			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(403);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');

			expect(before.count).toEqual(0);
			expect(result.body).toEqual({
				details: [{ name: 'ForbiddenError' }],
				message:
					'Authenticated user does not have permission to create proposals for the specified opportunity.',
				name: 'ForbiddenError',
			});
			expect(after.count).toEqual(0);
		});

		it('returns 404 not found when the application form cannot be viewed or does not exist', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);

			const testData: WritableBulkUploadTask = {
				sourceId: systemSource.id,
				applicationFormId: 999999,
				proposalsDataFileId: proposalsDataFile.id,
				attachmentsArchiveFileId: null,
			};
			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(404);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');

			expect(result.body).toMatchObject({
				name: 'NotFoundError',
				message: expectString(),
			});
			expect(after.count).toEqual(before.count);
		});

		it('returns 400 bad request when no proposalDataFileId is provided', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.EDIT],
			});

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: Omit<WritableBulkUploadTask, 'proposalsDataFileId'> = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				attachmentsArchiveFileId: null,
			};
			const result = await request(app)
				.post('/tasks/bulkUploads')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(400);

			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when an invalid proposalDataFileId is provided', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.OPPORTUNITY],
				verbs: [PermissionGrantVerb.EDIT],
			});

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: Omit<WritableBulkUploadTask, 'proposalsDataFileId'> & {
				proposalsDataFileId: string;
			} = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: 'not a file id',
				attachmentsArchiveFileId: null,
			};
			const result = await request(app)
				.post('/tasks/bulkUploads')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 422 unprocessable entity when user tries to use a file they do not own for proposal data', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testFunder = await createTestFunder(db, systemUserAuthContext);

			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: systemSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.REFERENCE],
			});

			const fileOwnedByAnotherUser = await createTestFile(
				db,
				systemUserAuthContext,
			);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: WritableBulkUploadTask = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: fileOwnedByAnotherUser.id,
				attachmentsArchiveFileId: null,
			};
			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(422);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');

			expect(before.count).toEqual(0);
			expect(result.body).toEqual({
				details: [{ name: 'UnprocessableEntityError' }],
				message:
					'You must be the owner of the file specified by proposalsDataFileId.',
				name: 'UnprocessableEntityError',
			});
			expect(after.count).toEqual(0);
		});

		it('returns 422 unprocessable entity when the user is not the owner of the attachments archive file', async () => {
			const db = getDatabase();
			const systemSource = await loadSystemSource(db, null);
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const testFunder = await createTestFunder(db, systemUserAuthContext);
			const anotherUser = await createTestUser(db, null);
			const anotherUserAuthContext = getAuthContext(anotherUser);
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [
					PermissionGrantEntityType.OPPORTUNITY,
					PermissionGrantEntityType.APPLICATION_FORM,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: testFunder.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.CREATE],
			});
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.SOURCE,
				sourceId: systemSource.id,
				scope: [PermissionGrantEntityType.SOURCE],
				verbs: [PermissionGrantVerb.REFERENCE],
			});
			const proposalsDataFile = await createTestFile(db, testUserAuthContext);
			const attachmentsArchiveFileOwnedByAnotherUser = await createTestFile(
				db,
				anotherUserAuthContext,
			);

			const opportunity = await createTestOpportunity(
				db,
				systemUserAuthContext,
				{
					funderShortCode: testFunder.shortCode,
				},
			);
			const applicationForm = await createApplicationForm(
				db,
				systemUserAuthContext,
				{
					opportunityId: opportunity.id,
					name: null,
				},
			);

			const testData: WritableBulkUploadTask = {
				sourceId: systemSource.id,
				applicationFormId: applicationForm.id,
				proposalsDataFileId: proposalsDataFile.id,
				attachmentsArchiveFileId: attachmentsArchiveFileOwnedByAnotherUser.id,
			};
			const before = await loadTableMetrics(db, 'bulk_upload_tasks');
			const result = await request(app)
				.post('/tasks/bulkUploads/')
				.type('application/json')
				.set(authHeader)
				.send(testData)
				.expect(422);
			const after = await loadTableMetrics(db, 'bulk_upload_tasks');

			expect(before.count).toEqual(0);
			expect(result.body).toEqual({
				details: [{ name: 'UnprocessableEntityError' }],
				message:
					'You must be the owner of the file specified by attachmentsArchiveFileId.',
				name: 'UnprocessableEntityError',
			});
			expect(after.count).toEqual(0);
		});
	});
});
