import { reminderAgentManager } from '@kit.BackgroundTasksKit';
import { notificationManager } from '@kit.NotificationKit';
import { common } from '@kit.AbilityKit';
import { LifeReminder, dayKey } from '../model/Journal';
import { loadJournal, saveJournal } from './JournalFile';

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

async function syncReminders(context: common.UIAbilityContext): Promise<void> {
  if (!canIUse('SystemCapability.Notification.ReminderAgent')) { return; }
  const authorized = await notificationManager.isNotificationEnabled();
  const active = await reminderAgentManager.getAllValidReminders();
  const journal = loadJournal(context.filesDir);
  const rules = journal.life?.reminders ?? [];
  const before = JSON.stringify(rules);
  const matched = new Map<string, number>();
  for (const alarm of active) {
    const params = alarm.reminderReq.wantAgent?.parameters;
    const id = params?.['lifeRule'];
    if (typeof id !== 'string') { continue; }
    const rule = rules.find((row: LifeReminder): boolean => row.id === id);
    if (rule && authorized && rule.enabled && rule.preferSystem !== false && params?.['lifeSignature'] === signature(rule) && !matched.has(id)) {
      matched.set(id, alarm.reminderId);
    } else { await reminderAgentManager.cancelReminder(alarm.reminderId); }
  }
  for (const rule of rules) {
    rule.systemReminderId = matched.get(rule.id);
    if (authorized && rule.enabled && rule.preferSystem !== false && rule.systemReminderId === undefined) {
      rule.systemReminderId = await reminderAgentManager.publishReminder(request(rule, context.abilityInfo.bundleName));
    }
  }
  if (before !== JSON.stringify(rules)) { saveJournal(context.filesDir, journal); }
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
