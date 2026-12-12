<script setup lang="ts">
import { withBase } from 'vitepress';
import manifest from '../../public/shots/manifest.json';
import { shotSrcset } from './shot-srcset';

/**
 * One product shot from `site/public/shots/`, in the reader's theme. Both themes are rendered and
 * the one that does not match `html[data-theme]` (set by the boot script before first paint, so it
 * follows the site's stored choice and not the system's) is `display: none`, which a lazy image
 * never fetches. The `-sm` candidate is offered only when the manifest records that it was captured.
 */
const props = defineProps<{ id: string; alt: string }>();
const srcset = (theme: 'light' | 'dark') =>
  shotSrcset(manifest.shots, props.id, theme, withBase('/'));
const src = (theme: 'light' | 'dark') => withBase(`/shots/${props.id}-${theme}.png`);
// Below lg the shot is the full column; from lg it is the wider of the two grid tracks.
const sizes = '(min-width: 1024px) 60vw, 100vw';
</script>

<template>
  <template v-for="theme in ['light', 'dark'] as const" :key="theme">
    <picture :class="['lupin-shot', `lupin-shot--${theme}`]">
      <img
        :src="src(theme)"
        :srcset="srcset(theme)"
        :sizes="srcset(theme) ? sizes : undefined"
        :alt="alt"
        width="1440"
        height="900"
        loading="lazy"
        decoding="async"
      />
    </picture>
  </template>
</template>

<style scoped>
html[data-theme='dark'] .lupin-shot--light,
html:not([data-theme='dark']) .lupin-shot--dark {
  display: none;
}
</style>
