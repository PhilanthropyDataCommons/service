/* eslint-disable max-lines -- This is a big file but that's the nature of the beast for now
 * See https://github.com/PhilanthropyDataCommons/service/issues/1978
 */
import fs from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { parse } from 'csv-parse';
import tmp from 'tmp-promise';
import { async as AsyncZip } from 'node-stream-zip';
import { lookup } from 'mime-types';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getS3Client } from '../s3';
import { getDatabase } from '../database/db';
import { getDefaultS3Bucket } from '../config';
import {
	createBulkUploadLog,
	createChangemakerProposal,
	createOrUpdateEphemeralAuthContext,
	applyDefaultPermissionGrants,
	createPermissionGrant,
	createProposal,
	createProposalFieldValue,
	createProposalVersion,
	loadBulkUploadTask,
	loadChangemaker,
	loadOrCreateChangemaker,
	updateBulkUploadTask,
	loadSystemEphemeralAuthContext,
	loadSystemUser,
	loadUserByKeycloakUserId,
	createFile,
	loadEphemeralAuthContextByBulkUploadTaskId,
} from '../database/operations';
import {
	EMPTY_AUTH_CONTEXT_ROLES,
	TaskStatus,
	getSelfManageGrantFragment,
	isId,
	isProcessBulkUploadJobPayload,
	BaseFieldDataType,
	PermissionGrantEntityType,
} from '../types';
import { InputValidationError } from '../errors';
import { fieldValueIsValid } from '../fieldValidation';
import { allNoLeaks } from '../promises';
import { MS_PER_SECOND, ONE_DAY_IN_SECONDS, SINGLE_STEP } from '../constants';
import { getBulkUploadLogDetailsFromError } from './getBulkUploadLogDetailsFromError';
import type { TinyPg } from 'tinypg';
import type { JobHelpers, Logger as GraphileLogger } from 'graphile-worker';
import type { FileResult } from 'tmp-promise';
import type {
	ApplicationForm,
	ApplicationFormField,
	BulkUploadTask,
	ProposalFieldValue,
	AuthContext,
	File,
} from '../types';

const CHANGEMAKER_TAX_ID_SHORT_CODE = 'organization_tax_id';
const CHANGEMAKER_NAME_SHORT_CODE = 'organization_name';
const SINGLE_ENTRY = 1;

const CONTROL_COLUMN_PREFIX = 'control:';
const CONTROL_KEY_PDC_CHANGEMAKER_ID = 'pdc_changemaker_id';

const RECOGNIZED_CONTROL_KEYS: ReadonlySet<string> = new Set([
	CONTROL_KEY_PDC_CHANGEMAKER_ID,
]);

interface DataColumnHeader {
	csvIndex: number;
	label: string;
}

interface ControlColumnHeader {
	csvIndex: number;
	key: string;
}

interface ClassifiedColumnHeaders {
	dataColumnHeaders: DataColumnHeader[];
	controlColumnHeaders: ControlColumnHeader[];
}

const downloadFileDataToTemporaryStorage = async (
	file: File,
	graphileLogger: GraphileLogger,
): Promise<FileResult> => {
	const temporaryFile = await tmp.file().catch((err: unknown) => {
		throw new Error('Unable to create a temporary file', { cause: err });
	});

	const writeStream = fs.createWriteStream(temporaryFile.path, {
		autoClose: true,
	});

	const s3Response = await getS3Client({
		region: file.s3Bucket.region,
		endpoint: file.s3Bucket.endpoint,
	})
		.getObject({
			Key: file.storageKey,
			Bucket: file.s3Bucket.name,
		})
		.catch(async (err: unknown) => {
			graphileLogger.error('Failed to load an object from S3', {
				err,
				file,
			});
			await temporaryFile.cleanup();
			throw new Error('Failed to download an object from S3', { cause: err });
		});
	if (s3Response.Body === undefined) {
		throw new Error('S3 did not return a body');
	}

	const { Body: s3Body } = s3Response;
	if (!(s3Body instanceof Readable)) {
		throw new Error('S3 response body is not a readable stream');
	}

	try {
		await finished(s3Body.pipe(writeStream));
	} catch (err) {
		await temporaryFile.cleanup();
		throw err;
	}

	return temporaryFile;
};

