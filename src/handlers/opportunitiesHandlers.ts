import { HTTP_STATUS } from '../constants';
import {
	applyDefaultPermissionGrants,
	createPermissionGrant,
	getDatabase,
	createOpportunity,
	getLimitValues,
	hasFunderPermission,
	hasOpportunityPermission,
	hasTerminologySetPermission,
	loadFunder,
	loadOpportunity,
	loadOpportunityBundle,
	removeOpportunity,
} from '../database';
import {
	getSelfManageGrantFragment,
	isAuthContext,
	isId,
	isWritableOpportunity,
	PermissionGrantEntityType,
	PermissionGrantVerb,
} from '../types';
import {
	FailedMiddlewareError,
	ForbiddenError,
	InputValidationError,
} from '../errors';
import {
	extractFunderParameters,
	extractPaginationParameters,
} from '../queryParameters';
import { coerceParams } from '../coercion';
import type { Request, Response } from 'express';

const getOpportunities = async (req: Request, res: Response): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();
	const paginationParameters = extractPaginationParameters(req);
	const { offset, limit } = getLimitValues(paginationParameters);
	const { funderShortCode } = extractFunderParameters(req);
	const opportunityBundle = await loadOpportunityBundle(
		db,
		req,
		funderShortCode,
		limit,
		offset,
	);
	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('application/json')
		.send(opportunityBundle);
};

const getOpportunity = async (req: Request, res: Response): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();
	const { opportunityId } = coerceParams(req.params);
	if (!isId(opportunityId)) {
		throw new InputValidationError('Invalid id parameter.', isId.errors ?? []);
	}
	const opportunity = await loadOpportunity(db, req, opportunityId);
	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('application/json')
		.send(opportunity);
};

const postOpportunity = async (req: Request, res: Response): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();
	const body = req.body as unknown;
	if (!isWritableOpportunity(body)) {
		throw new InputValidationError(
			'Invalid request body.',
			isWritableOpportunity.errors ?? [],
		);
	}
	if (
		!(await hasFunderPermission(db, req, {
			funderShortCode: body.funderShortCode,
			permission: PermissionGrantVerb.CREATE,
			scope: PermissionGrantEntityType.OPPORTUNITY,
		}))
	) {
		await loadFunder(db, req, body.funderShortCode);
		throw new ForbiddenError(
			'Authenticated user does not have permission to create an opportunity for the specified funder.',
		);
	}
	if (
		body.terminologySetId !== undefined &&
		body.terminologySetId !== null &&
		!(await hasTerminologySetPermission(db, req, {
			terminologySetId: body.terminologySetId,
			permission: PermissionGrantVerb.REFERENCE,
			scope: PermissionGrantEntityType.TERMINOLOGY_SET,
		}))
	) {
		throw new ForbiddenError(
			'Authenticated user does not have permission to reference the specified terminology set.',
		);
	}
	const committedOpportunity = await db.transaction(async (txDb) => {
		const opportunity = await createOpportunity(txDb, req, body);
		await createPermissionGrant(txDb, req, {
			...getSelfManageGrantFragment(req),
			contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
			opportunityId: opportunity.id,
		});
		await applyDefaultPermissionGrants(txDb, req, {
			contextEntityType: PermissionGrantEntityType.OPPORTUNITY,
			opportunityId: opportunity.id,
		});
		return opportunity;
	});
	res
		.status(HTTP_STATUS.SUCCESSFUL.CREATED)
		.contentType('application/json')
		.send(committedOpportunity);
};

const deleteOpportunity = async (
	req: Request,
	res: Response,
): Promise<void> => {
	if (!isAuthContext(req)) {
		throw new FailedMiddlewareError('Unexpected lack of auth context.');
	}
	const db = getDatabase();
	const { opportunityId } = coerceParams(req.params);
	if (!isId(opportunityId)) {
		throw new InputValidationError('Invalid id parameter.', isId.errors ?? []);
	}

	await loadOpportunity(db, req, opportunityId);

	if (
		!(await hasOpportunityPermission(db, req, {
			opportunityId,
			permission: PermissionGrantVerb.DELETE,
			scope: PermissionGrantEntityType.OPPORTUNITY,
		}))
	) {
		throw new ForbiddenError(
			'Authenticated user does not have permission to delete the specified opportunity.',
		);
	}

	const removedOpportunity = await removeOpportunity(db, req, opportunityId);
	res
		.status(HTTP_STATUS.SUCCESSFUL.OK)
		.contentType('application/json')
		.send(removedOpportunity);
};

export const opportunitiesHandlers = {
	deleteOpportunity,
	getOpportunities,
	getOpportunity,
	postOpportunity,
};
