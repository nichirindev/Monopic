import { sessionRequest, type RelayEnv } from '../../../relay/sessions.ts'

export const onRequest: PagesFunction<RelayEnv> = ({ request, env, params }) => {
  const { path } = params
  return sessionRequest(request, env, Array.isArray(path) ? path : path ? [path] : [])
}
