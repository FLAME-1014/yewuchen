'use strict';

/**
 * 抓取单个公开网页，供菜谱导入使用。只做一件事：按用户给的地址取一次 HTML，别的都不做。
 *
 * 访问限制（都在本文件里，服务端不再重复实现）：
 * - 只允许 http/https，拒绝用户名密码、拒绝非标准协议与非绝对地址；
 * - 目标必须是公开地址：字面 IP 直接判段，域名先做 DNS 解析，任一解析结果落在私有/保留段即拒绝；
 *   IPv6 统一按 16 字节归一判定（压缩/展开、::ffff: 的十六进制映射都落在同一套规则里），
 *   只放行 2000::/3 全局单播，文档段、6to4、Teredo、ULC/链路本地/组播等一律拒；
 * - 每一跳重定向都重新校验，最多 3 次；连接建立后再核对 socket 实际对端地址，防 DNS rebinding；
 * - 只接受 text/html 与 application/xhtml+xml；响应体上限 512 KiB（解压后再判一次，超限同样是 413）；
 * - 超时是**绝对计时**：单跳 4 秒、整体 8 秒，覆盖 DNS 等待、连接、响应与重定向全生命周期；
 *   到点就销毁进行中的请求并清掉定时器与监听，迟到的 DNS 结果不会再发起连接；
 * - 只发最少的请求头，不带 Cookie、不带 Authorization、不执行页面脚本；
 * - 不跟随 meta refresh / JS 跳转（只认 HTTP 3xx 的 Location）。
 *
 * 失败以 FetchFailure 抛出，带着要回给 App 的状态码与中文说明；调用方原样转成响应。
 */

const http = require('node:http');
const https = require('node:https');
const zlib = require('node:zlib');
const dns = require('node:dns');
const net = require('node:net');

const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const HOP_TIMEOUT_MS = 4000;
const TOTAL_TIMEOUT_MS = 8000;
const MAX_URL_LENGTH = 2048;
const USER_AGENT = 'yewuchen-recipe-import/1.3.0 (+local only; single page fetch)';
const HTML_TYPES = ['text/html', 'application/xhtml+xml'];
const TIMEOUT_MESSAGE = '抓取来源页面超时';
const TOO_LARGE_MESSAGE = '来源页面超过 512 KiB，无法导入';

class FetchFailure extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.body = { error: message, ...(extra || {}) };
  }
}

/** 去掉方括号与 zone，只留地址文本（socket.remoteAddress 可能带 %eth0）。 */
function bareAddress(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.replace(/^\[/, '').replace(/\]$/, '').split('%')[0].toLowerCase();
}

function ipv4ToInt(ip) {
  const text = bareAddress(ip);
  if (net.isIP(text) !== 4) return null;
  const parts = text.split('.').map(Number);
  if (parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits]);

function isPublicIPv4(ip) {
  const value = ipv4ToInt(ip);
  if (value === null) return false;
  return !PRIVATE_V4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) === (base & mask);
  });
}

/**
 * 把 IPv6 文本解析成 16 字节。压缩（::）、完整展开、末尾点分十进制、
 * 以及 URL 规范化后的十六进制映射（::ffff:7f00:1）都走这一条路；
 * 先让 net.isIP 把关结构，再做分组合并，避免手写正则漏写法。
 */
function ipv6ToBytes(value) {
  const text = bareAddress(value);
  if (net.isIP(text) !== 6) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const toGroups = part => {
    if (!part) return [];
    const groups = [];
    for (const item of part.split(':')) {
      if (item.includes('.')) {
        const octets = item.split('.').map(Number);
        if (octets.length !== 4 || octets.some(octet => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null;
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(item)) return null;
        groups.push(parseInt(item, 16));
      }
    }
    return groups;
  };
  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  if (!head || !tail) return null;
  const zeros = 8 - head.length - tail.length;
  if (zeros < 0) return null;
  const groups = [...head, ...new Array(halves.length === 2 ? zeros : 0).fill(0), ...tail];
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 8; index += 1) {
    bytes[index * 2] = (groups[index] >> 8) & 0xff;
    bytes[index * 2 + 1] = groups[index] & 0xff;
  }
  return bytes;
}

function embeddedIPv4(bytes, offset) {
  return `${bytes[offset]}.${bytes[offset + 1]}.${bytes[offset + 2]}.${bytes[offset + 3]}`;
}

