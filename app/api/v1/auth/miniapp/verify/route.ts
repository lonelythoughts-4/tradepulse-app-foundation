import type { NextRequest } from 'next/server'
import { proxyPlatformRequest } from '@/lib/platform-api'

export const dynamic = 'force-dynamic'

// Telegram Mini App bootstrap must reach the same signed verification route
// as the direct platform API. Without this proxy, Next returns its HTML 404
// document and the desk falls back to the generic reconnect screen.
export async function GET(request: NextRequest) {
  return proxyPlatformRequest(request, '/v1/auth/miniapp/verify')
}