const loadHeaderRowFromCsv = async (csvPath: string): Promise<string[]> => {
	let headers: string[] = [];
	let hasLoadedHeaders = false;
	const parser = fs.createReadStream(csvPath).pipe(
		// Loading the entire CSV is a waste, but the `to` option is currently broken
		// See https://github.com/adaltas/node-csv/issues/410
		parse(),
	);
	await parser.forEach((record: string[]) => {
		if (!hasLoadedHeaders) {
			headers = record;
			hasLoadedHeaders = true;
		}
	});
	return headers;
};

export const classifyHeaderRow = (
	headerRow: string[],
): ClassifiedColumnHeaders => {
	const dataColumnHeaders: DataColumnHeader[] = [];
	const controlColumnHeaders: ControlColumnHeader[] = [];
	headerRow.forEach((label, csvIndex) => {
		if (label.startsWith(CONTROL_COLUMN_PREFIX)) {
			const key = label.slice(CONTROL_COLUMN_PREFIX.length).trim();
			controlColumnHeaders.push({ csvIndex, key });
		} else {
			dataColumnHeaders.push({ csvIndex, label });
		}
	});
	return { dataColumnHeaders, controlColumnHeaders };
};

export const assertControlColumnsAreValid = (
	classifiedColumnHeaders: ClassifiedColumnHeaders,
): void => {
	const seenKeys = new Set<string>();
	classifiedColumnHeaders.controlColumnHeaders.forEach(({ key }) => {
		if (!RECOGNIZED_CONTROL_KEYS.has(key)) {
			throw new InputValidationError(
				`CSV control column "${CONTROL_COLUMN_PREFIX}${key}" uses an unknown control key "${key}". ` +
					`Recognized control keys: ${[...RECOGNIZED_CONTROL_KEYS].join(', ')}.`,
				[],
			);
		}
		if (seenKeys.has(key)) {
			throw new InputValidationError(
				`CSV has more than one "${CONTROL_COLUMN_PREFIX}${key}" control column.`,
				[],
			);
		}
		seenKeys.add(key);
	});
};

export const extractControlValues = (
	record: string[],
	controlColumnHeaders: ControlColumnHeader[],
	recordNumber: number,
): Map<string, string> => {
	const controlValues = new Map<string, string>();
	controlColumnHeaders.forEach(({ csvIndex, key }) => {
		const { [csvIndex]: value } = record;
		if (value === undefined || value === '') {
			return;
		}
		if (value !== value.trim()) {
			throw new InputValidationError(
				`Row ${recordNumber}: control column "${CONTROL_COLUMN_PREFIX}${key}" ` +
					`value "${value}" has leading or trailing whitespace. ` +
					`Remove the whitespace or leave the cell empty.`,
				[],
			);
		}
		controlValues.set(key, value);
	});
	return controlValues;
};

const validateAndClassifyColumns = async (
	csvPath: string,
	applicationForm: ApplicationForm,
): Promise<ClassifiedColumnHeaders> => {
	const headerRow = await loadHeaderRowFromCsv(csvPath);
	const classifiedColumnHeaders = classifyHeaderRow(headerRow);
	assertControlColumnsAreValid(classifiedColumnHeaders);

	const { dataColumnHeaders } = classifiedColumnHeaders;
	const expectedLabels = applicationForm.fields.map((field) => field.label);

	if (dataColumnHeaders.length !== expectedLabels.length) {
		throw new InputValidationError(
			`CSV has ${dataColumnHeaders.length} data columns but the application form has ${expectedLabels.length} fields.`,
			[],
		);
	}

	dataColumnHeaders.forEach(({ label, csvIndex }, index) => {
		const { [index]: expectedLabel } = expectedLabels;
		if (label !== expectedLabel) {
			throw new InputValidationError(
				`CSV column ${csvIndex} has label "${label}" but the application form expects "${expectedLabel}" at position ${index}.`,
				[],
			);
		}
	});

	return classifiedColumnHeaders;
};

const getDataColumnCsvIndexForShortCode = (
	dataColumnHeaders: DataColumnHeader[],
	applicationFormFields: ApplicationFormField[],
	shortCode: string,
): number | undefined => {
	const fieldIndex = applicationFormFields.findIndex(
		(field) => field.baseFieldShortCode === shortCode,
	);
	return dataColumnHeaders[fieldIndex]?.csvIndex;
};

