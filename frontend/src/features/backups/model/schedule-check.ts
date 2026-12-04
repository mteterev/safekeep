export const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC').sort((a, b) => a.localeCompare(b, 'en'))];

const knownZones = new Set(timeZones);

export function browserTimeZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return knownZones.has(zone) ? zone : 'UTC';
}

export function timezoneError(value: string) {
  return knownZones.has(value) ? '' : 'Укажите часовой пояс из списка IANA';
}

export function cronError(value: string) {
  const cron = value.trim();
  if (cron.split(/\s+/).length !== 5 || cron.length > 120) {
    return 'Укажите cron из пяти полей: минута, час, день, месяц и день недели';
  }
  return '';
}
