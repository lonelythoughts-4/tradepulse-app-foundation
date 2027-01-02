import { readFile } from 'node:fs/promises'
import { NextRequest, NextResponse } from 'next/server'
import { proxyPlatformRequest } from '@/lib/platform-api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const authorization = await proxyPlatformRequest(request, '/v1/admin/handoff-v2/authorize')
  if (!authorization.ok) {
    return new NextResponse(null, { status: authorization.status })
  }

  const source = await readFile(new URL('./page-source.html', import.meta.url), 'utf8')
  const document = source.replace(/(srcset=")\s*\/assets\//g, '$1/handoff-v2/assets/')
  return new NextResponse(document, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  })
}
