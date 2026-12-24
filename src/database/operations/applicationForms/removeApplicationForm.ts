import { generateRemoveItemOperation } from '../generators';
import type { ApplicationForm, Id } from '../../../types';

const removeApplicationForm = generateRemoveItemOperation<
	ApplicationForm,
	[applicationFormId: Id]
>('applicationForms.deleteOne', 'ApplicationForm', ['applicationFormId']);

export { removeApplicationForm };
