<script setup lang="ts">
/**
 * The site's port of the app's status band (`Hero` in `packages/ui/src/components/Kit/Kit.tsx`):
 * a mark, the verdict word in its tone, one reason, the numbers behind it, and one action. A
 * flat panel on the plane, so colour is only on the mark and the word. The word is not a
 * heading here: the page's one `h1` is the hero's claim, and this is an example beside it.
 */
defineProps<{
  verdict: 'go' | 'caution' | 'no-go';
  word: string;
  reason: string;
  eyebrow?: string;
  facts: { label: string; value: string }[];
}>();
</script>

<template>
  <figure class="lupin-band" :data-verdict="verdict">
    <div class="lupin-band-main">
      <p v-if="eyebrow" class="lupin-band-eyebrow">{{ eyebrow }}</p>
      <p class="lupin-band-word">
        <span class="lupin-band-mark" aria-hidden="true"></span>{{ word }}
      </p>
      <p class="lupin-band-reason">{{ reason }}</p>
    </div>
    <ul class="lupin-band-facts" aria-label="In numbers">
      <li v-for="fact in facts" :key="fact.label">
        <strong>{{ fact.value }}</strong> <span>{{ fact.label }}</span>
      </li>
    </ul>
    <div v-if="$slots.default" class="lupin-band-action"><slot /></div>
  </figure>
</template>