function allZero(bytes, from, to) {
  for (let index = from; index < to; index += 1) {
    if (bytes[index] !== 0) return false;
  }
  return true;
}

/**
 * IPv6 是否可作为公开目标。判定依据（字节序）：
 * - 前 10 字节全零且第 11、12 字节为 ff ff → IPv4 映射（::ffff:a.b.c.d 与 ::ffff:7f00:1 同一结果），按 IPv4 判；
 * - 前 12 字节全零 → ::/96（未指定、回环、IPv4 兼容段）一律拒；
 * - 64:ff9b::/96（NAT64）→ 按内嵌 IPv4 判；
 * - 只放行 2000::/3 全局单播，其余（::/8、100::/64、fc00::/7、fe80::/10、ff00::/8、5f00::/16 等）全拒；
 * - 2000::/3 内再拒文档段 2001:db8::/32 与 3fff::/20、6to4 2002::/16，以及 2001::/23 特殊用途段
 *   （含 Teredo 2001::/32、基准测试 2001:2::/48、ORCHID 2001:10::/28 与 2001:20::/28）；
 *   这些都不是正常的公开网页落点。
 */
function isPublicIPv6(value) {
  const bytes = ipv6ToBytes(value);
  if (!bytes) return false;
  if (allZero(bytes, 0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) return isPublicIPv4(embeddedIPv4(bytes, 12));
  if (allZero(bytes, 0, 12)) return false;
  if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && allZero(bytes, 4, 12)) {
    return isPublicIPv4(embeddedIPv4(bytes, 12));
  }
  if ((bytes[0] & 0xe0) !== 0x20) return false;
  const prefix32 = `${bytes[0]}.${bytes[1]}.${bytes[2]}.${bytes[3]}`;
  if (prefix32 === '32.1.13.184') return false; // 2001:db8::/32 文档段
  if (prefix32 === '32.2.0.0') return false; // 2002::/16 6to4
  // 2001::/23 特殊用途：Teredo 2001::/32、基准测试 2001:2::/48、ORCHID 2001:10::/28 与 2001:20::/28 都在里面。
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] < 0x02) return false;
  if (bytes[0] === 0x3f && bytes[1] === 0xff && (bytes[2] & 0xf0) === 0x00) return false; // 3fff::/20 文档段
  return true;
}

/** 统一入口：先按 net.isIP 判版本，IPv4 走段表，IPv6 走 16 字节归一。 */
function isPublicAddress(value) {
  const text = bareAddress(value);
  const kind = net.isIP(text);
  if (kind === 4) return isPublicIPv4(text);
  if (kind === 6) return isPublicIPv6(text);
  return false;
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan', '.test', '.invalid', '.example'];

/** 校验并解析一个待抓取地址；不合法抛 FetchFailure(400)。 */
function parseTarget(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) throw new FetchFailure(400, 'url 须为公开页面地址');
  const text = rawUrl.trim();
  if (text.length > MAX_URL_LENGTH) throw new FetchFailure(400, 'url 过长（上限 2048 字符）');
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new FetchFailure(400, 'url 不是合法的绝对地址');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchFailure(400, 'url 只支持 http 与 https');
  if (url.username || url.password) throw new FetchFailure(400, 'url 不能带用户名或密码');
  const hostname = bareAddress(url.hostname);
  if (!hostname) throw new FetchFailure(400, 'url 缺少主机名');
  if (hostname === 'localhost' || BLOCKED_HOST_SUFFIXES.some(suffix => hostname.endsWith(suffix))) {
    throw new FetchFailure(400, 'url 须为公开地址，不能指向本机或内网域名');
  }
  // 字面 IP（v4 点分、v6 任意写法含 ::ffff: 映射）在这里就判掉，不等 DNS。
  if (net.isIP(hostname) !== 0 && !isPublicAddress(hostname)) {
    throw new FetchFailure(400, 'url 须为公开地址，不能指向本机或内网地址');
  }
  return { url, hostname, port: url.port || (url.protocol === 'https:' ? '443' : '80') };
}

