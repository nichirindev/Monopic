import { NOW_MS } from './database.ts'

export default {
  async scheduled(_controller, env) {
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= ${NOW_MS}`),
      env.DB.prepare(`DELETE FROM grid_sessions WHERE expires_at <= ${NOW_MS}`),
    ])
  },
} satisfies ExportedHandler<{ DB: D1Database }>
