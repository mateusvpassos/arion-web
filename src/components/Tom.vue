<script setup lang="ts">
import { computed } from 'vue';
import { matizDoTom } from '../tons';
const props = defineProps<{ tom: string }>();
const h = computed(() => matizDoTom(props.tom));
</script>

<template>
  <span class="tom" :class="{ sem: h === null }" :style="{ '--h': h ?? 0 }" :title="tom ? `Tom ${tom}` : undefined">{{ tom }}</span>
</template>
