export interface LocaleDocument {
  locale: string;
  dir: 'ltr' | 'rtl';
  name: string;
  messages: Record<string, string>;
}

const modules = import.meta.glob<{ default: LocaleDocument }>('../locales/*.json', {
  eager: true,
});

const documents = new Map(
  Object.values(modules).map((module) => [module.default.locale, module.default]),
);

export const LOCALE_IDS = [...documents.keys()].sort();

export const DEFAULT_LOCALE = 'en';

export function localeDocument(locale: string): LocaleDocument {
  return (
    documents.get(locale) ??
    documents.get(DEFAULT_LOCALE) ?? {
      locale: DEFAULT_LOCALE,
      dir: 'ltr',
      name: 'English',
      messages: {},
    }
  );
}

export function normalizeLocale(tag: string | null | undefined): string {
  if (tag === null || tag === undefined || tag === '') return DEFAULT_LOCALE;
  if (documents.has(tag)) return tag;
  const base = tag.split('-')[0] ?? '';
  if (documents.has(base)) return base;
  const lower = [...documents.keys()].find(
    (candidate) => candidate.toLowerCase() === tag.toLowerCase(),
  );
  return lower ?? DEFAULT_LOCALE;
}

export function isRtl(locale: string): boolean {
  return localeDocument(normalizeLocale(locale)).dir === 'rtl';
}

export function translate(locale: string, key: string): string {
  const document = localeDocument(normalizeLocale(locale));
  return document.messages[key] ?? localeDocument(DEFAULT_LOCALE).messages[key] ?? key;
}

export function formatDateTime(
  value: string | number | Date,
  locale: string,
  timeZone = 'UTC',
): string {
  return new Intl.DateTimeFormat(normalizeLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}

export function formatNumber(
  value: number,
  locale: string,
  options: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(normalizeLocale(locale), options).format(value);
}