// THIS FUNCTION IS A MONKEY PATCH
// Really we should be passing the jwt of the calling user so that an auth context can be re-generated
// for the task runner.  Currently this means the task runner is functioning as an administrative system user.
// This creates risk where a task could behave in ways with escalated privileges, although currently
// the implementation of the bulk upload processer should be safe.
const loadSystemUserAuthContext = async (
	db: Pick<TinyPg, 'sql'>,
): Promise<AuthContext> => ({
	authContextId: (await loadSystemEphemeralAuthContext(db, null)).tokenId,
	user: await loadSystemUser(db, null),
	role: {
		isAdministrator: true,
		canViewUsersInKeycloak: false,
		canViewOrganizationsInKeycloak: false,
	},
});

const TASK_AUTH_CONTEXT_LIFETIME_SECONDS = ONE_DAY_IN_SECONDS;

const getTaskAuthContextExpiration = (): string =>
	new Date(
		Date.now() + TASK_AUTH_CONTEXT_LIFETIME_SECONDS * MS_PER_SECOND,
	).toISOString();

const loadAndExtendTaskAuthContext = async (
	db: Pick<TinyPg, 'sql'>,
	bulkUploadTask: BulkUploadTask,
): Promise<AuthContext> => {
	const { tokenId, userKeycloakUserId } =
		await loadEphemeralAuthContextByBulkUploadTaskId(
			db,
			null,
			bulkUploadTask.id,
		);
	const { item: ephemeralAuthContext } =
		await createOrUpdateEphemeralAuthContext(db, null, {
			tokenId,
			userKeycloakUserId,
			notAfter: getTaskAuthContextExpiration(),
		});
	return {
		authContextId: ephemeralAuthContext.tokenId,
		user: await loadUserByKeycloakUserId(db, null, bulkUploadTask.createdBy),
		role: EMPTY_AUTH_CONTEXT_ROLES,
	};
};

const loadProcessableTaskAuthContext = async (
	db: Pick<TinyPg, 'sql'>,
	systemUserAuthContext: AuthContext,
	bulkUploadTask: BulkUploadTask,
	graphileLogger: GraphileLogger,
): Promise<AuthContext | undefined> => {
	if (bulkUploadTask.status !== TaskStatus.PENDING) {
		graphileLogger.warn(
			'Bulk upload cannot be processed because it is not in a PENDING state',
			{ bulkUploadTask },
		);
		return undefined;
	}
	try {
		return await loadAndExtendTaskAuthContext(db, bulkUploadTask);
	} catch (err: unknown) {
		graphileLogger.warn('Loading the bulk upload auth context failed', {
			err,
		});
		await createBulkUploadLog(db, systemUserAuthContext, {
			bulkUploadTaskId: bulkUploadTask.id,
			isError: true,
			details: getBulkUploadLogDetailsFromError(err),
		});
		await updateBulkUploadTask(
			db,
			systemUserAuthContext,
			{
				status: TaskStatus.FAILED,
			},
			bulkUploadTask.id,
		);
		return undefined;
	}
};

const cleanupTemporaryFileMap = async (
	temporaryFileMap: Map<string, FileResult>,
	graphileLogger: GraphileLogger,
): Promise<void> => {
	const temporaryFileEntries = Array.from(temporaryFileMap.entries());
	await Promise.all(
		temporaryFileEntries.map(async ([relativePath, temporaryFile]) => {
			try {
				await temporaryFile.cleanup();
			} catch (err) {
				graphileLogger.warn(
					`Cleanup of temporary file failed (${relativePath} -> ${temporaryFile.path})`,
					{ err },
				);
			}
		}),
	);
};

const getMimeType = (filePath: string): string => {
	const detectedMimeType = lookup(filePath);
	if (detectedMimeType === false) {
		return 'application/octet-stream';
	}
	return detectedMimeType;
};

const getFileNameFromPath = (filePath: string): string => {
	const name = filePath.split('/').pop();
	if (name === undefined) {
		return filePath;
	}
	return name;
};

const uploadFileDataToS3 = async (
	file: File,
	fileData: FileResult,
	relativePath: string,
	graphileLogger: GraphileLogger,
): Promise<File> => {
	const fileStream = fs.createReadStream(fileData.path);
	const s3Client = getS3Client();

	try {
		await s3Client.send(
			new PutObjectCommand({
				Bucket: file.s3Bucket.name,
				Key: file.storageKey,
				Body: fileStream,
				ContentType: file.mimeType,
			}),
		);
	} finally {
		if (!fileStream.destroyed) {
			fileStream.destroy();
		}
	}

	graphileLogger.debug('Uploaded file data to S3 ', {
		relativePath,
		storageKey: file.storageKey,
	});

	return file;
};

