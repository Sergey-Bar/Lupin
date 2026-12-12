<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
type SiteTheme = 'dark' | 'light' | 'system';
const props = defineProps<{ modelValue: SiteTheme }>();
const emit = defineEmits<{ 'update:modelValue': [value: SiteTheme] }>();
const OPTIONS: { value: SiteTheme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const items = ref<HTMLButtonElement[]>([]);
const current = computed(
  () => OPTIONS.find((o) => o.value === props.modelValue)?.label ?? 'System',
);
const label = computed(() => `Appearance: ${current.value}`);

function onOutside(event: Event): void {
  if (!root.value?.contains(event.target as Node)) close(false);
}
function close(refocus: boolean): void {
  open.value = false;
  document.removeEventListener('pointerdown', onOutside);
  if (refocus) trigger.value?.focus();
}
async function show(start: number): Promise<void> {
  open.value = true;
  document.addEventListener('pointerdown', onOutside);
  await nextTick();
  items.value[start]?.focus();
}
function toggle(): void {
  if (open.value) close(false);
  else void show(OPTIONS.findIndex((o) => o.value === props.modelValue));
}
function choose(value: SiteTheme): void {
  emit('update:modelValue', value);
  close(true);
}
function onKey(event: KeyboardEvent): void {
  const at = items.value.indexOf(document.activeElement as HTMLButtonElement);
  const move = (to: number) => {
    event.preventDefault();
    items.value[(to + OPTIONS.length) % OPTIONS.length]?.focus();
  };
  if (event.key === 'Escape') {
    event.preventDefault();
    close(true);
  } else if (event.key === 'ArrowDown') move(at + 1);
  else if (event.key === 'ArrowUp') move(at - 1);
  else if (event.key === 'Home') move(0);
  else if (event.key === 'End') move(OPTIONS.length - 1);
  else if (event.key === 'Tab') close(false);
}
function onTriggerKey(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    void show(event.key === 'ArrowUp' ? OPTIONS.length - 1 : 0);
  }
}
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside));
</script>
<template>
  <div ref="root" class="theme-menu" @keydown="open && onKey($event)">
    <button
      ref="trigger"
      class="theme-picker"
      type="button"
      data-testid="site-theme-toggle"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="label"
      :title="label"
      @click="toggle"
      @keydown="!open && onTriggerKey($event)"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <template v-if="modelValue === 'light'">
          <circle cx="12" cy="12" r="3.5" />
          <path
            d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
          />
        </template>
        <path
          v-else-if="modelValue === 'dark'"
          d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"
        />
        <template v-else>
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M9 21h6m-3-4v4" />
        </template>
      </svg>
    </button>
    <div v-if="open" class="theme-menu__list" role="menu" aria-label="Appearance">
      <button
        v-for="(option, index) in OPTIONS"
        :key="option.value"
        :ref="(el) => (items[index] = el as HTMLButtonElement)"
        class="theme-menu__item"
        type="button"
        role="menuitemradio"
        :aria-checked="option.value === modelValue"
        tabindex="-1"
        @click="choose(option.value)"
      >
        {{ option.label }}
        <span v-if="option.value === modelValue" aria-hidden="true">✓</span>
      </button>
    </div>
  </div>
</template>
<style scoped>
.theme-picker {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: var(--radius-md);
  color: var(--lupin-fg);
  cursor: pointer;
}
.theme-picker svg {
  width: 20px;
  height: 20px;
}
.theme-picker:hover {
  background: var(--lupin-surface-muted);
}
.theme-menu {
  position: relative;
}
.theme-menu__list {
  position: absolute;
  inset-block-start: calc(100% + 4px);
  inset-inline-end: 0;
  z-index: 50;
  min-width: 9rem;
  padding: 4px;
  border: 1px solid var(--lupin-border);
  border-radius: var(--radius-md);
  background: var(--lupin-surface-raised);
  box-shadow: var(--shadow-elevation-1);
}
.theme-menu__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 36px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  color: var(--lupin-fg);
  font-size: var(--text-base);
  text-align: start;
  cursor: pointer;
}
@media (hover: hover) {
  .theme-menu__item:hover {
    background: var(--lupin-surface-muted);
  }
}
.theme-menu__item[aria-checked='true'] {
  font-weight: 600;
}
</style>
