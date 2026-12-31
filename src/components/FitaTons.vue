<script setup lang="ts">
// Os tons do repertório na ordem em que são tocados.
import { matizDoTom } from '../tons';
defineProps<{ tons: string[] }>();
</script>

<template>
  <div v-if="tons.length" class="fita" role="img" :aria-label="`Tons, na ordem: ${tons.join(', ')}`">
    <span v-for="(t, i) in tons" :key="i" class="tom" :class="{ sem: matizDoTom(t) === null }"
      :style="{ '--h': matizDoTom(t) ?? 0 }">{{ t || '?' }}</span>
  </div>
</template>

<style scoped>
.fita { display: flex; gap: 2px; overflow: hidden; border-radius: 6px; }
.fita .tom {
  flex: 1 1 0; min-width: 0; max-width: 64px; padding: 5px 0 4px; text-align: center; font-size: 13px;
  background: color-mix(in srgb, currentColor 15%, transparent); overflow: hidden;
}
</style>
