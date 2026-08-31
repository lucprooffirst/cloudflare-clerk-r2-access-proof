import type { Env } from '../../src/contracts';
import { handleMe } from '../../src/handlers';

export const onRequest: PagesFunction<Env> = ({ request, env }) => handleMe(request, env);
