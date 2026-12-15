import request from 'supertest';
import { app } from '../app';
import {
	getDatabase,
	createApplicationForm,
	createApplicationFormField,
	createOrUpdateBaseField,
	createChangemaker,
	createChangemakerFieldValue,
	createChangemakerFieldValueBatch,
	createChangemakerProposal,
	createPermissionGrant,
	createProposalFieldValue,
	createProposalVersion,
	loadPermissionGrantBundle,
	loadSystemSource,
	loadSystemUser,
	loadTableMetrics,
} from '../database';
import {
	createTestBaseField,
	createTestChangemaker,
	createTestDataProvider,
	createTestFile,
	createTestFunder,
	createTestOpportunity,
	createTestProposal,
	createTestSource,
} from '../test/factories';
import { NO_LIMIT, NO_OFFSET } from '../constants';
import {
	ALL_VERBS,
	getAuthContext,
	getFullPermissionsMap,
	getTestUserKeycloakUserId,
	loadTestUser,
} from '../test/utils';
import {
	expectArray,
	expectArrayContaining,
	expectObjectContaining,
	expectString,
	expectTimestamp,
} from '../test/asymettricMatchers';
import {
	mockJwt as authHeader,
	mockJwtWithAdminRole as adminUserAuthHeader,
	mockOrgId,
} from '../test/mockJwt';
import {
	BaseFieldDataType,
	BaseFieldSensitivityClassification,
	PermissionGrantEntityType,
	PermissionGrantGranteeType,
	PermissionGrantVerb,
	PostgresErrorCode,
	stringToKeycloakId,
} from '../types';
import type { TinyPg } from 'tinypg';
import type { AuthContext, Id, KeycloakId } from '../types';

const FULL_CHANGEMAKER_PERMISSIONS = getFullPermissionsMap(
	PermissionGrantEntityType.CHANGEMAKER,
);

const insertTestChangemakers = async (db: TinyPg, authContext: AuthContext) => {
	await createChangemaker(db, authContext, {
		taxId: '11-1111111',
		name: 'Example Inc.',
		keycloakOrganizationId: null,
	});
	await createChangemaker(db, authContext, {
		taxId: '22-2222222',
		name: 'Another Inc.',
		keycloakOrganizationId: '57ceaca8-be48-11ef-8c91-5732d98a77e1',
	});
};

const grantChangemakerView = async (
	db: TinyPg,
	changemakerId: Id,
	granteeUserKeycloakUserId: KeycloakId,
) => {
	const systemUser = await loadSystemUser(db, null);
	const systemUserAuthContext = getAuthContext(systemUser, true);
	await createPermissionGrant(db, systemUserAuthContext, {
		granteeType: PermissionGrantGranteeType.USER,
		granteeUserKeycloakUserId,
		contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
		changemakerId,
		scope: [PermissionGrantEntityType.CHANGEMAKER],
		verbs: [PermissionGrantVerb.VIEW],
	});
};

const setupTestContext = async (db: TinyPg) => {
	const systemSource = await loadSystemSource(db, null);
	const systemUser = await loadSystemUser(db, null);
	const systemUserAuthContext = getAuthContext(systemUser, true);
	const testUser = await loadTestUser(db);
	const testUserAuthContext = getAuthContext(testUser);
	const baseFieldEmail = await createTestBaseField(db, null, {
		shortCode: 'fifty_one_fifty_three',
		dataType: BaseFieldDataType.EMAIL,
	});
	const baseFieldPhone = await createTestBaseField(db, null, {
		shortCode: 'fifty_three_ninety_nine',
		dataType: BaseFieldDataType.PHONE_NUMBER,
	});
	const baseFieldWebsite = await createTestBaseField(db, null, {
		shortCode: 'fifty_four_seventy_one',
		dataType: BaseFieldDataType.URL,
	});
	const firstChangemaker = await createChangemaker(db, testUserAuthContext, {
		name: 'Five thousand one hundred forty seven reasons',
		taxId: '05119',
		keycloakOrganizationId: null,
	});
	const secondChangemaker = await createChangemaker(db, testUserAuthContext, {
		taxId: '5387',
		name: 'Changemaker 5387',
		keycloakOrganizationId: '8b15d276-be48-11ef-a061-5b4a50e82d50',
	});
	const { id: secondChangemakerSourceId } = await createTestSource(
		db,
		testUserAuthContext,
		{
			changemakerId: secondChangemaker.id,
		},
	);
	const firstFunder = await createTestFunder(db, testUserAuthContext, {
		shortCode: 'funder_5393',
		name: 'Funder 5393',
	});

	// Grant test user permission to view proposal field values for this funder
	await createPermissionGrant(db, systemUserAuthContext, {
		granteeType: PermissionGrantGranteeType.USER,
		granteeUserKeycloakUserId: testUser.keycloakUserId,
		contextEntityType: PermissionGrantEntityType.FUNDER,
		funderShortCode: firstFunder.shortCode,
		scope: [
			PermissionGrantEntityType.PROPOSAL,
			PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
		],
		verbs: [PermissionGrantVerb.VIEW],
	});

	const firstFunderOpportunity = await createTestOpportunity(
		db,
		testUserAuthContext,
		{
			funderShortCode: firstFunder.shortCode,
		},
	);
	const { id: firstFunderSourceId } = await createTestSource(
		db,
		testUserAuthContext,
		{
			funderShortCode: firstFunder.shortCode,
		},
	);
	const firstDataProvider = await createTestDataProvider(
		db,
		testUserAuthContext,
	);
	const secondDataProvider = await createTestDataProvider(
		db,
		testUserAuthContext,
	);
	const { id: firstDataProviderSourceId } = await createTestSource(
		db,
		testUserAuthContext,
		{
			dataProviderShortCode: firstDataProvider.shortCode,
		},
	);
	const { id: secondDataProviderSourceId } = await createTestSource(
		db,
		testUserAuthContext,
		{
			dataProviderShortCode: secondDataProvider.shortCode,
		},
	);

	return {
		systemSource,
		systemUser,
		systemUserAuthContext,
		baseFieldEmail,
		baseFieldPhone,
		baseFieldWebsite,
		firstChangemaker,
		secondChangemaker,
		secondChangemakerSourceId,
		firstFunder,
		firstFunderOpportunity,
		firstFunderSourceId,
		firstDataProvider,
		firstDataProviderSourceId,
		secondDataProvider,
		secondDataProviderSourceId,
	};
};

