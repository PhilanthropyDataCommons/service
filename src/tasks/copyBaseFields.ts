import {
	isBaseFieldBundle,
	isCopyBaseFieldsJobPayload,
	TaskStatus,
} from '../types';
import { FIRST_PAGE_INDEX, MAX_PAGE_SIZE, SINGLE_STEP } from '../constants';
import { getDatabase } from '../database/db';
import {
	createOrUpdateBaseField,
	createOrUpdateBaseFieldLocalization,
	loadBaseFieldsCopyTask,
	updateBaseFieldsCopyTask,
} from '../database/operations';
import { allNoLeaks } from '../promises';
import { isNotEmpty } from '../arrays';
import type { BaseField, Bundle } from '../types';
import type { JobHelpers, Logger as GraphileLogger } from 'graphile-worker';
import type { TinyPg } from 'tinypg';

const fetchBaseFieldBundleFromRemote = async (
	pdcApiUrl: string,
	page: number,
	graphileLogger: GraphileLogger,
): Promise<Bundle<BaseField>> => {
	const parameters = new URLSearchParams({
		_page: String(page),
		_count: String(MAX_PAGE_SIZE),
	});
	const response = await fetch(
		`${pdcApiUrl}/baseFields?${parameters.toString()}`,
	);

	if (!response.ok) {
		graphileLogger.error(
			'Failed to fetch base fields from remote PDC instance',
			{
				status: response.status,
				statusText: response.statusText,
			},
		);
		throw new Error(
			`Failed to fetch base fields: ${response.status} ${response.statusText}`,
		);
	}

	const payload: unknown = await response.json();

	if (!isBaseFieldBundle(payload)) {
		graphileLogger.error(
			'Invalid basefield data received from remote PDC instance',
			{ errors: isBaseFieldBundle.errors ?? [], payload },
		);
		throw new Error('Invalid data received from remote PDC instance');
	}

	return payload;
};

export const fetchBaseFieldsFromRemote = async (
	pdcApiUrl: string,
	graphileLogger: GraphileLogger,
): Promise<BaseField[]> => {
	try {
		const baseFields: BaseField[] = [];
		let page = FIRST_PAGE_INDEX;
		let hasMorePages = true;
		/* eslint-disable no-await-in-loop -- each page is requested after the previous page has been received */
		while (hasMorePages) {
			const { entries, total } = await fetchBaseFieldBundleFromRemote(
				pdcApiUrl,
				page,
				graphileLogger,
			);
			baseFields.push(...entries);
			hasMorePages = isNotEmpty(entries) && baseFields.length < total;
			page += SINGLE_STEP;
		}
		/* eslint-enable no-await-in-loop */
		return baseFields;
	} catch (err) {
		graphileLogger.error(
			'Error fetching base fields from remote PDC instance',
			{
				err,
			},
		);
		throw new Error('An error occurred while fetching base fields', {
			cause: err,
		});
	}
};

const copyBaseField = async (
	db: Pick<TinyPg, 'sql'>,
	targetBaseField: BaseField,
): Promise<void> => {
	const {
		category,
		dataType,
		shortCode,
		label,
		description,
		valueRelevanceHours,
		sensitivityClassification,
	} = targetBaseField;
	const { item: copiedBaseField } = await createOrUpdateBaseField(db, null, {
		category,
		dataType,
		shortCode,
		label,
		description,
		valueRelevanceHours,
		sensitivityClassification,
	});
	await allNoLeaks(
		Object.entries(targetBaseField.localizations).map(
			async ([language, baseFieldLocalization]) => {
				await createOrUpdateBaseFieldLocalization(db, null, {
					baseFieldShortCode: copiedBaseField.shortCode,
					language,
					label: baseFieldLocalization.label,
					description: baseFieldLocalization.description,
				});
			},
		),
	);
};

export const copyBaseFields = async (
	payload: unknown,
	helpers: JobHelpers,
): Promise<void> => {
	const { logger: graphileLogger } = helpers;
	if (!isCopyBaseFieldsJobPayload(payload)) {
		graphileLogger.error('Malformed basefields copy job payload', {
			errors: isCopyBaseFieldsJobPayload.errors ?? [],
		});
		return;
	}
	const db = getDatabase();
	graphileLogger.debug(
		`Started BasefieldsCopy Job for BaseFieldsCopyTask ID ${payload.baseFieldsCopyTaskId}`,
	);
	const baseFieldsCopyTask = await loadBaseFieldsCopyTask(
		db,
		null,
		payload.baseFieldsCopyTaskId,
	);

	if (baseFieldsCopyTask.status !== TaskStatus.PENDING) {
		graphileLogger.warn(
			'Basefields Copy cannot be processed because it is not in a PENDING state',
			{ baseFieldsCopyTask },
		);
		return;
	}

	let taskFailed = false;

	await updateBaseFieldsCopyTask(
		db,
		null,
		{
			status: TaskStatus.IN_PROGRESS,
		},
		baseFieldsCopyTask.id,
	);

	const remoteBaseFields = await fetchBaseFieldsFromRemote(
		baseFieldsCopyTask.pdcApiUrl,
		graphileLogger,
	).catch(async (err: unknown) => {
		graphileLogger.warn('Fetching data from remote instance failed', { err });
		await updateBaseFieldsCopyTask(
			db,
			null,
			{
				status: TaskStatus.FAILED,
			},
			baseFieldsCopyTask.id,
		);
	});

	if (remoteBaseFields === undefined) {
		return;
	}

	try {
		await allNoLeaks(
			remoteBaseFields.map<Promise<void>>(async (baseField) => {
				await copyBaseField(db, baseField);
			}),
		);
	} catch (err) {
		graphileLogger.info('Basefields copy has failed', { err });
		taskFailed = true;
	}

	if (taskFailed) {
		await updateBaseFieldsCopyTask(
			db,
			null,
			{
				status: TaskStatus.FAILED,
			},
			baseFieldsCopyTask.id,
		);
	} else {
		await updateBaseFieldsCopyTask(
			db,
			null,
			{
				status: TaskStatus.COMPLETED,
			},
			baseFieldsCopyTask.id,
		);
	}
};
