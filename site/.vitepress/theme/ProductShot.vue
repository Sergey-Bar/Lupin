<script setup lang="ts">
import { useData, withBase } from 'vitepress';
import { computed, onMounted, ref } from 'vue';

/**
 * One product shot from `site/public/shots/`, in the reader's theme. Before hydration the
 * `<source>` follows the system preference, so the first paint is right for most readers; after
 * it, the source is dropped and the `src` follows the site's own theme picker, which can
 * disagree with the system.
 */
const props = defineProps<{ id: string; alt: string; priority?: boolean }>();
const { isDark } = useData();
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});
const url = (theme: 'light' | 'dark') => withBase(`/shots/${props.id}-${theme}.png`);
const src = computed(() => url(mounted.value && isDark.value ? 'dark' : 'light'));
</script>

<template>
  <picture class="lupin-shot">
    <source v-if="!mounted" media="(prefers-color-scheme: dark)" :srcset="url('dark')" />
    <img
      :src="src"
      :alt="alt"
      width="1440"
      height="900"
      :fetchpriority="priority ? 'high' : undefined"
      :loading="priority ? undefined : 'lazy'"
      :decoding="priority ? undefined : 'async'"
    />
  </picture>
</template>