/** 解析域名并要求所有结果都是公开地址；解析失败抛 FetchFailure(502)。 */
async function resolvePublic(target) {
  // 字面 IP 已由 parseTarget 校验过，直接用它作为连接地址。
  if (net.isIP(target.hostname) !== 0) return target.hostname;
  if (!/^[a-z0-9.-]+$/.test(target.hostname)) throw new FetchFailure(400, 'url 主机名不合法');
  let records;
  try {
    records = await dns.promises.lookup(target.hostname, { all: true, verbatim: true });
  } catch {
    throw new FetchFailure(502, '来源域名解析失败');
  }
  if (!records.length) throw new FetchFailure(502, '来源域名没有可用地址');
  if (records.some(record => !isPublicAddress(record.address))) {
    throw new FetchFailure(400, 'url 须为公开地址，域名解析到内网或保留地址');
  }
  return records[0].address;
}

/** 绝对截止：到点就 reject(504)，不依赖对端是否还有小流量。DNS 这类不可中断的等待也一并盖住。 */
function withDeadline(promise, deadline) {
  const budget = deadline - Date.now();
  if (budget <= 0) return Promise.reject(new FetchFailure(504, TIMEOUT_MESSAGE));
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new FetchFailure(504, TIMEOUT_MESSAGE));
    }, budget);
    promise.then(
      value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function decompress(buffer, encoding) {
  const kind = String(encoding || '').toLowerCase().trim();
  if (!kind || kind === 'identity') return buffer;
  try {
    if (kind === 'gzip' || kind === 'x-gzip') return zlib.gunzipSync(buffer, { maxOutputLength: MAX_BYTES });
    if (kind === 'deflate') return zlib.inflateSync(buffer, { maxOutputLength: MAX_BYTES });
    if (kind === 'br') return zlib.brotliDecompressSync(buffer, { maxOutputLength: MAX_BYTES });
  } catch (error) {
    // 解压后超过上限要归到 413，不能算成上游错误。
    if (error && (error.code === 'ERR_BUFFER_TOO_LARGE' || /too large|maxOutputLength|Cannot create a Buffer larger/i.test(String(error.message || '')))) {
      throw new FetchFailure(413, TOO_LARGE_MESSAGE);
    }
    throw new FetchFailure(502, '来源页面压缩编码无法解析');
  }
  throw new FetchFailure(502, '来源页面压缩编码不支持');
}

/**
 * 取一跳。返回 {kind:'redirect', location} 或 {kind:'page', status, contentType, text}。
 * 计时是绝对的：budget = min(单跳 4 秒, 整体剩余)，到点销毁请求并清定时器；
 * 任何结束路径都摘掉监听、清定时器、销毁 socket，迟到事件一律被 settled 挡掉。
 */
async function fetchOnce(target, deadline, address) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new FetchFailure(504, TIMEOUT_MESSAGE);
  const budget = Math.max(1, Math.min(HOP_TIMEOUT_MS, remaining));
  const isHttps = target.url.protocol === 'https:';
  const transport = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const req = transport.request({
      host: address,
      servername: isHttps && net.isIP(target.hostname) === 0 ? target.hostname : undefined,
      port: Number(target.port),
      path: target.url.pathname + target.url.search,
      method: 'GET',
      agent: false, // 每次新建连接，不复用池里的 socket，超时才能真正断掉
      headers: {
        Host: target.url.host,
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
        Connection: 'close',
      },
      timeout: budget,
    });

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      req.removeListener('timeout', onTimeout);
      req.removeListener('error', onError);
      req.removeListener('socket', onSocket);
      req.on('error', () => {}); // destroy 之后迟到的 socket 错误不再冒成未捕获异常
      req.destroy();
      settle(value);
    };
    const fail = error => finish(reject, error instanceof FetchFailure ? error : new FetchFailure(502, '抓取来源页面失败'));
    const onTimeout = () => fail(new FetchFailure(504, TIMEOUT_MESSAGE));
    const onError = error => {
      if (error && (error.code === 'ETIMEDOUT' || error.code === 'ESOCKETTIMEDOUT')) return fail(new FetchFailure(504, TIMEOUT_MESSAGE));
      if (error && error.code === 'ENOTFOUND') return fail(new FetchFailure(502, '来源域名解析失败'));
      return fail(new FetchFailure(502, '抓取来源页面失败'));
    };
    // 连接建立后再核对实际对端地址：域名在解析后被换成内网地址也拦得住（IPv4 映射的 v6 写法同样归一）。
    const onSocket = socket => {
      const check = () => {
        if (settled) return;
        const remote = socket.remoteAddress;
        if (!remote) return; // 还没拿到对端地址，交给后续响应路径再核
        if (!isPublicAddress(remote)) {
          fail(new FetchFailure(400, 'url 须为公开地址，实际连接落到了内网或保留地址'));
        }
      };
      if (socket.connecting) socket.once('connect', check);
      else check(); // 已经连上的 socket 不再触发 connect，直接核对
    };

    timer = setTimeout(onTimeout, budget);
    req.on('timeout', onTimeout);
    req.on('error', onError);
    req.on('socket', onSocket);
    req.on('response', res => {
      if (settled) {
        res.destroy();
        return;
      }
      // 响应路径再核一次对端：连接事件被超时/重定向打断时也不会漏判。
      const remote = res.socket && res.socket.remoteAddress;
      if (remote && !isPublicAddress(remote)) {
        res.destroy();
        return fail(new FetchFailure(400, 'url 须为公开地址，实际连接落到了内网或保留地址'));
      }
      const status = res.statusCode || 0;
      const location = res.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        res.resume();
        return finish(resolve, { kind: 'redirect', location: String(location) });
      }
      if (status < 200 || status >= 300) {
        res.resume();
        return fail(new FetchFailure(502, '来源页面返回 ' + status, { upstreamStatus: status }));
      }
      // 先挂错误监听：下面会提前 destroy 上游，迟到的 error 也不会冒成未捕获异常。
      res.on('error', () => fail(new FetchFailure(502, '来源页面读取中断')));
      // 只有明确是 HTML 才继续读正文。缺 Content-Type 同样按 422 处理（contentType: null），
      // 不能把未知 MIME 的正文交给 HTML 解析器。
      const rawType = res.headers['content-type'];
      const contentType = rawType ? String(rawType).split(';')[0].trim().toLowerCase() : null;
      if (!contentType || !HTML_TYPES.includes(contentType)) {
        res.destroy(); // 不再读取上游内容
        return fail(new FetchFailure(422, '来源不是 HTML 页面', { contentType }));
      }
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        if (settled) return;
        size += chunk.length;
        if (size > MAX_BYTES) {
          res.destroy();
          return fail(new FetchFailure(413, TOO_LARGE_MESSAGE));
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (settled) return;
        try {
          const raw = decompress(Buffer.concat(chunks), res.headers['content-encoding']);
          if (raw.length > MAX_BYTES) return fail(new FetchFailure(413, TOO_LARGE_MESSAGE));
          finish(resolve, { kind: 'page', status, contentType, text: raw.toString('utf8') });
        } catch (error) {
          fail(error);
        }
      });
    });
    req.end();
  });
}

