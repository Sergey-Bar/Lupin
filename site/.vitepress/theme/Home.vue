<script setup lang="ts">
import { withBase } from 'vitepress';
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import manifest from '../../public/shots/manifest.json';
import { githubUrl } from '../locales';
import type { HomeCopy } from './home-copy';
import ProductShot from './ProductShot.vue';
import { revealOnce } from './reveal';
import StatusBand from './StatusBand.vue';

/** One home for every locale: the copy is the only thing that changes (`home-copy.ts`). */
const props = defineProps<{ copy: HomeCopy }>();

const root = ref<HTMLElement | null>(null);
let stopReveal = (): void => {};
onMounted(() => {
  if (root.value) stopReveal = revealOnce(root.value);
});
onUnmounted(() => {
  stopReveal();
});

/**
 * The attributes for a string the locale did not translate, or (no key) a sample that is
 * always English: `lang="en"` so it is read and hyphenated as English, and `dir="ltr"` inside
 * a right-to-left page so its punctuation lands at the end. A section whose heading is English
 * is laid out left to right as a whole, so heading and body share one edge; its body strings
 * keep their own keys, for a locale that translates the heading alone.
 */
function en(key?: keyof HomeCopy): { lang?: string; dir?: string } {
  if (props.copy.lang === 'en' || (key !== undefined && !props.copy.fallback.includes(key))) {
    return {};
  }
  return props.copy.dir === 'rtl' ? { lang: 'en', dir: 'ltr' } : { lang: 'en' };
}

/** The scenes in the manifest's order, so a shot the capture adds or renames cannot drift from the page. */
const scenes = computed(() =>
  manifest.shots.flatMap((shot) => props.copy.scenes.filter((scene) => scene.id === shot.id)),
);

/**
 * The status band's content is an example, and it says so in its label. Colour is never the
 * only carrier: the verdict is a word, and each number has its word beside it.
 */
const sample = {
  eyebrow: 'Example · Release 2.4.0 · release/2.4',
  word: 'No-go',
  reason: '2 browser tests fail on release/2.4, and the gate allows none.',
  facts: [
    { value: '2', label: 'failing' },
    { value: '1', label: 'flaky' },
    { value: '312', label: 'passed' },
  ],
  action: 'See what is blocking',
};

const stageLinks = ['/guide/install', '/guide/concepts', '/guide/quality-gates'];

/** The three commands are the guides' own (install.md, cli.md); the quick start does not invent one. */
const quickStart = [
  {
    title: 'Start Lupin',
    command: './start.sh',
    note: 'Needs Docker. Windows: .\\start.cmd',
    link: '/guide/install',
  },
  {
    title: 'Send a test run',
    command:
      'lupin test --format playwright-json --report results.json -- npx playwright test --reporter=json',
    note: 'Wraps your test command and uploads the result.',
    link: '/guide/cli',
  },
  {
    title: 'Gate the pull request',
    command: 'lupin gate --branch "$BRANCH" --commit "$SHA" --pr 42',
    note: 'Fails CI when the gate fails.',
    link: '/guide/quality-gates',
  },
];

/**
 * What the last copy did, in the page's one polite live region. Emptied first and set on the
 * next tick, so copying the same command twice changes the region twice and is announced twice.
 */
const copyStatus = ref('');
async function copyCommand(step: (typeof quickStart)[number]): Promise<void> {
  let message = `Copied: ${step.title}`;
  try {
    await navigator.clipboard.writeText(step.command);
  } catch {
    message = `Copy failed — select the text: ${step.title}`;
  }
  copyStatus.value = '';
  await nextTick();
  copyStatus.value = message;
}
</script>

