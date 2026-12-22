'use strict';

/**
 * 极简进程内限流：按 key（IP / IP+用户名）做固定窗口计数。
 *
 * 单进程部署够用，重启清零；多实例部署时每个实例各算各的，需要时换 Redis 或反代限流。
 * 只用于登录、注册与当前口令复验这类暴力破解入口，不拦普通业务请求。
 */

const buckets = new Map();
const MAX_KEYS = 5000;

function now() {
  return Date.now();
}

function sweep(time) {
  if (buckets.size < MAX_KEYS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= time) buckets.delete(key);
  }
  // 还是太多就丢最早的一批，避免内存无界。
  if (buckets.size >= MAX_KEYS) {
    const excess = buckets.size - MAX_KEYS;
    let index = 0;
    for (const key of buckets.keys()) {
      if (index >= excess) break;
      buckets.delete(key);
      index += 1;
    }
  }
}

/**
 * 记一次尝试。返回 { allowed, remaining, retryAfter }；超限时调用方回 429 并带 Retry-After 秒数。
 */
function hit(key, limit, windowMs) {
  const time = now();
  sweep(time);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= time) {
    buckets.set(key, { count: 1, resetAt: time + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfter: 0 };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { allowed: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - time) / 1000)) };
  }
  return { allowed: true, remaining: limit - bucket.count, retryAfter: 0 };
}

/** 改密与撤销其他会话共用两个独立窗口；换 IP 或换账号均不能绕过另一侧的限制。 */
function hitAccountSecurity(ip, userId) {
  const byIp = hit('account-security:ip:' + ip, 5, 10 * 60 * 1000);
  const byAccount = hit('account-security:user:' + userId, 5, 10 * 60 * 1000);
  return {
    allowed: byIp.allowed && byAccount.allowed,
    remaining: Math.min(byIp.remaining, byAccount.remaining),
    retryAfter: Math.max(byIp.retryAfter, byAccount.retryAfter),
  };
}

/** Recovery codes are unauthenticated, so cap both the source IP and normalized username. */
function hitPasswordRecovery(ip, username) {
  const byIp = hit('password-recovery:ip:' + ip, 5, 10 * 60 * 1000);
  const byUsername = hit('password-recovery:user:' + username, 5, 10 * 60 * 1000);
  return {
    allowed: byIp.allowed && byUsername.allowed,
    remaining: Math.min(byIp.remaining, byUsername.remaining),
    retryAfter: Math.max(byIp.retryAfter, byUsername.retryAfter),
  };
}

/** 只读查询，不计数；用于先拒绝再写入的场景。 */
function peek(key) {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now()) return { count: 0, retryAfter: 0 };
  return { count: bucket.count, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now()) / 1000)) };
}

function reset() {
  buckets.clear();
}

module.exports = { hit, hitAccountSecurity, hitPasswordRecovery, peek, reset };
