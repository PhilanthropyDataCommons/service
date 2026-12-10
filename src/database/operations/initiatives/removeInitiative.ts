import { generateRemoveItemOperation } from '../generators';
import type { Id, Initiative } from '../../../types';

const removeInitiative = generateRemoveItemOperation<
	Initiative,
	[initiativeId: Id]
>('initiatives.deleteOne', 'Initiative', ['initiativeId']);

export { removeInitiative };