<template>
  <main ref="root" class="lupin-home">
    <section class="lupin-hero" aria-labelledby="hero-title">
      <div class="lupin-hero-copy">
        <p v-if="copy.note" class="lupin-locale-banner" role="note">
          {{ copy.note }}
          <a :href="withBase('/')" lang="en" hreflang="en" dir="ltr">English</a>
        </p>
        <p class="lupin-kicker lupin-arrive" v-bind="en('kicker')">
          <span aria-hidden="true"></span> {{ copy.kicker }}
        </p>
        <h1 id="hero-title" class="lupin-arrive">
          {{ copy.title
          }}<template v-if="copy.titleAccent"
            ><br /><span v-bind="en('titleAccent')">{{ copy.titleAccent }}</span></template
          >
        </h1>
        <p class="lupin-lead lupin-arrive">{{ copy.lead }}</p>
        <div class="lupin-actions lupin-arrive">
          <a class="lupin-button primary" :href="withBase('/guide/install')"
            >{{ copy.primary }} <span class="lupin-arrow" aria-hidden="true">→</span></a
          ><a class="lupin-button" :href="withBase('/guide/')">{{ copy.secondary }}</a>
        </div>
      </div>

      <StatusBand
        class="lupin-arrive"
        aria-label="Example release decision: Release 2.4.0 is No-go"
        v-bind="en()"
        verdict="no-go"
        :eyebrow="sample.eyebrow"
        :word="sample.word"
        :reason="sample.reason"
        :facts="sample.facts"
      >
        <a :href="withBase('/guide/branch-verdict')"
          >{{ sample.action }} <span class="lupin-arrow" aria-hidden="true">→</span></a
        >
      </StatusBand>
    </section>

    <section
      id="product"
      data-reveal
      class="lupin-section"
      aria-labelledby="product-title"
      v-bind="en('productTitle')"
    >
      <div class="lupin-section-heading">
        <h2 id="product-title">{{ copy.productTitle }}</h2>
      </div>
      <ol class="lupin-scenes" v-bind="en('scenes')">
        <li v-for="(scene, index) in scenes" :key="scene.id" class="lupin-scene">
          <div class="lupin-scene-copy">
            <h3>{{ scene.title }}</h3>
            <p>{{ scene.line }}</p>
          </div>
          <ProductShot :id="scene.id" :alt="scene.alt" :priority="index === 0" />
        </li>
      </ol>
    </section>

    <section
      id="how-it-works"
      data-reveal
      class="lupin-section"
      aria-labelledby="how-title"
      v-bind="en('howTitle')"
    >
      <div class="lupin-section-heading">
        <h2 id="how-title">{{ copy.howTitle }}</h2>
      </div>
      <ol class="lupin-steps" v-bind="en('steps')">
        <li v-for="(stage, index) in copy.steps" :key="stage.title">
          <span class="lupin-index">0{{ index + 1 }}</span>
          <h3>{{ stage.title }}</h3>
          <p>{{ stage.text }}</p>
          <a :href="withBase(stageLinks[index] ?? '/guide/')"
            >{{ stage.action }} <span class="lupin-arrow" aria-hidden="true">→</span></a
          >
        </li>
      </ol>

      <div id="get-started" class="lupin-start" v-bind="en()">
        <h3 class="lupin-start-title">{{ copy.commandsTitle }}</h3>
        <ol class="lupin-quickstart">
          <li v-for="(step, index) in quickStart" :key="step.title">
            <span class="lupin-index">0{{ index + 1 }}</span>
            <div>
              <h4>
                <a :href="withBase(step.link)">{{ step.title }}</a>
              </h4>
              <div class="lupin-command">
                <pre><code>{{ step.command }}</code></pre>
                <button
                  type="button"
                  class="lupin-copy"
                  :aria-label="`Copy the ${step.title} command`"
                  @click="copyCommand(step)"
                >
                  Copy
                </button>
              </div>
              <p>{{ step.note }}</p>
            </div>
          </li>
        </ol>
        <p class="visually-hidden" aria-live="polite">{{ copyStatus }}</p>
      </div>
    </section>

    <section
      class="lupin-section lupin-honest"
      data-reveal
      aria-labelledby="honest-title"
      v-bind="en('honestTitle')"
    >
      <h2 id="honest-title">{{ copy.honestTitle }}</h2>
      <p v-bind="en('honestLine')">{{ copy.honestLine }}</p>
      <p class="lupin-honest-links">
        <a :href="withBase('/guide/not-covered')" v-bind="en('notCovered')"
          >{{ copy.notCovered }} <span class="lupin-arrow" aria-hidden="true">→</span></a
        ><a :href="withBase('/pages/capabilities')" v-bind="en('capabilities')"
          >{{ copy.capabilities }} <span class="lupin-arrow" aria-hidden="true">→</span></a
        >
      </p>
    </section>

    <section class="lupin-closing" data-reveal aria-labelledby="closing-title">
      <p class="lupin-wordmark" lang="en" dir="ltr">Lupin<span aria-hidden="true">.</span></p>
      <h2 id="closing-title" v-bind="en('closingTitle')">
        {{ copy.closingTitle }}<br /><span>{{ copy.closingAccent }}</span>
      </h2>
      <div class="lupin-actions">
        <a class="lupin-button" :href="withBase('/guide/install')"
          >{{ copy.primary }} <span class="lupin-arrow" aria-hidden="true">→</span></a
        ><a :href="githubUrl" target="_blank" rel="noopener noreferrer" v-bind="en('github')"
          >{{ copy.github }} <span class="lupin-arrow" aria-hidden="true">↗</span></a
        >
      </div>
    </section>
  </main>
</template>
