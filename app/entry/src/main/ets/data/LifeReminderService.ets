import { reminderAgentManager } from '@kit.BackgroundTasksKit';
import { notificationManager } from '@kit.NotificationKit';
import { common } from '@kit.AbilityKit';
import { Journal, LifeReminder, dayKey } from '../model/Journal';
import { loadJournal, updateJournal } from './JournalFile';

function signature(rule: LifeReminder): string {
  return JSON.stringify([rule.kind, rule.title, String(rule.hour), String(rule.minute), rule.weekdays.join(','), String(new Date().getTimezoneOffset())]);
}

function request(rule: LifeReminder, bundle: string): reminderAgentManager.ReminderRequestAlarm {
  return { reminderType: reminderAgentManager.ReminderType.REMINDER_TYPE_ALARM, title: rule.title,
    content: '点按进入当天记录', hour: rule.hour, minute: rule.minute, daysOfWeek: rule.weekdays,
    snoozeTimes: 3, timeInterval: 600,
    actionButton: [{ title: '忽略本次', type: reminderAgentManager.ActionButtonType.ACTION_BUTTON_TYPE_CLOSE },
      { title: '稍后 10 分钟', type: reminderAgentManager.ActionButtonType.ACTION_BUTTON_TYPE_SNOOZE }],
    wantAgent: { pkgName: bundle, abilityName: 'EntryAbility', parameters: { lifeRule: rule.id, lifeKind: rule.kind, lifeSignature: signature(rule) } } };
}

export async function requestReminderPermission(context: common.UIAbilityContext): Promise<boolean> {
  if (!canIUse('SystemCapability.Notification.ReminderAgent')) { return false; }
  try {
    if (!await notificationManager.isNotificationEnabled()) { await notificationManager.requestEnableNotification(context); }
    return await notificationManager.isNotificationEnabled();
  } catch { return false; }
}

interface ScheduleResult { id: string; version: string; systemId: number | undefined; published: boolean; }
function ruleVersion(rule: LifeReminder): string {
  return JSON.stringify([rule.id, signature(rule), rule.enabled, rule.preferSystem]);
}
function clearUnavailableMarkers(folder: string): void {
  const journal = loadJournal(folder);
  if (!(journal.life?.reminders.some((rule: LifeReminder): boolean => rule.systemReminderId !== undefined))) { return; }
  updateJournal(folder, (latest: Journal): void => {
    for (const rule of latest.life?.reminders ?? []) { rule.systemReminderId = undefined; }
  });
}
async function syncReminders(context: common.UIAbilityContext): Promise<void> {
  if (!canIUse('SystemCapability.Notification.ReminderAgent')) { clearUnavailableMarkers(context.filesDir); return; }
  let authorized: boolean;
  let active: reminderAgentManager.ReminderInfo[];
  try {
    authorized = await notificationManager.isNotificationEnabled();
    active = await reminderAgentManager.getAllValidReminders();
  } catch {
    clearUnavailableMarkers(context.filesDir);
    throw new Error('无法读取系统排程，已启用规则暂用今日页提醒，可重试');
  }
  const rules = loadJournal(context.filesDir).life?.reminders ?? [];
  const matched = new Map<string, number>();
  const blocked = new Set<string>();
  let failed = false;
  for (const alarm of active) {
    const params = alarm.reminderReq.wantAgent?.parameters;
    const id = params?.['lifeRule'];
    if (typeof id !== 'string') { continue; }
    const rule = rules.find((row: LifeReminder): boolean => row.id === id);
    if (rule && authorized && rule.enabled && rule.preferSystem !== false && params?.['lifeSignature'] === signature(rule) && !matched.has(id)) {
      matched.set(id, alarm.reminderId);
    } else {
      try { await reminderAgentManager.cancelReminder(alarm.reminderId); }
      catch { failed = true; blocked.add(id); }
    }
  }
  const results: ScheduleResult[] = [];
  for (const rule of rules) {
    let systemId = matched.get(rule.id);
    let published = false;
    if (authorized && rule.enabled && rule.preferSystem !== false && systemId === undefined && !blocked.has(rule.id)) {
      try { systemId = await reminderAgentManager.publishReminder(request(rule, context.abilityInfo.bundleName)); published = true; }
      catch { failed = true; }
    }
    results.push({ id: rule.id, version: ruleVersion(rule), systemId: systemId, published: published });
  }
  const unused: number[] = [];
  try {
    // Async system operations may outlive a form save/restore. Only attach metadata to the same current rule.
    const current = loadJournal(context.filesDir);
    const needsWrite = results.some((result: ScheduleResult): boolean => {
      const rule = current.life?.reminders.find((row: LifeReminder): boolean => row.id === result.id);
      return !!rule && ruleVersion(rule) === result.version && rule.systemReminderId !== result.systemId;
    });
    if (needsWrite) {
      updateJournal(context.filesDir, (latest: Journal): void => {
        for (const result of results) {
          const rule = latest.life?.reminders.find((row: LifeReminder): boolean => row.id === result.id);
          if (rule && ruleVersion(rule) === result.version) { rule.systemReminderId = result.systemId; }
        }
      });
    }
    for (const result of results) {
      const rule = current.life?.reminders.find((row: LifeReminder): boolean => row.id === result.id);
      if ((!rule || ruleVersion(rule) !== result.version) && result.published && result.systemId !== undefined) { unused.push(result.systemId); failed = true; }
    }
  } catch {
    for (const result of results) { if (result.published && result.systemId !== undefined) { unused.push(result.systemId); } }
    failed = true;
  }
  for (const id of unused) { try { await reminderAgentManager.cancelReminder(id); } catch { failed = true; } }
  if (failed) { throw new Error('部分系统排程未完成，相关规则使用今日页提醒；请重试并核对旧通知是否取消'); }
}

let queue: Promise<void> = Promise.resolve();
export function reconcileReminders(context: common.UIAbilityContext): Promise<void> {
  const run = queue.then((): Promise<void> => syncReminders(context));
  queue = run.catch((): void => {});
  return run;
}

export function dueInPage(rule: LifeReminder, now: Date): boolean {
  if (!rule.enabled || rule.systemReminderId !== undefined || rule.handledDay === dayKey(now)) { return false; }
  if (rule.snoozeUntil && rule.snoozeUntil > now.getTime()) { return false; }
  return rule.weekdays.includes((now.getDay() + 6) % 7 + 1) && now.getHours() * 60 + now.getMinutes() >= rule.hour * 60 + rule.minute;
}
