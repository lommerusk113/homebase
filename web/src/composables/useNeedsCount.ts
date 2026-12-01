import { shallowRef } from 'vue';
import { hooks } from 'old/core.js';

const count = shallowRef(0);
hooks.onWorkCount = n => { count.value = n; }; // setWorkCount (core.js) reports the Needs you rows the board shows

/** How many Needs you rows the board shows now. */
export const useNeedsCount = () => count;
