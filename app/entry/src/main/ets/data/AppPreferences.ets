import { fileIo as fs } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';

export interface AppPreferenceValues {
  serviceUrl: string;
  onboardingComplete: boolean;
}

const FILE_NAME: string = '/meal-app-preferences.json';
const DEFAULT_SERVICE_URL: string = 'http://127.0.0.1:3001';

function safeServiceUrl(value: string): string {
  return value.startsWith('http://') || value.startsWith('https://') ? value : DEFAULT_SERVICE_URL;
}

export function readAppPreferences(folder: string): AppPreferenceValues {
  const path = folder + FILE_NAME;
  try {
    if (!fs.accessSync(path)) { return { serviceUrl: DEFAULT_SERVICE_URL, onboardingComplete: false }; }
    const parsed = JSON.parse(fs.readTextSync(path)) as AppPreferenceValues;
    return { serviceUrl: safeServiceUrl(typeof parsed.serviceUrl === 'string' ? parsed.serviceUrl : DEFAULT_SERVICE_URL),
      onboardingComplete: parsed.onboardingComplete === true };
  } catch {
    return { serviceUrl: DEFAULT_SERVICE_URL, onboardingComplete: false };
  }
}

export function writeAppPreferences(folder: string, values: AppPreferenceValues): void {
  const path = folder + FILE_NAME;
  const temp = path + '.tmp';
  const file = fs.openSync(temp, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    const bytes = util.TextEncoder.create('utf-8').encodeInto(JSON.stringify(values));
    const count = fs.writeSync(file.fd, bytes.buffer);
    if (count !== bytes.byteLength) { throw new Error('设置写入不完整'); }
    fs.fsyncSync(file.fd);
  } finally {
    fs.closeSync(file);
  }
  fs.renameSync(temp, path);
}
