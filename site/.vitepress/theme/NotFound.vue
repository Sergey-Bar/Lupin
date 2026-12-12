<script setup lang="ts">
import { withBase } from 'vitepress';
</script>

<template>
  <main class="lupin-not-found" aria-labelledby="lupin-not-found-title">
    <p class="lupin-not-found__eyebrow">Error 404</p>
    <h1 id="lupin-not-found-title">This page is not here</h1>
    <p class="lupin-not-found__lead">
      The link may point at an older version of these docs. Go back to the start, open the guide, or
      search for what you need.
    </p>
    <div class="lupin-not-found__links">
      <a :href="withBase('/')">Back to the home page</a>
      <a :href="withBase('/guide/')">Open the guide</a>
    </div>
    <p class="lupin-not-found__hint">
      Search the docs: press <kbd>/</kbd> or use the search button above.
    </p>
  </main>
</template>

<style scoped>
.lupin-not-found {
  max-width: 36rem;
  margin: 0 auto;
  padding: 6rem 1.5rem 8rem;
  color: var(--lupin-fg);
}
.lupin-not-found__eyebrow {
  margin: 0;
  font: 500 var(--text-xs) / var(--text-xs--line-height) var(--lupin-font-sans);
  color: var(--lupin-fg-muted);
}
.lupin-not-found h1 {
  margin: 0.75rem 0 1rem;
  font-family: var(--lupin-font-display);
  font-size: var(--text-3xl);
  line-height: var(--text-3xl--line-height);
  letter-spacing: var(--text-3xl--letter-spacing);
  font-weight: var(--text-3xl--font-weight);
}
.lupin-not-found__lead {
  margin: 0;
  font-size: var(--text-lg);
  line-height: 1.6;
  color: var(--lupin-fg-muted);
}
.lupin-not-found__links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-block: 2rem 1.5rem;
}
.lupin-not-found__links a {
  padding: 0.6rem 1rem;
  border: 1px solid var(--lupin-border-strong);
  border-radius: var(--radius-full);
  color: var(--lupin-fg);
  font-size: var(--text-sm);
  font-weight: 500;
  text-decoration: none;
  transition: background-color var(--lupin-duration-100) var(--lupin-ease-out);
}
.lupin-not-found__links a:hover {
  background: var(--lupin-surface-raised);
}
.lupin-not-found__links a:focus-visible {
  outline: 2px solid var(--lupin-accent);
  outline-offset: 2px;
}
.lupin-not-found__hint {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--lupin-fg-muted);
}
.lupin-not-found kbd {
  padding: 0.1rem 0.4rem;
  border: 1px solid var(--lupin-border-strong);
  border-radius: var(--radius-sm);
  font-family: var(--lupin-font-mono);
  font-size: var(--text-xs);
}
</style>