const ROOT_DIRECTORIES_TO_IGNORE = new Set<string>(['__MACOSX']);

const getRootPaths = (
	entries: Record<string, { isDirectory: boolean }>,
): Array<{ name: string; isDirectory: boolean }> => {
	const rootNames = new Set(
		Object.keys(entries)
			.map((relativePath) => {
				const [firstComponent] = relativePath.split('/');
				return firstComponent ?? relativePath;
			})
			.filter((name) => !ROOT_DIRECTORIES_TO_IGNORE.has(name)),
	);
	return [...rootNames].map((name) => ({
		name,
		isDirectory:
			entries[name]?.isDirectory === true ||
			entries[`${name}/`]?.isDirectory === true,
	}));
};

export const getAlternativeRootPath = (
	entries: Record<string, { isDirectory: boolean }>,
): string | null => {
	const rootPaths = getRootPaths(entries);
	if (rootPaths.length !== SINGLE_ENTRY) {
		return null;
	}
	const [rootPath] = rootPaths;
	if (rootPath?.isDirectory !== true) {
		return null;
	}
	return rootPath.name;
};

interface ProposalAttachmentsResult {
	temporaryFileMap: Map<string, FileResult>;
	nestedRootFolder: string | null;
}

const getTemporaryFileByPath = (
	relativePath: string,
	temporaryFileMap: Map<string, FileResult>,
	nestedRootFolder: string | null,
): { temporaryFile: FileResult; resolvedPath: string } => {
	const directMatch = temporaryFileMap.get(relativePath);
	if (directMatch !== undefined) {
		return { temporaryFile: directMatch, resolvedPath: relativePath };
	}
	if (nestedRootFolder !== null) {
		const prefixedPath = `${nestedRootFolder}/${relativePath}`;
		const prefixedMatch = temporaryFileMap.get(prefixedPath);
		if (prefixedMatch !== undefined) {
			return { temporaryFile: prefixedMatch, resolvedPath: prefixedPath };
		}
	}
	throw new Error(`No file found for attachment with path "${relativePath}"`);
};

const prepareProposalAttachments = async (
	bulkUploadTask: BulkUploadTask,
	graphileLogger: GraphileLogger,
): Promise<ProposalAttachmentsResult> => {
	const temporaryFileMap = new Map<string, FileResult>();

	if (bulkUploadTask.attachmentsArchiveFile !== null) {
		const temporaryAttachmentsArchiveFile =
			await downloadFileDataToTemporaryStorage(
				bulkUploadTask.attachmentsArchiveFile,
				graphileLogger,
			).catch((err: unknown) => {
				graphileLogger.warn(
					'Download of attachments archive file from S3 failed',
					{
						err,
					},
				);
				throw err;
			});

		try {
			const attachmentsArchiveZip = new AsyncZip({
				file: temporaryAttachmentsArchiveFile.path,
			});
			try {
				const attachmentsArchiveEntries = await attachmentsArchiveZip
					.entries()
					.catch((err: unknown) => {
						throw new Error(
							`Failed to load the entries of attachments archive: ${String(err)}`,
						);
					});

				const nestedRootFolder = getAlternativeRootPath(
					attachmentsArchiveEntries,
				);

				await allNoLeaks(
					Object.keys(attachmentsArchiveEntries).map(async (relativePath) => {
						const { [relativePath]: archiveEntry } = attachmentsArchiveEntries;
						if (archiveEntry === undefined || archiveEntry.isDirectory) {
							return;
						}

						const temporaryFile = await tmp.file().catch(() => {
							throw new Error(
								`Unable to create temporary file for ${relativePath}`,
							);
						});
						await attachmentsArchiveZip.extract(
							relativePath,
							temporaryFile.path,
						);
						temporaryFileMap.set(relativePath, temporaryFile);
					}),
				);

				return { temporaryFileMap, nestedRootFolder };
			} finally {
				await attachmentsArchiveZip.close();
			}
		} finally {
			try {
				await temporaryAttachmentsArchiveFile.cleanup();
			} catch (err: unknown) {
				graphileLogger.warn(
					`Cleanup of attachments archive file failed (${temporaryAttachmentsArchiveFile.path})`,
					{ err },
				);
			}
		}
	}

	return { temporaryFileMap, nestedRootFolder: null };
};

