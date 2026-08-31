import type { Env } from '../../../../src/contracts';
import { handleDocument } from '../../../../src/handlers';

export const onRequest: PagesFunction<Env> = ({ request, env, params }) =>
  handleDocument(request, env, [params.scope, params.name]);
