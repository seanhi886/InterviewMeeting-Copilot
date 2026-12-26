const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * Validates user-supplied custom API Base URLs to prevent non-HTTP(S) schemes
 * and accidental plaintext transmission of API keys/resumes over public HTTP.
 */
export function resolveSafeBaseUrl(rawInput: string, defaultHttpsUrl: string): string {
  const trimmed = (rawInput || '').trim()
  const candidate = (trimmed || defaultHttpsUrl).replace(/\/+$/, '')

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new Error('自定义接口地址格式无效，请填写完整的 https:// 地址。')
  }

  if (parsed.protocol === 'https:') {
    return candidate
  }

  if (parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
    return candidate
  }

  throw new Error('为保障 API Key 与简历安全，自定义接口地址仅支持 https://（或本机 localhost 调试地址）。')
}
