import {
	applyDefaultPermissionGrants,
	createPermissionGrant,
	getDatabase,
	createApplicationForm,
	createApplicationFormField,
	getLimitValues,
	hasApplicationFormPermission,
	hasOpportunityPermission,
	loadApplicationForm,
	loadApplicationFormBundle,
	loadOpportunity,
	removeApplicationForm,
} from '../database';
import { HTTP_STATUS } from '../constants';
import {
	getSelfManageGrantFragment,
	isWritableApplicationFormWithFields,
	isId,
	isAuthContext,
	PermissionGrantEntityType,
	PermissionGrantVerb,
} from '../types';
import {
	FailedMiddlewareError,
	ForbiddenError,
	InputValidationError,
} from '../errors';
import { extractPaginationParameters } from '../queryParameters';
import { coerceParams } from '../coercion';
import type { Request, Response } from 'express';

const getApplicationForms = async (
	req: Request,
	res: Response,
): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();
	const paginationParameters = extractPaginationParameters(req);
	const { offset, limit } = getLimitValues(paginationParameters);
	const applicationFormBundle = await loadApplicationFormBundle(
		db,
		req,
		limit,
		offset,
	);
	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('application/json')
		.send(applicationFormBundle);
};

const getApplicationForm = async (
	req: Request,
	res: Response,
): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();

	const { applicationFormId } = coerceParams(req.params);
	if (!isId(applicationFormId)) {
		throw new InputValidationError('Invalid request.', isId.errors ?? []);
	}

	const applicationForm = await loadApplicationForm(db, req, applicationFormId);
	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('application/json')
		.send(applicationForm);
};

const postApplicationForms = async (
	req: Request,
	res: Response,
): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();

	const body = req.body as unknown;
	if (!isWritableApplicationFormWithFields(body)) {
		throw new InputValidationError(
			'Invalid request body.',
			isWritableApplicationFormWithFields.errors ?? [],
		);
	}

	const { fields, opportunityId, name } = body;
	const opportunity = await loadOpportunity(db, req, opportunityId);
	if (
		!(await hasOpportunityPermission(db, req, {
			opportunityId: opportunity.id,
			permission: PermissionGrantVerb.EDIT,
			scope: PermissionGrantEntityType.APPLICATION_FORM,
		}))
	) {
		throw new ForbiddenError(
			'Authenticated user does not have permission to create an application form for the specified opportunity.',
		);
	}
	const committedApplicationForm = await db.transaction(
		async (transactionDb) => {
			const applicationForm = await createApplicationForm(transactionDb, null, {
				opportunityId,
				name,
			});
			await createPermissionGrant(transactionDb, req, {
				...getSelfManageGrantFragment(req),
				contextEntityType: PermissionGrantEntityType.APPLICATION_FORM,
				applicationFormId: applicationForm.id,
			});
			await applyDefaultPermissionGrants(transactionDb, req, {
				contextEntityType: PermissionGrantEntityType.APPLICATION_FORM,
				applicationFormId: applicationForm.id,
			});
			const applicationFormFields = await Promise.all(
				fields.map(async (field) => {
					const applicationFormField = await createApplicationFormField(
						transactionDb,
						null,
						{
							...field,
							applicationFormId: applicationForm.id,
						},
					);
					await createPermissionGrant(transactionDb, req, {
						...getSelfManageGrantFragment(req),
						contextEntityType: PermissionGrantEntityType.APPLICATION_FORM_FIELD,
						applicationFormFieldId: applicationFormField.id,
					});
					await applyDefaultPermissionGrants(transactionDb, req, {
						contextEntityType: PermissionGrantEntityType.APPLICATION_FORM_FIELD,
						applicationFormFieldId: applicationFormField.id,
					});
					return applicationFormField;
				}),
			);
			return {
				...applicationForm,
				fields: applicationFormFields,
			};
		},
	);
	res
		.status(HTTP_STATUS.SUCCESSFUL.CREATED)
		.contentType('application/json')
		.send(committedApplicationForm);
};

const getApplicationFormProposalDataCsv = async (
	req: Request,
	res: Response,
): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();

	const { applicationFormId } = coerceParams(req.params);
	if (!isId(applicationFormId)) {
		throw new InputValidationError('Invalid request.', isId.errors ?? []);
	}

	const applicationForm = await loadApplicationForm(db, req, applicationFormId);

	const labels = applicationForm.fields.map((field) => field.label).join(',');

	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('text/csv')
		.setHeader(
			'Content-Disposition',
			`attachment; filename="application-form-${applicationFormId}-proposal-data.csv"`,
		)
		.send(`${labels}\n`);
};

const deleteApplicationForm = async (
	req: Request,
	res: Response,
): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();
	const { applicationFormId } = coerceParams(req.params);
	if (!isId(applicationFormId)) {
		throw new InputValidationError('Invalid id parameter.', isId.errors ?? []);
	}

	await loadApplicationForm(db, req, applicationFormId);

	if (
		!(await hasApplicationFormPermission(db, req, {
			applicationFormId,
			permission: PermissionGrantVerb.DELETE,
			scope: PermissionGrantEntityType.APPLICATION_FORM,
		}))
	) {
		throw new ForbiddenError(
			'Authenticated user does not have permission to delete the specified application form.',
		);
	}

	const removedApplicationForm = await removeApplicationForm(
		db,
		req,
		applicationFormId,
	);
	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('application/json')
		.send(removedApplicationForm);
};

export const applicationFormsHandlers = {
	deleteApplicationForm,
	getApplicationForm,
	getApplicationFormProposalDataCsv,
	getApplicationForms,
	postApplicationForms,
};
