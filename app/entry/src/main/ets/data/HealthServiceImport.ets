import { healthStore } from '@kit.HealthServiceKit';
import { common } from '@kit.AbilityKit';
import { HabitEntry, validEntry } from '../model/Journal';

function sourceLocal(timestamp: number, offset: string): Date {
  if (!/^[+-](?:0\d|1[0-4])[0-5]\d$/.test(offset)) { throw new Error('系统记录的来源时区无法识别'); }
  const sign = offset.startsWith('-') ? -1 : 1;
  const digits = offset.replace(/[+-]/g, '');
  const minutes = digits.length === 4 ? Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2)) : 0;
  return new Date(timestamp + sign * minutes * 60000);
}
function healthClock(timestamp: number, offset: string): string {
  const local = sourceLocal(timestamp, offset);
  return `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`;
}

export async function readAuthorizedHealth(context: common.UIAbilityContext): Promise<HabitEntry[]> {
  if (!canIUse('SystemCapability.Health.HealthStore')) { throw new Error('设备未提供系统健康服务，可从兼容文件导入'); }
  await healthStore.init(context);
  const sleepType = healthStore.healthSequenceHelper.sleepRecord.DATA_TYPE;
  const exerciseType = healthStore.exerciseSequenceHelper.DATA_TYPE;
  const authorization = await healthStore.requestAuthorizations(context, {
    readDataTypes: [sleepType, exerciseType], writeDataTypes: []
  });
  const canReadSleep = authorization.readDataTypes.some((type: healthStore.DataType): boolean => type.id === sleepType.id);
  const canReadExercise = authorization.readDataTypes.some((type: healthStore.DataType): boolean => type.id === exerciseType.id);
  if (!canReadSleep && !canReadExercise) {
    throw new Error('未授予睡眠或运动记录读取权限');
  }
  const startTime = Date.now() - 31 * 24 * 60 * 60 * 1000;
  const endTime = Date.now();
  const sleepRows = canReadSleep ? await healthStore.readData<healthStore.healthSequenceHelper.sleepRecord.Model>({
    healthSequenceDataType: sleepType, startTime: startTime, endTime: endTime, count: 100, sortOrder: healthStore.SortOrder.ASC
  }) : [];
  const exerciseRows = canReadExercise ? await healthStore.readData<healthStore.ExerciseSequence>({
    exerciseType: null, startTime: startTime, endTime: endTime, count: 100, sortOrder: healthStore.SortOrder.ASC
  }) : [];
  const result: HabitEntry[] = [];
  for (const row of sleepRows) {
    const duration = Math.round(row.summaries.duration / 60);
    if (duration < 30 || duration > 840) { continue; }
    const id = `sleep:${row.dataSourceId}:${row.startTime}:${row.endTime}`;
    result.push({ id: `health:${id}`, kind: 'sleep', day: sourceLocal(row.endTime, row.timeZone).toISOString().slice(0, 10), amount: duration,
      label: '', start: healthClock(row.startTime, row.timeZone), end: healthClock(row.endTime, row.timeZone),
      zoneId: `UTC${row.timeZone}`, source: 'HarmonyOS Health Service', sourceId: id });
  }
  for (const row of exerciseRows) {
    const duration = Math.round((row.duration ?? row.endTime - row.startTime) / 60000);
    if (duration < 1 || duration > 300) { continue; }
    const id = `sport:${row.dataSourceId}:${row.startTime}:${row.endTime}`;
    result.push({ id: `health:${id}`, kind: 'sport', day: sourceLocal(row.startTime, row.timeZone).toISOString().slice(0, 10), amount: duration,
      label: '系统运动记录', start: '', end: '', zoneId: `UTC${row.timeZone}`, source: 'HarmonyOS Health Service', sourceId: id });
  }
  return result.filter((entry: HabitEntry, index: number): boolean => validEntry(entry) &&
    result.findIndex((item: HabitEntry): boolean => item.id === entry.id) === index);
}

export async function revokeHealthRead(context: common.UIAbilityContext): Promise<void> {
  if (!canIUse('SystemCapability.Health.HealthStore')) { throw new Error('此设备没有系统健康服务'); }
  await healthStore.init(context);
  await healthStore.cancelAuthorizations();
}
