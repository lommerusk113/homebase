<script setup lang="ts">
// The chat head's ⋯ with Start feature…, and the small modal that asks what the feature is.
import { useFeatureStart } from '@/composables/useFeatureStart';
import RowMenu from '@/components/RowMenu.vue';
import SlideIn from '@/components/SlideIn.vue';

const { title, busy, err, open, start } = useFeatureStart();
</script>

<template>
    <RowMenu label="More chat actions">
        <button type="button" class="start-feature-btn" title="A new chat for one feature: it asks you first, plans, then builds" @click="open">Start feature…</button>
    </RowMenu>
    <SlideIn name="feature" title="Start feature" modal>
        <form class="sf-form" @submit.prevent="start">
            <label for="sf-title">What should it build?</label>
            <textarea id="sf-title" v-model="title" rows="3" maxlength="500" placeholder="A short title or description" required @keydown.enter.exact.prevent="start" />
            <p class="sf-note">It asks you questions first, shows a plan, then builds. Its tab stays beside the main chat until it has been idle for 15 min.</p>
            <p v-if="err" class="sf-err" role="alert">{{ err }}</p>
            <button type="submit" class="sf-go" :disabled="busy || !title.trim()">{{ busy ? 'Starting…' : 'Start' }}</button>
        </form>
    </SlideIn>
</template>

<style scoped>
.sf-form { display:flex; flex-direction:column; gap:10px; }
.sf-form label { font-size:13px; color:var(--muted); }
.sf-form textarea { box-sizing:border-box; width:100%; padding:8px 10px; border:1px solid var(--line); border-radius:8px; background:var(--bg); color:var(--fg); font:inherit; resize:vertical; }
.sf-note { margin:0; font-size:12px; color:var(--muted); }
.sf-err { margin:0; font-size:13px; color:var(--c-danger); }
.sf-go { align-self:flex-end; height:32px; padding:0 14px; border:1px solid var(--line); border-radius:8px; background:var(--hover); color:var(--fg); }
.sf-go:disabled { opacity:.5; }
</style>
