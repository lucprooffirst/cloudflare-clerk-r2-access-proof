import type { Env } from '../../../src/contracts';
import { handleDocumentCollection } from '../../../src/handlers';

export const onRequest: PagesFunction<Env> = ({ request, env }) =>
  handleDocumentCollection(request, env);