/**
 * Manages attachment file processing and caching during bulk upload operations.
 *
 * This class handles the conversion of temporary attachment files from a bulk upload archive
 * into PDC File records. It maintains a cache to avoid redundant processing of the same
 * attachment paths and coordinates database operations, S3 uploads, and file metadata management.
 *
 * The reason we're using a class instead of a module is that each bulk upload task needs its own,
 * isolated instance of this manager to maintain its own state and cache.
 */
class AttachmentsManager {
	private readonly cachedAttachmentFiles = new Map<string, File>();

	constructor(
		private readonly dbConnection: TinyPg,
		private readonly authContext: AuthContext,
		private readonly proposalAttachments: ProposalAttachmentsResult,
		private readonly graphileLogger: GraphileLogger,
	) {}

	public async getAttachmentFile(relativePath: string): Promise<File> {
		const cachedAttachmentFile = this.cachedAttachmentFiles.get(relativePath);
		if (cachedAttachmentFile !== undefined) {
			return cachedAttachmentFile;
		}

		const { temporaryFile, resolvedPath } = getTemporaryFileByPath(
			relativePath,
			this.proposalAttachments.temporaryFileMap,
			this.proposalAttachments.nestedRootFolder,
		);

		const { size } = await stat(temporaryFile.path);
		const mimeType = getMimeType(resolvedPath);
		const s3Bucket = getDefaultS3Bucket();
		const fileName = getFileNameFromPath(resolvedPath);
		const attachmentFile = await createFile(
			this.dbConnection,
			this.authContext,
			{
				name: fileName,
				mimeType,
				size,
				s3BucketName: s3Bucket.name,
			},
		);

		await uploadFileDataToS3(
			attachmentFile,
			temporaryFile,
			resolvedPath,
			this.graphileLogger,
		);
		this.cachedAttachmentFiles.set(relativePath, attachmentFile);
		return attachmentFile;
	}

	public cleanup(): void {
		this.cachedAttachmentFiles.clear();
	}
}

