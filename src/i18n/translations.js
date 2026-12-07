export const DEFAULT_LANGUAGE = 'ar';
export const LANGUAGE_STORAGE_KEY = 'namat-language';

export function getLanguageDirection(language) {
  return language === 'ar' ? 'rtl' : 'ltr';
}

export function translate(language, arabicText, englishText = arabicText) {
  return language === 'en' ? englishText : arabicText;
}
