<script setup lang="ts">
import DefaultTheme from 'vitepress/theme';
import { useData } from 'vitepress';
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import Home from './Home.vue';
import PageJourney from './PageJourney.vue';
import ThemePicker from './ThemePicker.vue';
import LanguagePicker from './LanguagePicker.vue';
import SiteFooter from './SiteFooter.vue';
import { pageJourneys } from './page-journeys';
import { homeCopy } from './home-copy';

/** Public-site shell. Lupin theme preference is independent of the application console. */
const { isDark, page, lang } = useData();

type SiteTheme = 'dark' | 'light' | 'system';

const siteTheme = ref<SiteTheme>('system');
const STORAGE_KEY = 'lupin-site-theme';
let systemPreference: MediaQueryList | undefined;

function syncSystemTheme(): void {
  if (siteTheme.value === 'system' && systemPreference) {
    isDark.value = systemPreference.matches;
    document.documentElement.classList.toggle('dark', isDark.value);
    document.documentElement.setAttribute('data-theme', isDark.value ? 'dark' : 'light');
  }
}

onMounted(() => {
  systemPreference = window.matchMedia('(prefers-color-scheme: dark)');
  systemPreference.addEventListener('change', syncSystemTheme);
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    /* Keep the picker usable when storage is unavailable. */
  }
  apply(saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system', false);
  window.addEventListener('storage', onSavedThemeChange);
});

// VitePress draws the doc footer as a second `contentinfo` beside SiteFooter, the page's one.
// Its role goes (the prev/next links keep their own `nav`) and its "last updated" line, which
// would then sit outside every landmark, becomes a labelled region. The role override is the
// simplest fix on the site's side, since the markup is VitePress's.
function demoteDocFooter(): void {
  document.querySelector('.VPDocFooter')?.setAttribute('role', 'none');
  const info = document.querySelector('.VPDocFooter .edit-info');
  info?.setAttribute('role', 'region');
  info?.setAttribute('aria-label', 'Last updated');
}
watch(
  () => page.value.relativePath,
  () => void nextTick(demoteDocFooter),
);
onMounted(demoteDocFooter);

onUnmounted(() => {
  systemPreference?.removeEventListener('change', syncSystemTheme);
  window.removeEventListener('storage', onSavedThemeChange);
});

function onSavedThemeChange(event: StorageEvent): void {
  if (event.key !== STORAGE_KEY) return;
  if (event.newValue === null) {
    apply('system', false);
    return;
  }
  if (event.newValue === 'light' || event.newValue === 'dark' || event.newValue === 'system') {
    apply(event.newValue, false);
  }
}

function apply(next: SiteTheme, persist = true): void {
  siteTheme.value = next;
  isDark.value = next === 'system' ? (systemPreference?.matches ?? true) : next === 'dark';
  document.documentElement.classList.toggle('dark', isDark.value);
  document.documentElement.setAttribute('data-theme', isDark.value ? 'dark' : 'light');
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* The current tab still follows the selected appearance. */
    }
  }
}
</script>

<template>
  <DefaultTheme.Layout>
    <template #doc-before>
      <PageJourney
        v-if="pageJourneys[page.relativePath]"
        :key="page.relativePath"
        :journey="pageJourneys[page.relativePath]"
      />
    </template>
    <template #nav-bar-title-after>
      <span class="lupin-wordmark-dot" aria-hidden="true">.</span>
    </template>
    <template #nav-bar-content-after>
      <LanguagePicker />
      <ThemePicker
        class="desktop-theme-picker"
        :model-value="siteTheme"
        @update:model-value="apply"
      />
    </template>

    <template #layout-bottom><SiteFooter /></template>
    <template #home-hero-after>
      <Home :copy="homeCopy(lang)" />
    </template>
  </DefaultTheme.Layout>
</template>
