import { serve } from '@hono/node-server'
import app from './index.js'

serve({ fetch: app.fetch, port: 3000, hostname: '127.0.0.1' })