export const processBulkUploadTask = async (
	payload: unknown,
	helpers: JobHelpers,
): Promise<void> => {
	const { logger: graphileLogger } = helpers;
	if (!isProcessBulkUploadJobPayload(payload)) {
		graphileLogger.error('Malformed bulk upload job payload', {
			errors: isProcessBulkUploadJobPayload.errors ?? [],
		});
		return;
	}
	const db = getDatabase();
	const systemUserAuthContext = await loadSystemUserAuthContext(db);
	graphileLogger.debug(
		`Started processBulkUpload Job for Bulk Upload ID ${payload.bulkUploadId}`,
	);
	const bulkUploadTask = await loadBulkUploadTask(
		db,
		systemUserAuthContext,
		payload.bulkUploadId,
	);

	const taskAuthContext = await loadProcessableTaskAuthContext(
		db,
		systemUserAuthContext,
		bulkUploadTask,
		graphileLogger,
	);
	if (taskAuthContext === undefined) {
		return;
	}

	await updateBulkUploadTask(
		db,
		taskAuthContext,
		{
			status: TaskStatus.IN_PROGRESS,
		},
		bulkUploadTask.id,
	);

	const temporaryProposalsDataFile = await downloadFileDataToTemporaryStorage(
		bulkUploadTask.proposalsDataFile,
		graphileLogger,
	).catch(async (err: unknown) => {
		graphileLogger.warn('Download of bulk upload file from S3 failed', { err });
		await createBulkUploadLog(db, taskAuthContext, {
			bulkUploadTaskId: bulkUploadTask.id,
			isError: true,
			details: getBulkUploadLogDetailsFromError(err),
		});
	});

	if (temporaryProposalsDataFile === undefined) {
		await updateBulkUploadTask(
			db,
			taskAuthContext,
			{
				status: TaskStatus.FAILED,
			},
			bulkUploadTask.id,
		);
		return;
	}

	const temporaryProposalAttachmentFiles = await prepareProposalAttachments(
		bulkUploadTask,
		graphileLogger,
	).catch(async (err: unknown) => {
		graphileLogger.warn('Preparation of proposal attachments failed', {
			err,
		});
		await createBulkUploadLog(db, taskAuthContext, {
			bulkUploadTaskId: bulkUploadTask.id,
			isError: true,
			details: getBulkUploadLogDetailsFromError(err),
		});
	});

	if (temporaryProposalAttachmentFiles === undefined) {
		await updateBulkUploadTask(
			db,
			taskAuthContext,
			{
				status: TaskStatus.FAILED,
			},
			bulkUploadTask.id,
		);
		return;
	}

	let bulkUploadHasFailed = false;

	try {
		const { applicationForm } = bulkUploadTask;
		const { fields: applicationFormFields } = applicationForm;

		const { dataColumnHeaders, controlColumnHeaders } =
			await validateAndClassifyColumns(
				temporaryProposalsDataFile.path,
				applicationForm,
			);

		const changemakerNameCsvIndex = getDataColumnCsvIndexForShortCode(
			dataColumnHeaders,
			applicationFormFields,
			CHANGEMAKER_NAME_SHORT_CODE,
		);
		const changemakerTaxIdCsvIndex = getDataColumnCsvIndexForShortCode(
			dataColumnHeaders,
			applicationFormFields,
			CHANGEMAKER_TAX_ID_SHORT_CODE,
		);

		await db.transaction(async (transactionDb) => {
			const attachmentsManager = new AttachmentsManager(
				transactionDb,
				taskAuthContext,
				temporaryProposalAttachmentFiles,
				graphileLogger,
			);
			const csvReadStream = fs.createReadStream(
				temporaryProposalsDataFile.path,
			);
			const STARTING_ROW = 2;
			const parser = parse({
				from: STARTING_ROW,
			});
			csvReadStream.pipe(parser);
			let recordNumber = 0;

			const { opportunityId } = applicationForm;

			await parser.forEach(async (record: string[]) => {
				recordNumber += SINGLE_STEP;
				const proposal = await createProposal(transactionDb, taskAuthContext, {
					opportunityId,
					externalId: `${recordNumber}`,
				});
				await createPermissionGrant(transactionDb, taskAuthContext, {
					...getSelfManageGrantFragment(taskAuthContext),
					contextEntityType: PermissionGrantEntityType.PROPOSAL,
					proposalId: proposal.id,
				});
				await applyDefaultPermissionGrants(transactionDb, taskAuthContext, {
					contextEntityType: PermissionGrantEntityType.PROPOSAL,
					proposalId: proposal.id,
				});
				const proposalVersion = await createProposalVersion(
					transactionDb,
					taskAuthContext,
					{
						proposalId: proposal.id,
						applicationFormId: applicationForm.id,
						sourceId: bulkUploadTask.sourceId,
					},
				);
				await createPermissionGrant(transactionDb, taskAuthContext, {
					...getSelfManageGrantFragment(taskAuthContext),
					contextEntityType: PermissionGrantEntityType.PROPOSAL_VERSION,
					proposalVersionId: proposalVersion.id,
				});
				await applyDefaultPermissionGrants(transactionDb, taskAuthContext, {
					contextEntityType: PermissionGrantEntityType.PROPOSAL_VERSION,
					proposalVersionId: proposalVersion.id,
				});

				const controlValues = extractControlValues(
					record,
					controlColumnHeaders,
					recordNumber,
				);
				const changemakerPdcId = controlValues.get(
					CONTROL_KEY_PDC_CHANGEMAKER_ID,
				);
				const changemakerName =
					changemakerNameCsvIndex === undefined
						? undefined
						: record[changemakerNameCsvIndex];
				const changemakerTaxId =
					changemakerTaxIdCsvIndex === undefined
						? undefined
						: record[changemakerTaxIdCsvIndex];
				if (changemakerPdcId !== undefined) {
					const changemakerId = Number(changemakerPdcId);
					if (!isId(changemakerId)) {
						throw new InputValidationError(
							`Row ${recordNumber}: invalid ${CONTROL_COLUMN_PREFIX}${CONTROL_KEY_PDC_CHANGEMAKER_ID} ` +
								`value "${changemakerPdcId}"; expected an existing changemaker id.`,
							isId.errors ?? [],
						);
					}
					const changemaker = await loadChangemaker(
						transactionDb,
						taskAuthContext,
						changemakerId,
					);
					await createChangemakerProposal(transactionDb, taskAuthContext, {
						changemakerId: changemaker.id,
						proposalId: proposal.id,
					});
				} else if (changemakerTaxId !== undefined) {
					const { item: changemaker, wasInserted } =
						await loadOrCreateChangemaker(transactionDb, taskAuthContext, {
							name: changemakerName ?? 'Unnamed Organization',
							taxId: changemakerTaxId,
							keycloakOrganizationId: null,
						});
					if (wasInserted) {
						await createPermissionGrant(transactionDb, taskAuthContext, {
							...getSelfManageGrantFragment(taskAuthContext),
							contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
							changemakerId: changemaker.id,
						});
						await applyDefaultPermissionGrants(transactionDb, taskAuthContext, {
							contextEntityType: PermissionGrantEntityType.CHANGEMAKER,
							changemakerId: changemaker.id,
						});
					}
					await createChangemakerProposal(transactionDb, taskAuthContext, {
						changemakerId: changemaker.id,
						proposalId: proposal.id,
					});
				}

				await allNoLeaks(
					dataColumnHeaders.map<Promise<ProposalFieldValue>>(
						async ({ csvIndex }, position) => {
							const { [position]: applicationFormField } =
								applicationFormFields;
							if (applicationFormField === undefined) {
								throw new Error(
									'There is no form field associated with this column',
								);
							}

							const fieldValue = record[csvIndex] ?? '';
							let processedFieldValue = fieldValue;
							let isValid = fieldValueIsValid(
								fieldValue,
								applicationFormField.baseField.dataType,
							);

							// File attachments are the one unique case where we need to convert the bulk upload value
							// into a PDC File ID.  The value in the CSV is the relative path of the file within the
							// attachments archive.  A blank or whitespace-only cell means no attachment for that row.
							if (
								applicationFormField.baseField.dataType ===
								BaseFieldDataType.FILE
							) {
								const trimmedPath = fieldValue.trim();
								if (trimmedPath !== '') {
									const attachmentFile =
										await attachmentsManager.getAttachmentFile(trimmedPath);
									processedFieldValue = attachmentFile.id.toString();
									isValid = true;
								}
							}

							const proposalFieldValue = await createProposalFieldValue(
								transactionDb,
								taskAuthContext,
								{
									proposalVersionId: proposalVersion.id,
									applicationFormFieldId: applicationFormField.id,
									value: processedFieldValue,
									position,
									isValid,
									goodAsOf: null,
								},
							);
							await createPermissionGrant(transactionDb, taskAuthContext, {
								...getSelfManageGrantFragment(taskAuthContext),
								contextEntityType:
									PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
								proposalFieldValueId: proposalFieldValue.id,
							});
							await applyDefaultPermissionGrants(
								transactionDb,
								taskAuthContext,
								{
									contextEntityType:
										PermissionGrantEntityType.PROPOSAL_FIELD_VALUE,
									proposalFieldValueId: proposalFieldValue.id,
								},
							);
							return proposalFieldValue;
						},
					),
				);
			});
		});
	} catch (err) {
		graphileLogger.info('Bulk upload has failed', { err });
		await createBulkUploadLog(db, taskAuthContext, {
			bulkUploadTaskId: bulkUploadTask.id,
			isError: true,
			details: getBulkUploadLogDetailsFromError(err),
		});
		bulkUploadHasFailed = true;
	}

	try {
		await temporaryProposalsDataFile.cleanup();
	} catch (err) {
		const message = `Cleanup of a temporary file failed (${temporaryProposalsDataFile.path})`;
		graphileLogger.warn(message, { err });
		await createBulkUploadLog(db, taskAuthContext, {
			bulkUploadTaskId: bulkUploadTask.id,
			// `isError` is intended for UIs to find an explanation for bulk upload failure. Not this.
			isError: false,
			details: getBulkUploadLogDetailsFromError(
				new Error(message, { cause: err }),
			),
		});
	}

	try {
		await cleanupTemporaryFileMap(
			temporaryProposalAttachmentFiles.temporaryFileMap,
			graphileLogger,
		);
	} catch (err) {
		const message = 'Cleanup of temporary attachment files failed';
		graphileLogger.warn(message, {
			err,
		});
		await createBulkUploadLog(db, taskAuthContext, {
			bulkUploadTaskId: bulkUploadTask.id,
			isError: false,
			details: getBulkUploadLogDetailsFromError(
				new Error(message, { cause: err }),
			),
		});
	}

	if (bulkUploadHasFailed) {
		await updateBulkUploadTask(
			db,
			taskAuthContext,
			{
				status: TaskStatus.FAILED,
			},
			bulkUploadTask.id,
		);
	} else {
		await updateBulkUploadTask(
			db,
			taskAuthContext,
			{
				status: TaskStatus.COMPLETED,
			},
			bulkUploadTask.id,
		);
	}
};