/**
 * 抓取用户提交的单个公开页面。成功返回 {url, finalUrl, contentType, html}；
 * 任何越界或失败都抛 FetchFailure，status 为要回给 App 的 4xx/5xx。
 * 整体 8 秒从进入函数算起，DNS、每一跳连接与重定向共用同一个 deadline。
 */
async function fetchPage(rawUrl) {
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;
  let target = parseTarget(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (Date.now() >= deadline) throw new FetchFailure(504, TIMEOUT_MESSAGE);
    const address = await withDeadline(resolvePublic(target), deadline);
    // resolvePublic 迟到返回时 withDeadline 已经 reject，这里不会再发请求。
    if (Date.now() >= deadline) throw new FetchFailure(504, TIMEOUT_MESSAGE);
    const result = await fetchOnce(target, deadline, address);
    if (result.kind === 'page') {
      return {
        url: String(rawUrl).trim(),
        finalUrl: target.url.href,
        contentType: result.contentType,
        html: result.text,
      };
    }
    let next;
    try {
      next = new URL(result.location, target.url);
    } catch {
      throw new FetchFailure(502, '来源页面跳转地址不合法');
    }
    target = parseTarget(next.href);
  }
  throw new FetchFailure(502, '来源页面跳转次数超过 3 次');
}

module.exports = {
  fetchPage,
  FetchFailure,
  isPublicAddress,
  parseTarget,
  MAX_BYTES,
  MAX_REDIRECTS,
  HOP_TIMEOUT_MS,
  TOTAL_TIMEOUT_MS,
};
