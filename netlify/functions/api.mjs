export default async function handler(request, context) {
  const apiBaseUrl = process.env.API_BASE_URL
  if (!apiBaseUrl) {
    return Response.json({ error: 'The API service is not configured.' }, { status: 503 })
  }

  let upstreamOrigin
  try {
    upstreamOrigin = new URL(apiBaseUrl)
  } catch {
    return Response.json({ error: 'The API service URL is invalid.' }, { status: 503 })
  }
  if (upstreamOrigin.protocol !== 'https:') {
    return Response.json({ error: 'The API service must use HTTPS.' }, { status: 503 })
  }

  const incomingUrl = new URL(request.url)
  const functionPrefix = '/.netlify/functions/api'
  const rewrittenPath = incomingUrl.pathname.startsWith(functionPrefix)
    ? incomingUrl.pathname.slice(functionPrefix.length)
    : incomingUrl.pathname.startsWith('/api/')
      ? incomingUrl.pathname.slice('/api'.length)
      : null
  const apiPath = context.params?.splat ? `/${context.params.splat}` : rewrittenPath
  if (apiPath === null) {
    return Response.json({ error: 'Not found.' }, { status: 404 })
  }

  const targetUrl = new URL(`/api${apiPath}${incomingUrl.search}`, upstreamOrigin)
  const headers = new Headers(request.headers)
  headers.delete('host')
  headers.delete('content-length')
  headers.delete('accept-encoding')
  if (context.ip) headers.set('x-forwarded-for', context.ip)
  else headers.delete('x-forwarded-for')

  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer()
  if (body && body.byteLength > 100 * 1024) {
    return Response.json({ error: 'Request body is too large.' }, { status: 413 })
  }
  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers,
    body,
    redirect: 'manual',
  })

  const responseHeaders = new Headers(upstream.headers)
  responseHeaders.delete('content-encoding')
  responseHeaders.delete('content-length')
  if (typeof upstream.headers.getSetCookie === 'function') {
    responseHeaders.delete('set-cookie')
    for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append('set-cookie', cookie)
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  })
}
