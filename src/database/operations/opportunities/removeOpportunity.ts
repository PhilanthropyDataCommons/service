import { generateRemoveItemOperation } from '../generators';
import type { Id, Opportunity } from '../../../types';

const removeOpportunity = generateRemoveItemOperation<
	Opportunity,
	[opportunityId: Id]
>('opportunities.deleteOne', 'Opportunity', ['opportunityId']);

export { removeOpportunity };