describe('/changemakers', () => {
	describe('GET /', () => {
		it('does not require authentication and returns only public attributes', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await insertTestChangemakers(db, testUserAuthContext);
			await request(app)
				.get('/changemakers')
				.expect(200)
				.expect((res) => {
					expect(res.body).toStrictEqual({
						total: 2,
						entries: [
							{
								id: 2,
								taxId: '22-2222222',
								name: 'Another Inc.',
								fields: [],
								permissions: {},
							},
							{
								id: 1,
								taxId: '11-1111111',
								name: 'Example Inc.',
								fields: [],
								permissions: {},
							},
						],
					});
				});
		});

		it('returns an empty Bundle when no data is present', async () => {
			await request(app).get('/changemakers').set(authHeader).expect(200, {
				total: 0,
				entries: [],
			});
		});

		it('returns full attributes only for changemakers the user has view permission on', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await insertTestChangemakers(db, testUserAuthContext);
			await grantChangemakerView(db, 1, testUser.keycloakUserId);
			await request(app)
				.get('/changemakers')
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 2,
						entries: [
							{
								id: 2,
								taxId: '22-2222222',
								name: 'Another Inc.',
								fields: [],
								permissions: {},
							},
							{
								id: 1,
								taxId: '11-1111111',
								name: 'Example Inc.',
								keycloakOrganizationId: null,
								createdAt: expectTimestamp(),
								createdBy: testUser.keycloakUserId,
								fiscalSponsors: [],
								fields: [],
								permissions: {
									changemaker: [PermissionGrantVerb.VIEW],
								},
							},
						],
					});
				});
		});

		it('returns according to pagination parameters', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await Array.from(Array(20)).reduce(async (p, _, i) => {
				await p;
				await createChangemaker(db, testUserAuthContext, {
					taxId: '11-1111111',
					name: `Changemaker ${i + 1}`,
					keycloakOrganizationId: null,
				});
			}, Promise.resolve());
			await request(app)
				.get('/changemakers')
				.query({
					_page: 2,
					_count: 5,
				})
				.set(adminUserAuthHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						total: 20,
						entries: [
							{
								id: 15,
								taxId: '11-1111111',
								name: 'Changemaker 15',
								keycloakOrganizationId: null,
								createdAt: expectTimestamp(),
								createdBy: testUser.keycloakUserId,
								fiscalSponsors: [],
								fields: [],
								permissions: FULL_CHANGEMAKER_PERMISSIONS,
							},
							{
								id: 14,
								taxId: '11-1111111',
								name: 'Changemaker 14',
								keycloakOrganizationId: null,
								createdAt: expectTimestamp(),
								createdBy: testUser.keycloakUserId,
								fiscalSponsors: [],
								fields: [],
								permissions: FULL_CHANGEMAKER_PERMISSIONS,
							},
							{
								id: 13,
								taxId: '11-1111111',
								name: 'Changemaker 13',
								keycloakOrganizationId: null,
								createdAt: expectTimestamp(),
								createdBy: testUser.keycloakUserId,
								fiscalSponsors: [],
								fields: [],
								permissions: FULL_CHANGEMAKER_PERMISSIONS,
							},
							{
								id: 12,
								taxId: '11-1111111',
								name: 'Changemaker 12',
								keycloakOrganizationId: null,
								createdAt: expectTimestamp(),
								createdBy: testUser.keycloakUserId,
								fiscalSponsors: [],
								fields: [],
								permissions: FULL_CHANGEMAKER_PERMISSIONS,
							},
							{
								id: 11,
								taxId: '11-1111111',
								name: 'Changemaker 11',
								keycloakOrganizationId: null,
								createdAt: expectTimestamp(),
								createdBy: testUser.keycloakUserId,
								fiscalSponsors: [],
								fields: [],
								permissions: FULL_CHANGEMAKER_PERMISSIONS,
							},
						],
					});
				});
		});

		it('returns a subset of changemakers present in the database when a proposal filter is provided', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const opportunity = await createTestOpportunity(db, testUserAuthContext);
			await createTestProposal(db, testUserAuthContext, {
				externalId: 'proposal-1',
				opportunityId: opportunity.id,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '123-123-123',
				name: 'Canadian Company',
				keycloakOrganizationId: null,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '123-123-123',
				name: 'Another Canadian Company',
				keycloakOrganizationId: null,
			});
			await createChangemakerProposal(db, null, {
				changemakerId: 1,
				proposalId: 1,
			});
			const response = await request(app)
				.get(`/changemakers?proposal=1`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						id: 1,
						taxId: '123-123-123',
						name: 'Canadian Company',
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						fiscalSponsors: [],
						fields: [],
						permissions: FULL_CHANGEMAKER_PERMISSIONS,
					},
				],
			});
		});

		it('does not return duplicate changemakers when a changemaker has multiple proposals', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const opportunity = await createTestOpportunity(db, testUserAuthContext);
			await createTestProposal(db, testUserAuthContext, {
				externalId: 'proposal-1',
				opportunityId: opportunity.id,
			});
			await createTestProposal(db, testUserAuthContext, {
				externalId: 'proposal-2',
				opportunityId: opportunity.id,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '123-123-123',
				name: 'Canadian Company',
				keycloakOrganizationId: null,
			});
			await createChangemakerProposal(db, null, {
				changemakerId: 1,
				proposalId: 1,
			});
			await createChangemakerProposal(db, null, {
				changemakerId: 1,
				proposalId: 2,
			});
			const response = await request(app)
				.get(`/changemakers`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						id: 1,
						taxId: '123-123-123',
						name: 'Canadian Company',
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						fiscalSponsors: [],
						fields: [],
						permissions: FULL_CHANGEMAKER_PERMISSIONS,
					},
				],
			});
		});

		it('returns a subset of changemakers present in the database when search is provided', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createChangemaker(db, testUserAuthContext, {
				taxId: '11-1111111',
				name: 'Community Garden Foundation',
				keycloakOrganizationId: null,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '22-2222222',
				name: 'Tech Innovation Labs',
				keycloakOrganizationId: null,
			});
			const response = await request(app)
				.get('/changemakers?_content=garden')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						id: 1,
						taxId: '11-1111111',
						name: 'Community Garden Foundation',
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						fiscalSponsors: [],
						fields: [],
						permissions: FULL_CHANGEMAKER_PERMISSIONS,
					},
				],
			});
		});

		it('returns no changemakers when search does not match', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await insertTestChangemakers(db, testUserAuthContext);
			const response = await request(app)
				.get('/changemakers?_content=xyznonexistent')
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 0,
				entries: [],
			});
		});

		it('matches every word of a multi-word search regardless of order', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createChangemaker(db, testUserAuthContext, {
				taxId: '11-1111111',
				name: 'Community Garden Foundation',
				keycloakOrganizationId: null,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '22-2222222',
				name: 'Garden Supply Company',
				keycloakOrganizationId: null,
			});
			const response = await request(app)
				.get('/changemakers')
				.query({ _content: 'garden community' })
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					expectObjectContaining({
						name: 'Community Garden Foundation',
					}),
				],
			});
		});

		it('supports web search syntax in the search', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createChangemaker(db, testUserAuthContext, {
				taxId: '11-1111111',
				name: 'Community Garden Foundation',
				keycloakOrganizationId: null,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '22-2222222',
				name: 'Garden Supply Company',
				keycloakOrganizationId: null,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '33-3333333',
				name: 'Solar Energy Cooperative',
				keycloakOrganizationId: null,
			});
			const exclusionResponse = await request(app)
				.get('/changemakers')
				.query({ _content: 'garden -foundation' })
				.set(adminUserAuthHeader)
				.expect(200);
			expect(exclusionResponse.body).toEqual({
				total: 1,
				entries: [
					expectObjectContaining({
						name: 'Garden Supply Company',
					}),
				],
			});
			const alternationResponse = await request(app)
				.get('/changemakers')
				.query({ _content: 'foundation or solar' })
				.set(adminUserAuthHeader)
				.expect(200);
			expect(alternationResponse.body).toEqual({
				total: 2,
				entries: [
					expectObjectContaining({
						name: 'Solar Energy Cooperative',
					}),
					expectObjectContaining({
						name: 'Community Garden Foundation',
					}),
				],
			});
			const phraseResponse = await request(app)
				.get('/changemakers')
				.query({ _content: '"garden community"' })
				.set(adminUserAuthHeader)
				.expect(200);
			expect(phraseResponse.body).toEqual({
				total: 0,
				entries: [],
			});
		});

		it('returns 400 bad request when search is provided more than once', async () => {
			const response = await request(app)
				.get('/changemakers?_content=garden&_content=solar')
				.set(authHeader)
				.expect(400);
			expect(response.body).toMatchObject({
				name: 'InputValidationError',
				message: expectString(),
			});
		});

		it('returns changemakers matching both search and proposal filter', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const opportunity = await createTestOpportunity(db, testUserAuthContext);
			await createTestProposal(db, testUserAuthContext, {
				externalId: 'proposal-1',
				opportunityId: opportunity.id,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '11-1111111',
				name: 'Community Garden Foundation',
				keycloakOrganizationId: null,
			});
			await createChangemaker(db, testUserAuthContext, {
				taxId: '22-2222222',
				name: 'Tech Innovation Labs',
				keycloakOrganizationId: null,
			});
			await createChangemakerProposal(db, null, {
				changemakerId: 1,
				proposalId: 1,
			});
			await createChangemakerProposal(db, null, {
				changemakerId: 2,
				proposalId: 1,
			});
			const response = await request(app)
				.get('/changemakers?_content=garden&proposal=1')
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual({
				total: 1,
				entries: [
					{
						id: 1,
						taxId: '11-1111111',
						name: 'Community Garden Foundation',
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						fiscalSponsors: [],
						fields: [],
						permissions: FULL_CHANGEMAKER_PERMISSIONS,
					},
				],
			});
		});

		it('returns a 400 error if an invalid changemaker filter is provided', async () => {
			const response = await request(app)
				.get(`/proposals?changemaker=foo`)
				.set(authHeader)
				.expect(400);
			expect(response.body).toMatchObject({
				name: 'InputValidationError',
				message: expectString(),
			});
		});
	});

	describe('GET /:id', () => {
		it('does not require authentication and returns only public attributes', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await insertTestChangemakers(db, testUserAuthContext);
			await request(app)
				.get('/changemakers/1')
				.expect(200)
				.expect((res) => {
					expect(res.body).toStrictEqual({
						id: 1,
						taxId: '11-1111111',
						name: 'Example Inc.',
						fields: [],
						permissions: {},
					});
					expect(res.body).not.toHaveProperty('keycloakOrganizationId');
					expect(res.body).not.toHaveProperty('createdAt');
					expect(res.body).not.toHaveProperty('createdBy');
					expect(res.body).not.toHaveProperty('fiscalSponsors');
				});
		});

		it('returns 404 when given id is not present', async () => {
			await request(app).get('/changemakers/9001').set(authHeader).expect(404);
		});

		it('returns empty permissions for anonymous requests', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.expect(200);
			expect(response.body).toMatchObject({
				permissions: {},
			});
		});

		it('resolves the permissions of a direct user grant', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW, PermissionGrantVerb.EDIT],
			});

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({
					permissions: {
						changemaker: [PermissionGrantVerb.VIEW, PermissionGrantVerb.EDIT],
					},
				}),
			);
		});

		it('expands a manage verb to every verb in resolved permissions', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.MANAGE],
			});

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({
					permissions: {
						proposal: ALL_VERBS,
					},
				}),
			);
		});

		it('expands an any scope to every native scope in resolved permissions', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.ANY],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({
					permissions: getFullPermissionsMap(
						PermissionGrantEntityType.CHANGEMAKER,
						[PermissionGrantVerb.VIEW],
					),
				}),
			);
		});

		it('resolves permissions granted via user group membership', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER_GROUP,
				granteeKeycloakOrganizationId: mockOrgId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.EDIT],
			});

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({
					permissions: {
						changemaker: [PermissionGrantVerb.EDIT],
					},
				}),
			);
		});

		it('resolves permissions granted to all authenticated users', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.AUTHENTICATED_USERS,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const authenticatedResponse = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200);
			expect(authenticatedResponse.body).toEqual(
				expectObjectContaining({
					permissions: {
						changemaker: [PermissionGrantVerb.VIEW],
					},
				}),
			);

			const anonymousResponse = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.expect(200);
			expect(anonymousResponse.body).toEqual(
				expectObjectContaining({ permissions: {} }),
			);
		});

		it('excludes scopes restricted by grant conditions from resolved permissions', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await createPermissionGrant(db, testUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [
					PermissionGrantEntityType.CHANGEMAKER,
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

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({
					permissions: {
						changemaker: [PermissionGrantVerb.VIEW],
					},
				}),
			);
		});

		it('resolves every verb at every native scope for administrators', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);

			const response = await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(response.body).toEqual(
				expectObjectContaining({ permissions: FULL_CHANGEMAKER_PERMISSIONS }),
			);
		});

		it('returns the specified changemaker', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await insertTestChangemakers(db, testUserAuthContext);
			await grantChangemakerView(db, 2, testUser.keycloakUserId);
			await request(app)
				.get('/changemakers/2')
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toEqual({
						id: 2,
						taxId: '22-2222222',
						name: 'Another Inc.',
						keycloakOrganizationId: '57ceaca8-be48-11ef-8c91-5732d98a77e1',
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
						fiscalSponsors: [],
						fields: [],
						permissions: {
							changemaker: [PermissionGrantVerb.VIEW],
						},
					});
				});
		});

		it('returns a 400 bad request when a non-integer ID is sent', async () => {
			await request(app).get('/changemakers/foo').set(authHeader).expect(400);
		});

		it('returns 400 bad request when an int between 2^31 to 2^32 is sent', async () => {
			await request(app)
				.get('/changemakers/3147483648')
				.set(authHeader)
				.expect(400);
		});

		describe('tests that find gold data among proposals and share a common db', () => {
			it('returns the latest valid value for a base field when auth id is sent', async () => {
				const db = getDatabase();
				const {
					firstChangemaker,
					firstFunderOpportunity,
					baseFieldEmail,
					systemUserAuthContext,
					systemSource,
				} = await setupTestContext(db);
				// Associate a base field associated with one opportunity/org, and add three responses.
				const { shortCode: baseFieldShortCode } = baseFieldEmail;
				const { id: changemakerId } = firstChangemaker;
				const { id: opportunityId } = firstFunderOpportunity;
				const { id: proposalId } = await createTestProposal(
					db,
					systemUserAuthContext,
					{
						opportunityId,
						externalId: 'Proposal',
					},
				);
				await createChangemakerProposal(db, null, {
					changemakerId,
					proposalId,
				});
				// I need 3 application form fields here. May as well make them use distinct forms too.
				const { id: applicationFormIdEarliest } = await createApplicationForm(
					db,
					null,
					{
						opportunityId,
						name: null,
					},
				);
				// Older field that is valid
				await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdEarliest,
							sourceId: systemSource.id,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Org email',
							applicationFormId: applicationFormIdEarliest,
							baseFieldShortCode,
							position: 5279,
							instructions:
								'Please enter the email address of the organization.',
							inputType: null,
						})
					).id,
					position: 5297,
					value: 'validbutold@emailaddress.com',
					isValid: true,
					goodAsOf: null,
				});
				const { id: applicationFormIdLatestValid } =
					await createApplicationForm(db, null, {
						opportunityId,
						name: null,
					});
				const latestValidValue = await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdLatestValid,
							sourceId: systemSource.id,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Email contact',
							applicationFormId: applicationFormIdLatestValid,
							baseFieldShortCode,
							position: 5347,
							instructions:
								'Please enter the email address of the organization.',
							inputType: null,
						})
					).id,
					position: 5381,
					value: 'valid@emailaddress.com',
					isValid: true,
					goodAsOf: null,
				});
				const { id: applicationFormIdLatest } = await createApplicationForm(
					db,
					null,
					{
						opportunityId,
						name: null,
					},
				);
				// Latest value but invalid
				await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdLatest,
							sourceId: systemSource.id,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Contact email address',
							applicationFormId: applicationFormIdLatest,
							baseFieldShortCode,
							position: 5209,
							instructions:
								'Please enter the email address of the organization.',
							inputType: null,
						})
					).id,
					position: 5231,
					value: 'invalid-email-address.com',
					isValid: false,
					goodAsOf: null,
				});
				await grantChangemakerView(
					db,
					changemakerId,
					getTestUserKeycloakUserId(),
				);
				await request(app)
					.get(`/changemakers/${changemakerId}`)
					.set(authHeader)
					.expect(200)
					.expect((res) => {
						expect(res.body).toEqual({
							id: changemakerId,
							name: 'Five thousand one hundred forty seven reasons',
							taxId: '05119',
							keycloakOrganizationId: null,
							createdAt: expectTimestamp(),
							createdBy: getTestUserKeycloakUserId(),
							fiscalSponsors: [],
							fields: [latestValidValue],
							permissions: {
								changemaker: [PermissionGrantVerb.VIEW],
							},
						});
					});
			});

			it('returns older changemaker data when newer funder data is present', async () => {
				const db = getDatabase();
				const {
					secondChangemaker: changemaker,
					secondChangemakerSourceId: changemakerSourceId,
					firstFunderSourceId: funderSourceId,
					firstFunderOpportunity: opportunity,
					baseFieldPhone,
					systemUserAuthContext,
				} = await setupTestContext(db);

				const { shortCode: baseFieldShortCode } = baseFieldPhone;
				const { id: proposalId } = await createTestProposal(
					db,
					systemUserAuthContext,
					{
						opportunityId: opportunity.id,
						externalId: `Proposal to ${opportunity.title}`,
					},
				);
				await createChangemakerProposal(db, null, {
					changemakerId: changemaker.id,
					proposalId,
				});
				const { id: applicationFormIdChangemakerEarliest } =
					await createApplicationForm(db, null, {
						opportunityId: opportunity.id,
						name: null,
					});
				// Set up older field value that is from the changemaker. We'll expect this to be returned.
				const changemakerEarliestValue = await createProposalFieldValue(
					db,
					null,
					{
						proposalVersionId: (
							await createProposalVersion(db, systemUserAuthContext, {
								proposalId,
								applicationFormId: applicationFormIdChangemakerEarliest,
								sourceId: changemakerSourceId,
							})
						).id,
						applicationFormFieldId: (
							await createApplicationFormField(db, null, {
								label: 'Org phone',
								applicationFormId: applicationFormIdChangemakerEarliest,
								baseFieldShortCode,
								position: 5407,
								instructions:
									'Please enter the phone number of the organization.',
								inputType: null,
							})
						).id,
						position: 5413,
						value: '+15555555555',
						isValid: true,
						goodAsOf: null,
					},
				);
				const { id: applicationFormIdFunderLatest } =
					await createApplicationForm(db, null, {
						opportunityId: opportunity.id,
						name: null,
					});
				// Set up newer field value that is from the funder.
				await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdFunderLatest,
							sourceId: funderSourceId,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Phone contact',
							applicationFormId: applicationFormIdFunderLatest,
							baseFieldShortCode,
							position: 5417,
							instructions:
								'Please enter the phone number of the organization.',
							inputType: null,
						})
					).id,
					position: 5419,
					value: '+16666666666',
					isValid: true,
					goodAsOf: null,
				});
				await grantChangemakerView(
					db,
					changemaker.id,
					getTestUserKeycloakUserId(),
				);
				await request(app)
					.get(`/changemakers/${changemaker.id}`)
					.set(authHeader)
					.expect(200)
					.expect((res) => {
						expect(res.body).toEqual({
							...changemaker,
							keycloakOrganizationId: '8b15d276-be48-11ef-a061-5b4a50e82d50',
							createdAt: expectTimestamp(),
							createdBy: getTestUserKeycloakUserId(),
							fiscalSponsors: [],
							fields: [changemakerEarliestValue],
							permissions: {
								changemaker: [PermissionGrantVerb.VIEW],
							},
						});
					});
			});

			it('returns older funder data when newer data platform provider data is present', async () => {
				const db = getDatabase();
				const {
					secondChangemaker: changemaker,
					firstFunderSourceId: funderSourceId,
					firstDataProviderSourceId: dataProviderSourceId,
					baseFieldPhone,
					firstFunderOpportunity: opportunity,
					systemUserAuthContext,
				} = await setupTestContext(db);

				const { shortCode: baseFieldShortCode } = baseFieldPhone;
				const { id: proposalId } = await createTestProposal(
					db,
					systemUserAuthContext,
					{
						opportunityId: opportunity.id,
						externalId: `Another proposal to ${opportunity.title}`,
					},
				);
				await createChangemakerProposal(db, null, {
					changemakerId: changemaker.id,
					proposalId,
				});
				const { id: applicationFormIdFunderEarliest } =
					await createApplicationForm(db, null, {
						opportunityId: opportunity.id,
						name: null,
					});
				// Set up older field value that is from the funder. We'll expect this to be returned.
				const funderEarliestValue = await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdFunderEarliest,
							sourceId: funderSourceId,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Organization phone 5437',
							applicationFormId: applicationFormIdFunderEarliest,
							baseFieldShortCode,
							position: 5437,
							instructions:
								'Please enter the phone number of the organization.',
							inputType: null,
						})
					).id,
					position: 5441,
					value: '+15555555441',
					isValid: true,
					goodAsOf: null,
				});
				const { id: applicationFormIdDataProviderLatest } =
					await createApplicationForm(db, null, {
						opportunityId: opportunity.id,
						name: null,
					});
				// Set up newer field value that is from the data platform provider.
				await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdDataProviderLatest,
							sourceId: dataProviderSourceId,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Phone contact',
							applicationFormId: applicationFormIdDataProviderLatest,
							baseFieldShortCode,
							position: 5443,
							instructions:
								'Please enter the phone number of the organization.',
							inputType: null,
						})
					).id,
					position: 5449,
					value: '+16666665449',
					isValid: true,
					goodAsOf: null,
				});
				await grantChangemakerView(
					db,
					changemaker.id,
					getTestUserKeycloakUserId(),
				);
				await request(app)
					.get(`/changemakers/${changemaker.id}`)
					.set(authHeader)
					.expect(200)
					.expect((res) => {
						expect(res.body).toEqual({
							...changemaker,
							keycloakOrganizationId: '8b15d276-be48-11ef-a061-5b4a50e82d50',
							createdAt: expectTimestamp(),
							createdBy: getTestUserKeycloakUserId(),
							fiscalSponsors: [],
							fields: [funderEarliestValue],
							permissions: {
								changemaker: [PermissionGrantVerb.VIEW],
							},
						});
					});
			});

			it('returns newer data when only data platform provider data is present', async () => {
				const db = getDatabase();
				const {
					secondChangemaker: changemaker,
					systemUserAuthContext,
					firstFunderOpportunity,
					firstDataProviderSourceId,
					baseFieldWebsite,
					secondDataProviderSourceId,
				} = await setupTestContext(db);

				// Set up data platform provider sources.
				// Associate one opportunity, one changemaker, and two responses with a base field.
				const { id: proposalId } = await createTestProposal(
					db,
					systemUserAuthContext,
					{
						opportunityId: firstFunderOpportunity.id,
						externalId: `Yet another proposal to ${firstFunderOpportunity.title}`,
					},
				);
				await createChangemakerProposal(db, null, {
					changemakerId: changemaker.id,
					proposalId,
				});
				const { id: applicationFormIdDataProviderEarliest } =
					await createApplicationForm(db, null, {
						opportunityId: firstFunderOpportunity.id,
						name: null,
					});
				// Set up older field value.
				await createProposalFieldValue(db, null, {
					proposalVersionId: (
						await createProposalVersion(db, systemUserAuthContext, {
							proposalId,
							applicationFormId: applicationFormIdDataProviderEarliest,
							sourceId: firstDataProviderSourceId,
						})
					).id,
					applicationFormFieldId: (
						await createApplicationFormField(db, null, {
							label: 'Organization website 5479',
							applicationFormId: applicationFormIdDataProviderEarliest,
							baseFieldShortCode: baseFieldWebsite.shortCode,
							position: 5479,
							instructions: 'Please enter the website of the organization.',
							inputType: null,
						})
					).id,
					position: 5483,
					value: '+15555555483',
					isValid: true,
					goodAsOf: null,
				});
				const { id: applicationFormIdDataProviderLatest } =
					await createApplicationForm(db, null, {
						opportunityId: firstFunderOpportunity.id,
						name: null,
					});
				// Set up newer field value.
				const dataProviderNewestValue = await createProposalFieldValue(
					db,
					null,
					{
						proposalVersionId: (
							await createProposalVersion(db, systemUserAuthContext, {
								proposalId,
								applicationFormId: applicationFormIdDataProviderLatest,
								sourceId: secondDataProviderSourceId,
							})
						).id,
						applicationFormFieldId: (
							await createApplicationFormField(db, null, {
								label: 'Phone contact',
								applicationFormId: applicationFormIdDataProviderLatest,
								baseFieldShortCode: baseFieldWebsite.shortCode,
								position: 5501,
								instructions: 'Please enter the website of the organization.',
								inputType: null,
							})
						).id,
						position: 5503,
						value: '+16666665503',
						isValid: true,
						goodAsOf: null,
					},
				);
				await grantChangemakerView(
					db,
					changemaker.id,
					getTestUserKeycloakUserId(),
				);
				await request(app)
					.get(`/changemakers/${changemaker.id}`)
					.set(authHeader)
					.expect(200)
					.expect((res) => {
						expect(res.body).toEqual({
							...changemaker,
							keycloakOrganizationId: '8b15d276-be48-11ef-a061-5b4a50e82d50',
							createdAt: expectTimestamp(),
							createdBy: getTestUserKeycloakUserId(),
							fiscalSponsors: [],
							fields: [dataProviderNewestValue],
							permissions: {
								changemaker: [PermissionGrantVerb.VIEW],
							},
						});
					});
			});

			it('does not return forbidden base field data', async () => {
				const db = getDatabase();
				const {
					secondChangemaker: changemaker,
					systemUserAuthContext,
					firstFunderOpportunity,
					firstFunderSourceId: funderSourceId,
				} = await setupTestContext(db);

				const baseField = await createTestBaseField(db, null, {
					sensitivityClassification:
						BaseFieldSensitivityClassification.RESTRICTED,
				});
				const opportunity = firstFunderOpportunity;
				const proposal = await createTestProposal(db, systemUserAuthContext, {
					opportunityId: opportunity.id,
					externalId: `Another proposal to ${opportunity.title}`,
				});
				await createChangemakerProposal(db, null, {
					changemakerId: changemaker.id,
					proposalId: proposal.id,
				});
				const applicationForm = await createApplicationForm(db, null, {
					opportunityId: opportunity.id,
					name: null,
				});
				const applicationFormField = await createApplicationFormField(
					db,
					null,
					{
						label: 'Forbidden',
						applicationFormId: applicationForm.id,
						baseFieldShortCode: baseField.shortCode,
						position: 1,
						instructions: 'Please enter the forbidden field.',
						inputType: null,
					},
				);
				const proposalVersion = await createProposalVersion(
					db,
					systemUserAuthContext,
					{
						proposalId: proposal.id,
						applicationFormId: applicationForm.id,
						sourceId: funderSourceId,
					},
				);
				await createProposalFieldValue(db, null, {
					proposalVersionId: proposalVersion.id,
					applicationFormFieldId: applicationFormField.id,
					position: 1,
					value: 'foo',
					isValid: true,
					goodAsOf: null,
				});
				await createOrUpdateBaseField(db, null, {
					...baseField,
					sensitivityClassification:
						BaseFieldSensitivityClassification.FORBIDDEN,
				});

				await grantChangemakerView(
					db,
					changemaker.id,
					getTestUserKeycloakUserId(),
				);
				await request(app)
					.get(`/changemakers/${changemaker.id}`)
					.set(authHeader)
					.expect(200)
					.expect((res) => {
						expect(res.body).toEqual({
							...changemaker,
							keycloakOrganizationId: '8b15d276-be48-11ef-a061-5b4a50e82d50',
							createdAt: expectTimestamp(),
							createdBy: getTestUserKeycloakUserId(),
							fiscalSponsors: [],
							fields: [],
							permissions: {
								changemaker: [PermissionGrantVerb.VIEW],
							},
						});
					});
			});

			it('does not return field values when unauthenticated, even when the base field is public', async () => {
				const db = getDatabase();
				const {
					secondChangemaker: changemaker,
					systemUserAuthContext,
					firstFunderOpportunity,
					firstFunderSourceId: funderSourceId,
				} = await setupTestContext(db);

				const publicBaseField = await createTestBaseField(db, null, {
					sensitivityClassification: BaseFieldSensitivityClassification.PUBLIC,
				});
				const restrictedBaseField = await createTestBaseField(db, null, {
					sensitivityClassification:
						BaseFieldSensitivityClassification.RESTRICTED,
				});
				const opportunity = firstFunderOpportunity;
				const proposal = await createTestProposal(db, systemUserAuthContext, {
					opportunityId: opportunity.id,
					externalId: `Another proposal to ${opportunity.title}`,
				});
				await createChangemakerProposal(db, null, {
					changemakerId: changemaker.id,
					proposalId: proposal.id,
				});
				const applicationForm = await createApplicationForm(db, null, {
					opportunityId: opportunity.id,
					name: null,
				});
				const publicApplicationFormField = await createApplicationFormField(
					db,
					null,
					{
						label: 'Public',
						applicationFormId: applicationForm.id,
						baseFieldShortCode: publicBaseField.shortCode,
						position: 1,
						instructions: 'Please enter the public field.',
						inputType: null,
					},
				);
				const restrictedApplicationFormField = await createApplicationFormField(
					db,
					null,
					{
						label: 'Restricted',
						applicationFormId: applicationForm.id,
						baseFieldShortCode: restrictedBaseField.shortCode,
						position: 2,
						instructions: 'Please enter the restricted field.',
						inputType: null,
					},
				);
				const proposalVersion = await createProposalVersion(
					db,
					systemUserAuthContext,
					{
						proposalId: proposal.id,
						applicationFormId: applicationForm.id,
						sourceId: funderSourceId,
					},
				);
				await createProposalFieldValue(db, null, {
					proposalVersionId: proposalVersion.id,
					applicationFormFieldId: publicApplicationFormField.id,
					position: 1,
					value: 'public value',
					isValid: true,
					goodAsOf: null,
				});
				await createProposalFieldValue(db, null, {
					proposalVersionId: proposalVersion.id,
					applicationFormFieldId: restrictedApplicationFormField.id,
					position: 2,
					value: 'restricted value',
					isValid: true,
					goodAsOf: null,
				});

				await request(app)
					.get(`/changemakers/${changemaker.id}`)
					.expect(200)
					.expect((res) => {
						expect(res.body).toStrictEqual({
							id: changemaker.id,
							taxId: changemaker.taxId,
							name: changemaker.name,
							fields: [],
							permissions: {},
						});
					});
			});
		});
	});

	describe('POST /', () => {
		it('requires authentication', async () => {
			await request(app).post('/changemakers').expect(401);
		});

		it('returns 403 when a non-member links an unrelated organization', async () => {
			await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					taxId: '12-3456789',
					name: 'Usurped Org Changemaker',
					keycloakOrganizationId: stringToKeycloakId(
						'9f16a4e6-acfe-4048-82dd-d8a2d14effd0',
					),
				})
				.expect(403);
		});

		it('creates a changemaker linked to an organization the caller belongs to', async () => {
			await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					taxId: '12-3456789',
					name: 'Member Org Changemaker',
					keycloakOrganizationId: stringToKeycloakId(mockOrgId),
				})
				.expect(201);
		});

		it('creates a changemaker linked to any organization for administrators', async () => {
			await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					taxId: '98-7654321',
					name: 'Admin Linked Changemaker',
					keycloakOrganizationId: stringToKeycloakId(
						'9f16a4e6-acfe-4048-82dd-d8a2d14effd0',
					),
				})
				.expect(201);
		});

		it('returns 403 when a non-member re-asserts an organization link', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const changemaker = await createTestChangemaker(
				db,
				systemUserAuthContext,
				{
					keycloakOrganizationId: stringToKeycloakId(
						'9f16a4e6-acfe-4048-82dd-d8a2d14effd0',
					),
				},
			);
			await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(authHeader)
				.send({
					keycloakOrganizationId: stringToKeycloakId(
						'9f16a4e6-acfe-4048-82dd-d8a2d14effd0',
					),
				})
				.expect(403);
		});

		it('creates exactly one changemaker', async () => {
			const db = getDatabase();
			const before = await loadTableMetrics(db, 'changemakers');
			const result = await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					taxId: '11-1111111',
					name: 'Example Inc.',
					keycloakOrganizationId: null,
				})
				.expect(201);
			const after = await loadTableMetrics(db, 'changemakers');
			expect(before.count).toEqual(0);
			expect(result.body).toStrictEqual({
				id: 1,
				taxId: '11-1111111',
				name: 'Example Inc.',
				keycloakOrganizationId: null,
				createdAt: expectTimestamp(),
				createdBy: getTestUserKeycloakUserId(),
				fiscalSponsors: [],
				fields: [],
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
			});
			expect(after.count).toEqual(1);
		});

		it('grants the creator a manage permission on the new changemaker', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const systemUser = await loadSystemUser(db, null);
			await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					taxId: '22-2222222',
					name: 'Self-grant Co.',
					keycloakOrganizationId: null,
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
						contextEntityType: 'changemaker',
						scope: ['any'],
						verbs: ['manage'],
					}),
				]),
			);
		});

		it('returns 400 bad request when no taxId is sent', async () => {
			const result = await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					name: 'Foo Co.',
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 400 bad request when no name is sent', async () => {
			const result = await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					taxId: '11-1111111',
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('returns 409 conflict when an existing EIN + name combination is submitted', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			await createChangemaker(db, testUserAuthContext, {
				taxId: '11-1111111',
				name: 'Example Inc.',
				keycloakOrganizationId: null,
			});
			const result = await request(app)
				.post('/changemakers')
				.type('application/json')
				.set(authHeader)
				.send({
					taxId: '11-1111111',
					name: 'Example Inc.',
					keycloakOrganizationId: null,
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
	});

	describe('PATCH /:id', () => {
		it('Successfully sets a keycloakOrganizationId where previously null', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				keycloakOrganizationId: null,
			});
			const newOrganizationId = stringToKeycloakId(
				'aa2e4ed0-3c67-4d29-9bd0-2fb13f95d420',
			);
			const result = await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					keycloakOrganizationId: newOrganizationId,
				})
				.expect(200);
			expect(result.body).toStrictEqual({
				...changemaker,
				keycloakOrganizationId: newOrganizationId,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				fiscalSponsors: [],
				fields: [],
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
			});
		});

		it('Successfully changes a taxId', async () => {
			const db = getDatabase();
			const originalTaxId = '9804410587598905789786443694633460095646';
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				taxId: originalTaxId,
			});
			const newTaxId = '7595152072656722360933945510658631139960';
			const result = await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					taxId: newTaxId,
				})
				.expect(200);
			expect(result.body).toStrictEqual({
				...changemaker,
				taxId: newTaxId,
				keycloakOrganizationId: null,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				fiscalSponsors: [],
				fields: [],
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
			});
		});

		it('Successfully changes a name and Keycloak organization ID', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				name: 'Original Name',
				keycloakOrganizationId: stringToKeycloakId(
					'd32693c1-d8de-40a3-8de9-a84f0737f015',
				),
			});
			const newChangemakerFields = {
				keycloakOrganizationId: stringToKeycloakId(
					'bd2c3e40-74ee-4cdb-b025-44d897970fb6',
				),
				name: 'Changemaker 0589037839239992596491929160281098521279',
			};
			const result = await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send(newChangemakerFields)
				.expect(200);
			expect(result.body).toStrictEqual({
				...newChangemakerFields,
				id: changemaker.id,
				taxId: changemaker.taxId,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				fiscalSponsors: [],
				fields: [],
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
			});
		});

		it('Returns 404 when changemaker is not found', async () => {
			const newChangemakerFields = {
				keycloakOrganizationId: stringToKeycloakId(
					'd064b254-ea77-4f12-9ab3-eda695480e93',
				),
				name: 'Changemaker 5121900900194636437083568517070852137161',
			};
			const result = await request(app)
				.patch(`/changemakers/58597992`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send(newChangemakerFields)
				.expect(404);
			expect(result.body).toMatchObject({
				name: 'NotFoundError',
				details: expectArray(),
			});
		});

		it('Requires authentication', async () => {
			await request(app)
				.patch('/changemakers/36033573')
				.type('application/json')
				.send({ taxId: '5940750525594199732476921580223828135369' })
				.expect(401);
		});

		it('Requires administrator role', async () => {
			await request(app)
				.patch('/changemakers/67349073')
				.type('application/json')
				.set(authHeader)
				.send({ name: '7404171616851845629932178083729587457161' })
				.expect(403);
		});

		it('Requires integer changemaker ID', async () => {
			await request(app)
				.patch('/changemakers/not_a_valid_id')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({ taxId: '2257341433176036791749929003823780328760' })
				.expect(400);
		});

		it('Returns user error on non-updatable fields on changemaker', async () => {
			await request(app)
				.patch('/changemakers/560580')
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					id: 560580,
					fields: [],
				})
				.expect(400);
		});

		it('Returns user error when no fields are sent', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({})
				.expect(400);
		});

		it('Returns 400 validation error when taxId is set to null', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const result = await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					taxId: null,
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('Returns 400 validation error when name is set to null', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			const result = await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					name: null,
				})
				.expect(400);
			expect(result.body).toMatchObject({
				name: 'InputValidationError',
				details: expectArray(),
			});
		});

		it('Successfully sets keycloakOrganizationId to null', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				keycloakOrganizationId: stringToKeycloakId(
					'12345678-1234-1234-1234-123456789abc',
				),
			});
			const result = await request(app)
				.patch(`/changemakers/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send({
					keycloakOrganizationId: null,
				})
				.expect(200);
			expect(result.body).toStrictEqual({
				...changemaker,
				keycloakOrganizationId: null,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				fiscalSponsors: [],
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
			});
		});
	});

	describe('PUT /:changemakerId/fiscalSponsors/:fiscalSponsorChangemakerId', () => {
		it('Successfully adds and reflects two fiscal sponsorships', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const fiscalSponsee = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsee',
				},
			);
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor One',
				},
			);
			const fiscalSponsorTwo = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor Two',
				},
			);
			const result = await request(app)
				.put(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsor.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(201);
			expect(result.body).toStrictEqual({
				fiscalSponseeChangemakerId: fiscalSponsee.id,
				fiscalSponsorChangemakerId: fiscalSponsor.id,
				createdAt: expectTimestamp(),
				notAfter: null,
				createdBy: testUser.keycloakUserId,
			});
			const resultTwo = await request(app)
				.put(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsorTwo.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(201);
			expect(resultTwo.body).toStrictEqual({
				fiscalSponseeChangemakerId: fiscalSponsee.id,
				fiscalSponsorChangemakerId: fiscalSponsorTwo.id,
				createdAt: expectTimestamp(),
				notAfter: null,
				createdBy: testUser.keycloakUserId,
			});
			const resultRepeated = await request(app)
				.put(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsor.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(200);
			expect(resultRepeated.body).toMatchObject({
				fiscalSponseeChangemakerId: fiscalSponsee.id,
				fiscalSponsorChangemakerId: fiscalSponsor.id,
			});
			const changemakerResult = await request(app)
				.get(`/changemakers/${fiscalSponsee.id}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(changemakerResult.body).toStrictEqual({
				...fiscalSponsee,
				keycloakOrganizationId: null,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
				fiscalSponsors: [
					{
						id: fiscalSponsor.id,
						taxId: fiscalSponsor.taxId,
						name: fiscalSponsor.name,
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
					},
					{
						id: fiscalSponsorTwo.id,
						taxId: fiscalSponsorTwo.taxId,
						name: fiscalSponsorTwo.name,
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
					},
				],
			});
		});

		it('Requires authentication', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const fiscalSponsee = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsee',
				},
			);
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor',
				},
			);
			await request(app)
				.put(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsor.id}`,
				)
				.type('application/json')
				.send()
				.expect(401);
		});

		it('Requires sponsor to differ from sponsee', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			await request(app)
				.put(`/changemakers/${changemaker.id}/fiscalSponsors/${changemaker.id}`)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(400);
		});

		it('Requires integer fiscal sponsee changemaker ID', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				name: 'Fiscal Sponsee',
			});
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor',
				},
			);
			await request(app)
				.put(
					`/changemakers/${changemaker.name}/fiscalSponsors/${fiscalSponsor.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(400);
		});

		it('Requires integer fiscal sponsor changemaker ID', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				name: 'Fiscal Sponsee',
			});
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor',
				},
			);
			await request(app)
				.put(
					`/changemakers/${changemaker.id}/fiscalSponsors/${fiscalSponsor.name}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(400);
		});
	});

	describe('DELETE /:changemakerId/fiscalSponsors/:fiscalSponsorChangemakerId', () => {
		it('Successfully deletes and reflects fiscal sponsorship deletion', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const fiscalSponsee = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsee',
				},
			);
			const fiscalSponsorToRemove = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor To Remove',
				},
			);
			const fiscalSponsorToKeep = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor To Keep',
				},
			);
			await request(app)
				.put(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsorToRemove.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(201);
			await request(app)
				.put(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsorToKeep.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(201);
			await request(app)
				.delete(
					`/changemakers/${fiscalSponsee.id}/fiscalSponsors/${fiscalSponsorToRemove.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(204);
			const changemakerResult = await request(app)
				.get(`/changemakers/${fiscalSponsee.id}`)
				.set(adminUserAuthHeader)
				.expect(200);
			expect(changemakerResult.body).toStrictEqual({
				...fiscalSponsee,
				keycloakOrganizationId: null,
				createdAt: expectTimestamp(),
				createdBy: testUser.keycloakUserId,
				permissions: FULL_CHANGEMAKER_PERMISSIONS,
				fiscalSponsors: [
					{
						id: fiscalSponsorToKeep.id,
						taxId: fiscalSponsorToKeep.taxId,
						name: fiscalSponsorToKeep.name,
						keycloakOrganizationId: null,
						createdAt: expectTimestamp(),
						createdBy: testUser.keycloakUserId,
					},
				],
			});
		});

		it('Requires integer fiscal sponsee changemaker ID', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				name: 'Fiscal Sponsee',
			});
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor',
				},
			);
			await request(app)
				.delete(
					`/changemakers/${changemaker.name}/fiscalSponsors/${fiscalSponsor.id}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(400);
		});

		it('Requires integer fiscal sponsor changemaker ID', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				name: 'Fiscal Sponsee',
			});
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor',
				},
			);
			await request(app)
				.delete(
					`/changemakers/${changemaker.id}/fiscalSponsors/${fiscalSponsor.name}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(400);
		});

		it('Returns 404 on non-existent row', async () => {
			const db = getDatabase();
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext, {
				name: 'Fiscal Sponsee',
			});
			const fiscalSponsor = await createTestChangemaker(
				db,
				testUserAuthContext,
				{
					name: 'Fiscal Sponsor',
				},
			);
			await request(app)
				.delete(
					`/changemakers/${changemaker.id * 5}/fiscalSponsors/${fiscalSponsor.id * 5 * 13}`,
				)
				.type('application/json')
				.set(adminUserAuthHeader)
				.send()
				.expect(404);
		});
	});

	describe('GET /:id with ChangemakerFieldValues', () => {
		it('returns ChangemakerFieldValue when no ProposalFieldValue exists', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const baseField = await createTestBaseField(db, null);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);
			// Create a changemaker-sourced source
			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);
			// Create a batch linked to the source
			const batch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'Test batch',
				},
			);
			// Create a ChangemakerFieldValue
			const changemakerFieldValue = await createChangemakerFieldValue(
				db,
				systemUserAuthContext,
				{
					changemakerId: changemaker.id,
					baseFieldShortCode: baseField.shortCode,
					batchId: batch.id,
					value: 'Our mission is to change the world.',
					isValid: true,
					goodAsOf: null,
				},
			);
			// Grant changemakerFieldValue scope so test user can see restricted changemaker fields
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
			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [changemakerFieldValue],
					});
				});
		});

		it('returns changemaker-sourced ChangemakerFieldValue over funder-sourced ProposalFieldValue', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const baseField = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.URL,
			});
			const changemaker = await createTestChangemaker(db, testUserAuthContext);

			// Create a funder and opportunity for the ProposalFieldValue
			const funder = await createTestFunder(db, testUserAuthContext);
			const opportunity = await createTestOpportunity(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
			});
			const funderSource = await createTestSource(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
			});

			// Create ProposalFieldValue from funder source (should be lower priority)
			const proposal = await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity.id,
				externalId: 'priority-test-proposal',
			});
			await createChangemakerProposal(db, null, {
				changemakerId: changemaker.id,
				proposalId: proposal.id,
			});
			const applicationForm = await createApplicationForm(db, null, {
				opportunityId: opportunity.id,
				name: null,
			});
			const proposalVersion = await createProposalVersion(
				db,
				systemUserAuthContext,
				{
					proposalId: proposal.id,
					applicationFormId: applicationForm.id,
					sourceId: funderSource.id,
				},
			);
			const applicationFormField = await createApplicationFormField(db, null, {
				label: 'Website',
				applicationFormId: applicationForm.id,
				baseFieldShortCode: baseField.shortCode,
				position: 1,
				instructions: 'Enter website',
				inputType: null,
			});
			await createProposalFieldValue(db, null, {
				proposalVersionId: proposalVersion.id,
				applicationFormFieldId: applicationFormField.id,
				position: 1,
				value: 'https://funder-provided.com',
				isValid: true,
				goodAsOf: null,
			});

			// Create changemaker-sourced ChangemakerFieldValue (should win)
			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);
			const batch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'Changemaker batch',
				},
			);
			const changemakerFieldValue = await createChangemakerFieldValue(
				db,
				systemUserAuthContext,
				{
					changemakerId: changemaker.id,
					baseFieldShortCode: baseField.shortCode,
					batchId: batch.id,
					value: 'https://changemaker-provided.com',
					isValid: true,
					goodAsOf: null,
				},
			);

			// Grant changemakerFieldValue scope so test user can see restricted changemaker fields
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

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					// Should return the changemaker-sourced value, not funder-sourced
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [changemakerFieldValue],
					});
				});
		});

		it('returns newer ChangemakerFieldValue when both have same source priority', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const baseField = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.PHONE_NUMBER,
			});
			const changemaker = await createTestChangemaker(db, testUserAuthContext);

			// Create changemaker-sourced source
			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);

			// Create older ChangemakerFieldValue
			const olderBatch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'Older batch',
				},
			);
			await createChangemakerFieldValue(db, null, {
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: olderBatch.id,
				value: '+15555550001',
				isValid: true,
				goodAsOf: null,
			});

			// Create newer ChangemakerFieldValue (should win)
			const newerBatch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'Newer batch',
				},
			);
			const newerFieldValue = await createChangemakerFieldValue(
				db,
				systemUserAuthContext,
				{
					changemakerId: changemaker.id,
					baseFieldShortCode: baseField.shortCode,
					batchId: newerBatch.id,
					value: '+15555550002',
					isValid: true,
					goodAsOf: null,
				},
			);

			// Grant changemakerFieldValue scope so test user can see restricted changemaker fields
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

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					// Should return the newer value
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [newerFieldValue],
					});
				});
		});

		it('does not return invalid ChangemakerFieldValues', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser);
			const baseField = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.EMAIL,
			});
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const changemaker = await createTestChangemaker(db, testUserAuthContext);

			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);
			const batch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'Test batch',
				},
			);
			// Create an invalid ChangemakerFieldValue
			await createChangemakerFieldValue(db, null, {
				changemakerId: changemaker.id,
				baseFieldShortCode: baseField.shortCode,
				batchId: batch.id,
				value: 'not-a-valid-email',
				isValid: false,
				goodAsOf: null,
			});

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					// Should return no fields since the only value is invalid
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [],
					});
				});
		});

		it('returns both ProposalFieldValue and ChangemakerFieldValue for different base fields', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const baseFieldEmail = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.EMAIL,
			});
			const baseFieldPhone = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.PHONE_NUMBER,
			});
			const changemaker = await createTestChangemaker(db, testUserAuthContext);

			// Create ChangemakerFieldValue for email
			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);
			const batch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'Multi test batch',
				},
			);
			await createChangemakerFieldValue(db, null, {
				changemakerId: changemaker.id,
				baseFieldShortCode: baseFieldEmail.shortCode,
				batchId: batch.id,
				value: 'multi@test.com',
				isValid: true,
				goodAsOf: null,
			});

			// Create ProposalFieldValue for phone
			const funder = await createTestFunder(db, testUserAuthContext);

			// Grant permission with proposalFieldValue scope so test user can see field values
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [
					PermissionGrantEntityType.PROPOSAL,
					PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});

			// Grant changemakerFieldValue scope so test user can see restricted changemaker fields
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			const opportunity = await createTestOpportunity(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
			});
			const funderSource = await createTestSource(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
			});
			const proposal = await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity.id,
				externalId: 'multi-test-proposal',
			});
			await createChangemakerProposal(db, null, {
				changemakerId: changemaker.id,
				proposalId: proposal.id,
			});
			const applicationForm = await createApplicationForm(db, null, {
				opportunityId: opportunity.id,
				name: null,
			});
			const proposalVersion = await createProposalVersion(
				db,
				systemUserAuthContext,
				{
					proposalId: proposal.id,
					applicationFormId: applicationForm.id,
					sourceId: funderSource.id,
				},
			);
			const applicationFormField = await createApplicationFormField(db, null, {
				label: 'Phone',
				applicationFormId: applicationForm.id,
				baseFieldShortCode: baseFieldPhone.shortCode,
				position: 1,
				instructions: 'Enter phone',
				inputType: null,
			});
			await createProposalFieldValue(db, null, {
				proposalVersionId: proposalVersion.id,
				applicationFormFieldId: applicationFormField.id,
				position: 1,
				value: '+15555559999',
				isValid: true,
				goodAsOf: null,
			});

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					// Should return both field values (one from each type)
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: expectArrayContaining([
							expectObjectContaining({
								changemakerId: changemaker.id,
								value: 'multi@test.com',
							}),
							expectObjectContaining({
								proposalId: proposal.id,
								proposalVersionId: proposalVersion.id,
								value: '+15555559999',
							}),
						]),
					});
				});
		});

		it('only returns ProposalFieldValues from proposals where user has proposalFieldValue scope', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			const baseFieldEmail = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.EMAIL,
				sensitivityClassification:
					BaseFieldSensitivityClassification.RESTRICTED,
			});
			const baseFieldPhone = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.PHONE_NUMBER,
				sensitivityClassification:
					BaseFieldSensitivityClassification.RESTRICTED,
			});

			const changemaker = await createChangemaker(db, testUserAuthContext, {
				taxId: '99-9999996',
				name: 'Test Changemaker Permission Filter',
				keycloakOrganizationId: null,
			});

			// Create two funders with different permissions
			const funderWithFieldValueScope = await createTestFunder(
				db,
				testUserAuthContext,
				{
					shortCode: 'funder_with_fv_scope',
					name: 'Funder With Field Value Scope',
				},
			);
			const funderWithoutFieldValueScope = await createTestFunder(
				db,
				testUserAuthContext,
				{
					shortCode: 'funder_without_fv_scope',
					name: 'Funder Without Field Value Scope',
				},
			);

			// Grant permission WITH proposalFieldValue scope for first funder
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funderWithFieldValueScope.shortCode,
				scope: [
					PermissionGrantEntityType.PROPOSAL,
					PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});

			// Grant permission WITHOUT proposalFieldValue scope for second funder
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funderWithoutFieldValueScope.shortCode,
				scope: [PermissionGrantEntityType.PROPOSAL],
				verbs: [PermissionGrantVerb.VIEW],
			});

			// Create proposal 1 (under funder WITH proposalFieldValue scope)
			const opportunity1 = await createTestOpportunity(
				db,
				testUserAuthContext,
				{
					funderShortCode: funderWithFieldValueScope.shortCode,
				},
			);
			const source1 = await createTestSource(db, testUserAuthContext, {
				funderShortCode: funderWithFieldValueScope.shortCode,
			});
			const proposal1 = await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity1.id,
				externalId: 'proposal-with-fv-scope',
			});
			await createChangemakerProposal(db, null, {
				changemakerId: changemaker.id,
				proposalId: proposal1.id,
			});
			const applicationForm1 = await createApplicationForm(db, null, {
				opportunityId: opportunity1.id,
				name: null,
			});
			const proposalVersion1 = await createProposalVersion(
				db,
				systemUserAuthContext,
				{
					proposalId: proposal1.id,
					applicationFormId: applicationForm1.id,
					sourceId: source1.id,
				},
			);
			const applicationFormField1 = await createApplicationFormField(db, null, {
				label: 'Email',
				applicationFormId: applicationForm1.id,
				baseFieldShortCode: baseFieldEmail.shortCode,
				position: 1,
				instructions: 'Enter email',
				inputType: null,
			});
			const visibleFieldValue = await createProposalFieldValue(db, null, {
				proposalVersionId: proposalVersion1.id,
				applicationFormFieldId: applicationFormField1.id,
				position: 1,
				value: 'visible@test.com',
				isValid: true,
				goodAsOf: null,
			});

			// Create proposal 2 (under funder WITHOUT proposalFieldValue scope)
			const opportunity2 = await createTestOpportunity(
				db,
				testUserAuthContext,
				{
					funderShortCode: funderWithoutFieldValueScope.shortCode,
				},
			);
			const source2 = await createTestSource(db, testUserAuthContext, {
				funderShortCode: funderWithoutFieldValueScope.shortCode,
			});
			const proposal2 = await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity2.id,
				externalId: 'proposal-without-fv-scope',
			});
			await createChangemakerProposal(db, null, {
				changemakerId: changemaker.id,
				proposalId: proposal2.id,
			});
			const applicationForm2 = await createApplicationForm(db, null, {
				opportunityId: opportunity2.id,
				name: null,
			});
			const proposalVersion2 = await createProposalVersion(
				db,
				systemUserAuthContext,
				{
					proposalId: proposal2.id,
					applicationFormId: applicationForm2.id,
					sourceId: source2.id,
				},
			);
			const applicationFormField2 = await createApplicationFormField(db, null, {
				label: 'Phone',
				applicationFormId: applicationForm2.id,
				baseFieldShortCode: baseFieldPhone.shortCode,
				position: 1,
				instructions: 'Enter phone',
				inputType: null,
			});
			await createProposalFieldValue(db, null, {
				proposalVersionId: proposalVersion2.id,
				applicationFormFieldId: applicationFormField2.id,
				position: 1,
				value: '+15555550000',
				isValid: true,
				goodAsOf: null,
			});

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					// Should only return the field value from the proposal where user
					// has proposalFieldValue scope, not the one without
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [visibleFieldValue],
					});
				});
		});

		it('only returns ChangemakerFieldValues when user has changemakerFieldValue scope or field is public', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);

			// Create a restricted field (requires permission)
			const restrictedBaseField = await createTestBaseField(db, null, {
				sensitivityClassification:
					BaseFieldSensitivityClassification.RESTRICTED,
			});

			// Create a public field (visible to all authenticated users)
			const publicBaseField = await createTestBaseField(db, null, {
				sensitivityClassification: BaseFieldSensitivityClassification.PUBLIC,
			});

			const changemaker = await createChangemaker(db, testUserAuthContext, {
				taxId: '99-9999990',
				name: 'Test Changemaker CFV Permissions',
				keycloakOrganizationId: null,
			});

			// Create changemaker-sourced source and batch
			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);
			const batch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'CFV permission test batch',
				},
			);

			// Create a restricted ChangemakerFieldValue
			await createChangemakerFieldValue(db, null, {
				changemakerId: changemaker.id,
				baseFieldShortCode: restrictedBaseField.shortCode,
				batchId: batch.id,
				value: 'restricted-value',
				isValid: true,
				goodAsOf: null,
			});

			// Create a public ChangemakerFieldValue
			await createChangemakerFieldValue(db, null, {
				changemakerId: changemaker.id,
				baseFieldShortCode: publicBaseField.shortCode,
				batchId: batch.id,
				value: 'public-value',
				isValid: true,
				goodAsOf: null,
			});

			// Without permission, user should only see public field (exactly one)
			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					// Use exact match on fields array to verify only public field is returned
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [
							expectObjectContaining({
								changemakerId: changemaker.id,
								baseFieldShortCode: publicBaseField.shortCode,
								value: 'public-value',
							}),
						],
					});
				});

			// Grant changemakerFieldValue scope to test user
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			// With permission, user should see both fields
			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: expectArrayContaining([
							expectObjectContaining({
								changemakerId: changemaker.id,
								baseFieldShortCode: restrictedBaseField.shortCode,
								value: 'restricted-value',
							}),
							expectObjectContaining({
								changemakerId: changemaker.id,
								baseFieldShortCode: publicBaseField.shortCode,
								value: 'public-value',
							}),
						]),
					});
				});
		});

		it('decorates ChangemakerFieldValue file fields with downloadUrl', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);

			// Create a file-type base field
			const baseFieldFile = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.FILE,
			});

			const changemaker = await createChangemaker(db, testUserAuthContext, {
				taxId: '99-9999998',
				name: 'Test Changemaker File Download',
				keycloakOrganizationId: null,
			});

			// Create a test file
			const testFile = await createTestFile(db, systemUserAuthContext, {
				name: 'test-document.pdf',
				mimeType: 'application/pdf',
				size: 12345,
			});

			// Create changemaker-sourced source and batch
			const changemakerSource = await createTestSource(
				db,
				testUserAuthContext,
				{
					changemakerId: changemaker.id,
				},
			);
			const batch = await createChangemakerFieldValueBatch(
				db,
				systemUserAuthContext,
				{
					sourceId: changemakerSource.id,
					notes: 'File download URL test batch',
				},
			);

			// Create a ChangemakerFieldValue with the file ID as the value
			await createChangemakerFieldValue(db, null, {
				changemakerId: changemaker.id,
				baseFieldShortCode: baseFieldFile.shortCode,
				batchId: batch.id,
				value: testFile.id.toString(),
				isValid: true,
				goodAsOf: null,
			});

			// Grant changemakerFieldValue scope so test user can see restricted changemaker fields
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
				changemakerId: changemaker.id,
				scope: [PermissionGrantEntityType.CHANGEMAKER_FIELD_VALUE],
				verbs: [PermissionGrantVerb.VIEW],
			});

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [
							expectObjectContaining({
								changemakerId: changemaker.id,
								baseFieldShortCode: baseFieldFile.shortCode,
								value: testFile.id.toString(),
								file: expectObjectContaining({
									id: testFile.id,
									name: 'test-document.pdf',
									downloadUrl: expectString(),
								}),
							}),
						],
					});
				});
		});

		it('decorates ProposalFieldValue file fields with downloadUrl', async () => {
			const db = getDatabase();
			const systemUser = await loadSystemUser(db, null);
			const systemUserAuthContext = getAuthContext(systemUser, true);
			const testUser = await loadTestUser(db);
			const testUserAuthContext = getAuthContext(testUser);
			// Create a file-type base field (must be ORGANIZATION category to appear in changemaker fields)
			const baseFieldFile = await createTestBaseField(db, null, {
				dataType: BaseFieldDataType.FILE,
			});

			const changemaker = await createChangemaker(db, testUserAuthContext, {
				taxId: '99-9999999',
				name: 'Test Changemaker Proposal File Download',
				keycloakOrganizationId: null,
			});

			// Create a test file
			const testFile = await createTestFile(db, systemUserAuthContext, {
				name: 'proposal-attachment.pdf',
				mimeType: 'application/pdf',
				size: 54321,
			});

			// Create funder, opportunity, and proposal for ProposalFieldValue
			const funder = await createTestFunder(db, testUserAuthContext, {
				shortCode: 'funder_proposal_file_test',
				name: 'Funder Proposal File Test',
			});
			const opportunity = await createTestOpportunity(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
			});
			const funderSource = await createTestSource(db, testUserAuthContext, {
				funderShortCode: funder.shortCode,
			});

			const proposal = await createTestProposal(db, systemUserAuthContext, {
				opportunityId: opportunity.id,
				externalId: 'proposal-file-test',
			});
			await createChangemakerProposal(db, null, {
				changemakerId: changemaker.id,
				proposalId: proposal.id,
			});

			const applicationForm = await createApplicationForm(db, null, {
				opportunityId: opportunity.id,
				name: null,
			});
			const proposalVersion = await createProposalVersion(
				db,
				systemUserAuthContext,
				{
					proposalId: proposal.id,
					applicationFormId: applicationForm.id,
					sourceId: funderSource.id,
				},
			);
			const applicationFormField = await createApplicationFormField(db, null, {
				label: 'Attachment',
				applicationFormId: applicationForm.id,
				baseFieldShortCode: baseFieldFile.shortCode,
				position: 1,
				instructions: 'Upload attachment',
				inputType: null,
			});

			// Create a ProposalFieldValue with the file ID as the value
			await createProposalFieldValue(db, null, {
				proposalVersionId: proposalVersion.id,
				applicationFormFieldId: applicationFormField.id,
				position: 1,
				value: testFile.id.toString(),
				isValid: true,
				goodAsOf: null,
			});

			// Grant permission to view proposals and their field values
			await createPermissionGrant(db, systemUserAuthContext, {
				granteeType: PermissionGrantGranteeType.USER,
				granteeUserKeycloakUserId: testUser.keycloakUserId,
				contextEntityType: PermissionGrantEntityType.FUNDER,
				funderShortCode: funder.shortCode,
				scope: [
					PermissionGrantEntityType.PROPOSAL,
					PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
				],
				verbs: [PermissionGrantVerb.VIEW],
			});

			await request(app)
				.get(`/changemakers/${changemaker.id}`)
				.set(authHeader)
				.expect(200)
				.expect((res) => {
					expect(res.body).toMatchObject({
						id: changemaker.id,
						fields: [
							expectObjectContaining({
								proposalId: proposal.id,
								proposalVersionId: proposalVersion.id,
								value: testFile.id.toString(),
								file: expectObjectContaining({
									id: testFile.id,
									name: 'proposal-attachment.pdf',
									downloadUrl: expectString(),
								}),
							}),
						],
					});
				});
		});
	});
});
