import { computed, ref, watch } from "vue";
export type Pull = { number: number; title: string; at: string };

// All members see the same business date regardless of the browser time zone.
function dayOf(time: string) {
  return new Date(Date.parse(time) + 8 * 3600000).toISOString().slice(0, 10);
}
export function usePullDays() {
  const by = ref<"merged" | "created">("merged");
  const date = ref("");
  const refs = ref<Pull[]>([]);
  const chosen = ref<number[]>([]);
  const chosenDay = ref("");
  const days = computed(() => {
    const groups = new Map<string, Pull[]>();
    for (const item of refs.value) {
      const day = dayOf(item.at);
      if (!groups.has(day)) groups.set(day, []);
      groups.get(day)!.push(item);
    }
    return [...groups].map(([day, items]) => ({ day, items }));
  });
  function clearDay() {
    chosen.value = [];
    chosenDay.value = "";
  }
  function reset() {
    refs.value = [];
    clearDay();
  }
  watch([date, by], reset, { flush: "sync" });
  function windowForQuery() {
    const today = dayOf(new Date().toISOString());
    const until =
      Date.parse((date.value || today) + "T00:00:00+08:00") + 86400000;
    return {
      mode: "dated",
      by: by.value,
      from: new Date(until - (date.value ? 1 : 7) * 86400000).toISOString(),
      until: new Date(until).toISOString(),
    };
  }
  function toggleDay(day: string, items: Pull[]) {
    if (chosenDay.value === day && chosen.value.length === items.length)
      return clearDay();
    chosenDay.value = day;
    chosen.value = items.map((p) => p.number);
  }
  return {
    date,
    by,
    days,
    chosen,
    chosenDay,
    refs,
    toggleDay,
    reset,
    clearDay,
    windowForQuery,
  };
}
