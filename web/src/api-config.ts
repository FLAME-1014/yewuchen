const apiBaseUrlKey = 'yirenshi.web.api-base-url'
const defaultApiPort = '3001'

function normalizeApiBaseUrl(value: string): string {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('请输入完整的 HTTP 或 HTTPS 后端地址。')
  }

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('后端地址须使用 HTTP 或 HTTPS，且不能包含账号、密码、查询或片段。')
  }

  return url.href.replace(/\/+$/, '')
}

function defaultApiBaseUrl(): string {
  const configured = import.meta.env?.VITE_API_BASE_URL?.trim()
  if (configured) {
    try {
      return normalizeApiBaseUrl(configured)
    } catch {
      // Keep the page usable when a developer has an outdated local env value.
    }
  }

  const host = window.location.hostname || '127.0.0.1'
  const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:'
  const configuredPort = import.meta.env?.VITE_BACKEND_PORT?.trim()
  const port = configuredPort && /^\d+$/.test(configuredPort) &&
    Number(configuredPort) >= 1 && Number(configuredPort) <= 65535 ? configuredPort : defaultApiPort
  return `${protocol}//${host}:${port}`
}

export function getApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(apiBaseUrlKey)
    if (saved) return normalizeApiBaseUrl(saved)
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
  return defaultApiBaseUrl()
}

export function saveApiBaseUrl(value: string): string {
  const normalized = normalizeApiBaseUrl(value)
  try {
    localStorage.setItem(apiBaseUrlKey, normalized)
  } catch {
    throw new Error('浏览器无法保存后端地址，请检查站点存储权限。')
  }
  return normalized
}

export function apiUrl(path: string, baseUrl = getApiBaseUrl()): URL {
  const base = baseUrl.replace(/\/+$/, '') + '/'
  return new URL(path.replace(/^\/+/, ''), base)
}
