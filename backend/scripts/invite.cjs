#!/usr/bin/env node
/**
 * 邀请码管理（内测注册用）。不联网、不起服务，只读写 data/private/invite-codes.json。
 *
 *   node scripts/invite.cjs new [数量] [--note 备注]   # 生成一次性邀请码
 *   node scripts/invite.cjs list                       # 看全部码与使用状态
 *   node scripts/invite.cjs revoke <码>                # 撤销一个码
 *   node scripts/invite.cjs status                     # 当前是否需要邀请码
 *
 * 另可用环境变量 MEAL_INVITE_CODES（逗号分隔、可重复使用）给开发机固定码；
 * MEAL_INVITE_REQUIRED=1 可在没有任何码时强制关闭公开注册。
 */
'use strict';

const invites = require('../lib/invites.cjs');

function usage() {
  console.log('用法：node scripts/invite.cjs <new [数量] [--note 备注] | list | revoke <码> | status>');
}

function status() {
  const required = invites.isRequired();
  const codes = invites.list();
  const unused = codes.filter(item => !item.usedAt).length;
  const envCount = String(process.env.MEAL_INVITE_CODES || '').split(',').filter(Boolean).length;
  console.log('邀请码文件：' + invites.invitesFile);
  console.log('当前注册：' + (required ? '需要邀请码' : '开放注册（没有任何邀请码）'));
  console.log('文件里的码：共 ' + codes.length + ' 个，未使用 ' + unused + ' 个');
  if (envCount) console.log('环境变量 MEAL_INVITE_CODES：' + envCount + ' 个（可重复使用）');
  if (process.env.MEAL_INVITE_REQUIRED === '1') console.log('MEAL_INVITE_REQUIRED=1：即使没有码也关闭公开注册');
}

function list() {
  const codes = invites.list();
  if (!codes.length) {
    console.log('还没有文件邀请码。用 npm run invite:new 生成。');
    return;
  }
  for (const item of codes) {
    const state = item.usedAt ? '已使用 ' + item.usedAt + '（' + (item.usedBy || '') + '）' : '未使用';
    console.log(item.code + '  ' + state + (item.note ? '  备注：' + item.note : ''));
  }
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'new') {
    const noteIndex = rest.indexOf('--note');
    const note = noteIndex >= 0 ? rest.slice(noteIndex + 1).join(' ') : '';
    const countArg = rest.find((item, index) => item !== '--note' && (noteIndex < 0 || index < noteIndex));
    const made = invites.generate(Number(countArg) || 1, note);
    console.log('已生成 ' + made.length + ' 个一次性邀请码（文件：' + invites.invitesFile + '）：');
    for (const code of made) console.log('  ' + code);
    console.log('把码发给测试者，注册时填 inviteCode；用掉后 npm run invite:list 会显示已使用。');
    return;
  }
  if (command === 'list') return list();
  if (command === 'status') return status();
  if (command === 'revoke') {
    if (!rest[0]) return usage();
    console.log(invites.revoke(rest[0]) ? '已撤销 ' + rest[0] : '没找到这个码：' + rest[0]);
    return;
  }
  usage();
  process.exitCode = 2;
}

main();
